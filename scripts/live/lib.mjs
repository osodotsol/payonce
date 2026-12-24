// Shared setup for the live testnet scripts. Testnet only. Secrets come from process.env,
// are never printed, and are checked for once more before a report is written.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, StrKey, rpc } from "@stellar/stellar-sdk";
import { headerLines, makeHeader, scriptHeader } from "../../chaos/header.mjs";

const RPC_URL = "https://soroban-testnet.stellar.org";
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const PASSPHRASE = Networks.TESTNET;
const REPORT_DIR = new URL("../../evidence/live/", import.meta.url);
const LIBRARY = new URL("../../packages/payonce/dist/index.js", import.meta.url);

/** What the library assumes about the real network and had only seen from a fake one. */
export const ASSUMPTIONS = {
  ledgerBounds: "assembleTransaction keeps ledger bounds",
  receiptShape: "readReceipt shape (present and missing)",
  accountSequence: "accountSequence via getLedgerEntries",
  failedDecode: "FAILED result decodes to a specific code",
  simulationError: "simulation error matches the AlreadyPaid regex",
  baseFee: "BASE_FEE accepted for Soroban transactions",
  killedProcess: "what a killed process had saved is there for the next one, and its locks run out",
  blockedDuplicate: "a blocked duplicate lands as FAILED and the receipt settles it",
  blockedFee: "the fee Horizon reports for a blocked duplicate is what left the payer's account",
  provenDead: "an unsent transaction is NOT_FOUND in two ledgers past its last one",
  expiredRefused: "the network refuses an expired transaction with txTooLate",
  lostReplies: "timeouts, 503s and false TRY_AGAIN_LATER replies never cause a second payment",
};
const SMOKE = ["ledgerBounds", "receiptShape", "accountSequence", "failedDecode", "simulationError", "baseFee"];

// ---------- What a scenario works with ----------

/** Collects checks, assumptions and observations. `say` prints. */
export function newReport(name, say) {
  return {
    data: { script: name, result: "FAIL", checks: [], assumptions: {}, observations: {}, transactions: [], states: [] },
    check(label, ok, detail) {
      this.data.checks.push({ label, ok: Boolean(ok), ...(detail !== undefined && { detail }) });
      say(`  ${ok ? "ok  " : "FAIL"} ${label}${!ok && detail !== undefined ? ` (${toJson(detail, 0)})` : ""}`);
    },
    assume(id, ok, detail) {
      this.data.assumptions[id] = { assumption: ASSUMPTIONS[id], held: Boolean(ok), detail };
    },
    observe(label, value) {
      this.data.observations[label] = value;
    },
    state(step, result) {
      this.data.states.push({ step, state: result.state, reason: result.reason, evidence: result.evidence });
      say(`  ..   ${step}: ${result.state}${result.evidence?.txHash ? ` ${result.evidence.txHash}` : ""}`);
    },
    transaction(hash, ledger, status) {
      this.data.transactions.push({ hash, ledger, status, link: `https://stellar.expert/explorer/testnet/tx/${hash}` });
    },
  };
}

/** Submissions so far, and how many different transactions they were (resends are the same bytes). */
export function sends(calls) {
  const sent = calls.filter((c) => c.method === "sendTransaction").map((c) => c.params.transaction);
  return { total: sent.length, distinct: new Set(sent).size };
}

/** A Horizon native balance in stroops. */
export function stroops(account) {
  return BigInt(account.balances.find((b) => b.asset_type === "native").balance.replace(".", ""));
}

/** Wait until Horizon has closed `ledger`, so that a balance read cannot be too early. */
export async function horizonReaches(ctx, ledger) {
  for (let i = 0; i < 60; i++) {
    if ((await ctx.horizon.latestLedger()) >= ledger) return;
    await ctx.sleep(2000);
  }
  throw new Error(`Horizon did not reach ledger ${ledger} in time`);
}

/** Stroops as the decimal string pay() takes. */
export function xlm(units) {
  const digits = units.toString().padStart(8, "0");
  return `${digits.slice(0, -7)}.${digits.slice(-7)}`;
}

// ---------- Counting payments on the ledger ----------

/** Where the ledger stands before a run. Pass it to auditPayments() afterwards. */
export async function ledgerBefore(ctx) {
  return {
    cursor: await ctx.horizon.lastOperation(ctx.payer),
    payee: stroops(await ctx.horizon.account(ctx.payee)),
    payer: await ctx.horizon.account(ctx.payer),
  };
}

/**
 * Count, from Horizon alone, how often each payment was made since `before`. Every payment in a run
 * has its own amount, and in receipt mode Horizon also shows its key, so none can hide behind another.
 *
 * @param {{ label: string, units: bigint, key: string | null, txHash?: string | null }[]} payments
 *   `key` is the 32-byte key in hex, or null in classic mode, where the ledger has no key.
 */
export async function auditPayments(ctx, before, payments) {
  const { report } = ctx;
  await horizonReaches(ctx, (await retry(ctx, () => ctx.server.getLatestLedger())).sequence + 2);
  const operations = await ctx.horizon.operationsSince(ctx.payer, before.cursor);
  const paid = operations.filter((o) => o.successful && o.to === ctx.payee);
  const rows = payments.map((p) => {
    const hashes = paid.filter((o) => o.key === p.key && o.units === p.units).map((o) => o.hash);
    return { payment: p.label, key: p.key, stroops: p.units, timesPaid: hashes.length, hashes };
  });
  report.observe("payments counted on Horizon", rows);
  rows.forEach((row, i) => {
    const { txHash } = payments[i];
    const ok = row.timesPaid === 1 && (!txHash || row.hashes[0] === txHash);
    report.check(`Horizon: ${row.payment} was paid exactly once`, ok, { ...row, reported: txHash });
  });

  const total = payments.reduce((sum, p) => sum + p.units, 0n);
  const moved = stroops(await ctx.horizon.account(ctx.payee)) - before.payee;
  report.check("Horizon: the payee received exactly the total, and nothing else", moved === total && paid.length === payments.length, {
    expected: total, moved, payments: paid.length,
  });
  const used = BigInt((await ctx.horizon.account(ctx.payer)).sequence) - BigInt(before.payer.sequence);
  report.check("Horizon: every transaction the payer sent is accounted for", used === BigInt(operations.length), { used, listed: operations.length });
  for (const o of operations) report.transaction(o.hash, o.ledger, o.successful ? "SUCCESS" : "FAILED");
  return operations;
}

/** The 32-byte key as hex in receipt mode, null in classic mode. */
export function ledgerKey(mode, evidence) {
  return mode === "receipt" && evidence ? Buffer.from(evidence.intentKey, typeof evidence.intentKey === "string" ? "hex" : undefined).toString("hex") : null;
}

/** Repeat a read of the script's own, so that one lost connection does not waste a whole run. */
export async function retry(ctx, read) {
  for (let left = 4; ; left--) {
    try {
      return await read();
    } catch (e) {
      if (left === 0) throw e;
      await ctx.sleep(2000);
    }
  }
}

/** Compare the library's sequence number with Horizon's. */
export async function checkSequence(ctx, client) {
  const fromRpc = await client.accountSequence(ctx.payer);
  const fromHorizon = (await ctx.horizon.account(ctx.payer)).sequence;
  ctx.report.check("accountSequence agrees with Horizon", fromRpc === fromHorizon, { fromRpc, fromHorizon });
  ctx.report.assume("accountSequence", fromRpc === fromHorizon, { fromRpc, fromHorizon });
  return BigInt(fromRpc);
}

export function toJson(value, indent = 2) {
  const plain = (_key, v) =>
    typeof v === "bigint" ? v.toString() : v instanceof Uint8Array ? Buffer.from(v).toString("hex") : v;
  return JSON.stringify(value, plain, indent);
}

// ---------- Safety ----------

export function assertTestnet(passphrase, source) {
  if (passphrase !== PASSPHRASE) throw new Error(`refusing to run: ${source} is not the testnet passphrase`);
}

/** Throws if `text` holds the secret, or anything else that is a valid Stellar secret key. */
export function assertNoSecret(text, secret) {
  const seeds = (text.match(/S[A-Z2-7]{55}/g) ?? []).some((s) => StrKey.isValidEd25519SecretSeed(s));
  if ((secret && text.includes(secret)) || seeds) throw new Error("refusing to output: the text contains a secret key");
}

// ---------- Live network ----------

/** Record every JSON-RPC exchange as it was on the wire. Requests hold only public data. */
export function recordingServer(calls, url = RPC_URL, timeout = 30_000) {
  // Plain HTTP only ever means our own fault proxy on this machine.
  const server = new rpc.Server(url, { timeout, allowHttp: url.startsWith("http://127.0.0.1:") });
  const parse = (body) => (typeof body === "string" ? JSON.parse(body) : body);
  const record = (config, outcome) => {
    const { method, params } = parse(config?.data) ?? {};
    calls.push({ at: new Date().toISOString(), method, params, ...outcome });
  };
  server.httpClient.interceptors.response.use(
    (response) => {
      record(response.config, { response: response.data });
      return response;
    },
    (error) => {
      record(error.config, { failure: error.message, status: error.response?.status });
      return Promise.reject(error);
    },
  );
  return server;
}

export function horizonReader(reads) {
  const get = async (path) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(HORIZON_URL + path, { signal: AbortSignal.timeout(20_000) });
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
        return await res.json();
      } catch (e) {
        if (attempt === 4) throw e;
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  };
  return {
    root: () => get("/"),
    latestLedger: async () => (await get("/")).history_latest_ledger,
    /** Null when the account does not exist. */
    account: async (id) => {
      const a = await get(`/accounts/${id}`);
      const kept = a && { sequence: a.sequence, balances: a.balances, last_modified_ledger: a.last_modified_ledger };
      reads.push({ at: new Date().toISOString(), account: id, response: kept });
      return kept;
    },
    /** The paging token of the account's latest operation. */
    lastOperation: async (id) => (await get(`/accounts/${id}/operations?order=desc&limit=1&include_failed=true`))._embedded.records[0]?.paging_token ?? "0",
    /** Every operation since `cursor`, failed ones too, reduced to what was paid. */
    operationsSince: async (id, cursor) => {
      const found = [];
      for (let from = cursor; ; from = found.at(-1).id) {
        const page = (await get(`/accounts/${id}/operations?order=asc&limit=200&include_failed=true&join=transactions&cursor=${from}`))._embedded.records;
        found.push(...page.map(toPaid));
        if (page.length < 200) break;
      }
      reads.push({ at: new Date().toISOString(), operationsOf: id, since: cursor, response: found });
      return found;
    },
    transaction: async (hash) => {
      const t = await get(`/transactions/${hash}`);
      const kept = t && { hash, ledger: t.ledger, successful: t.successful, fee_charged: t.fee_charged, max_fee: t.max_fee, result_xdr: t.result_xdr };
      reads.push({ at: new Date().toISOString(), transaction: hash, response: kept });
      return kept;
    },
  };
}

/** A Horizon operation as { recipient, amount in stroops, payment key }. */
export function toPaid(o) {
  const transfer = o.type === "payment" && o.asset_type === "native" ? o : o.asset_balance_changes?.find((c) => c.type === "transfer" && c.asset_type === "native");
  // The key is the last argument of the contract's pay(), an XDR value: type 13, length 32, bytes.
  const last = o.type === "invoke_host_function" ? Buffer.from(o.parameters?.at(-1)?.value ?? "", "base64") : null;
  return {
    id: o.paging_token,
    hash: o.transaction_hash,
    ledger: o.transaction?.ledger,
    successful: o.transaction_successful,
    type: o.type,
    to: transfer?.to ?? null,
    units: transfer ? BigInt(transfer.amount.replace(".", "")) : null,
    key: last?.length === 40 && last.readUInt32BE(0) === 13 ? last.subarray(8).toString("hex") : null,
  };
}

/** The native token's contract ID, from the Stellar CLI. The child never sees the secret. */
export function nativeTokenId() {
  const env = { ...process.env };
  delete env.PAYER_SECRET;
  const args = ["contract", "id", "asset", "--asset", "native", "--network", "testnet"];
  return execFileSync("stellar", args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
}

/** Read and check the environment. Error messages name variables, never values. */
function readEnv(needs) {
  assertTestnet(process.env.NETWORK_PASSPHRASE ?? PASSPHRASE, "NETWORK_PASSPHRASE");
  const missing = needs.filter((n) => !process.env[n]?.trim());
  if (missing.length) throw new Error(`missing environment variable: ${missing.join(", ")} (see --help)`);

  const secret = process.env.PAYER_SECRET.trim();
  if (!StrKey.isValidEd25519SecretSeed(secret)) throw new Error("PAYER_SECRET is not a valid Stellar secret key");
  const payee = process.env.PAYEE?.trim();
  if (needs.includes("PAYEE")) {
    if (!StrKey.isValidEd25519PublicKey(payee)) throw new Error("PAYEE is not a valid account address (G...)");
    if (payee === Keypair.fromSecret(secret).publicKey()) throw new Error("PAYEE must not be the payer: the balance check would prove nothing");
  }
  const receiptContract = process.env.RECEIPT_CONTRACT?.trim();
  if (needs.includes("RECEIPT_CONTRACT") && !StrKey.isValidContract(receiptContract)) {
    throw new Error("RECEIPT_CONTRACT is not a valid contract address (C...)");
  }
  return { secret, payee, receiptContract };
}

/** Entry point of every live script. */
export async function main({ name, help, needs, scenario, tests = SMOKE }) {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log(help.trim());
    return;
  }
  let env;
  try {
    env = readEnv(needs);
    if (!existsSync(LIBRARY)) throw new Error("the library is not built: run npm run build first");
  } catch (e) {
    console.error(`${name}: ${e.message}`);
    process.exitCode = 2;
    return;
  }

  const { secret, payee, receiptContract } = env;
  const say = (line) => {
    assertNoSecret(line, secret);
    console.log(line);
  };
  const keypair = Keypair.fromSecret(secret);
  const startedAt = new Date().toISOString();
  const own = scriptHeader(process.argv[1]);
  const header = makeHeader({
    date: startedAt,
    command: own.command ?? `node scripts/live/${name}.mjs`,
    proves: own.proves ?? ASSUMPTIONS[name] ?? name,
  });
  headerLines(header).forEach(say);
  const calls = [];
  const horizonReads = [];
  const report = newReport(name, say);
  const fileBase = `${name}-${startedAt.replace(/[:.]/g, "-")}`;
  mkdirSync(REPORT_DIR, { recursive: true });
  const workDir = mkdtempSync(join(tmpdir(), "payonce-live-"));
  let error = null;

  try {
    const server = recordingServer(calls);
    const horizon = horizonReader(horizonReads);
    // Ask both servers which network they are on, before anything is signed.
    assertTestnet((await server.getNetwork()).passphrase, "the RPC server's network");
    assertTestnet((await horizon.root()).network_passphrase, "Horizon's network");
    say(`${name}: testnet, payer ${keypair.publicKey()}`);
    await scenario({
      lib: await import(LIBRARY.href),
      report,
      calls,
      server,
      horizon,
      passphrase: PASSPHRASE,
      rpcUrl: RPC_URL,
      connect: (url, timeoutMs) => recordingServer(calls, url, timeoutMs),
      library: LIBRARY.href,
      workDir,
      workerEnv: process.env,
      artifact: (suffix) => fileURLToPath(new URL(`${fileBase}-${suffix}`, REPORT_DIR)),
      payer: keypair.publicKey(),
      signer: { publicKey: keypair.publicKey(), sign: (tx) => (tx.sign(keypair), tx) },
      payee,
      receiptContract,
      nativeTokenId,
      runId: startedAt,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    });
  } catch (e) {
    error = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
  }

  const { data } = report;
  const passed = passes(data, error);
  data.result = passed ? "PASS" : "FAIL";
  const full = {
    header, ...data, error, network: PASSPHRASE, payer: keypair.publicKey(), payee, receiptContract,
    startedAt, finishedAt: new Date().toISOString(), rpcCalls: calls, horizonReads,
  };
  const text = `${toJson(full)}\n`;
  assertNoSecret(text, secret);
  const file = new URL(`${fileBase}.json`, REPORT_DIR);
  writeFileSync(file, text, { flag: "wx" });

  if (error) say(`  error: ${error}`);
  for (const line of assumptionLines(data, tests)) say(line);
  if (passed) rmSync(workDir, { recursive: true, force: true });
  else say(`  the payment stores of this run are kept in ${workDir}`);
  say(`  report: ${fileURLToPath(file)}`);
  say(`${data.result} ${name}`);
  process.exitCode = passed ? 0 : 1;
}

/** Every check passed, no assumption broke, and nothing threw. */
export function passes(data, error) {
  return !error && data.checks.length > 0 && data.checks.every((c) => c.ok) && Object.values(data.assumptions).every((a) => a.held);
}

export function assumptionLines(data, tests = SMOKE) {
  const verdict = (a) => (a ? (a.held ? "HELD  " : "BROKE ") : "not tested here");
  return ["  Assumptions:", ...tests.map((id) => `    ${verdict(data.assumptions[id])} ${ASSUMPTIONS[id]}`)];
}

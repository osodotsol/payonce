// The chaos run: the same faults, from the same seed, for a naive sender and for PayOnce in both modes,
// with the ledger as the only judge. Used by scripts/live/chaos.mjs, scripts/demo.mjs and the CLI.
//
// Testnet only. The payers are throwaway accounts whose keys exist only in memory: here, and in the
// worker processes, which get them as a message.

import { fork } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import { createAccounts, patiently } from "./accounts.mjs";
import { HORIZON_URL, audit, checkManifest, getJson } from "./audit/audit.mjs";
import { createThrottle, startProxy } from "./proxy/proxy.mjs";
import { judge, toMarkdown } from "./report.mjs";
import { SCENARIOS, killPoints } from "./scenarios/scenarios.mjs";
import { headerLines, makeHeader } from "./header.mjs";
import { assertNoSecret, plain } from "./secrets.mjs";
import { writeSums } from "../scripts/evidence-sums.mjs";

export const RPC_URL = "https://soroban-testnet.stellar.org";
/** The project's receipt contract on testnet (evidence/receipt-contract-token.md). */
export const RECEIPT_CONTRACT = "CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU";
const AMOUNT = "0.01";
const RECIPIENT_BALANCE = "1";
const SENDERS = ["naive", "classic", "receipt"];

/** Real-time settings. Tests replace them with fast ones. */
export const TIMING = { timeoutMs: 4000, pollMs: 1500, lockTtlMs: 20_000, retryWaitMs: 3000, txSeconds: 60, callsPerSecond: 20, maxRunMs: 45 * 60_000 };

// ---------- Options ----------

/** For node:util's parseArgs. */
export const FLAGS = {
  payments: { type: "string" },
  payers: { type: "string" },
  scenarios: { type: "string" },
  seed: { type: "string" },
  quick: { type: "boolean" },
};
const FULL = { payments: 100, payers: 10, scenarios: Object.keys(SCENARIOS), seed: "20261225" };
/** One payment per payer, because it has to be quick. */
const QUICK = { ...FULL, payments: 20, payers: 20, scenarios: ["S1", "S5b"] };

/** Flags to settings. An explicit flag beats --quick. */
export function chaosOptions(flags) {
  const base = flags.quick ? QUICK : FULL;
  const number = (name, max) => {
    if (flags[name] === undefined) return base[name];
    const n = Number(flags[name]);
    if (!/^\d+$/.test(flags[name]) || n < 1 || n > max) throw new Error(`--${name} must be a whole number from 1 to ${max}`);
    return n;
  };
  const payments = number("payments", 1000);
  // All payers are created in one transaction: three sets, at most 100 operations.
  const payers = Math.min(number("payers", 33), payments);
  const scenarios = flags.scenarios === undefined ? base.scenarios : [...new Set(flags.scenarios.split(",").map((s) => s.trim()))];
  const unknown = scenarios.find((s) => !Object.hasOwn(SCENARIOS, s));
  if (unknown !== undefined) throw new Error(`unknown scenario "${unknown}": use ${Object.keys(SCENARIOS).join(", ")}`);
  const seed = flags.seed ?? base.seed;
  if (!/^[\w.-]{1,64}$/.test(seed)) throw new Error("--seed may only have letters, digits, dots, dashes and underscores");
  return { payments, payers, scenarios, seed };
}

export const rerunFlags = (o) => `--payments ${o.payments} --payers ${o.payers} --scenarios ${o.scenarios.join(",")} --seed ${o.seed}`;

// ---------- The run ----------

/**
 * @param {object} o
 * @param {object} o.lib The built library, and `libraryUrl`, where the workers load it from.
 * @param {string} o.workerPath batch-worker.mjs, or its bundled copy.
 * @param {Keypair} o.funder Pays for the accounts.
 * @param {{ payments: number, payers: number, scenarios: string[], seed: string }} o.options
 * @param {string} o.outDir Where the reports go.
 * @param {string} o.command How to run this again.
 * @param {string} [o.dryRun] Says what stood in for the network. Every report then carries it.
 * @param {string} [o.proves] What this run proves; written into the report header.
 * @param {string} [o.evidenceRoot] When set (and not a dry run), evidence/README.md, COSTS.md and SHA256SUMS are written there at the end.
 */
export async function runChaos({ lib, libraryUrl, workerPath, rpcUrl = RPC_URL, horizonUrl = HORIZON_URL, funder, receiptContract, options, timing: changed, outDir, command, dryRun, proves, evidenceRoot, say: print = console.log }) {
  const timing = { ...TIMING, ...changed };
  const started = new Date();
  const runId = `chaos-${started.toISOString().replace(/[:.]/g, "-")}`;
  const say = (line) => (assertNoSecret(line, funder.secret()), print(plain(line)));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const workDir = mkdtempSync(join(tmpdir(), "payonce-chaos-"));
  const local = (url) => url.startsWith("http://127.0.0.1:");
  const server = new rpc.Server(rpcUrl, { timeout: 30_000, allowHttp: local(rpcUrl) });
  const client = new lib.RpcClient({ rpcUrl, networkPassphrase: Networks.TESTNET, receiptContract, server });
  const throttle = createThrottle(timing.callsPerSecond);

  const data = {
    runId, ...(dryRun && { dryRun }), result: "INCOMPLETE", failures: [], error: null,
    header: makeHeader({ date: started.toISOString(), command, proves: proves ?? "Counts from Horizon alone how often each sender paid each recipient under seeded faults." }),
    command, network: "testnet", receiptContract, funder: funder.publicKey(),
    startedAt: started.toISOString(), finishedAt: null, options, timing, amount: AMOUNT,
    setup: [], scenarios: [], unexpected: [],
  };
  headerLines(data.header).forEach(say);
  const manifest = { runId, network: "testnet", payers: [], keyNamespace: `${Networks.TESTNET}|payonce`, receiptContract, complete: false, expected: [] };
  mkdirSync(outDir, { recursive: true });
  const files = { json: join(outDir, `${runId}.json`), markdown: join(outDir, `${runId}.md`), manifest: join(outDir, `${runId}.manifest.json`) };
  const save = () => {
    const texts = { json: `${JSON.stringify(data, null, 2)}\n`, markdown: toMarkdown(data), manifest: `${JSON.stringify(manifest, null, 2)}\n` };
    for (const text of Object.values(texts)) assertNoSecret(text, funder.secret());
    for (const [name, text] of Object.entries(texts)) writeFileSync(files[name], text);
  };

  try {
    const senders = SENDERS.filter((s) => options.scenarios.some((id) => SCENARIOS[id].senders.includes(s)));
    await preflight(senders.length);
    const payers = Object.fromEntries(senders.map((s) => [s, Array.from({ length: options.payers }, () => Keypair.random())]));
    const all = Object.values(payers).flat();
    say(`creating ${all.length} payer accounts (${options.payers} for each sender)`);
    data.setup.push(...(await createAccounts({ client, funder, pollMs: timing.pollMs }, all.map((k) => ({ address: k.publicKey(), amount: payerBalance() })))));
    manifest.payers = all.map((k) => k.publicKey());

    for (const id of options.scenarios) await runScenario(id, payers);

    say("final audit: every payment of every payer, over the whole run");
    manifest.complete = true;
    const final = await audit(manifest, { horizonUrl });
    for (const scenario of data.scenarios) record(scenario, final);
    data.unexpected = final.unexpected;
    Object.assign(data, judge(data, payers.naive?.map((k) => k.publicKey()) ?? []));
  } catch (e) {
    data.error = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    data.result = "FAIL";
    say(`error: ${data.error}`);
  }
  data.finishedAt = new Date().toISOString();
  try {
    save();
  } finally {
    rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  if (!dryRun && evidenceRoot) {
    try {
      writeSums(evidenceRoot);
      say("evidence/SHA256SUMS written");
    } catch (e) {
      data.failures.push(`evidence:sums failed: ${e.message}`);
      data.result = "FAIL";
      save();
      return { data, files, passed: false };
    }
  }
  return { data, files, passed: data.result === "PASS" };

  /** Refuse anything that is not testnet, before a key is used. Then check what the run needs. */
  async function preflight(senderCount) {
    const { passphrase } = await server.getNetwork();
    if (passphrase !== Networks.TESTNET) throw new Error("the RPC server is not on testnet: refusing to run");
    if ((await getJson(horizonUrl))?.network_passphrase !== Networks.TESTNET) throw new Error("Horizon is not on testnet: refusing to run");
    if ((await patiently(() => client.readReceipt(funder.publicKey(), new Uint8Array(32)), timing.pollMs)) !== null) throw new Error("the receipt contract has a receipt for a key nobody used");

    const accounts = options.payers * senderCount * Number(payerBalance()) + options.payments * options.scenarios.length * Number(RECIPIENT_BALANCE);
    // Friendbot may have made it a second ago, and Horizon is a moment behind.
    const account = await patiently(async () => {
      const found = await getJson(`${horizonUrl}/accounts/${funder.publicKey()}`);
      if (!found) throw new Error("the funding account does not exist on testnet");
      return found;
    }, timing.pollMs);
    const { balance } = account.balances.find((b) => b.asset_type === "native");
    say(`this run gives at most ${accounts} testnet XLM to throwaway accounts; the funding account has ${balance}`);
    if (Number(balance) < accounts + 5) throw new Error(`the funding account needs about ${accounts + 5} testnet XLM: fund it with Friendbot, or use fewer --payments or --scenarios`);
  }

  /** Enough for two workers that each pay three times over, with contract fees. */
  function payerBalance() {
    return String(3 + Math.ceil(Math.ceil(options.payments / options.payers) * options.scenarios.length * 0.1));
  }

  async function runScenario(id, payers) {
    const scenario = SCENARIOS[id];
    say(`${id}: ${scenario.title}`);
    // Only the addresses are kept. Nobody needs these keys again.
    const recipients = Array.from({ length: options.payments }, () => Keypair.random().publicKey());
    data.setup.push(...(await createAccounts({ client, funder, pollMs: timing.pollMs }, recipients.map((address) => ({ address, amount: RECIPIENT_BALANCE })))));

    const result = { id, title: scenario.title, rules: scenario.rules(timing), workers: scenario.twoWorkers ?? "one", seed: `${options.seed}:${id}`, crashes: scenario.crashes ?? 0, runs: [] };
    const expected = [];
    let naiveEnd = 0;
    let open = false;
    for (const sender of scenario.senders) {
      const group = `${id} ${sender}`;
      const queues = payers[sender].map((keypair, p) => ({
        keypair,
        payments: recipients.flatMap((to, i) => (i % options.payers === p ? [{ key: `${runId}:${id}:${sender}:${i + 1}`, to, asset: "native", amount: AMOUNT }] : [])),
      }));
      for (const { keypair, payments } of queues) {
        for (const p of payments) expected.push({ businessKey: p.key, recipient: p.to, amount: p.amount, asset: p.asset, mode: sender, payer: keypair.publicKey(), group });
      }
      const run = await runSender({ id, scenario, sender, queues });
      result.runs.push({ group, sender, protected: sender !== "naive" && !scenario.unsafe?.includes(sender), ...run });
      if (sender === "naive") naiveEnd = Date.now();
      else open ||= run.stillOpen > 0;
      say(`  ${sender}: finished in ${run.seconds} s; ${run.crashes} crashes; it reports ${Object.entries(run.states).map(([s, n]) => `${n} ${s}`).join(", ")}${run.error ? `; error: ${run.error}` : ""}`);
    }

    manifest.expected.push(...expected);
    // Saved before the count, so that "payonce audit" can still do it if this run is interrupted.
    save();
    await settle(naiveEnd, open);
    const senders = new Set(expected.map((e) => e.payer));
    const counted = await audit(checkManifest({ ...manifest, payers: [...senders], expected }), { horizonUrl });
    record(result, counted);
    data.scenarios.push(result);
    save();
    for (const run of result.runs) {
      const a = run.audit;
      say(`  ledger, ${run.sender}: ${a.paidOnce} of ${a.expected} paid once, ${a.paidMoreThanOnce} paid more than once, ${a.missing} missing`);
    }
  }

  /** Wait until nothing that was sent can still land, and Horizon has all of it. */
  async function settle(naiveEnd, open) {
    // A payment that PayOnce left open has a transaction that is valid for up to 60 ledgers.
    const ledger = (await patiently(() => client.latestLedger(), timing.pollMs)) + (open ? 62 : 2);
    // The network compares a transaction's expiry with the ledger's own clock, not with ours.
    const closedAfter = naiveEnd ? naiveEnd + timing.txSeconds * 1000 : 0;
    const patience = 15 * 60_000;
    for (const giveUp = Date.now() + patience; ; await sleep(timing.pollMs)) {
      const seen = await getJson(horizonUrl);
      if (seen.history_latest_ledger >= ledger && Date.parse(seen.history_latest_ledger_closed_at) > closedAfter) return;
      if (Date.now() > giveUp) throw new Error(`Horizon did not get to ledger ${ledger} within ${patience / 60_000} minutes; count again later with: payonce audit --manifest`);
    }
  }

  /** Put what the ledger says next to what the senders said. */
  function record(scenario, counted) {
    for (const run of scenario.runs) {
      run.audit = counted.groups[run.group];
      run.recipients = counted.recipients.filter((r) => r.group === run.group).map((r) => ({ recipient: r.recipient, received: r.received }));
      run.transactions = [
        ...counted.rows.filter((r) => r.group === run.group).flatMap((r) => r.payments.map((p) => ({ outcome: r.timesPaid > 1 ? `paid, 1 of ${r.timesPaid}` : "paid", payment: r.businessKey, recipient: r.recipient, ledger: p.ledger, hash: p.hash, feeCharged: p.feeCharged }))),
        ...counted.failed.filter((f) => f.group === run.group).map((f) => ({ outcome: "failed, nothing paid", payment: f.businessKey, recipient: null, ledger: f.ledger, hash: f.hash, feeCharged: f.feeCharged })),
      ];
    }
  }

  /** One sender through one scenario: its proxies, its worker processes, and the kills. */
  async function runSender({ id, scenario, sender, queues }) {
    const begun = Date.now();
    const count = scenario.twoWorkers ? 2 : 1;
    const proxies = [];
    const children = new Set();
    const said = Array.from({ length: count }, () => new Map());
    const kills = scenario.crashes ? killPoints(`${options.seed}:${id}`, scenario.crashes, options.payments) : [];
    const killsPlanned = kills.length;
    const sent = new Set();
    let crashes = 0;
    let error = null;
    let victim = null;

    /** Sees every call after the network got it and before the worker hears back: the worst moment to die. */
    const onCall = (call) => {
      if (!call.forwarded) return;
      if (call.method === "sendTransaction") sent.add(call.payload);
      // Usually this very transaction reached the mark. If it was passed while no worker was running (what a
      // killed one had sent still arrives), the kill is due at the next worker's first call.
      if (!victim || !kills.length || sent.size < kills[0]) return;
      kills.shift();
      victim.killed = true;
      victim.child.kill("SIGKILL");
      victim = null;
    };

    const start = async (w, restarted) => {
      const store = join(workDir, `${id}-${sender}-${scenario.twoWorkers === "separate" ? w : 0}.${sender === "naive" ? "txt" : "sqlite"}`);
      const env = { ...process.env };
      for (const name of ["PAYER_SECRET", "PAYONCE_SECRET"]) delete env[name];
      const child = fork(workerPath, [], { env, stdio: ["ignore", "ignore", "pipe", "ipc"] });
      const worker = { child, killed: false, finished: false, error: null };
      children.add(child);
      let stderr = "";
      child.stderr.on("data", (d) => (stderr = (stderr + d).slice(-4000)));
      const timer = setTimeout(() => {
        worker.error = `stopped: not finished after ${timing.maxRunMs / 60_000} minutes`;
        child.kill("SIGKILL");
      }, timing.maxRunMs);
      worker.ended = new Promise((resolve) => {
        child.once("error", (e) => ((worker.error ??= e.message), resolve()));
        child.once("close", (code, signal) => {
          clearTimeout(timer);
          children.delete(child);
          if (!worker.finished && !worker.killed) worker.error ??= stderr.trim() || `the worker ended by itself (${code ?? signal})`;
          resolve();
        });
      });
      const ready = new Promise((resolve) => {
        child.on("message", (m) => {
          if (m.type === "ready") resolve();
          if (m.type === "item") said[w].set(m.key, m);
          if (m.type === "error") worker.error = m.message;
          if (m.type === "done") worker.finished = true;
        });
      });
      child.send({
        sender, receiptContract, restarted, store, library: libraryUrl, timing, ledgerWindow: scenario.ledgerWindow,
        queues: queues.map((q, p) => ({ secret: q.keypair.secret(), rpcUrl: proxies[w][p].url, payments: q.payments })),
      }, () => {}); // if it is gone already, "close" says so
      await Promise.race([ready, worker.ended]);
      return worker;
    };
    const go = (worker) => worker.child.connected && worker.child.send("go", () => {});

    try {
      for (let w = 0; w < count; w++) {
        // The same seed for every sender: payer 3's 5th sendTransaction meets the same fault each time.
        proxies.push(await Promise.all(queues.map((_, p) => startProxy({ upstream: rpcUrl, seed: `${options.seed}:${id}:${p}:${w}`, rules: scenario.rules(timing), throttle, onCall }))));
      }
      if (count === 2) {
        const workers = await Promise.all([start(0, false), start(1, false)]);
        workers.forEach(go);
        await Promise.all(workers.map((w) => w.ended));
        error = workers.map((w) => w.error).find(Boolean) ?? null;
      } else {
        for (let restarted = false; ; restarted = true) {
          const worker = await start(0, restarted);
          victim = worker;
          go(worker);
          await worker.ended;
          victim = null;
          error = worker.error;
          if (!worker.killed || worker.finished || error) break;
          crashes++;
        }
      }
    } finally {
      for (const child of children) child.kill("SIGKILL");
      await Promise.all(proxies.flat().map((p) => p.stop()));
    }

    // With two workers a payment counts as confirmed only if both say so.
    const states = {};
    const attention = [];
    let stillOpen = 0;
    for (const { key } of queues.flatMap((q) => q.payments)) {
      const answers = said.map((s) => s.get(key) ?? { state: "NOT_REPORTED" });
      const good = sender === "naive" ? "PAID" : "CONFIRMED";
      const answer = answers.find((a) => a.state !== good) ?? answers[0];
      states[answer.state] = (states[answer.state] ?? 0) + 1;
      if (answer.state === "NEEDS_ATTENTION") attention.push({ payment: key, reason: answer.reason });
      if (sender !== "naive" && !["CONFIRMED", "NEEDS_ATTENTION"].includes(answer.state)) stillOpen++;
    }
    const faults = {};
    for (const p of proxies.flat()) {
      const { methods: _methods, ...totals } = p.stats;
      for (const [name, n] of Object.entries(totals)) faults[name] = (faults[name] ?? 0) + n;
    }
    return { payments: options.payments, seconds: Math.round((Date.now() - begun) / 1000), faults, crashes, restarts: crashes, killsPlanned, states, attention, stillOpen, error };
  }
}

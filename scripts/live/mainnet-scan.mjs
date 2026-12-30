// Counts possible duplicate payments of busy accounts on Stellar mainnet. Totals only. Method and pass rules, fixed before the
// code: evidence/PROTOCOL-mainnet-scan.txt.
// Command: node scripts/live/mainnet-scan.mjs
// Proves: How many accounts of a fixed mainnet sample have payments that look repeated, by the rules of "payonce check-account"; totals only, and a repeat can be legitimate.
//
// Reads only. It needs no key, signs nothing and sends nothing. No account, hash, recipient or amount is printed or goes into the
// report: the raw list is written to a folder outside this repo.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { getJson, transfersOf } from "../../chaos/audit/audit.mjs";
import { NETWORKS, findPossibleDuplicates } from "../../chaos/audit/check-account.mjs";
import { headerLines, makeHeader, scriptHeader } from "../../chaos/header.mjs";
import { assertNoSecret, plain } from "../../chaos/secrets.mjs";
import { writeSums } from "../evidence-sums.mjs";

const NAME = "mainnet-scan";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
/** Fixed in the protocol. */
export const METHOD = { firstLedger: 66_233_543, lastLedger: 66_234_262, minPayments: 20, sampleSize: 100, seed: "payonce-mainnet-scan-1", historyHours: 24, maxOperations: 2000, windowMinutes: 10 };
export const NOTE = "Repeats can be legitimate: bots, exchanges, airdrops and recurring pay look the same. The ledger does not show intent. The sample is of busy accounts only, so this is not a rate of double payments.";
const AT_ONCE = 4;

/** A Horizon cursor that stands before everything in this ledger. */
const before = (ledger) => (BigInt(ledger) << 32n).toString();
const ledgerOf = (record) => Number(BigInt(record.paging_token) >> 32n);

async function inParallel(items, work) {
  const queue = [...items.entries()];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (queue.length) await work(...queue.shift().reverse());
  }));
}

/** The accounts that paid somebody else in one operation, one entry for each payment. */
export function payersIn(record) {
  if (record.transaction_successful === false) return [];
  const isCall = record.type === "invoke_host_function";
  const accounts = isCall
    ? new Set((record.asset_balance_changes ?? []).filter((c) => c.type === "transfer").map((c) => c.from))
    : [record.from ?? record.source_account];
  return [...accounts].filter((a) => StrKey.isValidEd25519PublicKey(a ?? "")).flatMap((account) => transfersOf(record, account).filter((t) => t.recipient !== account && t.units > 0n).map(() => account));
}

/** The first accounts in the order of a hash, so that nobody chooses them. */
export function sampleOf(accounts, { seed, sampleSize }) {
  const order = (a) => createHash("sha256").update(`${seed}|${a}`).digest("hex");
  return [...accounts].map((a) => [order(a), a]).sort(([a], [b]) => (a < b ? -1 : 1)).slice(0, sampleSize).map(([, a]) => a);
}

/** Every payment of the range, in parts that are read side by side. Counts payments by account. */
async function readRange(get, url, { firstLedger, lastLedger }, say) {
  const counts = new Map();
  const size = Math.ceil((lastLedger - firstLedger + 1) / (AT_ONCE * 3));
  const parts = [];
  for (let from = firstLedger; from <= lastLedger; from += size) parts.push([from, Math.min(from + size - 1, lastLedger)]);
  let [pages, payments, done] = [0, 0, 0];
  await inParallel(parts, async ([from, to]) => {
    for (let cursor = before(from); ; ) {
      const records = (await get(`${url}/payments?order=asc&limit=200&cursor=${cursor}`))?._embedded?.records;
      // Later ledgers exist, so a part ends only when one of them is seen.
      if (!records?.length) throw new Error("Horizon stopped before the end of the range");
      pages++;
      for (const r of records) {
        if (ledgerOf(r) > to) {
          say(`  ..   ${++done} of ${parts.length} parts of the range read`);
          return;
        }
        for (const account of payersIn(r)) {
          payments++;
          counts.set(account, (counts.get(account) ?? 0) + 1);
        }
      }
      const next = records.at(-1).paging_token;
      if (next === cursor) throw new Error("Horizon keeps giving the same page");
      cursor = next;
    }
  });
  return { counts, pages, payments };
}

/** An account's operations, newest first, from the end of the range back to `since`. */
async function readAccount(get, url, account, { lastLedger, maxOperations }, since) {
  const found = [];
  for (let cursor = before(lastLedger + 1); ; ) {
    const records = (await get(`${url}/accounts/${account}/operations?order=desc&limit=200&join=transactions&cursor=${cursor}`))?._embedded?.records;
    if (!records) throw new Error("Horizon does not know the account");
    for (const o of records) {
      if (Date.parse(o.created_at) < since) return { operations: found, complete: true };
      if (found.length >= maxOperations) return { operations: found, complete: false };
      found.push(o);
    }
    if (records.length < 200) return { operations: found, complete: true };
    cursor = records.at(-1).paging_token;
  }
}

const inOneTransaction = (d) => new Set(d.payments.map((p) => p.hash)).size === 1;

/** Reads, samples and judges. `totals` may be published; `raw` names accounts and may not. */
export async function scan({ get = getJson, horizonUrl = NETWORKS.mainnet.horizonUrl, method = METHOD, say = () => {} } = {}) {
  if ((await get(`${horizonUrl}/`))?.network_passphrase !== NETWORKS.mainnet.passphrase) throw new Error("Horizon is not on mainnet");
  const end = Date.parse((await get(`${horizonUrl}/ledgers/${method.lastLedger}`))?.closed_at);
  if (Number.isNaN(end)) throw new Error("Horizon does not know the last ledger of the range");
  const { counts, pages, payments } = await readRange(get, horizonUrl, method, say);
  const candidates = [...counts].filter(([, n]) => n >= method.minPayments).map(([a]) => a);
  const sample = sampleOf(candidates, method);
  say(`  ..   ${counts.size} accounts paid in the range, ${candidates.length} of them at least ${method.minPayments} times; ${sample.length} are in the sample`);

  const raw = [];
  await inParallel(sample, async (account, i) => {
    try {
      const { operations, complete } = await readAccount(get, horizonUrl, account, method, end - method.historyHours * 3_600_000);
      raw[i] = { account, paymentsInRange: counts.get(account), operationsRead: operations.length, complete, ...findPossibleDuplicates(account, operations, { windowMinutes: method.windowMinutes, explorer: "public" }) };
    } catch (e) {
      raw[i] = { account, error: e instanceof Error ? e.message : String(e) };
    }
    const judged = raw.filter(Boolean).length;
    if (judged % 20 === 0) say(`  ..   ${judged} of ${sample.length} accounts judged`);
  });

  const good = raw.filter((r) => !r.error);
  const strongOf = (r) => r.possibleDuplicates.filter((d) => d.strength === "strong");
  const withStrong = good.filter((r) => r.summary.strong > 0);
  const because = (why) => withStrong.filter((r) => strongOf(r).some((d) => d.reasons.some((x) => x.why === why))).length;
  const totals = {
    pagesRead: pages, paymentsInRange: payments, accountsThatPaid: counts.size, candidates: candidates.length,
    sampled: sample.length, scanned: good.length, notRead: raw.length - good.length,
    withStrong: withStrong.length,
    onlyWeak: good.filter((r) => !r.summary.strong && r.summary.weak > 0).length,
    none: good.filter((r) => !r.summary.strong && !r.summary.weak).length,
    strongByReason: { withinTheWindow: because("window"), sameMemo: because("memo"), sameReceiptKey: because("receiptKey") },
    strongOnlyInsideSingleTransactions: withStrong.filter((r) => strongOf(r).every(inOneTransaction)).length,
    historyCutOff: good.filter((r) => !r.complete).length,
    operationsRead: good.reduce((n, r) => n + r.operationsRead, 0), paymentsJudged: good.reduce((n, r) => n + r.payments, 0),
  };
  return { totals, raw };
}

export function checksOf(t) {
  return [
    { label: "S1: Horizon is on mainnet, and every ledger of the range was read to its end", ok: true }, // scan() throws otherwise
    { label: `S2: all ${t.sampled} sampled accounts were read and judged`, ok: t.sampled > 0 && t.notRead === 0 && t.scanned === t.sampled },
    { label: "S3: the three groups add up to the accounts scanned", ok: t.withStrong + t.onlyWeak + t.none === t.scanned },
  ];
}

/** Anything in a text that is, or looks like, an account, a contract or a transaction hash. */
export const namesSomebody = (text) => /[GCMS][A-Z2-7]{55}|[0-9a-f]{64}/i.test(text);

/** The folder for the raw list. Throws if it is inside the repo, also through a link. */
export function outsideRepo(folder, root = ROOT) {
  const full = resolve(folder);
  let existing = full;
  while (!existsSync(existing)) existing = dirname(existing);
  const real = join(realpathSync(existing), relative(existing, full));
  const rel = relative(realpathSync(root), real);
  if (rel === "" || !(rel === ".." || rel.startsWith("../") || rel.startsWith("..\\") || isAbsolute(rel))) throw new Error("the raw list names accounts, so it must not be written inside this repo; choose another --raw-dir");
  return full;
}

export const summaryLines = (t) => [
  `  accounts scanned: ${t.scanned}`,
  `  with at least one strong possible duplicate: ${t.withStrong} (${t.strongOnlyInsideSingleTransactions} of them only inside single transactions)`,
  `  with only weak ones: ${t.onlyWeak}`,
  `  with none: ${t.none}`,
  `  history cut off at the limit: ${t.historyCutOff}`,
  `  ${NOTE}`,
];

/** A small made-up mainnet for --dry-run and the tests: a repeat within minutes, a repeat hours apart, none, and one that pays too rarely. */
export function pretendMainnet({ firstLedger = 1000, ledgers = 24 } = {}) {
  const [strong, weak, none, rare] = Array.from({ length: 4 }, () => Keypair.random().publicKey());
  const start = Date.parse("2026-12-28T12:00:00Z");
  const records = [];
  const pay = (from, ledger, n, amount, to = Keypair.random().publicKey()) => {
    const id = (BigInt(ledger) << 32n) + BigInt(n);
    records.push({
      id, paging_token: id.toString(), type: "payment", transaction_successful: true, transaction_hash: createHash("sha256").update(`${id}`).digest("hex"), source_account: from,
      from, to, amount: `${amount}.0000000`, asset_type: "native", created_at: new Date(start + (ledger - firstLedger) * 5000).toISOString(), transaction: { ledger, memo_type: "none" },
    });
  };
  for (let i = 0; i < ledgers; i++) [strong, weak, none].forEach((from, n) => pay(from, firstLedger + i, n + 1, i + 1));
  const [twice, later] = [Keypair.random().publicKey(), Keypair.random().publicKey()];
  pay(strong, firstLedger + 1, 11, 500, twice);
  pay(strong, firstLedger + 2, 11, 500, twice);
  pay(weak, firstLedger - 1000, 12, 500, later); // more than an hour earlier
  pay(weak, firstLedger + 2, 12, 500, later);
  pay(rare, firstLedger + 3, 13, 7);
  pay(rare, firstLedger + ledgers, 1, 7); // after the range
  records.sort((a, b) => (a.id < b.id ? -1 : 1));
  const plainRecords = records.map(({ id, ...r }) => ({ ...r, id: id.toString() }));
  const get = async (address) => {
    const { pathname, searchParams } = new URL(address);
    if (pathname === "/") return { network_passphrase: NETWORKS.mainnet.passphrase };
    if (pathname.startsWith("/ledgers/")) return { closed_at: new Date(start + (Number(pathname.split("/")[2]) - firstLedger) * 5000).toISOString() };
    const account = pathname.startsWith("/accounts/") ? pathname.split("/")[2] : null;
    const cursor = BigInt(searchParams.get("cursor"));
    const list = plainRecords.filter((r) => !account || r.from === account || r.to === account);
    const page = searchParams.get("order") === "desc" ? list.filter((r) => BigInt(r.paging_token) < cursor).reverse() : list.filter((r) => BigInt(r.paging_token) > cursor);
    return { _embedded: { records: page.slice(0, Number(searchParams.get("limit"))) } };
  };
  return { get, accounts: { strong, weak, none, rare }, method: { ...METHOD, firstLedger, lastLedger: firstLedger + ledgers - 1 } };
}

const HELP = `mainnet-scan: counts possible duplicate payments of a fixed sample of busy accounts on Stellar mainnet.
Reads public data only: no key, nothing signed, nothing sent. Method, fixed before the code: evidence/PROTOCOL-mainnet-scan.txt.

Run from the repo root:  node scripts/live/mainnet-scan.mjs
Writes evidence/live/mainnet-scan-<timestamp>.json with totals only, and the raw list, which names accounts, outside the repo.

  --raw-dir <folder>  where the raw list goes; must be outside this repo (default: payonce-private in your home folder)
  --dry-run           a made-up mainnet, without a network, a report or a raw list`;

async function main() {
  const { values } = parseArgs({ options: { help: { type: "boolean", short: "h" }, "dry-run": { type: "boolean" }, "raw-dir": { type: "string" } } });
  if (values.help) return console.log(HELP);
  const say = (line) => {
    assertNoSecret(line);
    if (namesSomebody(line)) throw new Error("refusing to print: the line names an account or a transaction");
    console.log(plain(line));
  };
  const judge = (totals) => {
    const checks = checksOf(totals);
    for (const c of checks) say(`  ${c.ok ? "ok  " : "FAIL"} ${c.label}`);
    summaryLines(totals).forEach(say);
    return checks;
  };
  if (values["dry-run"]) {
    say("LOCAL DRY RUN on a made-up mainnet, no network used.");
    const { get, method } = pretendMainnet();
    const ok = judge((await scan({ get, method, say })).totals).every((c) => c.ok);
    say(`${ok ? "PASS" : "FAIL"} ${NAME}, DRY RUN: this says nothing about mainnet, and no report was written`);
    process.exitCode = ok ? 0 : 1;
    return;
  }

  const rawDir = outsideRepo(values["raw-dir"] ?? join(homedir(), "payonce-private"));
  const startedAt = new Date().toISOString();
  const stamp = startedAt.replace(/[:.]/g, "-");
  const header = makeHeader({ date: startedAt, ...scriptHeader(fileURLToPath(import.meta.url)) });
  headerLines(header).forEach(say);
  let [totals, checks, error] = [null, [], null];
  try {
    const found = await scan({ say });
    mkdirSync(rawDir, { recursive: true });
    writeFileSync(join(rawDir, `${NAME}-${stamp}.json`), `${JSON.stringify({ startedAt, method: METHOD, accounts: found.raw }, null, 2)}\n`, { flag: "wx" });
    totals = found.totals;
    checks = judge(totals);
  } catch (e) {
    // The address that failed may hold an account.
    error = (e instanceof Error ? `${e.name}: ${e.message}` : String(e)).replace(/\/accounts\/\w+/g, "/accounts/(left out)");
    if (namesSomebody(error)) error = "the run stopped with an error that names an account; it is not repeated here";
    say(`  error: ${error}`);
  }
  const report = { header, script: NAME, result: "FAIL", checks, observations: { method: METHOD, ...(totals && { totals }), note: NOTE }, transactions: [], error, network: NETWORKS.mainnet.passphrase, startedAt, finishedAt: new Date().toISOString() };
  checks.push({ label: "S4: the report names no account and no transaction", ok: !namesSomebody(JSON.stringify(report)) });
  if (!checks.at(-1).ok) throw new Error("the report would name an account or a transaction, so it was not written");
  if (!error && checks.every((c) => c.ok)) report.result = "PASS";
  const text = `${JSON.stringify(report, null, 2)}\n`;
  assertNoSecret(text);
  const file = join(ROOT, "evidence", "live", `${NAME}-${stamp}.json`);
  writeFileSync(file, text, { flag: "wx" });
  say(`  report, totals only: ${file}`);
  if (totals) say(`  raw list, names accounts, keep it private: ${rawDir}`);
  say(`  evidence/SHA256SUMS written (${writeSums().length} files)`);
  say(`${report.result} ${NAME}`);
  process.exitCode = report.result === "PASS" ? 0 : 1;
}

if (import.meta.main) {
  await main().catch((e) => {
    console.error(`${NAME}: ${namesSomebody(e.message) ? "stopped with an error that names an account" : e.message}`);
    process.exitCode = 2;
  });
}

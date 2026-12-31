// Checks the evidence in this repo again, without a key, an account or an installed package.
// Command: npm run verify
// Proves: the evidence files are unchanged, the chaos counts follow from the recorded transactions, and Horizon still shows every one of those transactions with the same result and ledger.
//
//   node scripts/verify.mjs             all checks; reads Stellar testnet's public Horizon server
//   node scripts/verify.mjs --offline   the first two checks only; no network
//
// It imports nothing from PayOnce or from the chaos code, so a mistake there cannot hide itself here.
// It only reads. The last line is VERIFY OK or VERIFY FAILED.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const EVIDENCE = fileURLToPath(new URL("../evidence/", import.meta.url));
const HORIZON_URL = "https://horizon-testnet.stellar.org";
const TESTNET = "Test SDF Network ; September 2015";
const HASH = /^[0-9a-f]{64}$/;
const SUMS = "SHA256SUMS";
const AT_ONCE = 5;

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));

// ---------- 1. The files are unchanged ----------

function filesIn(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(join(dir, e.name), `${prefix}${e.name}/`) : [prefix + e.name]));
}

/** Problems with SHA256SUMS: changed, missing and unlisted files. */
export function checkSums(root) {
  const problems = [];
  const listed = new Map();
  for (const line of readFileSync(join(root, SUMS), "utf8").split(/\r?\n/).filter(Boolean)) {
    const [, sum, name] = /^([0-9a-f]{64}) [ *](.+)$/.exec(line) ?? [];
    if (name) listed.set(name, sum);
    else problems.push(`${SUMS} has a line that is not a checksum`);
  }
  if (!listed.size) problems.push(`${SUMS} lists no files`);
  const present = new Set(filesIn(root).filter((f) => f !== SUMS));
  for (const [name, sum] of listed) {
    if (!present.has(name)) problems.push(`${name} is listed but missing`);
    else if (createHash("sha256").update(readFileSync(join(root, name))).digest("hex") !== sum) problems.push(`${name} has changed since the checksums were written`);
  }
  for (const name of present) if (!listed.has(name)) problems.push(`${name} is not listed (after a new run: npm run evidence:sums)`);
  return { count: listed.size, problems };
}

// ---------- 2. The counts follow from the recorded transactions ----------

/** The finished testnet reports in a folder of evidence/, newest first, and the names of those that did not finish. */
export function finishedReports(root, folder) {
  const dir = join(root, folder);
  const reports = (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => /^chaos-.*\.json$/.test(f) && !f.endsWith(".manifest.json"))
    .map((file) => ({ file: `${folder}/${file}`, data: readJson(join(dir, file)) }))
    .filter((r) => !r.data.dryRun)
    .sort((a, b) => String(b.data.startedAt).localeCompare(String(a.data.startedAt)));
  const done = (r) => Boolean(r.data.finishedAt) && ["PASS", "FAIL"].includes(r.data.result);
  const withManifest = ({ file, data }) => {
    const manifestFile = join(root, file.replace(/\.json$/, ".manifest.json"));
    return { file, data, manifest: existsSync(manifestFile) ? readJson(manifestFile) : null };
  };
  return { finished: reports.filter(done).map(withManifest), unfinished: reports.filter((r) => !done(r)).map((r) => r.file) };
}

const isPaid = (t) => String(t.outcome).startsWith("paid");
const tally = (items) => items.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());

/** Counts one sender's payments from its transactions alone and compares them with what the report says. */
export function recount(run) {
  const problems = [];
  const paid = run.transactions.filter(isPaid);
  const times = tally(paid.map((t) => t.payment));
  const counts = [...times.values()];
  const doubled = counts.filter((n) => n > 1);
  const counted = {
    expected: run.payments,
    paidOnce: counts.filter((n) => n === 1).length,
    paidMoreThanOnce: doubled.length,
    extraPayments: doubled.reduce((n, c) => n + c - 1, 0),
    missing: run.payments - times.size,
    failedTransactions: run.transactions.length - paid.length,
  };
  for (const [name, n] of Object.entries(counted)) {
    if (run.audit?.[name] !== n) problems.push(`${run.group}: ${name} is ${run.audit?.[name]} in the report, but the transactions give ${n}`);
  }
  if (new Set(run.transactions.map((t) => t.hash)).size !== run.transactions.length) problems.push(`${run.group}: a transaction is listed twice`);
  if (run.transactions.some((t) => !HASH.test(t.hash))) problems.push(`${run.group}: a transaction has no valid hash`);
  for (const t of paid) {
    const n = times.get(t.payment);
    if (t.outcome !== (n > 1 ? `paid, 1 of ${n}` : "paid")) problems.push(`${run.group}: ${t.hash} is marked "${t.outcome}", but its payment landed ${n} time(s)`);
  }
  const received = tally(paid.map((t) => t.recipient));
  for (const r of run.recipients) {
    if (r.received !== (received.get(r.recipient) ?? 0)) problems.push(`${run.group}: ${r.recipient} is said to have been paid ${r.received} time(s), but the transactions give ${received.get(r.recipient) ?? 0}`);
    received.delete(r.recipient);
  }
  if (received.size) problems.push(`${run.group}: a recipient with a payment is not in the list of recipients`);
  return { counted, problems };
}

/** PASS may only be written if every protected sender paid everyone exactly once. */
export function checkVerdict(data) {
  if (data.result !== "PASS") return [];
  const runs = data.scenarios.flatMap((s) => s.runs).filter((r) => r.protected);
  if (!runs.length) return ["the report says PASS, but no protected sender was tested"];
  if (runs.some((r) => !(r.payments > 0))) return ["the report says PASS, but a protected sender had no payments to make"];
  return runs.filter((r) => recount(r).counted.paidOnce !== r.payments).map((r) => `the report says PASS, but ${r.group} did not pay everyone exactly once`);
}

/** The manifest names the payers. Without it nobody could tell whether a payment was left out. */
export function checkManifest({ data, manifest }) {
  if (!manifest) return ["its manifest is missing"];
  const problems = [];
  if (manifest.runId !== data.runId) problems.push("its manifest belongs to another run");
  if (manifest.complete !== true) problems.push("its manifest is not complete");
  if (!manifest.payers?.length) problems.push("its manifest names no payers");
  const planned = tally((manifest.expected ?? []).map((e) => e.group));
  for (const run of data.scenarios.flatMap((s) => s.runs)) {
    if (planned.get(run.group) !== run.payments) problems.push(`${run.group}: the manifest plans ${planned.get(run.group) ?? 0} payments, the report counts ${run.payments}`);
    planned.delete(run.group);
  }
  for (const group of planned.keys()) problems.push(`${group} is in the manifest, but not in the report`);
  return problems;
}

const CONSOLE_KILL = "console-kill";
const TOKEN_KILL = "token-kill"; // the same run, paid in a test token
const CONSOLE_TESTNET = "console-testnet"; // our run of npm run console:testnet

/** The console kill report: what it says about each recipient must follow from its transactions, and PASS from that. */
export function checkConsoleKill(data) {
  const rows = data.observations?.["per recipient"] ?? [];
  const before = data.observations?.["Horizon before the restart"];
  const final = data.observations?.["Horizon after paying the same list again"];
  const passed = data.result === "PASS";
  if (!rows.length || !before || !final) return { rows, counted: null, problems: passed ? ["the report says PASS, but its counts are missing"] : [] };

  const problems = [];
  const landed = new Map(data.transactions.filter((t) => t.status === "SUCCESS").map((t) => [t.hash, t.ledger]));
  const hashes = rows.flatMap((r) => r.hashes);
  if (new Set(rows.map((r) => r.recipient)).size !== rows.length) problems.push("a recipient is listed twice");
  if (new Set(hashes).size !== hashes.length) problems.push("a transaction is counted for two payments");
  for (const h of hashes) if (!HASH.test(h) || !landed.has(h)) problems.push(`${h} is counted as a payment, but is not a successful transaction of the report`);
  for (const r of rows) if (r.timesPaid !== r.hashes.length) problems.push(`${r.recipient} is said to have been paid ${r.timesPaid} time(s), but ${r.hashes.length} transaction(s) are listed`);

  const count = (list) => ({ expected: list.length, paidOnce: list.filter((h) => h.length === 1).length, paidMoreThanOnce: list.filter((h) => h.length > 1).length, missing: list.filter((h) => !h.length).length });
  const counted = count(rows.map((r) => r.hashes));
  const early = count(rows.map((r) => r.hashes.filter((h) => landed.get(h) <= before.atLedger)));
  for (const [when, said, found] of [["before the restart", before, early], ["at the end", final, counted]]) {
    for (const [name, n] of Object.entries(found)) if (said[name] !== n) problems.push(`${when}: ${name} is ${said[name]} in the report, but the transactions give ${n}`);
  }
  if (passed) {
    if (counted.paidOnce !== rows.length) problems.push("the report says PASS, but not everyone was paid exactly once");
    if (early.paidOnce < 1 || early.paidOnce >= rows.length || early.paidMoreThanOnce) problems.push("the report says PASS, but the process was not killed in the middle of the list");
    if (rows.some((r) => r.consoleSays?.txHash !== r.hashes[0])) problems.push("the report says PASS, but the console named another transaction than the ledger");
  }
  return { rows, counted: { ...counted, paidBeforeRestart: early.paidOnce }, problems };
}

const sha256 = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const inUnits = (decimal) => BigInt(/^\d+\.\d{7}$/.test(decimal) ? decimal.replace(".", "") : NaN);

/** The token run: the kill's rules, and that every row is in the one token, has its own key, its receipt and its balance. */
export function checkTokenKill(data) {
  const base = checkConsoleKill(data);
  const token = data.observations?.token;
  if (!base.counted) return base;
  const problems = [...base.problems];
  if (!token?.asset || !token.contract || !token.minted || !data.receiptContract) return { ...base, problems: [...problems, "it does not say which token and which receipt contract it used"] };
  if (!/test token/.test(token.label) || !token.asset.startsWith("TUSD:")) problems.push("its token is not labelled as our test token");
  const receipts = new Map((data.observations["receipts in the contract"] ?? []).map((r) => [r.key, r.receipt]));
  const balances = data.observations["TUSD balances on Horizon"];
  const landed = new Map(data.transactions.map((t) => [t.hash, t.ledger]));
  for (const r of base.rows) {
    if (r.asset !== token.asset) problems.push(`${r.recipient} was paid in another asset`);
    if (r.key !== sha256(`${data.network}|payout-console\0${r.id}`)) problems.push(`the key of ${r.recipient} does not follow from its payment ID`);
    if (data.result !== "PASS") continue;
    const receipt = receipts.get(r.key);
    if (!receipt || receipt.token !== token.contract || receipt.to !== r.recipient || receipt.amount !== inUnits(r.amount).toString() || receipt.ledger !== landed.get(r.hashes[0])) problems.push(`the report says PASS, but the receipt of ${r.recipient} does not fit its payment`);
    if (balances?.recipients.find((b) => b.recipient === r.recipient)?.balance !== r.amount) problems.push(`the report says PASS, but ${r.recipient} does not hold exactly its amount`);
  }
  if (new Set(base.rows.map((r) => r.key)).size !== base.rows.length) problems.push("two rows have the same key");
  const paid = base.rows.reduce((sum, r) => sum + inUnits(r.amount) * BigInt(r.hashes.length), 0n);
  if (data.result === "PASS" && inUnits(token.minted) - paid !== inUnits(balances?.payer?.balance ?? "")) problems.push("the report says PASS, but the payer does not hold exactly the rest");
  return { ...base, rows: base.rows.map((r) => ({ ...r, receiptContract: data.receiptContract })), problems };
}

/** The run of npm run console:testnet: the kill's rules, and that every row has its own key in the receipt contract. */
export function checkConsoleTestnet(data) {
  const base = checkConsoleKill(data);
  if (!base.counted) return base;
  const problems = [...base.problems];
  if (!/our own testnet run/.test(data.observations.label)) problems.push("it is not labelled as our own testnet run");
  if (!data.receiptContract) problems.push("it does not say which receipt contract it used");
  for (const r of base.rows) if (r.key !== sha256(`${data.network}|payout-console\0${r.id}`)) problems.push(`the key of ${r.recipient} does not follow from its payment ID`);
  const said = data.observations["what the console said to the repeats"] ?? [];
  if (data.result === "PASS" && !(said.length && said.every((t) => t === `${base.rows.length} already paid. 0 sent. 0 XLM moved.`))) problems.push("the report says PASS, but a repeat did more than nothing");
  return { ...base, rows: base.rows.map((r) => ({ ...r, receiptContract: data.receiptContract })), problems };
}

const MAINNET_SCAN = "mainnet-scan";
const SCAN_RANGE = { firstLedger: 66_233_543, lastLedger: 66_234_262, minPayments: 20, sampleSize: 100, historyHours: 24, maxOperations: 2000, windowMinutes: 10 };

/** The mainnet count publishes totals only. So all that can be checked is that they add up, fit the fixed method and name nobody. */
export function checkMainnetScan(data, text = JSON.stringify(data)) {
  const { totals: t, method } = data.observations ?? {};
  const problems = [];
  if (/[GCMS][A-Z2-7]{55}|[0-9a-f]{64}/i.test(text) || data.transactions?.length) problems.push("it names an account or a transaction; only totals may be published");
  if (!t) return { totals: null, problems: [...problems, ...(data.result === "PASS" ? ["the report says PASS, but its counts are missing"] : [])] };
  for (const [name, value] of Object.entries(SCAN_RANGE)) if (method?.[name] !== value) problems.push(`${name} is ${method?.[name]}, but the pass rules fix ${value}`);
  if (t.withStrong + t.onlyWeak + t.none !== t.scanned) problems.push("its three groups do not add up to the accounts scanned");
  if (t.scanned + t.notRead !== t.sampled || t.sampled !== Math.min(t.candidates, SCAN_RANGE.sampleSize)) problems.push("its sample does not add up");
  if (t.strongOnlyInsideSingleTransactions > t.withStrong) problems.push("more accounts have strong ones inside one transaction than have strong ones");
  if (data.result === "PASS" && !(t.scanned > 0 && t.notRead === 0)) problems.push("the report says PASS, but not every sampled account was read");
  return { totals: t, problems };
}

const LAB = "lab-hosted";
const CHECK_ACCOUNT = "check-account";
const MCP = "mcp-agent";

const landedHashes = (data) => new Set(data.transactions.filter((t) => t.status === "SUCCESS").map((t) => t.hash));
const compareCounts = (name, said, found) => Object.entries(found).filter(([k, n]) => said?.[k] !== n).map(([k, n]) => `${name}: ${k} is ${said?.[k]} in the report, but the transactions give ${n}`);

/** A run of the hosted Lab: both senders are counted again from the transactions. PASS depends on PayOnce alone. */
export function checkLab(data) {
  const { senders, payers, amount } = data.observations ?? {};
  const passed = data.result === "PASS";
  if (!senders?.naive || !senders.payonce || !payers) return { rows: [], counted: null, problems: passed ? ["the report says PASS, but its counts are missing"] : [] };
  const problems = [];
  const good = data.transactions.filter((t) => t.status === "SUCCESS");
  if (new Set(data.transactions.map((t) => t.hash)).size !== data.transactions.length) problems.push("a transaction is listed twice");
  if (good.some((t) => !["naive", "payonce"].includes(t.sender) || !HASH.test(t.hash))) problems.push("a payment has no known sender or no valid hash");
  const counted = {};
  for (const sender of ["naive", "payonce"]) {
    const times = [...tally(good.filter((t) => t.sender === sender).map((t) => t.recipient)).values()];
    const { expected } = senders[sender];
    counted[sender] = {
      expected, paidOnce: times.filter((n) => n === 1).length, paidMoreThanOnce: times.filter((n) => n > 1).length,
      extraPayments: times.reduce((sum, n) => sum + n - 1, 0), missing: expected - times.length,
    };
    problems.push(...compareCounts(sender, senders[sender], counted[sender]));
  }
  if (passed && !(counted.payonce.expected > 0 && counted.payonce.paidOnce === counted.payonce.expected && !counted.payonce.paidMoreThanOnce)) problems.push("the report says PASS, but PayOnce did not pay everyone exactly once");
  // The Lab pays the same accounts in every run, so Horizon must be asked about this run's time only.
  const during = { from: data.observations.startedAt, to: data.finishedAt, firstLedger: Math.min(...good.map((t) => t.ledger)) };
  const recipients = [...new Set(good.map((t) => t.recipient))];
  const rows = recipients.flatMap((recipient) => ["naive", "payonce"].map((sender) => (
    { recipient, payer: payers[sender], amount, during, hashes: good.filter((t) => t.sender === sender && t.recipient === recipient).map((t) => t.hash) })));
  return { rows, counted, problems };
}

/** The account check: the repeats it lists must be the repeats of the naive sender in the chaos report it was compared with. */
export function checkAccountRun(data, root) {
  const said = data.observations?.totals;
  const accounts = data.observations?.["possible duplicates per account"];
  if (!said || !accounts) return { counted: null, problems: data.result === "PASS" ? ["the report says PASS, but its counts are missing"] : [] };
  const file = String(data.comparedWith);
  if (!/^(evidence\/)?reports\/chaos-[\w-]+\.json$/.test(file)) return { counted: null, problems: ["it names no chaos report"] };
  const naive = readJson(join(root, file.replace(/^evidence\//, ""))).scenarios.flatMap((s) => s.runs).filter((r) => r.sender === "naive");
  const repeats = naive.map((run) => {
    const paid = run.transactions.filter(isPaid);
    const times = tally(paid.map((t) => t.payment));
    return { payments: [...times.values()].filter((n) => n > 1), hashes: paid.filter((t) => times.get(t.payment) > 1).map((t) => t.hash) };
  });
  const payments = repeats.flatMap((r) => r.payments);
  const counted = { moreThanOnce: payments.length, extraPayments: payments.reduce((sum, n) => sum + n - 1, 0) };
  const problems = compareCounts("totals", said, counted);
  const sum = (pick) => accounts.reduce((n, a) => n + pick(a), 0);
  problems.push(...compareCounts("the accounts together", { moreThanOnce: sum((a) => a.strong + a.weak), extraPayments: sum((a) => a.extraPayments) }, counted));
  const expected = new Set(repeats.flatMap((r) => r.hashes));
  const listed = landedHashes(data);
  const odd = [...expected].filter((h) => !listed.has(h)).length + [...listed].filter((h) => !expected.has(h)).length;
  if (odd) problems.push(`${odd} transaction(s) are in only one of the two reports`);
  return { counted: { ...counted, transactions: listed.size }, problems };
}

/** The MCP run: the same tool call was answered three times, always with the one transaction that paid. */
export function checkMcp(data) {
  const payments = data.observations?.["payments counted on Horizon"];
  const answers = data.observations?.["answers of the server"];
  const passed = data.result === "PASS";
  if (!payments || !answers) return { payment: null, calls: 0, problems: passed ? ["the report says PASS, but its counts are missing"] : [] };
  const problems = [];
  const [payment] = payments;
  const landed = landedHashes(data);
  for (const p of payments) {
    if (p.timesPaid !== p.hashes.length) problems.push(`a payment is said to have landed ${p.timesPaid} time(s), but ${p.hashes.length} transaction(s) are listed`);
    for (const h of p.hashes) if (!landed.has(h)) problems.push(`${h} is counted as a payment, but is not a successful transaction of the report`);
  }
  const paid = answers.filter((a) => a.tool === "payonce_pay" && !a.isError);
  if (passed) {
    if (payments.length !== 1 || payment.hashes.length !== 1 || landed.size !== 1) problems.push("the report says PASS, but there was not exactly one payment");
    if (paid.length < 3 || new Set(paid.map((a) => a.toolCallId)).size !== 1) problems.push("the report says PASS, but the same call was not made three times");
    if (paid.some((a) => a.answer?.state !== "CONFIRMED" || a.answer.transaction !== payment?.hashes[0])) problems.push("the report says PASS, but an answer named another transaction than the ledger");
  }
  return { payment: payment ?? null, calls: paid.length, problems };
}

// ---------- 3. The public ledger agrees ----------

/** GET with patience: Horizon limits requests, and a failed read says nothing about a payment. 404 gives null. */
export async function getJson(url, { tries = 6, pauseMs = 1500 } = {}) {
  for (let attempt = 1; ; attempt++) {
    let why;
    let wait = pauseMs * attempt;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
      why = `status ${res.status}`;
      wait = Math.max(wait, Math.min(60, Number(res.headers.get("retry-after")) || 0) * 1000);
    } catch (e) {
      why = e.message;
    }
    if (attempt >= tries) throw new Error(`Horizon did not answer (${why}); this says nothing about the evidence, try again later`);
    await new Promise((r) => setTimeout(r, wait));
  }
}

async function inParallel(items, work) {
  const queue = [...items];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (queue.length) await work(queue.shift());
  }));
}

/** Every transaction of an account, 200 at a time: far fewer requests than one for each hash. */
async function readAccount(get, account, into) {
  for (let cursor = ""; ; ) {
    const page = await get(`${HORIZON_URL}/accounts/${account}/transactions?order=asc&limit=200&include_failed=true${cursor && `&cursor=${cursor}`}`);
    const records = page?._embedded?.records;
    if (!records) throw new Error(`payer ${account} is not on Horizon`);
    for (const r of records) into.set(r.hash, r);
    const next = records.at(-1)?.paging_token;
    if (records.length < 200 || next === cursor) return;
    cursor = next;
  }
}

/** Every attempt in a live report that PayOnce declared expired. None of them may ever be on the ledger. */
function expiredHashes(value) {
  if (Array.isArray(value)) return value.flatMap(expiredHashes);
  if (!value || typeof value !== "object") return [];
  const own = value.result?.code === "expired" && HASH.test(value.txHash) ? [value.txHash] : [];
  return [...own, ...Object.values(value).flatMap(expiredHashes)];
}

/** A failed run that lists no transaction: it must not have sent one, by its own record of calls and by the payer's history. */
async function sentNothing(get, data) {
  const [from, to] = [data.startedAt, data.finishedAt].map((t) => Date.parse(t));
  if (!data.payer || !(from <= to) || !Array.isArray(data.rpcCalls)) return ["it records no transaction, and not who ran it, when, and with which calls"];
  const problems = data.rpcCalls.filter((c) => c.method === "sendTransaction").map(() => "it called sendTransaction, but records no transaction");
  const history = new Map();
  await readAccount(get, data.payer, history);
  if (data.setup && !history.get(data.setup)?.successful) problems.push(`${data.setup} should have created its accounts, but Horizon does not show it`);
  for (const t of history.values()) {
    const at = Date.parse(t.created_at);
    if (t.hash !== data.setup && t.source_account === data.payer && !(at < from || at > to)) problems.push(`${t.hash} was sent by the payer during the run, but is not in the report`);
  }
  return problems;
}

const FRIENDBOT_REFUSED = /^FriendbotError: Friendbot did not fund an account/m;
const printedBy = (data) => (data.observations?.["what the command printed"] ?? []).join("\n");
/** A run of console:testnet that ended before it noted its payer: the command's own lines name the transaction that made the accounts, and the payer sent that. */
async function fromPrinted(get, data) {
  if (data.script !== CONSOLE_TESTNET || data.payer) return data;
  const printed = data.observations?.["what the command printed"] ?? [];
  const said = (pattern) => printed.map((l) => pattern.exec(l)?.[1]).find(Boolean);
  const setup = said(/^accounts of \d+ people created: ([0-9a-f]{64})$/);
  return { ...data, setup, payer: said(/^payer(?: made)?: (G[A-Z2-7]{55})$/) ?? (setup && (await get(`${HORIZON_URL}/transactions/${setup}`))?.source_account) };
}

/** Compares claims with Horizon. A claim is { hash, successful, ledger, payers }; ledger null means "not recorded", and payers, if given, holds the accounts that may have sent it. */
function compare(claims, onLedger) {
  const problems = [];
  for (const { hash, successful, ledger, payers } of claims) {
    const found = onLedger.get(hash);
    if (!found) problems.push(`${hash} is not on Horizon`);
    else if (found.successful !== successful) problems.push(`${hash} is recorded as ${successful ? "successful" : "failed"}, but Horizon says ${found.successful ? "successful" : "failed"}`);
    else if (ledger !== null && found.ledger !== ledger) problems.push(`${hash} is recorded in ledger ${ledger}, but Horizon says ${found.ledger}`);
    else if (payers && !payers.has(found.source_account)) problems.push(`${hash} was not sent by a payer of this run`);
  }
  return problems;
}

/** The transfers in a list of Horizon payment operations: classic payments and those made by a contract. */
const transfersIn = (records) => records
  .filter((o) => o.transaction_successful)
  .flatMap((o) => (o.type === "payment" ? [o] : (o.asset_balance_changes ?? []).filter((c) => c.type === "transfer")).map((p) => ({ ...p, hash: o.transaction_hash, call: o.parameters ?? [] })));

/** The asset of a Horizon payment as in the reports. */
const assetOf = (p) => (p.asset_type === "native" ? "native" : `${p.asset_code}:${p.asset_issuer}`);

/** The 32 bytes of a contract address (C...): base32 of a version byte, the bytes and a checksum. */
function contractBytes(address) {
  const bits = [...address].map((c) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from(bits.match(/.{8}/g).slice(1, 33).map((b) => parseInt(b, 2)));
}

/** True if the call's arguments, as Horizon lists them, are pay() of this contract with this key: XDR values of type address, symbol and bytes. */
function calledWith({ call }, contract, key) {
  const [to, name, last] = [call[0], call[1], call.at(-1)].map((p) => Buffer.from(p?.value ?? "", "base64").toString("hex"));
  return to === `0000001200000001${contractBytes(contract).toString("hex")}` && name === "0000000f0000000370617900" && last === `0000000d00000020${key}`;
}

/** Counts payments again from what Horizon lists for each recipient. A row is { recipient, payer, amount, hashes }, asset if it is not XLM, key and receiptContract in receipt mode, and during, if the accounts are used by other runs too. */
async function recountRecipients(get, rows) {
  const problems = [];
  await inParallel(rows, async (row) => {
    // A Horizon cursor is a ledger number and 32 more bits. 60 ledgers are about five minutes: enough to see a payment that came before the first one listed.
    const cursor = row.during ? `&cursor=${BigInt(row.during.firstLedger - 60) << 32n}` : "";
    const page = await get(`${HORIZON_URL}/accounts/${row.recipient}/payments?order=asc&limit=200${cursor}`);
    if (!page?._embedded?.records) throw new Error(`recipient ${row.recipient} is not on Horizon`);
    const inTime = (o) => !row.during || (Date.parse(o.created_at) >= Date.parse(row.during.from) && Date.parse(o.created_at) <= Date.parse(row.during.to));
    const received = transfersIn(page._embedded.records.filter(inTime)).filter((p) => p.from === row.payer && p.to === row.recipient);
    if (received.map((p) => p.hash).sort().join() !== [...row.hashes].sort().join()) problems.push(`${row.recipient}: Horizon shows ${received.length} payment(s) from the payer, the report lists ${row.hashes.length}, or other ones`);
    else if (received.some((p) => assetOf(p) !== (row.asset ?? "native") || p.amount !== row.amount)) problems.push(`${row.recipient}: Horizon shows another amount or asset than the report`);
    else if (row.key && received.some((p) => !calledWith(p, row.receiptContract, row.key))) problems.push(`${row.recipient}: Horizon does not show a call of the receipt contract with the key of this payment`);
  });
  return problems;
}

/** The one payment of the MCP run: its amount and recipient, and that the payer sent nothing else while the script ran. */
async function recountMcp(get, data, { hashes: [hash], stroops }) {
  const problems = [];
  const page = await get(`${HORIZON_URL}/transactions/${hash}/payments?limit=200`);
  const transfers = transfersIn(page?._embedded?.records ?? []);
  const amount = `${BigInt(stroops) / 10_000_000n}.${String(BigInt(stroops) % 10_000_000n).padStart(7, "0")}`;
  const [t] = transfers;
  if (transfers.length !== 1 || t.from !== data.payer || t.to !== data.payee || t.asset_type !== "native" || t.amount !== amount) problems.push(`${hash} is not one payment of ${amount} XLM from the payer to the payee`);
  const sent = new Map();
  await readAccount(get, data.payer, sent);
  for (const s of sent.values()) {
    const at = Date.parse(s.created_at);
    if (s.source_account === data.payer && s.hash !== hash && at >= Date.parse(data.startedAt) && at <= Date.parse(data.finishedAt)) problems.push(`${s.hash} was sent by the payer during the run, but is not in the report`);
  }
  return problems;
}

/** Counts the payments of a console kill run again, from what Horizon lists for each recipient and for the payer. */
async function recountConsoleKill(get, data, rows) {
  const problems = await recountRecipients(get, rows.map((r) => ({ ...r, payer: data.payer })));
  // The payer has a history. Only what it did between the first transaction and the last count belongs to this run.
  const sent = new Map();
  await readAccount(get, data.payer, sent);
  const known = new Set(data.transactions.map((t) => t.hash));
  const first = Math.min(...data.transactions.map((t) => t.ledger));
  const last = data.observations["Horizon after paying the same list again"].atLedger;
  for (const t of sent.values()) {
    if (t.source_account === data.payer && t.ledger >= first && t.ledger <= last && !known.has(t.hash)) problems.push(`${t.hash} was sent by the payer during the run, but is not in the report`);
  }
  return problems;
}

// ---------- All of it ----------

/**
 * Runs every check, prints one line for each, and returns true if all passed.
 * @param {{ evidenceRoot?: string, offline?: boolean, get?: (url: string) => Promise<any>, say?: (line: string) => void }} [o]
 */
export async function verify({ evidenceRoot = EVIDENCE, offline = false, get = getJson, say = console.log } = {}) {
  let failed = false;
  // Names and hashes come from files and from a server. None of them may start a new line or move the cursor.
  // eslint-disable-next-line no-control-regex -- they are what this removes
  const print = (line) => say(line.replace(/[\u0000-\u001f\u007f-\u009f]/g, "?"));
  const result = (label, problems) => {
    print(`${problems.length ? "FAIL" : "ok  "}  ${label}`);
    for (const p of problems.slice(0, 10)) print(`        ${p}`);
    if (problems.length > 10) print(`        and ${problems.length - 10} more`);
    failed ||= problems.length > 0;
  };
  /** A check that cannot even be made has failed. */
  const attempt = async (label, check) => {
    try {
      await check();
    } catch (e) {
      result(label, [e.message]);
    }
  };

  await attempt("checksums", () => {
    const { count, problems } = checkSums(evidenceRoot);
    result(`checksums: ${count} files in evidence/${SUMS}`, problems);
  });

  // The demo has a folder of its own, so that it never stands in for the chaos report.
  const reports = [];
  const toCheck = [];
  for (const [folder, kind] of [["reports", "chaos"], ["demo", "demo"]]) {
    await attempt(`${kind} report`, () => {
      const { finished, unfinished } = finishedReports(evidenceRoot, folder);
      for (const f of unfinished) print(`note  ${f} did not finish and is not checked`);
      if (!finished.length) throw new Error(`evidence/${folder}/ has no finished ${kind} report`);
      // The newest full run, and every demo run.
      toCheck.push(...(kind === "demo" ? finished : finished.slice(0, 1)).map((report) => ({ kind, report })));
    });
  }
  for (const { kind, report } of toCheck) {
    await attempt(`${kind} report`, () => {
      reports.push(report);
      print(`      ${report.file}, result ${report.data.result}`);
      for (const run of report.data.scenarios.flatMap((s) => s.runs)) {
        const { counted: c, problems } = recount(run);
        result(`counts ${kind} ${run.group}: ${c.expected} payments, ${c.paidOnce} once, ${c.paidMoreThanOnce} more than once, ${c.missing} missing`, problems);
      }
      result(`the ${kind} report's manifest is complete and fits it`, checkManifest(report));
      result(`the ${kind} report's verdict fits its counts`, checkVerdict(report.data));
    });
  }

  const dir = join(evidenceRoot, "live");
  const live = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : [];
  const recounts = []; // what to count again from Horizon: { file, says, ask }
  for (const file of live) {
    await attempt(`counts live/${file}`, () => {
      const data = readJson(join(dir, file));
      const ended = "the run ended before its counts";
      if (data.script === LAB) {
        const { rows, counted: c, problems } = checkLab(data);
        if (c) recounts.push({ file, says: `Horizon lists the same payments of both senders for each of the ${rows.length / 2} recipients`, ask: () => recountRecipients(get, rows) });
        const words = (n) => `${n.expected} payments, ${n.paidOnce} once, ${n.paidMoreThanOnce} more than once, ${n.missing} missing`;
        return result(`counts live/${file}: ${c ? `naive ${words(c.naive)}; PayOnce ${words(c.payonce)}` : ended}`, problems);
      }
      if (data.script === CHECK_ACCOUNT) {
        const { counted: c, problems } = checkAccountRun(data, evidenceRoot);
        return result(`counts live/${file}: ${c ? `${c.moreThanOnce} possible duplicates, ${c.extraPayments} extra payments, the same ${c.transactions} transactions as in the chaos report` : ended}`, problems);
      }
      if (data.script === MCP) {
        const { payment, calls, problems } = checkMcp(data);
        if (payment?.hashes.length === 1) recounts.push({ file, says: "Horizon shows that one payment, and nothing else by the payer during the run", ask: () => recountMcp(get, data, payment) });
        return result(`counts live/${file}: ${payment ? `the same call answered ${calls} times, ${payment.hashes.length} payment` : ended}`, problems);
      }
      if (data.script === MAINNET_SCAN) {
        const { totals: t, problems } = checkMainnetScan(data);
        return result(`counts live/${file}: ${t ? `mainnet, ${t.scanned} accounts scanned: ${t.withStrong} with a strong possible duplicate, ${t.onlyWeak} with only weak ones, ${t.none} with none` : ended}`, problems);
      }
      if (![CONSOLE_KILL, TOKEN_KILL, CONSOLE_TESTNET].includes(data.script)) return;
      const { rows, counted: c, problems } = ({ [TOKEN_KILL]: checkTokenKill, [CONSOLE_TESTNET]: checkConsoleTestnet }[data.script] ?? checkConsoleKill)(data);
      if (c) recounts.push({ file, says: `Horizon lists the same payments for each of the ${rows.length} recipients, and no other transaction by the payer`, ask: () => recountConsoleKill(get, data, rows) });
      result(`counts live/${file}: ${c ? `${c.expected} payments, ${c.paidOnce} once, ${c.paidMoreThanOnce} more than once, ${c.missing} missing; ${c.paidBeforeRestart} landed before the restart${data.script === TOKEN_KILL ? "; all in TUSD, our test token" : data.script === CONSOLE_TESTNET ? "; our own run of console:testnet" : ""}` : "the run ended before its counts"}`, problems);
    });
  }

  if (offline) {
    say("skip  ledger checks (--offline)");
  } else {
    await attempt("Horizon", async () => {
      if ((await get(`${HORIZON_URL}/`))?.network_passphrase !== TESTNET) throw new Error("Horizon is not on testnet");
      await checkLedger();
    });
  }

  say(failed ? "VERIFY FAILED" : "VERIFY OK");
  return !failed;

  async function checkLedger() {
    const onLedger = new Map();
    /** Makes sure Horizon was asked about each of these hashes. */
    const readAll = (hashes) => inParallel(new Set(hashes.filter((h) => HASH.test(h) && !onLedger.has(h))), async (hash) => {
      const found = await get(`${HORIZON_URL}/transactions/${hash}`);
      if (found) onLedger.set(hash, found);
    });

    for (const report of reports) {
      await attempt(`ledger, ${report.file}`, async () => {
        const { data, manifest } = report;
        const recorded = data.scenarios.flatMap((s) => s.runs).flatMap((r) => r.transactions);
        const payers = new Set(manifest?.payers ?? []);
        const claims = [
          ...data.setup.map((hash) => ({ hash, successful: true, ledger: null })),
          ...recorded.map((t) => ({ hash: t.hash, successful: isPaid(t), ledger: t.ledger, payers })),
        ];
        await inParallel(payers, (account) => readAccount(get, account, onLedger));
        const byPayers = [...onLedger.values()];
        await readAll(claims.map((c) => c.hash));
        result(`ledger, ${report.file}: ${claims.length} transactions, same result and ledger on Horizon`, compare(claims, onLedger));
        const known = new Set([...claims.map((c) => c.hash), ...data.unexpected.map((u) => u.hash)]);
        const left = byPayers.filter((t) => t.successful && payers.has(t.source_account) && !known.has(t.hash));
        result(`ledger, ${report.file}: no payment by its ${payers.size} payers was left out`, left.map((t) => `${t.hash} is on Horizon but not in the report`));
      });
    }

    if (!live.length) result("live reports", ["evidence/live/ has no reports"]);
    for (const file of live) {
      await attempt(`ledger, live/${file}`, async () => {
        const data = readJson(join(dir, file));
        if (data.script === MAINNET_SCAN) return print(`note  live/${file} publishes totals without accounts, so there is nothing to look up here; node scripts/live/mainnet-scan.mjs counts again`);
        if (data.result === "FAIL" && !data.transactions.length) {
          const early = await fromPrinted(get, data);
          if (data.script === CONSOLE_TESTNET && !early.payer && FRIENDBOT_REFUSED.test(printedBy(data))) return print(`note  live/${file} ended before Friendbot made its payer, so there is no account to look up here`);
          const says = early.setup ? "the run failed before its first payment, and Horizon shows only the transaction that made its accounts" : "the run failed before it sent anything, and Horizon shows no transaction by the payer during it";
          return result(`ledger, live/${file}: ${says}`, await sentNothing(get, early));
        }
        const claims = data.transactions.map((t) => ({ hash: t.hash, successful: t.status === "SUCCESS", ledger: t.ledger }));
        const expired = [...new Set(expiredHashes(data.observations))];
        await readAll([...claims.map((c) => c.hash), ...expired]);
        const landed = expired.filter((h) => onLedger.has(h)).map((h) => `${h} was declared expired, but it is on Horizon`);
        result(`ledger, live/${file}: ${claims.length} transactions${expired.length ? `, and ${expired.length} expired ones that never landed` : ""}`, [...(claims.length ? [] : ["it records no transaction"]), ...compare(claims, onLedger), ...landed]);
      });
    }
    for (const { file, says, ask } of recounts) await attempt(`recount, live/${file}`, async () => result(`recount, live/${file}: ${says}`, await ask()));
  }
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({ options: { offline: { type: "boolean" } } });
    process.exitCode = (await verify(values)) ? 0 : 1;
  } catch (e) {
    console.error(`verify: ${e.message}`);
    console.log("VERIFY FAILED");
    process.exitCode = 2;
  }
}

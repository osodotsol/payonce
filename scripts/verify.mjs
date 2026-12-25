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

/** The newest finished testnet report in a folder of evidence/, and the names of newer ones that did not finish. */
export function latestChaosReport(root, folder = "reports") {
  const dir = join(root, folder);
  const reports = (existsSync(dir) ? readdirSync(dir) : [])
    .filter((f) => /^chaos-.*\.json$/.test(f) && !f.endsWith(".manifest.json"))
    .map((file) => ({ file: `${folder}/${file}`, data: readJson(join(dir, file)) }))
    .filter((r) => !r.data.dryRun)
    .sort((a, b) => String(b.data.startedAt).localeCompare(String(a.data.startedAt)));
  const at = reports.findIndex((r) => r.data.finishedAt && ["PASS", "FAIL"].includes(r.data.result));
  if (at < 0) return { report: null, unfinished: reports.map((r) => r.file) };
  const { file, data } = reports[at];
  const manifestFile = join(root, file.replace(/\.json$/, ".manifest.json"));
  return { report: { file, data, manifest: existsSync(manifestFile) ? readJson(manifestFile) : null }, unfinished: reports.slice(0, at).map((r) => r.file) };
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

/** Counts the payments of a console kill run again, from what Horizon lists for each recipient and for the payer. */
async function recountConsoleKill(get, data, rows) {
  const problems = [];
  await inParallel(rows, async (row) => {
    const page = await get(`${HORIZON_URL}/accounts/${row.recipient}/payments?order=asc&limit=200`);
    if (!page?._embedded?.records) throw new Error(`recipient ${row.recipient} is not on Horizon`);
    const received = page._embedded.records
      .filter((o) => o.transaction_successful)
      .flatMap((o) => (o.type === "payment" ? [o] : (o.asset_balance_changes ?? []).filter((c) => c.type === "transfer")).map((p) => ({ ...p, hash: o.transaction_hash })))
      .filter((p) => p.from === data.payer && p.to === row.recipient);
    if (received.map((p) => p.hash).sort().join() !== [...row.hashes].sort().join()) problems.push(`${row.recipient}: Horizon shows ${received.length} payment(s) from the payer, the report lists ${row.hashes.length}, or other ones`);
    else if (received.some((p) => p.asset_type !== "native" || p.amount !== row.amount)) problems.push(`${row.recipient}: Horizon shows another amount or asset than the report`);
  });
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
  for (const [folder, kind] of [["reports", "chaos"], ["demo", "demo"]]) {
    await attempt(`${kind} report`, () => {
      const { report, unfinished } = latestChaosReport(evidenceRoot, folder);
      for (const f of unfinished) print(`note  ${f} did not finish and is not checked`);
      if (!report) throw new Error(`evidence/${folder}/ has no finished ${kind} report`);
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
  const kills = [];
  for (const file of live) {
    await attempt(`counts live/${file}`, () => {
      const data = readJson(join(dir, file));
      if (data.script !== CONSOLE_KILL) return;
      const { rows, counted: c, problems } = checkConsoleKill(data);
      if (c) kills.push({ file, data, rows });
      result(`counts live/${file}: ${c ? `${c.expected} payments, ${c.paidOnce} once, ${c.paidMoreThanOnce} more than once, ${c.missing} missing; ${c.paidBeforeRestart} landed before the restart` : "the run ended before its counts"}`, problems);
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
        const claims = data.transactions.map((t) => ({ hash: t.hash, successful: t.status === "SUCCESS", ledger: t.ledger }));
        const expired = [...new Set(expiredHashes(data.observations))];
        await readAll([...claims.map((c) => c.hash), ...expired]);
        const landed = expired.filter((h) => onLedger.has(h)).map((h) => `${h} was declared expired, but it is on Horizon`);
        result(`ledger, live/${file}: ${claims.length} transactions${expired.length ? `, and ${expired.length} expired ones that never landed` : ""}`, [...(claims.length ? [] : ["it records no transaction"]), ...compare(claims, onLedger), ...landed]);
      });
    }
    for (const { file, data, rows } of kills) {
      await attempt(`recount, live/${file}`, async () => {
        result(`recount, live/${file}: Horizon lists the same payments for each of the ${rows.length} recipients, and no other transaction by the payer`, await recountConsoleKill(get, data, rows));
      });
    }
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

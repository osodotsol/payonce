// Live check of "payonce check-account": the naive sender's ten accounts from the full chaos run of 24 Dec.
// Command: node scripts/live/check-account.mjs
// Proves: Checking an account finds, from Horizon alone, exactly the repeated payments of the naive sender that the full chaos report lists; pass rules in evidence/PROTOCOL-audit-account.txt.
//
// Reads only. It needs no key and sends nothing.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { headerLines, makeHeader, scriptHeader } from "../../chaos/header.mjs";
import { assertNoSecret, plain } from "../../chaos/secrets.mjs";

const ROOT = new URL("../../", import.meta.url);
const LIBRARY = new URL("packages/payonce/dist/check-account.js", ROOT);
export const SOURCE = "evidence/reports/chaos-2026-12-24T15-57-28-877Z";
const NAME = "check-account";

/** What the report says about each account of the naive sender: Map of account to its repeated payments. */
export function expectedFrom(report, manifest) {
  const payerOf = new Map(manifest.expected.filter((e) => e.mode === "naive").map((e) => [e.businessKey, e.payer]));
  const accounts = new Map([...new Set(payerOf.values())].map((account) => [account, { moreThanOnce: 0, extraPayments: 0, hashes: [] }]));
  const totals = { moreThanOnce: 0, extraPayments: 0 };
  for (const run of report.scenarios.flatMap((s) => s.runs).filter((r) => r.sender === "naive")) {
    totals.moreThanOnce += run.audit.paidMoreThanOnce;
    totals.extraPayments += run.audit.extraPayments;
    const paid = new Map();
    for (const t of run.transactions.filter((t) => t.outcome.startsWith("paid"))) paid.set(t.payment, [...(paid.get(t.payment) ?? []), t.hash]);
    for (const [payment, hashes] of paid) {
      if (hashes.length < 2) continue;
      const account = accounts.get(payerOf.get(payment));
      account.moreThanOnce++;
      account.extraPayments += hashes.length - 1;
      account.hashes.push(...hashes);
    }
  }
  return { accounts, totals };
}

const same = (a, b) => [...a].sort().join() === [...b].sort().join();

/** Runs the checks of the protocol. `check` is the library's function, with the address as its only argument. */
export async function scenario({ report, manifest, check, say = () => {} }) {
  const { accounts, totals } = expectedFrom(report, manifest);
  const data = { checks: [], observations: {}, transactions: [] };
  const verdict = (label, ok, detail) => {
    data.checks.push({ label, ok: Boolean(ok), ...(!ok && { detail }) });
    say(`  ${ok ? "ok  " : "FAIL"} ${label}`);
  };
  const found = { moreThanOnce: 0, extraPayments: 0, strong: 0, operations: 0 };
  const rows = [];
  for (const [account, expected] of accounts) {
    const r = await check(account);
    const hashes = r.possibleDuplicates.flatMap((d) => d.payments.map((p) => p.hash));
    const { strong, weak, extraPayments } = r.summary;
    found.moreThanOnce += strong + weak;
    found.extraPayments += extraPayments;
    found.strong += strong;
    found.operations += r.operationsRead;
    rows.push({ account, operationsRead: r.operationsRead, payments: r.payments, strong, weak, extraPayments, inReport: { moreThanOnce: expected.moreThanOnce, extraPayments: expected.extraPayments } });
    for (const d of r.possibleDuplicates) for (const p of d.payments) data.transactions.push({ hash: p.hash, ledger: p.ledger, status: "SUCCESS", link: p.link });
    verdict(`R1 ${account}: read to the end`, r.complete && r.network === "testnet", { complete: r.complete });
    verdict(`R2 ${account}: ${strong + weak} possible duplicates, ${extraPayments} extra payments`, strong + weak === expected.moreThanOnce && extraPayments === expected.extraPayments, rows.at(-1));
    verdict(`R3 ${account}: the same ${expected.hashes.length} transactions as in the report`, same(hashes, expected.hashes), {
      notInReport: hashes.filter((h) => !expected.hashes.includes(h)), notFound: expected.hashes.filter((h) => !hashes.includes(h)),
    });
    verdict(`R4 ${account}: all strong`, weak === 0, { weak });
  }
  verdict("R1 the naive sender had ten accounts, and all were checked", rows.length === 10, { accounts: rows.length });
  verdict(`R5 in total ${found.moreThanOnce} possible duplicates and ${found.extraPayments} extra payments, as in the report`, found.moreThanOnce === totals.moreThanOnce && found.extraPayments === totals.extraPayments, { found, totals });
  data.observations = { "possible duplicates per account": rows, totals: found, "totals in the report": totals };
  return data;
}

async function main() {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log("check-account: checks the ten accounts of the naive sender from the full chaos run.\nNeeds no key and sends nothing. Run from the repo root, after npm run build:  node scripts/live/check-account.mjs\nWrites evidence/live/check-account-<timestamp>.json and ends with PASS or FAIL.");
    return;
  }
  if (!existsSync(LIBRARY)) {
    console.error(`${NAME}: the library is not built: run npm run build first`);
    process.exitCode = 2;
    return;
  }
  const say = (line) => {
    assertNoSecret(line);
    console.log(plain(line));
  };
  const startedAt = new Date().toISOString();
  const header = makeHeader({ date: startedAt, ...scriptHeader(fileURLToPath(import.meta.url)) });
  headerLines(header).forEach(say);
  const read = (suffix) => JSON.parse(readFileSync(new URL(`${SOURCE}${suffix}`, ROOT), "utf8"));
  let data = { checks: [], observations: {}, transactions: [] };
  let error = null;
  try {
    const { checkAccount } = await import(LIBRARY.href);
    data = await scenario({ report: read(".json"), manifest: read(".manifest.json"), check: (account) => checkAccount(account), say });
  } catch (e) {
    error = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    say(`  error: ${error}`);
  }
  const passed = !error && data.checks.length > 0 && data.checks.every((c) => c.ok);
  const result = passed ? "PASS" : "FAIL";
  const text = `${JSON.stringify({ header, script: NAME, result, comparedWith: `${SOURCE}.json`, ...data, error, network: "Test SDF Network ; September 2015", startedAt, finishedAt: new Date().toISOString() }, null, 2)}\n`;
  assertNoSecret(text);
  const dir = new URL("evidence/live/", ROOT);
  mkdirSync(dir, { recursive: true });
  const file = new URL(`${NAME}-${startedAt.replace(/[:.]/g, "-")}.json`, dir);
  writeFileSync(file, text, { flag: "wx" });
  say(`  report: ${fileURLToPath(file)}`);
  say(`${result} ${NAME}`);
  process.exitCode = passed ? 0 : 1;
}

if (import.meta.main) await main();

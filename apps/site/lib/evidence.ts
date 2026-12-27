// From the files in evidence/ to the tables on the site. Runs at build time only. No figure on the site is
// typed: each one is read or counted here. A file that is missing or changed stops the build.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fits, landed, tally } from "./counts";

export type Sender = "naive" | "classic" | "receipt";
export const SENDER_NAMES: Record<Sender, string> = { naive: "Naive sender", classic: "PayOnce, classic mode", receipt: "PayOnce, receipt mode" };

export interface Transaction { outcome: string; payment: string | null; recipient: string | null; ledger: number; hash: string; feeCharged: string | null }
export interface Run {
  group: string; sender: Sender; protected: boolean; payments: number; seconds: number; crashes: number;
  audit: { expected: number; paidOnce: number; paidMoreThanOnce: number; extraPayments: number; missing: number; failedTransactions: number };
  recipients: { recipient: string; received: number }[];
  transactions: Transaction[];
}
export interface Scenario { id: string; title: string; runs: Run[] }
export interface ReportData {
  runId: string; result: string; error: string | null; dryRun?: unknown; network: string; receiptContract: string;
  header: { date: string; command: string; proves: string };
  startedAt: string; finishedAt: string | null; options: { seed: string }; amount: string; scenarios: Scenario[];
}
export interface Report { id: string; kind: "chaos" | "demo"; folder: string; data: ReportData; files: string[] }

/** The checksum list: every evidence file and its SHA-256. */
export function listedFiles(root: string): Map<string, string> {
  const file = join(root, "SHA256SUMS");
  if (!existsSync(file)) throw new Error("evidence/SHA256SUMS is missing");
  return new Map(readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean).map((line) => [line.slice(66), line.slice(0, 64)]));
}

/** One evidence file, exactly as it was recorded. */
export function readEvidence(root: string, name: string): Buffer {
  const sum = listedFiles(root).get(name);
  if (!sum) throw new Error(`evidence/${name} is not in SHA256SUMS`);
  const file = join(root, name);
  if (!existsSync(file)) throw new Error(`evidence/${name} is missing`);
  const bytes = readFileSync(file);
  if (createHash("sha256").update(bytes).digest("hex") !== sum) throw new Error(`evidence/${name} has changed since its checksum was written`);
  return bytes;
}
const readJson = (root: string, name: string) => JSON.parse(readEvidence(root, name).toString("utf8"));

/** Every finished testnet report: the chaos runs, newest first, then the demo runs. */
export function loadReports(root: string): Report[] {
  const names = [...listedFiles(root).keys()];
  const load = (folder: string, kind: Report["kind"]) => {
    const reports = names
      .filter((n) => n.startsWith(`${folder}/chaos-`) && n.endsWith(".json") && !n.endsWith(".manifest.json"))
      .map((n): Report => {
        const base = n.slice(0, -".json".length);
        const files = names.filter((f) => f.startsWith(`${base}.`));
        for (const f of files) readEvidence(root, f);
        return { id: base.slice(folder.length + 1), kind, folder, data: readJson(root, n), files };
      })
      .filter(({ data }) => !data.dryRun && data.finishedAt && !data.error && ["PASS", "FAIL"].includes(data.result))
      .sort((a, b) => b.data.startedAt.localeCompare(a.data.startedAt));
    if (!reports.length) throw new Error(`evidence/${folder}/ has no finished ${kind} report`);
    return reports;
  };
  return [...load("reports", "chaos"), ...load("demo", "demo")];
}

/** How one sender did, counted again from its transactions. A report that disagrees with itself stops the build. */
export function countRun(run: Run) {
  const row = { sender: run.sender, protected: run.protected, seconds: run.seconds, payments: run.payments, ...tally(run) };
  if (!fits(row, run.audit)) throw new Error(`${run.group}: the report's counts do not follow from its transactions`);
  return row;
}

export const scenarioRows = (s: Scenario) => s.runs.map(countRun);

/** One line for each recipient: how often each sender paid them, and with which transactions. */
export function recipientRows(s: Scenario) {
  const rows = new Map<string, Partial<Record<Sender, Transaction[]>>>();
  for (const run of s.runs) {
    for (const r of run.recipients) {
      const row = rows.get(r.recipient) ?? {};
      row[run.sender] = run.transactions.filter((t) => landed(t) && t.recipient === r.recipient);
      if (row[run.sender]?.length !== r.received) throw new Error(`${run.group}: ${r.recipient} was paid ${r.received} time(s), but the transactions give ${row[run.sender]?.length}`);
      rows.set(r.recipient, row);
    }
  }
  return [...rows].map(([recipient, paid]) => ({ recipient, paid }));
}

/** Transactions that reached the ledger and moved nothing. */
export const failedTransactions = (s: Scenario) => s.runs.flatMap((run) => run.transactions.filter((t) => !landed(t)).map((t) => ({ ...t, sender: run.sender })));

/** The whole run in a few figures. `unprotected` is PayOnce where it is documented not to protect (S5c). */
export function totals(data: ReportData) {
  const rows = data.scenarios.flatMap((s) => scenarioRows(s).map((r) => ({ ...r, id: s.id })));
  const sum = (some: typeof rows) => ({
    scenarios: [...new Set(some.map((r) => r.id))],
    payments: some.reduce((n, r) => n + r.payments, 0),
    more: some.reduce((n, r) => n + r.more, 0),
    extra: some.reduce((n, r) => n + r.extra, 0),
    missing: some.reduce((n, r) => n + r.missing, 0),
  });
  return {
    payonce: sum(rows.filter((r) => r.protected)),
    naive: sum(rows.filter((r) => r.sender === "naive")),
    unprotected: sum(rows.filter((r) => r.sender !== "naive" && !r.protected)),
  };
}

/** What the search box looks through: every hash and recipient, and the page it is on. */
export function searchIndex(reports: Report[]) {
  const pages: { run: string; scenario: string; label: string }[] = [];
  /** `row` is the id of the row to jump to: the recipient, or the hash itself if it paid nobody. */
  const entries: [value: string, page: number, note: string, row: string][] = [];
  for (const report of reports) {
    for (const s of report.data.scenarios) {
      const page = pages.push({ run: report.id, scenario: s.id, label: `${report.kind === "demo" ? "Demo" : "Chaos run"} of ${report.data.startedAt.slice(0, 16).replace("T", " ")} UTC, ${s.id}` }) - 1;
      for (const { recipient, paid } of recipientRows(s)) {
        entries.push([recipient, page, Object.entries(paid).map(([sender, txs]) => `${sender}: paid ${txs.length}×`).join(", "), recipient]);
      }
      for (const run of s.runs) for (const t of run.transactions) entries.push([t.hash, page, `${SENDER_NAMES[run.sender]}: ${t.outcome}`, landed(t) && t.recipient ? t.recipient : t.hash]);
    }
  }
  return { pages, entries };
}

/** The single figures on the landing and docs pages, each with the file it was read from. */
export function facts(root: string) {
  const names = [...listedFiles(root).keys()];
  const only = (start: string) => {
    const found = names.filter((n) => n.startsWith(start) && n.endsWith(".json")).sort().at(-1);
    if (!found) throw new Error(`evidence/${start}*.json is missing`);
    return found;
  };
  const need = <T,>(value: T | null | undefined, what: string): T => {
    if (value === null || value === undefined) throw new Error(`${what} was not found in evidence/`);
    return value;
  };
  const counted = (start: string) => {
    const file = only(start);
    const payments: { timesPaid: number }[] = need(readJson(root, file).observations?.["payments counted on Horizon"], `the count in ${file}`);
    return { file, payments: payments.length, once: payments.filter((p) => p.timesPaid === 1).length };
  };
  const raceFile = only("live/race-receipt-");
  const spikeFile = "spike-2026-12-23.md";
  const spike = need(/Resend same signed tx \d+ times \| Paid once \| tx ([0-9a-f]{64}); send statuses ([A-Z_, ]+)/.exec(readEvidence(root, spikeFile).toString("utf8")), "the resend check");
  const statuses = (spike[2] as string).split(",").map((s) => s.trim()).filter(Boolean);
  return {
    crash: counted("live/crash-recovery-"),
    faults: counted("live/proxy-faults-"),
    blocked: { file: raceFile, fee: Number(need(readJson(root, raceFile).observations?.["the blocked duplicate"]?.feeCharged, "the blocked duplicate's fee")) },
    resend: { file: spikeFile, hash: spike[1] as string, statuses },
  };
}

/** What the newest live run of a script says. No finished PASS means that the thing it checks is experimental. */
export function liveProof(root: string, script: string): { proven: boolean; file: string; date: string } | { proven: false; file: null; date: null } {
  const file = [...listedFiles(root).keys()].filter((n) => new RegExp(`^live/${script}-\\d{4}-[^/]*\\.json$`).test(n)).sort().at(-1);
  if (!file) return { proven: false, file: null, date: null };
  const { result, startedAt } = readJson(root, file) as { result: string; startedAt: string };
  return { proven: result === "PASS", file, date: startedAt };
}

/** The newest recorded run of the hosted Lab, counted again from its transactions. Null if it did not pass. */
export function hostedLab(root: string) {
  const { proven, file, date } = liveProof(root, "lab-hosted");
  if (!proven) return null;
  const { transactions, observations } = readJson(root, file) as {
    transactions: { sender: string; recipient: string; status: string }[];
    observations: { senders: Record<string, { expected: number; paidOnce: number; paidMoreThanOnce: number; missing: number }> };
  };
  const count = (sender: "naive" | "payonce") => {
    const times = new Map<string, number>();
    for (const t of transactions) if (t.sender === sender && t.status === "SUCCESS") times.set(t.recipient, (times.get(t.recipient) ?? 0) + 1);
    const said = observations.senders[sender];
    const once = [...times.values()].filter((n) => n === 1).length;
    const more = times.size - once;
    if (!said || said.paidOnce !== once || said.paidMoreThanOnce !== more || said.missing !== said.expected - times.size) throw new Error(`${file}: the counts of ${sender} do not follow from its transactions`);
    return { expected: said.expected, once, more, missing: said.missing };
  };
  return { file, date, naive: count("naive"), payonce: count("payonce") };
}

/** Network fee of a payment in one mode, as the ledger charged it in this run. */
export function feeOf(data: ReportData, sender: Sender) {
  const fees = data.scenarios.flatMap((s) => s.runs).filter((r) => r.sender === sender).flatMap((r) => r.transactions).filter((t) => landed(t) && t.feeCharged).map((t) => Number(t.feeCharged));
  if (!fees.length) throw new Error(`no fee was recorded for ${sender}`);
  return { lowest: Math.min(...fees), highest: Math.max(...fees) };
}

export interface LiveReport { name: string; file: string; script: string; proves: string; result: string; startedAt: string; transactions: { hash: string; ledger: number; status: string; sender?: string; recipient?: string }[] }

/** Every report in evidence/live/, newest first, whatever its result. */
export function liveReports(root: string): LiveReport[] {
  return [...listedFiles(root).keys()]
    .filter((n) => /^live\/[^/]+\.json$/.test(n))
    .map((file): LiveReport => {
      // The first reports were written before they had a header.
      const { script, header, checks, result, startedAt, transactions } = readJson(root, file);
      return { name: file.slice("live/".length, -".json".length), file, script, proves: header?.proves ?? `${(checks as { ok: boolean }[]).filter((c) => c.ok).length} of ${checks.length} checks passed`, result, startedAt, transactions: transactions ?? [] };
    })
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** How many different transactions the recorded runs hold. A transaction in two reports counts once. */
export function countTransactions(reports: Report[], live: LiveReport[]) {
  return new Set([...reports.flatMap((r) => r.data.scenarios.flatMap((s) => s.runs.flatMap((run) => run.transactions))), ...live.flatMap((r) => r.transactions)].map((t) => t.hash)).size;
}

interface KillCount { atLedger: number; expected: number; paidOnce: number; paidMoreThanOnce: number; missing: number }
export interface Kill {
  file: string; startedAt: string; mode: string; payer: string; signal: string; secondsToFinish: number; setup: { hash: string; ledger: number }[];
  before: KillCount; after: KillCount; again: KillCount;
  /** In the order in which they landed. `early` ones landed before the process was started again. */
  payments: { recipient: string; amount: string; hash: string; ledger: number; early: boolean }[];
}

/** The newest console kill: a payout killed in the middle and started again. Its counts are made again from its transactions. */
export function consoleKill(root: string): Kill {
  const { proven, file } = liveProof(root, "console-kill");
  if (!proven) throw new Error("evidence/live/ has no console kill that passed");
  const data = readJson(root, file);
  const o = data.observations;
  const [before, after, again] = ["Horizon before the restart", "Horizon after the restart", "Horizon after paying the same list again"].map((name) => o[name] as KillCount) as [KillCount, KillCount, KillCount];
  const ledgers = new Map<string, number>(data.transactions.filter((t: { status: string }) => t.status === "SUCCESS").map((t: { hash: string; ledger: number }) => [t.hash, t.ledger]));
  const rows = o["per recipient"] as { recipient: string; amount: string; hashes: string[] }[];
  const count = (c: KillCount) => {
    const times = rows.map((r) => r.hashes.filter((h) => ledgers.has(h) && ledgers.get(h)! <= c.atLedger).length);
    const found = { expected: rows.length, paidOnce: times.filter((n) => n === 1).length, paidMoreThanOnce: times.filter((n) => n > 1).length, missing: times.filter((n) => n === 0).length };
    if (Object.entries(found).some(([name, n]) => c[name as keyof KillCount] !== n)) throw new Error(`${file}: its counts do not follow from its transactions`);
  };
  [before, after, again].forEach(count);
  const payments = rows
    .flatMap((r) => r.hashes.map((hash) => ({ recipient: r.recipient, amount: r.amount, hash, ledger: ledgers.get(hash)!, early: ledgers.get(hash)! <= before.atLedger })))
    .sort((a, b) => a.ledger - b.ledger);
  const paid = new Set(payments.map((p) => p.hash));
  return {
    file, startedAt: data.startedAt, mode: o.mode, payer: data.payer, signal: o["at the kill"].exit.signal, secondsToFinish: o["after the restart"].secondsFromKillToFinished,
    setup: [...ledgers].filter(([hash]) => !paid.has(hash)).map(([hash, ledger]) => ({ hash, ledger })), before, after, again, payments,
  };
}

export interface ReceiptProof { file: string; startedAt: string; paymentId: string; key: string; namespace: string; payer: string; contract: string; to: string; amount: string; hash: string; ledger: number; refused: { hash: string; ledger: number } }

/** One real receipt: the payment that two servers raced for, and the second transaction that the contract refused. */
export function receiptProof(root: string): ReceiptProof {
  const { proven, file } = liveProof(root, "race-receipt");
  if (!proven) throw new Error("evidence/live/ has no race that passed");
  const data = readJson(root, file);
  const { payment, A, B } = data.observations["race 2, both transactions valid"];
  const { evidence } = [A, B].find((x) => x.evidence.txHash);
  const { hash, ledger } = data.observations["the blocked duplicate"];
  // The library's own way to name a payment on the ledger. If it does not give the recorded key, the page could not ask for it.
  const namespace = "payonce";
  const key = createHash("sha256").update(`${data.network}|${namespace}\0${payment.key}`).digest("hex");
  if (key !== evidence.intentKey) throw new Error(`${file}: the payment key does not follow from the payment ID`);
  return { file, startedAt: data.startedAt, paymentId: payment.key, key, namespace, payer: data.payer, contract: data.receiptContract, to: payment.to, amount: payment.amount, hash: evidence.txHash, ledger: evidence.receipt.ledger, refused: { hash, ledger } };
}

/** The projects in docs/market-evidence.md whose link can be opened: one entry for each table row with a link. */
export function marketEntries(markdown: string) {
  const entries = [...markdown.matchAll(/^\| ([^|]+) \| ([^|]+) \| \[([^\]]+)\]\((https:\/\/github\.com\/[^)\s]+)\) \|/gm)].map((m) => ({ project: m[1]!.trim(), about: m[2]!.trim(), label: m[3]!, url: m[4]! }));
  const found = /^Found by search on (\d+ \w+ \d{4})\./m.exec(markdown)?.[1];
  if (!entries.length || !found) throw new Error("docs/market-evidence.md has no table of links, or no date");
  return { found, entries };
}

export interface CheckedExample { account: string; payments: number; strong: number; weak: number; date: string }

/** The first account of the recorded account check that had possible duplicates, and what the check found there. */
export function checkedExample(root: string): CheckedExample {
  const { proven, file, date } = liveProof(root, "check-account");
  const found = proven && (readJson(root, file).observations["possible duplicates per account"] as Omit<CheckedExample, "date">[]).find((a) => a.strong > 0);
  if (!found) throw new Error("evidence/live/ has no account check that found something");
  const { account, payments, strong, weak } = found;
  return { account, payments, strong, weak, date };
}

// From the files in evidence/ to the tables on the site. Runs at build time only. No figure on the site is
// typed: each one is read or counted here. A file that is missing or changed stops the build.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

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

const landed = (t: Transaction) => t.outcome.startsWith("paid");

/** How one sender did, counted again from its transactions. A report that disagrees with itself stops the build. */
export function countRun(run: Run) {
  const perPayment = new Map<string, number>();
  for (const t of run.transactions.filter(landed)) perPayment.set(String(t.payment), (perPayment.get(String(t.payment)) ?? 0) + 1);
  const times = [...perPayment.values()];
  const row = {
    sender: run.sender, protected: run.protected, seconds: run.seconds, payments: run.payments,
    once: times.filter((n) => n === 1).length,
    more: times.filter((n) => n > 1).length,
    extra: times.reduce((sum, n) => sum + n - 1, 0),
    missing: run.payments - perPayment.size,
    failed: run.transactions.filter((t) => !landed(t)).length,
  };
  const a = run.audit;
  if (row.once !== a.paidOnce || row.more !== a.paidMoreThanOnce || row.extra !== a.extraPayments || row.missing !== a.missing || row.failed !== a.failedTransactions) {
    throw new Error(`${run.group}: the report's counts do not follow from its transactions`);
  }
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

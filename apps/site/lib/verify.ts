// "Re-check the full run now": the newest full chaos report, checked in the visitor's browser. It counts every sender's
// payments again and compares every recorded transaction with Horizon, as `npm run verify` does in the repo.
// It only reads. A check that cannot be made counts as failed, because nothing was shown to be right.

import { fits, landed, tally } from "./counts";
import type { ReportData } from "./evidence";
import { HORIZON, TESTNET } from "./lookup";

export interface Manifest { runId: string; complete: boolean; payers: string[]; expected: { group: string }[] }
export type CheckedReport = ReportData & { setup: string[]; unexpected: { hash: string }[] };
/** The three files as the site serves them, byte for byte, and their names in evidence/. */
export interface Files { reportName: string; report: string; manifestName: string; manifest: string; sums: string }
export interface Check { label: string; problems: string[] }
export interface Progress { doing: string; done: number; total: number }
type Get = (url: string) => Promise<unknown>;

interface HorizonTx { hash: string; successful: boolean; ledger: number; source_account: string; paging_token: string }

const AT_ONCE = 4;
const PAGE = 200;

/** GET with patience: Horizon limits requests, and a failed read says nothing about a payment. 404 gives null. */
export function patientGet({ tries = 5, pauseMs = 1500, signal, fetcher = fetch }: { tries?: number; pauseMs?: number; signal?: AbortSignal; fetcher?: typeof fetch } = {}): Get {
  return async (url) => {
    for (let attempt = 1; ; attempt++) {
      signal?.throwIfAborted();
      let why: string;
      try {
        const res = await fetcher(url, { signal: AbortSignal.timeout(20_000) });
        if (res.ok) return await res.json();
        if (res.status === 404) return null;
        why = `status ${res.status}`;
      } catch {
        why = "no connection";
      }
      if (attempt >= tries) throw new Error(`Horizon did not answer (${why}). This says nothing about the evidence. Try again later`);
      await new Promise((r) => setTimeout(r, pauseMs * attempt));
    }
  };
}

const sha256 = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function checkFiles(files: Files): Promise<string[]> {
  const sums = new Map(files.sums.split(/\r?\n/).filter(Boolean).map((line) => [line.slice(66), line.slice(0, 64)]));
  const problems: string[] = [];
  for (const [name, text] of [[files.reportName, files.report], [files.manifestName, files.manifest]] as const) {
    if (!sums.has(name)) problems.push(`${name} is not in SHA256SUMS`);
    else if (sums.get(name) !== (await sha256(text))) problems.push(`${name} has changed since its checksum was written`);
  }
  return problems;
}

/** Every sender's counts, made again from its transactions, and the verdict that rests on them. */
export function checkCounts(data: ReportData, manifest: Manifest): string[] {
  const problems: string[] = [];
  const planned = new Map<string, number>();
  for (const { group } of manifest.expected) planned.set(group, (planned.get(group) ?? 0) + 1);
  if (manifest.runId !== data.runId || !manifest.complete || !manifest.payers.length) problems.push("the manifest does not belong to this run, or is not complete");
  const runs = data.scenarios.flatMap((s) => s.runs);
  if (!runs.length) problems.push("the report has no runs");
  for (const run of runs) {
    const counted = tally(run);
    if (!fits(counted, run.audit)) problems.push(`${run.group}: the report's counts do not follow from its transactions`);
    if (planned.get(run.group) !== run.payments) problems.push(`${run.group}: the manifest plans ${planned.get(run.group) ?? 0} payments, the report counts ${run.payments}`);
    if (new Set(run.transactions.map((t) => t.hash)).size !== run.transactions.length) problems.push(`${run.group}: a transaction is listed twice`);
    for (const r of run.recipients) {
      const received = run.transactions.filter((t) => landed(t) && t.recipient === r.recipient).length;
      if (received !== r.received) problems.push(`${run.group}: ${r.recipient} is said to have been paid ${r.received} time(s), but the transactions give ${received}`);
    }
    if (data.result === "PASS" && run.protected && counted.once !== run.payments) problems.push(`the report says PASS, but ${run.group} did not pay everyone exactly once`);
  }
  return problems;
}

async function checkLedger(data: CheckedReport, manifest: Manifest, get: Get, onProgress: (p: Progress) => void) {
  const claims = [
    ...data.setup.map((hash) => ({ hash, successful: true, ledger: null as number | null, byPayer: false })),
    ...data.scenarios.flatMap((s) => s.runs).flatMap((r) => r.transactions).map((t) => ({ hash: t.hash, successful: landed(t), ledger: t.ledger as number | null, byPayer: true })),
  ];
  const wanted = new Set(claims.map((c) => c.hash));
  const found = new Map<string, HorizonTx>();
  let done = 0;
  const take = (t: HorizonTx) => {
    if (wanted.has(t.hash) && !found.has(t.hash)) done++;
    found.set(t.hash, { hash: t.hash, successful: t.successful, ledger: t.ledger, source_account: t.source_account, paging_token: t.paging_token });
  };
  const report = () => onProgress({ doing: "Reading the transactions from Horizon", done, total: wanted.size });
  const inParallel = async <T>(items: Iterable<T>, work: (item: T) => Promise<void>) => {
    const queue = [...items];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => { while (queue.length) await work(queue.shift() as T); }));
  };

  report();
  if (((await get(`${HORIZON}/`)) as { network_passphrase?: string } | null)?.network_passphrase !== TESTNET) throw new Error("Horizon is not on testnet");
  // Every payer's list, 200 at a time: far fewer requests than one for each hash.
  await inParallel(manifest.payers, async (account) => {
    for (let cursor = ""; ; ) {
      const page = (await get(`${HORIZON}/accounts/${account}/transactions?order=asc&limit=${PAGE}&include_failed=true${cursor && `&cursor=${cursor}`}`)) as { _embedded?: { records: HorizonTx[] } } | null;
      const records = page?._embedded?.records;
      if (!records) throw new Error(`payer ${account} is not on Horizon. If testnet was reset, its old transactions are gone`);
      records.forEach(take);
      report();
      const next = records.at(-1)?.paging_token;
      if (records.length < PAGE || !next || next === cursor) return;
      cursor = next;
    }
  });
  const byPayers = [...found.values()];
  await inParallel([...wanted].filter((h) => !found.has(h)), async (hash) => {
    const t = (await get(`${HORIZON}/transactions/${hash}`)) as HorizonTx | null;
    if (t) take(t);
    report();
  });

  const payers = new Set(manifest.payers);
  const problems = claims.flatMap(({ hash, successful, ledger, byPayer }) => {
    const t = found.get(hash);
    if (!t) return [`${hash} is not on Horizon`];
    if (t.successful !== successful) return [`${hash} is recorded as ${successful ? "successful" : "failed"}, but Horizon says ${t.successful ? "successful" : "failed"}`];
    if (ledger !== null && t.ledger !== ledger) return [`${hash} is recorded in ledger ${ledger}, but Horizon says ${t.ledger}`];
    if (byPayer && !payers.has(t.source_account)) return [`${hash} was not sent by a payer of this run`];
    return [];
  });
  const known = new Set([...wanted, ...data.unexpected.map((u) => u.hash)]);
  const leftOut = byPayers.filter((t) => t.successful && payers.has(t.source_account) && !known.has(t.hash)).map((t) => `${t.hash} is on Horizon, but not in the report`);
  return { compared: claims.length, problems, leftOut };
}

/** Runs every check and says each result as soon as it is known. The last word is VERIFY OK or VERIFY FAILED. */
export async function verifyReport({ files, get, onCheck = () => {}, onProgress = () => {} }: { files: Files; get: Get; onCheck?: (c: Check) => void; onProgress?: (p: Progress) => void }): Promise<{ verdict: "VERIFY OK" | "VERIFY FAILED"; checks: Check[] }> {
  const checks: Check[] = [];
  const add = (label: string, problems: string[]) => { checks.push({ label, problems }); onCheck({ label, problems }); };
  const attempt = async (label: string, work: () => Promise<void>) => {
    try {
      await work();
    } catch (e) {
      add(label, [e instanceof Error ? e.message : "it could not be done"]);
    }
  };
  await attempt("Files and counts", async () => {
    add("The report and its manifest match their checksums", await checkFiles(files));
    const data = JSON.parse(files.report) as CheckedReport;
    const manifest = JSON.parse(files.manifest) as Manifest;
    const runs = data.scenarios.flatMap((s) => s.runs);
    add(`Counted again: ${runs.length} sender runs, ${runs.reduce((n, r) => n + r.payments, 0).toLocaleString("en-US")} payments`, checkCounts(data, manifest));
    await attempt("Horizon", async () => {
      const { compared, problems, leftOut } = await checkLedger(data, manifest, get, onProgress);
      add(`Horizon: ${compared.toLocaleString("en-US")} transactions, same result and ledger`, problems);
      add(`Horizon: nothing sent by the ${manifest.payers.length} payers was left out`, leftOut);
    });
  });
  return { verdict: checks.every((c) => !c.problems.length) ? "VERIFY OK" : "VERIFY FAILED", checks };
}

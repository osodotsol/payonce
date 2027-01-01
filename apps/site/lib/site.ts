import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkedExample, consoleKill, facts, liveReports, loadReports, marketEntries, receiptProof, recipientRows } from "./evidence";
import { replayOf } from "./lab/replay";
import { shownParts } from "./snippets";

/** The repo. Next.js runs in apps/site. PAYONCE_ROOT lets a test build against another copy of evidence/. */
const ROOT = process.env.PAYONCE_ROOT ?? resolve(process.cwd(), "../..");
export const EVIDENCE = join(ROOT, "evidence");

export const reports = loadReports(EVIDENCE);
/** Read although no page shows them: a build must stop if one of these records is missing or changed. */
facts(EVIDENCE);
export const kill = consoleKill(EVIDENCE);
export const receipt = receiptProof(EVIDENCE);
/** Newest first. The mainnet scan only read and counted, so it is not one of the testnet checks: docs/market-evidence.md has it. */
export const live = liveReports(EVIDENCE).filter((r) => r.script !== "mainnet-scan");
/** Where the account check has something to find: a payer of our naive sender, from that check's own report. */
export const example = checkedExample(EVIDENCE);
export const latest = reports.find((r) => r.kind === "chaos")!;
/** The recorded runs that the app shows: replies that get lost, and a list that is killed again and again. */
export const recordedLab = replayOf(reports.find((r) => r.kind === "demo")!, "S1");
export const recordedCrashes = replayOf(latest, "S4");

const lost = recipientRows(latest.data.scenarios.find((s) => s.id === "S1")!);
/** The chart on the landing page: how often each person was paid, by a simple app and by PayOnce. */
export const lostReplies = {
  people: lost.length,
  senders: ([["naive", "Without PayOnce"], ["receipt", "With PayOnce"]] as const).map(([sender, who]) => {
    const times = lost.map((p) => p.paid[sender]?.length ?? 0);
    return { who, times, again: times.filter((n) => n > 1).length };
  }),
};
export const report = (id: string) => reports.find((r) => r.id === id)!;

export const raw = (name: string) => `/raw/${name}`;
export * from "./links";
export const number = (n: number) => n.toLocaleString("en-US");
export const when = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

/** The code people read on the page is the file the tests run: every part between "#region shown" and "#endregion". */
export function snippet(name: "before" | "after" | "short") {
  const text = readFileSync(join(process.cwd(), "snippets", `${name}.mjs`), "utf8").replaceAll("\r\n", "\n");
  return shownParts(text, name);
}

export function market() {
  return marketEntries(readFileSync(resolve(process.cwd(), "../../docs/market-evidence.md"), "utf8").replaceAll("\r\n", "\n"));
}

import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkedExample, consoleKill, countTransactions, facts, hostedLab, liveProof, liveReports, loadReports, marketEntries, receiptProof } from "./evidence";
import { shownParts } from "./snippets";

/** The repo. Next.js runs in apps/site. PAYONCE_ROOT lets a test build against another copy of evidence/. */
const ROOT = process.env.PAYONCE_ROOT ?? resolve(process.cwd(), "../..");
export const EVIDENCE = join(ROOT, "evidence");

export const reports = loadReports(EVIDENCE);
export const fact = facts(EVIDENCE);
/** The add-ons of 26 December, each with the live run that its label depends on. */
export const addOns = { checkAccount: liveProof(EVIDENCE, "check-account"), mcp: liveProof(EVIDENCE, "mcp-agent") };
export const labRun = hostedLab(EVIDENCE);
export const kill = consoleKill(EVIDENCE);
export const receipt = receiptProof(EVIDENCE);
/** Newest first. */
/** The mainnet scan only read and counted, so it is not one of the testnet checks: docs/market-evidence.md has it. */
export const live = liveReports(EVIDENCE).filter((r) => r.script !== "mainnet-scan");
export const transactions = countTransactions(reports, live);
/** Where the account check has something to find: a payer of our naive sender, from that check's own report. */
export const example = checkedExample(EVIDENCE);
export const latest = reports.find((r) => r.kind === "chaos")!;
export const report = (id: string) => reports.find((r) => r.id === id)!;

export const raw = (name: string) => `/raw/${name}`;
export * from "./links";
export const number = (n: number) => n.toLocaleString("en-US");
export const when = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const dayOf = (iso: string) => day.format(new Date(iso));
/** Without the year, for small labels. */
export const shortDay = (iso: string) => dayOf(iso).replace(/ \d{4}$/, "");

/** The code people read on the page is the file the tests run: every part between "#region shown" and "#endregion". */
export function snippet(name: "before" | "after" | "short") {
  const text = readFileSync(join(process.cwd(), "snippets", `${name}.mjs`), "utf8").replaceAll("\r\n", "\n");
  return shownParts(text, name);
}

export function market() {
  return marketEntries(readFileSync(resolve(process.cwd(), "../../docs/market-evidence.md"), "utf8").replaceAll("\r\n", "\n"));
}

/** How long testnet keeps a receipt, as measured. The contract asks for more, and does not get it (F-69). */
export function receiptTtl() {
  const match = /The ledger gives ([\d,]+), about\s+(\d+) days/.exec(readFileSync(resolve(EVIDENCE, "receipt-lifetime.md"), "utf8"));
  if (!match) throw new Error("the receipt lifetime was not found in evidence/receipt-lifetime.md");
  return { ledgers: Number(match[1]!.replaceAll(",", "")), days: Number(match[2]) };
}

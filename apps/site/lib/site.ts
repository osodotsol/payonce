import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { facts, loadReports } from "./evidence";

/** The repo. Next.js runs in apps/site. PAYONCE_ROOT lets a test build against another copy of evidence/. */
const ROOT = process.env.PAYONCE_ROOT ?? resolve(process.cwd(), "../..");
export const EVIDENCE = join(ROOT, "evidence");

export const reports = loadReports(EVIDENCE);
export const fact = facts(EVIDENCE);
export const latest = reports.find((r) => r.kind === "chaos")!;
export const report = (id: string) => reports.find((r) => r.id === id)!;

export const raw = (name: string) => `/raw/${name}`;
export const txUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;
export const contractUrl = (id: string) => `https://stellar.expert/explorer/testnet/contract/${id}`;
export const number = (n: number) => n.toLocaleString("en-US");
export const when = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

/** The code people read on the page is the file the tests run. */
export function snippet(name: "before" | "after") {
  const text = readFileSync(join(process.cwd(), "snippets", `${name}.mjs`), "utf8").replaceAll("\r\n", "\n");
  const shown = /\/\/ #region shown\n([\s\S]*?)\n\/\/ #endregion/.exec(text)?.[1];
  if (!shown) throw new Error(`snippets/${name}.mjs has no region to show`);
  return shown;
}

/** How long the contract keeps a receipt, from its source. */
export function receiptTtl() {
  const file = resolve(process.cwd(), "../../contracts/receipt/src/lib.rs");
  const match = existsSync(file) && /TTL_EXTEND: u32 = ([\d_]+); \/\/ ~(\d+) days/.exec(readFileSync(file, "utf8"));
  if (!match) throw new Error("the receipt lifetime was not found in the contract source");
  return { ledgers: Number(match[1]!.replaceAll("_", "")), days: Number(match[2]) };
}

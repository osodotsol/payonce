// The scripts that generate evidence/README.md, COSTS.md and SHA256SUMS, on a small made-up evidence folder.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = new URL("../../../", import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(path, ROOT).href);

const [A, B, C, D] = ["a", "b", "c", "d"].map((c) => c.repeat(64)) as [string, string, string, string];
let dir: string;
const put = (rel: string, data: unknown) => writeFileSync(join(dir, rel), typeof data === "string" ? data : JSON.stringify(data));

const report = (hash: string, command: string) => ({
  result: "PASS", header: { date: "2026-12-24T00:00:00Z", command, proves: "Counts | payments." },
  scenarios: [{ runs: [{ transactions: [
    { hash: A, feeCharged: "100", ledger: 1, outcome: "paid" },
    { hash, feeCharged: "2000", ledger: 3, outcome: "failed, nothing paid" },
    { hash: D, feeCharged: null, ledger: 4, outcome: "paid" },
  ] }] }],
});

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "payonce-evidence-test-"));
  for (const d of ["live", "reports", "demo"]) mkdirSync(join(dir, d));
  put("receipt-contract-token.md", `- Upload transaction: \`${A}\`\n| Upload the wasm (once per wasm) | 1 | **2,549,994** |\n`);
  put("cli-deploy-receipt.md", "nothing measured");
  put("testnet-costs.md", "nothing measured");
  put("live/smoke-1.json", { script: "smoke-classic", startedAt: "2026-12-24T00:00:00Z", result: "PASS", horizonReads: [{ transaction: A, response: { fee_charged: "100", ledger: 1, successful: true } }] });
  put("reports/chaos-1.json", report(B, "node chaos"));
  put("reports/chaos-1.md", "# Chaos");
  put("reports/chaos-1.manifest.json", { payers: [] });
  put("demo/chaos-2.json", report(C, "npm run demo"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("cost table", () => {
  it("lists each transaction once, from live, chaos and demo reports, and adds up the fees", async () => {
    const { buildCosts, collectTransactions } = await load("scripts/cost-table.mjs");
    const txs = collectTransactions(dir) as { hash: string; sources: string[]; outcome: string }[];
    expect(txs.map((t) => t.hash).sort()).toEqual([A, B, C]);
    expect(txs.find((t) => t.hash === A)?.sources).toEqual(["live/smoke-1.json", "reports/chaos-1.json", "demo/chaos-2.json"]);
    expect(txs.find((t) => t.hash === C)?.outcome).toBe("FAILED");
    const text = buildCosts(dir);
    expect(text).toContain("3 distinct transactions, 4,100 stroops in all");
    expect(text).toContain(`| Upload the wasm (once per wasm) | 2,549,994 | \`${A}\` |`);
  });
});

describe("evidence index", () => {
  it("describes each file from its header, its script or the table of older files", async () => {
    put("spike.mjs", "");
    const { buildIndex } = await load("scripts/evidence-index.mjs");
    const rows = (buildIndex(dir) as string).split("\n").filter((l) => l.startsWith("| ["));
    const row = (rel: string) => rows.find((r) => r.startsWith(`| [${rel}]`));
    expect(row("demo/chaos-2.json")).toBe("| [demo/chaos-2.json](demo/chaos-2.json) | PASS · 2026-12-24T00:00:00Z · Counts \\| payments. | `npm run demo` |");
    expect(row("reports/chaos-1.md")).toContain("PASS report");
    expect(row("live/smoke-1.json")).toContain("scripts/live/smoke-classic.mjs");
    expect(row("spike.mjs")).toContain("feasibility spike");
    expect(rows).toHaveLength(9);
  });
});

describe("checksums", () => {
  it("cover every file, the generated ones too, and verify accepts them", async () => {
    const { writeSums } = await load("scripts/evidence-sums.mjs");
    const { checkSums } = await load("scripts/verify.mjs");
    const files = writeSums(dir) as string[];
    expect(files).toEqual(expect.arrayContaining(["README.md", "COSTS.md", "demo/chaos-2.json"]));
    expect(files).not.toContain("SHA256SUMS");
    expect(checkSums(dir)).toEqual({ count: files.length, problems: [] });
    put("demo/chaos-2.json", "{}");
    expect(checkSums(dir).problems).toEqual([expect.stringMatching(/^demo\/chaos-2\.json has changed/)]);
    const before = readFileSync(join(dir, "SHA256SUMS"), "utf8");
    writeSums(dir);
    expect(readFileSync(join(dir, "SHA256SUMS"), "utf8")).not.toBe(before);
  });
});

describe("report headers", () => {
  it("reads a script's own lines, and says nothing about what is missing", async () => {
    const { headerMarkdown, makeHeader, scriptHeader } = await load("chaos/header.mjs");
    put("x.mjs", "// Title\n// Command: node x.mjs\n// Proves: it works\n");
    put("y.mjs", "// Command: node y.mjs\n");
    expect(scriptHeader(join(dir, "x.mjs"))).toEqual({ command: "node x.mjs", proves: "it works" });
    expect(scriptHeader(join(dir, "y.mjs"))).toEqual({ command: "node y.mjs", proves: undefined });
    expect(scriptHeader(join(dir, "missing.mjs"))).toEqual({});
    expect(headerMarkdown(makeHeader({ command: "c", proves: "p", date: "d" }))).toBe("- Date (UTC): d\n- Command: `c`\n- Proves: p");
  });
});

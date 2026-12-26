// The site's evidence mapping: on the real evidence, and on copies that are broken in one way each.

import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a module of another workspace
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(`../../../${path}`, import.meta.url).href);
const EVIDENCE = join(ROOT, "evidence");
const FULL = "reports/chaos-2026-12-24T15-57-28-877Z";

describe("evidence to tables", () => {
  it("finds the recorded runs, newest chaos run first, and the demo apart from them", async () => {
    const { loadReports } = await load("apps/site/lib/evidence.ts");
    const reports = loadReports(EVIDENCE) as { id: string; kind: string; files: string[] }[];
    expect(reports[0]?.id).toBe(FULL.slice("reports/".length));
    expect(reports.map((r) => r.kind)).toEqual([...reports.map((r) => r.kind)].sort());
    expect(reports.at(-1)?.kind).toBe("demo");
    expect(reports[0]?.files.map((f) => f.replace(FULL, "")).sort()).toEqual([".json", ".manifest.json", ".md"]);
  });

  it("keeps the unprotected setup out of PayOnce's total and shows it next to it", async () => {
    const { loadReports, totals } = await load("apps/site/lib/evidence.ts");
    const { data } = loadReports(EVIDENCE)[0];
    const t = totals(data);
    // The same figures as the report's own text, which scripts/stats.mjs copies to the README.
    const text = readFileSync(join(EVIDENCE, `${FULL}.md`), "utf8");
    expect(text).toContain(`**PayOnce: ${t.payonce.payments} payments, ${t.payonce.more} double payments, ${t.payonce.missing} missing**`);
    expect(text).toContain(`made ${t.naive.payments} payments and paid ${t.naive.more} of them more than once (${t.naive.extra} extra payments; ${t.naive.missing} missing)`);
    expect(t.payonce.scenarios).not.toContain("S5c");
    expect(t.unprotected).toMatchObject({ scenarios: ["S5c"], payments: 100, more: 5 });
  });

  it("gives every recipient a row with the transactions of each sender", async () => {
    const { loadReports, recipientRows, searchIndex } = await load("apps/site/lib/evidence.ts");
    const reports = loadReports(EVIDENCE);
    const s5b = reports[0].data.scenarios.find((s: { id: string }) => s.id === "S5b");
    const rows = recipientRows(s5b) as { recipient: string; paid: { naive: { hash: string }[]; receipt: { hash: string }[] } }[];
    expect(rows).toHaveLength(100);
    expect(rows.filter((r) => r.paid.naive.length > 1)).toHaveLength(68);
    expect(rows.every((r) => r.paid.receipt.length === 1)).toBe(true);
    const index = searchIndex(reports) as { pages: { scenario: string }[]; entries: [string, number, string, string][] };
    const hash = rows[0]?.paid.naive[0]?.hash;
    const hit = index.entries.find(([value]) => value === hash);
    expect(index.pages[hit?.[1] as number]?.scenario).toBe("S5b");
    expect(hit?.[3]).toBe(rows[0]?.recipient);
  });

  it("reads the single figures from the live records", async () => {
    const { facts, feeOf, loadReports } = await load("apps/site/lib/evidence.ts");
    const f = facts(EVIDENCE);
    expect(f.crash).toMatchObject({ payments: 10, once: 10 });
    expect(f.faults).toMatchObject({ payments: 10, once: 10 });
    expect(f.blocked.fee).toBe(9296);
    expect(f.resend.statuses).toEqual(["PENDING", "PENDING", "DUPLICATE", "DUPLICATE", "TRY_AGAIN_LATER", "TRY_AGAIN_LATER"]);
    expect(feeOf(loadReports(EVIDENCE)[0].data, "receipt")).toEqual({ lowest: 45269, highest: 45269 });
  });

  it("counts the recorded run of the hosted Lab, and shows the add-ons' live runs", async () => {
    const { hostedLab, liveProof } = await load("apps/site/lib/evidence.ts");
    expect(hostedLab(EVIDENCE)).toMatchObject({ naive: { expected: 5, once: 4, more: 1, missing: 0 }, payonce: { expected: 5, once: 5, more: 0, missing: 0 } });
    for (const script of ["check-account", "mcp-agent"]) expect(liveProof(EVIDENCE, script)).toMatchObject({ proven: true, date: expect.stringContaining("2026-12-26") });
  });
});

describe("the build stops when the evidence is not whole", () => {
  let root: string;
  const file = (name: string) => join(root, "evidence", name);
  /** lib/site.ts is what every page of the site imports, so what it throws is what stops `next build`. */
  const build = () => {
    vi.resetModules();
    vi.stubEnv("PAYONCE_ROOT", root);
    return load("apps/site/lib/site.ts");
  };
  function editReport(change: (data: { finishedAt: string | null; scenarios: { runs: { audit: { missing: number } }[] }[] }) => void) {
    const data = JSON.parse(readFileSync(file(`${FULL}.json`), "utf8"));
    change(data);
    writeFileSync(file(`${FULL}.json`), JSON.stringify(data));
    const sum = createHash("sha256").update(readFileSync(file(`${FULL}.json`))).digest("hex");
    const sums = readFileSync(file("SHA256SUMS"), "utf8");
    writeFileSync(file("SHA256SUMS"), sums.replace(new RegExp(`^[0-9a-f]{64}(  ${FULL}\\.json)$`, "m"), `${sum}$1`));
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "payonce-site-test-"));
    cpSync(EVIDENCE, join(root, "evidence"), { recursive: true });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it("builds from an untouched copy", async () => {
    expect((await build()).reports.length).toBeGreaterThan(1);
  });

  it.each([`${FULL}.json`, `${FULL}.manifest.json`, "demo/chaos-2026-12-24T18-25-08-448Z.md", "spike-2026-12-23.md"])("without %s", async (name) => {
    rmSync(file(name));
    await expect(build()).rejects.toThrow(`evidence/${name} is missing`);
  });

  it("with a changed file", async () => {
    writeFileSync(file(`${FULL}.md`), "other");
    await expect(build()).rejects.toThrow(/has changed since its checksum was written/);
  });

  it("without any demo report on the list", async () => {
    writeFileSync(file("SHA256SUMS"), readFileSync(file("SHA256SUMS"), "utf8").split("\n").filter((l) => !l.includes("  demo/")).join("\n"));
    await expect(build()).rejects.toThrow("evidence/demo/ has no finished demo report");
  });

  it("with a count that does not follow from the transactions", async () => {
    editReport((d) => { d.scenarios[0]!.runs[0]!.audit.missing = 3; });
    const { reports } = await build();
    const { totals } = await load("apps/site/lib/evidence.ts");
    expect(() => totals(reports[0].data)).toThrow(/S1 naive: the report's counts do not follow/);
  });
});

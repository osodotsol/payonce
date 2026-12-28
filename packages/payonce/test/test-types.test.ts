// The lists behind the README's generated tables: every test has a type, every named attack is a real test, and the
// tables hold what the evidence files say.

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../../", import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(path, ROOT).href);
const text = (path: string) => readFileSync(new URL(path, ROOT), "utf8").replaceAll("\r\n", "\n");
const types = () => load("packages/payonce/test/support/test-types.mjs");
const INVARIANT = "One payment key lands at most once on the ledger. A retry, crash or second server never pays twice, and the ledger decides, not the reply.";

describe("test types", () => {
  it("every test file has a type, and an unknown one is refused", async () => {
    const { shortName, typeOf } = await types();
    for (const f of readdirSync(new URL(".", import.meta.url)).filter((f) => f.endsWith(".test.ts"))) expect(typeOf(shortName(f), "x")).toBeTruthy();
    expect(() => typeOf("new-file", "x")).toThrow(/no type/);
  });
  it("every named attack is written in the file it names, and counts as an attack", async () => {
    const { ATTACKS, typeOf } = await types();
    for (const a of ATTACKS as { file: string; test: string | string[] }[]) {
      for (const name of [a.test].flat()) {
        const written = a.file === "fuzz" ? name.replace(/^\w+/, "${mode}") : name; // the fuzz makes its names from the mode
        expect(text(`packages/payonce/test/${a.file}.test.ts`)).toMatch(new RegExp(`\\bit(\\.each\\(\\w+\\))?\\(["\`]${written.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
        expect(typeOf(a.file, `${name} (classic)`)).toBe("attack");
      }
    }
  });
  it("an attack without its test, or with a failed one, is not held off", async () => {
    const { ATTACKS, judgeAttacks } = await types();
    const all = ATTACKS.flatMap((a: { file: string; test: string | string[] }) => [a.test].flat().map((name) => ({ file: a.file, name, state: "passed" })));
    const bad = (tests: unknown[]) => judgeAttacks(tests).filter((a: { ok: boolean }) => !a.ok).length;
    expect(bad(all)).toBe(0);
    expect(bad(all.slice(1))).toBe(1);
    expect(bad(all.slice(0, -1))).toBe(1); // half of the fuzz
    expect(bad([{ ...all[0], state: "failed" }, ...all.slice(1)])).toBe(1);
  });
});

describe("README tables", () => {
  it("the receipts say what the reports say, and link to files that exist", async () => {
    const { receiptsTable } = await load("scripts/readme-tables.mjs");
    const table = receiptsTable(fileURLToPath(new URL("evidence", ROOT))) as string;
    const full = JSON.parse(text("evidence/reports/chaos-2026-12-24T15-57-28-877Z.json"));
    const s5c = full.scenarios.find((s: { id: string }) => s.id === "S5c").runs.find((r: { sender: string }) => r.sender === "classic").audit;
    expect(table).toContain(`which does not protect this | ${s5c.paidMoreThanOnce} of ${s5c.expected} paid more than once`);
    expect(table).not.toMatch(/undefined|NaN|Infinity/);
    for (const [, path] of table.matchAll(/\]\(([^)]+)\)/g)) expect(() => text(path!)).not.toThrow();
  });
  it("the README has every generated block, and it and JUDGES.md open with the invariant", async () => {
    for (const doc of ["README.md", "JUDGES.md"]) expect(text(doc).slice(0, 1800)).toContain(`**${INVARIANT}**`);
    for (const name of ["stats", "receipts", "tests", "attacks"]) expect(text("README.md")).toMatch(new RegExp(`<!-- ${name}:start -->\\n[^]*<!-- ${name}:end -->`));
    const { attacksTable } = await load("scripts/readme-tables.mjs");
    expect(text("README.md")).toContain(attacksTable());
  });
});

describe("check-links", () => {
  it("finds links outside code, and dead files and headings", async () => {
    const { anchorsIn, linksIn, localProblem } = await load("scripts/check-links.mjs");
    expect(linksIn("[a](x.md) <https://e.org/>\n```\n[b](y.md)\n```\n![c](z.webp)")).toEqual(["x.md", "https://e.org/", "z.webp"]);
    expect([...anchorsIn("# Who it's for\n## 1. Run [it](x)\n")]).toEqual(["who-its-for", "1-run-it"]);
    const root = fileURLToPath(ROOT);
    expect(localProblem(root, "docs/ROADMAP.md", "../LICENSE")).toBeNull();
    expect(localProblem(root, "README.md", "#receipts")).toBeNull();
    expect(localProblem(root, "README.md", "gone.md")).toBe("no such file");
    expect(localProblem(root, "README.md", "JUDGES.md#gone")).toBe("no such heading");
  });
});

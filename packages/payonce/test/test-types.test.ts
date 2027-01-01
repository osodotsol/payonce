// The lists behind the README's generated tables: every test has a type, every named attack is a real test, and the
// tables hold what the evidence files say.

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  it("the README has every generated block, and it and JUDGES.md state the invariant with its exception", async () => {
    expect(text("JUDGES.md").slice(0, 1800)).toContain(`**${INVARIANT}**`);
    for (const doc of ["README.md", "JUDGES.md"]) expect(text(doc)).toMatch(new RegExp(`\\*\\*${INVARIANT.replaceAll(".", "\\.")}\\*\\*[>\\s]+Two servers with separate stores need \\[?receipt mode`));
    for (const name of ["badges", "look", "sofar", "box", "criteria", "kill", "token", "market", "verify", "findings", "limit", "attacks", "stats", "kills", "tests"]) expect(text("README.md")).toMatch(new RegExp(`<!-- ${name}:start -->\\n[^]*<!-- ${name}:end -->`));
    const { shortAttacksTable } = await load("scripts/readme-tables.mjs");
    expect(text("README.md")).toContain(shortAttacksTable());
    const { fillAll } = await load("scripts/stats.mjs");
    for (const doc of ["JUDGES.md", "hackathon.md", "docs/CLAIMS.md", "docs/SECURITY-LAB.md", "docs/market-evidence.md"]) expect(fillAll(text(doc), doc)).toBe(text(doc));
  });
  it("the README and JUDGES.md name the three ways to use it, in the same order", () => {
    const ways = ["A library in your payout app", "An MCP server, so AI agents pay safely", "A free check for possible double payments on any account"];
    const readme = text("README.md");
    const plain = ["**In your payout app:**", "**With an AI agent:**", "**To check any Stellar account:**"];
    for (const [part, names] of [[readme.slice(0, readme.indexOf("## ")), plain], [readme.slice(readme.indexOf("## Use it your way")), ways], [text("JUDGES.md"), ways]] as const) {
      const at = names.map((w) => part.indexOf(w));
      expect(at).not.toContain(-1);
      expect(at).toEqual([...at].sort((a, b) => a - b));
    }
  });
  it("the kill table and the findings hold what the records say", async () => {
    const { findings, killProof, limitLine, verifyOutput } = await load("scripts/readme-tables.mjs");
    const root = fileURLToPath(new URL("evidence", ROOT));
    expect(killProof(root)).toContain("We killed it after 5. We started it again. It finished the list, and 20 of 20 people were paid once");
    expect(limitLine(root)).toContain("5 of 100 paid more than once");
    expect(limitLine(root)).toContain("covers it with 20 of 20 classic payments paid once");
    expect(findings(root) + killProof(root)).not.toMatch(/undefined|NaN|Infinity/);
    expect(verifyOutput(root)).toMatch(/^ok {4}ledger, [^]*^VERIFY OK$/m);
  });
  it("the token payout is told as its record has it, and never as USDC", async () => {
    const { limitLine, tokenLine } = await load("scripts/readme-tables.mjs");
    const root = fileURLToPath(new URL("evidence", ROOT));
    expect(tokenLine(root)).toMatch(/killed it when 5 of 20 were paid.* 20 of 20 paid once, 0 twice, 0 missing\. .*changed nothing.* 20 receipts/);
    expect(tokenLine(root)).toContain("a USDC-style test token we issued");
    expect(limitLine(root)).toContain("Real USDC has not been paid");
  });
  it("the mainnet count never stands without what it cannot say", async () => {
    const { scanText } = await load("scripts/readme-tables.mjs");
    const scan = scanText(fileURLToPath(new URL("evidence", ROOT))) as string;
    expect(scan).toContain("| 31 of 73 |");
    expect(scan).not.toMatch(/%|\bG[A-Z2-7]{55}\b|\b[0-9a-f]{64}\b/);
    const market = text("docs/market-evidence.md").replace(/\s+/g, " ");
    for (const words of ["This is not a rate of double payments.", "only busy accounts", "repeats can be legitimate"]) expect(market).toContain(words);
    for (const doc of ["README.md", "JUDGES.md", "hackathon.md", "docs/CLAIMS.md"]) {
      for (const line of text(doc).split("\n").filter((l) => /\b63 (of 73|had payments)/.test(l))) expect(line).toMatch(/not a rate of double payments/);
    }
  });
  it("a demo is called final only if it ran after the library's last change", async () => {
    const { demoLine } = await load("scripts/readme-tables.mjs");
    const demo = readdirSync(new URL("evidence/demo", ROOT)).filter((f) => /^chaos-.*Z\.json$/.test(f)).sort().at(-1) as string;
    const data = JSON.parse(text(`evidence/demo/${demo}`));
    const root = mkdtempSync(join(tmpdir(), "payonce-tables-test-"));
    try {
      mkdirSync(join(root, "demo"));
      const lineFor = (startedAt: string) => {
        writeFileSync(join(root, "demo", demo), JSON.stringify({ ...data, startedAt }));
        return demoLine(root) as string;
      };
      expect(lineFor("2026-12-29T07:51:59.950Z")).toMatch(/^\*\*The newest demo, 29 Dec 2026/);
      expect(lineFor("2026-12-30T09:00:00.000Z")).toMatch(/^\*\*The demo on the final code, 30 Dec 2026/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
  it("the first tables say what the records say, and no reader meets a code before the part under the hood", async () => {
    const { boxTable, criteriaTable, lookLine, soFarTable } = await load("scripts/readme-tables.mjs");
    const root = fileURLToPath(new URL("evidence", ROOT));
    expect(lookLine(root)).toContain('when 3 of 10 people were paid, then started it again. Horizon, Stellar\'s public history, shows **10 of 10 paid exactly once**. Pressing **Pay all** again showed "10 already paid. 0 sent. 0 XLM moved."');
    const soFar = soFarTable(root) as string;
    expect(soFar).toContain("**PayOnce: 0 of 60 paid twice, 0 missing.** Our naive sender paid twice: 3 of 20 with 30% of replies lost, 7 of 20 with two servers and separate lists");
    expect(soFar).toContain("in the setups PayOnce protects | **0 paid twice, 0 missing.** This run is older than");
    const wasm = /Wasm hash: `([0-9a-f]{64})`/.exec(text("evidence/receipt-contract-token.md"))![1]!;
    expect(soFar).toContain(`\`${wasm.slice(0, 8)}…${wasm.slice(-6)}\``);
    for (const table of [soFar, boxTable(root), boxTable(root, true), criteriaTable(root)] as string[]) {
      expect(table).not.toMatch(/undefined|NaN|Infinity/);
      expect(new Set(table.split("\n").map((l) => l.split(" | ").length)).size).toBe(1);
    }
    const top = text("README.md").split("\n## Under the hood\n")[0]!.replace(/\]\([^)]*\)/g, "]");
    expect(top).not.toMatch(/\b(S[1-5][abc]?|F-?\d\d|R[1-8])\b/);
  });
  it("the README counts the outside reports as the list does", () => {
    const rows = text("docs/market-evidence.md").split("\n").filter((l) => /\[(issue|PR) #\d+\]/.test(l) && l.startsWith("|"));
    const projects = new Set(rows.map((l) => l.split("|")[1]!.trim()));
    expect(text("README.md")).toContain(`${rows.length} public issues and pull requests in ${projects.size} Stellar projects`);
  });
});

describe("check-links", () => {
  it("finds links outside code, and dead files and headings", async () => {
    const { anchorsIn, linksIn, localProblem } = await load("scripts/check-links.mjs");
    expect(linksIn("[a](x.md) <https://e.org/>\n```\n[b](y.md)\n```\n![c](z.webp)")).toEqual(["x.md", "https://e.org/", "z.webp"]);
    expect([...anchorsIn("# Who it's for\n## 1. Run [it](x)\n")]).toEqual(["who-its-for", "1-run-it"]);
    const root = fileURLToPath(ROOT);
    expect(localProblem(root, "docs/ROADMAP.md", "../LICENSE")).toBeNull();
    expect(localProblem(root, "README.md", "#security-lab")).toBeNull();
    expect(localProblem(root, "README.md", "gone.md")).toBe("no such file");
    expect(localProblem(root, "README.md", "JUDGES.md#gone")).toBe("no such heading");
  });
});

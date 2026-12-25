// scripts/check-repo.mjs, on single files and on a throwaway git repo.

import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../../", import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a plain JavaScript module
const load = (): Promise<any> => import(/* @vite-ignore */ new URL("scripts/check-repo.mjs", ROOT).href);
const OPEN = "TODO" + "(M5)"; // in two parts, so that --final does not find this file

async function check(path: string, text: string, options = {}): Promise<string[]> {
  return (await load()).checkFile(path, () => text, options);
}

describe("checkFile", () => {
  it("finds a secret key without repeating it", async () => {
    const seed = Keypair.random().secret();
    for (const text of [seed, `a\nKEY="${seed}"`, `x=${seed};`, `A${seed}`, `${seed}A`, `S${seed}${seed}`]) {
      const problems = await check("src/a.ts", text);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatch(/^src\/a\.ts:\d: a Stellar secret key$/);
    }
  });
  it("leaves addresses, contracts, hashes and letters without a valid checksum alone", async () => {
    const seed = Keypair.random().secret();
    for (const text of [Keypair.random().publicKey(), `C${"A".repeat(55)}`, "ab".repeat(32), `S${"A".repeat(55)}`, seed.slice(0, -1)]) {
      expect(await check("a.md", text)).toEqual([]);
    }
  });

  it("refuses .env files by name, without reading them", async () => {
    const { checkFile } = await load();
    const read = () => { throw new Error("must not be read"); };
    for (const path of [".env", ".env.local", ".ENV", "apps/site/.env.production"]) expect(checkFile(path, read)).toHaveLength(1);
    expect(await check(".env.example", "PAYER_SECRET=")).toEqual([]);
  });

  it("finds hype words in the public docs only", async () => {
    for (const path of ["README.md", "JUDGES.md", "docs/x.md"]) expect(await check(path, "a Robust and cutting-edge tool")).toHaveLength(1);
    for (const path of ["docs/DECISIONS.md", "src/a.ts", "docs/internal/x.md"]) expect(await check(path, "robust")).toEqual([]);
    expect(await check("README.md", "a single-machine guarantee")).toEqual([]);
  });

  it("allows open marks until --final", async () => {
    expect(await check("README.md", `video: ${OPEN}`)).toEqual([]);
    expect(await check("README.md", `video: ${OPEN}`, { final: true })).toEqual([`README.md:1: ${OPEN} is still open`]);
  });

  it("keeps planning files in docs/ and docs/internal/", async () => {
    for (const path of ["PLAN.md", "HANDOFF-2.md", "apps/site/PLAN.md", "docs/other/HANDOFF.md"]) expect(await check(path, "")).toHaveLength(1);
    for (const path of ["docs/PLAN.md", "docs/internal/HANDOFF.md", ".claude/agents/plan-reviewer.md"]) expect(await check(path, "")).toEqual([]);
  });
});

describe("checkRepo", () => {
  it("reads what is staged, not what is in the folder, and skips ignored files", async () => {
    const { checkRepo } = await load();
    const root = mkdtempSync(join(tmpdir(), "payonce-check-repo-test-"));
    // Without git's own variables: inside a hook they would point at the real repo.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")));
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root, env, stdio: "ignore" });
    try {
      git("init");
      writeFileSync(join(root, ".gitignore"), ".env*\n");
      writeFileSync(join(root, ".env.local"), "ignored");
      writeFileSync(join(root, "key.txt"), Keypair.random().secret());
      git("add", "key.txt", ".gitignore");
      writeFileSync(join(root, "key.txt"), "removed after staging");

      expect(checkRepo({ root }).problems).toEqual([]);
      expect(checkRepo({ root, staged: true }).problems).toEqual(["key.txt:1: a Stellar secret key"]);

      git("add", "-f", ".env.local");
      expect(checkRepo({ root, staged: true }).problems.join("\n")).toMatch(/^\.env\.local: /);
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }, 180_000);
});

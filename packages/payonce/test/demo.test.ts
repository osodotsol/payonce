// The commands people run: scripts/live/chaos.mjs, scripts/demo.mjs and the README headline. As real
// processes, without secrets and without a network.

import { execFile } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../../", import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(path, ROOT).href);

function script(path: string, args: string[], env: Record<string, string> = {}): Promise<{ code: number; out: string; err: string }> {
  const clean: Record<string, string | undefined> = { ...process.env, PAYONCE_BUILD: "test", ...env };
  for (const name of ["PAYER_SECRET", "PAYEE", "RECEIPT_CONTRACT", "PAYONCE_SECRET"]) if (!(name in env)) delete clean[name];
  return new Promise((resolve) => {
    execFile(process.execPath, [fileURLToPath(new URL(path, ROOT)), ...args], { env: clean }, (e, out, err) => resolve({ code: e ? Number(e.code) : 0, out, err }));
  });
}
const noSecret = (text: string) => expect((text.match(/S[A-Z2-7]{55}/g) ?? []).filter((s) => StrKey.isValidEd25519SecretSeed(s))).toEqual([]);

describe.concurrent("chaos.mjs and demo.mjs", () => {
  it.each(["scripts/live/chaos.mjs", "scripts/demo.mjs"])("%s --help needs nothing", async (path) => {
    const { code, out } = await script(path, ["--help"]);
    expect(code).toBe(0);
    expect(out).toMatch(/not any named project's\s+code/);
  });

  it.each(["scripts/live/chaos.mjs", "scripts/demo.mjs"])("%s refuses any network but testnet", async (path) => {
    const { code, err } = await script(path, [], { NETWORK_PASSPHRASE: Networks.PUBLIC, PAYER_SECRET: Keypair.random().secret() });
    expect(code).toBe(2);
    expect(err).toMatch(/not the testnet passphrase/);
  });

  it("chaos.mjs names missing or wrong variables and never repeats a value", async () => {
    expect((await script("scripts/live/chaos.mjs", [])).err).toMatch(/missing environment variable: PAYER_SECRET, RECEIPT_CONTRACT/);
    const typo = `${Keypair.random().secret().slice(0, -1)}!`;
    const { code, err } = await script("scripts/live/chaos.mjs", [], { PAYER_SECRET: typo, RECEIPT_CONTRACT: "x" });
    expect(code).toBe(2);
    expect(err).toMatch(/PAYER_SECRET is not a valid/);
    expect(err).not.toContain(typo.slice(0, 20));
  });

  it("chaos.mjs --dry-run runs to PASS and says what it is", async () => {
    const { code, out, err } = await script("scripts/live/chaos.mjs", ["--dry-run", "--payments", "3", "--scenarios", "S5a"]);
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(out.trim().split("\n").at(-1)).toBe("PASS chaos");
    expect(out).toContain("LOCAL DRY RUN");
    noSecret(out);
    const report = /report: (.*)\.md/.exec(out)?.[1] as string;
    expect(report).not.toContain("proof");
    expect(readFileSync(`${report}.md`, "utf8")).toContain("`node scripts/live/chaos.mjs --payments 3 --payers 3 --scenarios S5a --seed 20261225 --dry-run`");
    for (const end of [".md", ".json", ".manifest.json"]) rmSync(report + end);
  }, 60_000);

  it("demo.mjs --dry-run shows every recipient, the double payments and all hashes", async () => {
    const { code, out, err } = await script("scripts/demo.mjs", ["--dry-run"]);
    expect(err).toBe("");
    expect(code).toBe(0);
    expect(out.trim().split("\n").at(-1)).toBe("PASS demo");
    noSecret(out);
    const report = /data: +(.*)\.json/.exec(out)?.[1] as string;
    const data = JSON.parse(readFileSync(`${report}.json`, "utf8"));
    const paid = data.scenarios.flatMap((s: { runs: { transactions: { outcome: string; hash: string }[] }[] }) => s.runs.flatMap((r) => r.transactions)).filter((t: { outcome: string }) => t.outcome.startsWith("paid"));
    expect(paid.length).toBeGreaterThan(100); // 5 runs of 20 payments, and the naive sender's extra ones
    for (const t of paid) expect(out).toContain(t.hash);
    expect(out).toMatch(/^G[A-Z2-7]{55} +[23] !! +1 +1$/m);
    for (const end of [".md", ".json", ".manifest.json"]) rmSync(report + end);
  }, 100_000);
});

describe("the demo's receipt contract", () => {
  const setup = async (readReceipt: () => Promise<unknown>, output = "") => {
    const { findContract } = await load("scripts/demo.mjs");
    let deployed = 0;
    const id = findContract({ client: () => ({ readReceipt }), payer: "G", say: () => {}, sleep: async () => {}, deploy: async () => (deployed++, output) });
    return { id, deployed: () => deployed };
  };
  /** Testnet's own words for a contract that is not there, read on 24 Dec. */
  const MISSING = "RPC receipt simulation failed: HostError: Error(Storage, MissingValue)";
  const NEW = StrKey.encodeContract(Buffer.alloc(32, 9));

  it("is the project's own when it answers, even after an outage", async () => {
    const { RECEIPT_CONTRACT } = await load("chaos/run.mjs");
    let calls = 0;
    const { id, deployed } = await setup(async () => { if (++calls < 3) throw new Error("503"); return null; });
    expect(await id).toBe(RECEIPT_CONTRACT);
    expect(deployed()).toBe(0);
  });
  it("is a new one when the project's is gone", async () => {
    const { id, deployed } = await setup(() => Promise.reject(new Error(MISSING)), `wasm hash: ab\nreceipt contract: ${NEW}\n`);
    expect(await id).toBe(NEW);
    expect(deployed()).toBe(1);
  });
  it("is not replaced because of an outage", async () => {
    const { id, deployed } = await setup(() => Promise.reject(new Error("503")), `receipt contract: ${NEW}`);
    await expect(id).rejects.toThrow(/does not answer: 503/);
    expect(deployed()).toBe(0);
  });
  it("is an error when the deployment says nothing", async () => {
    await expect((await setup(() => Promise.reject(new Error(MISSING)))).id).rejects.toThrow(/did not report/);
  });
});

describe("README headline", () => {
  const README = "# x\n<!-- chaos-headline:start -->\nold\n<!-- chaos-headline:end -->\nrest\n";
  const audit = { expected: 2, paidOnce: 2, paidMoreThanOnce: 0, extraPayments: 0, missing: 0 };
  const data = {
    result: "PASS", error: null, startedAt: "2026-12-25T00:00:00Z", finishedAt: "x", options: { seed: "1" }, unexpected: [],
    scenarios: [{ id: "S1", crashes: 0, rules: { "*": { dropReply: 30 } }, runs: [{ sender: "classic", group: "S1 classic", protected: true, crashes: 0, killsPlanned: 0, faults: { dropReply: 1, http5xx: 0, delayed: 0, rewritten: 0 }, states: { CONFIRMED: 2 }, audit }] }],
  };

  it("replaces only the marked block", async () => {
    const { withHeadline } = await load("scripts/readme-headline.mjs");
    const text = withHeadline(README, data, "chaos-x.md");
    expect(text).toMatch(/^# x\n<!-- chaos-headline:start -->\n\*\*PayOnce: 2 payments, 0 double payments, 0 missing\*\*/);
    expect(text).toContain("Result: PASS. Report: [chaos-x.md](docs/proof/reports/chaos-x.md).");
    expect(text).not.toContain("old");
    expect(text.endsWith("<!-- chaos-headline:end -->\nrest\n")).toBe(true);
  });
  it.each([
    ["a dry run", { dryRun: "D" }, /dry run/],
    ["an unfinished run", { result: "INCOMPLETE", finishedAt: null }, /did not finish/],
    ["a run that broke", { result: "FAIL", error: "gone" }, /did not finish/],
  ])("refuses %s", async (_name, change, why) => {
    const { withHeadline } = await load("scripts/readme-headline.mjs");
    expect(() => withHeadline(README, { ...data, ...change }, "r")).toThrow(why);
  });
});

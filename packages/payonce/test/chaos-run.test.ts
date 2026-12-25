// The whole chaos run on the fake ledger: real worker processes, real kills, the fault proxy, account
// creation, the ledger audit over HTTP, and the report. Says nothing about testnet.

import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it, type TestContext } from "vitest";
import * as lib from "../src/index.js";
import { FAKE_CONTRACT, FakeRpc } from "./support/fake-rpc.js";
import { run as cli } from "../src/cli/run.js";
import { startWireRpc } from "./support/wire-rpc.js";

const ROOT = new URL("../../../", import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(path, ROOT).href);
const { chaosOptions, rerunFlags, runChaos } = await load("chaos/run.mjs");
const { headline, judge, toMarkdown } = await load("chaos/report.mjs");
const { createAccounts } = await load("chaos/accounts.mjs");
const { SCENARIOS, killPoints } = await load("chaos/scenarios/scenarios.mjs");

const FAST = { timeoutMs: 400, pollMs: 25, lockTtlMs: 600, retryWaitMs: 60, txSeconds: 1, callsPerSecond: 1000, maxRunMs: 60_000 };

async function run(test: TestContext, scenarios: string[], { payments = 6, payers = 3, seed = "1", ledgerMs = 100 } = {}) {
  const fake = new FakeRpc();
  const wire = await startWireRpc(fake, ledgerMs);
  const outDir = mkdtempSync(join(tmpdir(), "payonce-chaos-test-"));
  test.onTestFinished(async () => {
    await wire.stop();
    rmSync(outDir, { recursive: true, force: true });
  });
  const said: string[] = [];
  const result = await runChaos({
    lib, libraryUrl: new URL("packages/payonce/.test-build/index.js", ROOT).href, workerPath: fileURLToPath(new URL("chaos/batch-worker.mjs", ROOT)),
    rpcUrl: wire.url, horizonUrl: wire.url, funder: Keypair.random(), receiptContract: FAKE_CONTRACT,
    options: { payments, payers, scenarios, seed }, timing: FAST, outDir, command: "test", dryRun: "TEST on a fake ledger.", say: (l: string) => said.push(l),
  });
  return { ...result, fake, outDir, said };
}
type Run = { sender: string; protected: boolean; audit: Record<string, number>; states: Record<string, number>; crashes: number; faults: Record<string, number> };
const runs = (data: { scenarios: { runs: Run[] }[] }) => data.scenarios.flatMap((s) => s.runs);

describe.concurrent("chaos run on the fake ledger", () => {
  for (const id of Object.keys(SCENARIOS)) {
    it(`${id}: PayOnce pays every payment once wherever it is protected`, async (test) => {
      const { data, passed, files, outDir, said } = await run(test, [id]);
      expect(data.error).toBeNull();
      expect(data.failures).toEqual(id === "S5c" ? ["nothing here tests what PayOnce promises"] : []);
      expect(passed).toBe(id !== "S5c");
      expect(runs(data).map((r) => r.sender)).toEqual(SCENARIOS[id].senders);
      for (const r of runs(data).filter((x) => x.protected)) {
        expect(r.audit).toMatchObject({ expected: 6, paidOnce: 6, extraPayments: 0, missing: 0, unexpected: 0 });
        expect(r.states).toEqual({ CONFIRMED: 6 });
      }
      if (id === "S1") expect(runs(data)[0]?.audit.paidMoreThanOnce).toBeGreaterThan(0); // the naive sender
      if (id === "S4") expect(runs(data).map((r) => r.crashes)).toEqual([3, 3, 3]);
      if (id === "S5c") expect(runs(data).find((r) => r.sender === "classic")?.protected).toBe(false);

      // The files hold the run, and no secret key.
      const texts = readdirSync(outDir).map((f) => readFileSync(join(outDir, f), "utf8"));
      expect(texts).toHaveLength(3);
      for (const text of [...texts, said.join("\n")]) {
        expect((text.match(/S[A-Z2-7]{55}/g) ?? []).filter((s: string) => StrKey.isValidEd25519SecretSeed(s))).toEqual([]);
      }
      expect(JSON.parse(readFileSync(files.manifest, "utf8"))).toMatchObject({ complete: true, runId: data.runId });
    }, 300_000);
  }

  it("S4 makes every planned kill, even when all payments are in flight at once", async (test) => {
    const { data } = await run(test, ["S4"], { payments: 8, payers: 8 });
    expect(data.failures).toEqual([]);
    expect(runs(data).map((r) => r.crashes)).toEqual([3, 3, 3]);
  }, 300_000);

  it("payonce chaos and payonce audit run the same code, and agree", async (test) => {
    const wire = await startWireRpc(new FakeRpc(), 100);
    const cwd = mkdtempSync(join(tmpdir(), "payonce-chaos-test-"));
    test.onTestFinished(async () => { await wire.stop(); rmSync(cwd, { recursive: true, force: true }); });
    const lines: string[] = [];
    const io = {
      cwd, env: { PAYONCE_SECRET: Keypair.random().secret() }, out: (l: string) => lines.push(l), err: (l: string) => lines.push(l),
      chaos: { timing: FAST, libraryUrl: new URL("packages/payonce/.test-build/index.js", ROOT).href, workerPath: fileURLToPath(new URL("packages/payonce/.test-build/chaos-worker.js", ROOT)) },
    };
    const urls = ["--rpc-url", wire.url, "--horizon-url", wire.url];
    expect(await cli(["chaos", "--payments", "2", "--scenarios", "S5b", "--out", "r", ...urls], io), lines.join("\n")).toBe(0);
    expect(lines.at(-1)).toBe("PASS chaos");
    const manifest = readdirSync(join(cwd, "r")).find((f) => f.endsWith(".manifest.json")) as string;

    // The naive half of that run may have paid twice, so audit PayOnce's half on its own.
    const all = JSON.parse(readFileSync(join(cwd, "r", manifest), "utf8"));
    const expected = all.expected.filter((e: { mode: string }) => e.mode === "receipt");
    const receipts = { ...all, payers: [...new Set(expected.map((e: { payer: string }) => e.payer))], expected };
    writeFileSync(join(cwd, "receipt.json"), JSON.stringify(receipts));
    expect(await cli(["audit", "--manifest", "receipt.json", "--horizon-url", wire.url], io)).toBe(0);
    expect(lines.at(-1)).toMatch(/^PASS every expected payment/);

    const never = { ...receipts, complete: false, expected: [{ ...expected[0], businessKey: "never paid" }] };
    writeFileSync(join(cwd, "never.json"), JSON.stringify(never));
    expect(await cli(["audit", "--manifest", "never.json", "--horizon-url", wire.url], io)).toBe(1);
    expect(lines.join("\n")).toContain("MISSING  never paid");
  }, 180_000);

  it("keeps what it has when a later scenario breaks, and says it failed", async (test) => {
    const wire = await startWireRpc(new FakeRpc(), 100);
    const outDir = mkdtempSync(join(tmpdir(), "payonce-chaos-test-"));
    test.onTestFinished(async () => { await wire.stop().catch(() => {}); rmSync(outDir, { recursive: true, force: true }); });
    let stopped = false;
    const { data, passed, files } = await runChaos({
      lib: { ...lib, RpcClient: class extends lib.RpcClient { override send(x: string) { return stopped ? Promise.reject(new TypeError("gone")) : super.send(x); } override latestLedger() { return stopped ? Promise.reject(new TypeError("gone")) : super.latestLedger(); } } },
      libraryUrl: new URL("packages/payonce/.test-build/index.js", ROOT).href, workerPath: fileURLToPath(new URL("chaos/batch-worker.mjs", ROOT)),
      rpcUrl: wire.url, horizonUrl: wire.url, funder: Keypair.random(), receiptContract: FAKE_CONTRACT,
      options: { payments: 2, payers: 2, scenarios: ["S5b", "S3"], seed: "1" }, timing: FAST, outDir, command: "test", dryRun: "TEST",
      say: (l: string) => { if (l.startsWith("S3")) stopped = true; },
    });
    expect(passed).toBe(false);
    expect(data.error).toMatch(/gone/);
    const kept = JSON.parse(readFileSync(files.json, "utf8"));
    expect(kept.scenarios.map((s: { id: string }) => s.id)).toEqual(["S5b"]);
    expect(readFileSync(files.markdown, "utf8")).toMatch(/\*\*Result: FAIL\*\*[\s\S]*gone/);
  }, 300_000);

  it("a worker that cannot run is a failure, not a pass", async (test) => {
    const wire = await startWireRpc(new FakeRpc(), 50);
    const outDir = mkdtempSync(join(tmpdir(), "payonce-chaos-test-"));
    test.onTestFinished(async () => { await wire.stop(); rmSync(outDir, { recursive: true, force: true }); });
    const broken = join(outDir, "broken.mjs");
    writeFileSync(broken, "throw new Error('no such worker')");
    const { data, passed } = await runChaos({
      lib, libraryUrl: "", workerPath: broken, rpcUrl: wire.url, horizonUrl: wire.url, funder: Keypair.random(), receiptContract: FAKE_CONTRACT,
      options: { payments: 2, payers: 1, scenarios: ["S5b"], seed: "1" }, timing: FAST, outDir, command: "test", dryRun: "TEST", say: () => {},
    });
    expect(passed).toBe(false);
    expect(data.failures.join()).toMatch(/S5b receipt: .*no such worker/s);
    expect(data.failures.join()).toMatch(/S5b receipt: 2 missing/);
  }, 180_000);
});

describe("before the run", () => {
  const start = (balance: string, network = Networks.TESTNET) => async (test: TestContext) => {
    const wire = await startWireRpc(new FakeRpc(), 50);
    const horizon = createServer((req, res) => void res.end(JSON.stringify(req.url === "/" ? { network_passphrase: network } : { balances: [{ asset_type: "native", balance }] })));
    await new Promise<void>((r) => horizon.listen(0, "127.0.0.1", r));
    const outDir = mkdtempSync(join(tmpdir(), "payonce-chaos-test-"));
    test.onTestFinished(async () => { horizon.close(); await wire.stop(); rmSync(outDir, { recursive: true, force: true }); });
    const fake = { sent: 0 };
    class Client extends lib.RpcClient { override send(x: string) { fake.sent++; return super.send(x); } }
    const { data } = await runChaos({
      lib: { ...lib, RpcClient: Client }, libraryUrl: "", workerPath: "", rpcUrl: wire.url, horizonUrl: `http://127.0.0.1:${(horizon.address() as AddressInfo).port}`, funder: Keypair.random(),
      receiptContract: FAKE_CONTRACT, options: { payments: 100, payers: 10, scenarios: ["S1"], seed: "1" }, timing: FAST, outDir, command: "t", dryRun: "TEST", say: () => {},
    });
    expect(fake.sent).toBe(0);
    return data.error as string;
  };
  it("refuses a funding account with too little, and says how much it needs", async (test) => {
    expect(await start("50.0")(test)).toMatch(/needs about \d+ testnet XLM/);
  });
  it("refuses a Horizon on another network", async (test) => {
    expect(await start("10000.0", Networks.PUBLIC)(test)).toMatch(/not on testnet/);
  });
});

describe("throwaway accounts", () => {
  const accounts = (n: number) => Array.from({ length: n }, () => ({ address: Keypair.random().publicKey(), amount: "1" }));
  const ledgers = (fake: FakeRpc) => { const t = setInterval(() => fake.advance(1), 5); return () => clearInterval(t); };

  it("are created 100 at a time, through lost replies", async () => {
    const fake = new FakeRpc();
    const stop = ledgers(fake);
    fake.script("send", { kind: "timeout", delivered: true }).script("getTx", { kind: "http5xx", delivered: false });
    expect(await createAccounts({ client: fake, funder: Keypair.random(), pollMs: 10 }, accounts(150))).toHaveLength(2);
    stop();
    expect(fake.history().map((t) => t.status)).toEqual(["SUCCESS", "SUCCESS"]);
  });
  it("are tried again when the transaction expired unseen", async () => {
    const fake = new FakeRpc();
    const stop = ledgers(fake);
    let blocked = true;
    let looks = 0;
    const client = { ...bind(fake), send: (x: string) => (blocked ? Promise.reject(new Error("lost")) : fake.send(x)), accountSequence: async (a: string) => { blocked = ++looks < 2; return fake.accountSequence(a); } };
    await createAccounts({ client, funder: Keypair.random(), pollMs: 10, ledgerWindow: 3 }, accounts(1));
    stop();
    expect(looks).toBe(2);
    expect(fake.history()).toHaveLength(1);
  });
  it("give an error, not an endless wait, when the server goes silent", async () => {
    const fake = new FakeRpc();
    const client = { ...bind(fake), getTx: () => Promise.reject(new Error("down")) };
    await expect(createAccounts({ client, funder: Keypair.random(), pollMs: 1 }, accounts(1))).rejects.toThrow(/stopped answering/);
  });
  const bind = (f: FakeRpc) => ({ send: f.send.bind(f), getTx: f.getTx.bind(f), latestLedger: f.latestLedger.bind(f), accountSequence: f.accountSequence.bind(f) });
});

describe("options", () => {
  it("has the full set by default and a small one for --quick, which explicit flags beat", () => {
    expect(chaosOptions({})).toEqual({ payments: 100, payers: 10, scenarios: ["S1", "S2", "S3", "S4", "S5a", "S5b", "S5c"], seed: "20261225" });
    expect(chaosOptions({ quick: true })).toEqual({ payments: 20, payers: 20, scenarios: ["S1", "S5b"], seed: "20261225" });
    expect(chaosOptions({ quick: true, payments: "4", scenarios: "S4, S5a" })).toMatchObject({ payments: 4, payers: 4, scenarios: ["S4", "S5a"] });
    expect(rerunFlags(chaosOptions({ quick: true }))).toBe("--payments 20 --payers 20 --scenarios S1,S5b --seed 20261225");
  });
  it.each([[{ payments: "0" }], [{ payments: "1e2" }], [{ payers: "34" }], [{ scenarios: "S9" }], [{ scenarios: "toString" }], [{ seed: "a b" }]])("refuses %o", (flags) => {
    expect(() => chaosOptions(flags)).toThrow();
  });
  it("kills once in each part of the batch, the same for the same seed", () => {
    const points: number[] = killPoints("s", 3, 90);
    expect(points).toEqual(killPoints("s", 3, 90));
    points.forEach((p: number, i: number) => { expect(p).toBeGreaterThan(30 * i); expect(p).toBeLessThanOrEqual(30 * (i + 1)); });
  });
});

describe("report", () => {
  const faults = { calls: 9, dropReply: 3, http5xx: 0, delayed: 0, rewritten: 0, upstreamErrors: 0, upstreamRefused: 0 };
  const make = (sender: string, group: string, audit: object, more: object = {}) => ({
    sender, group, protected: sender !== "naive", payments: 2, seconds: 1, faults, crashes: 0, killsPlanned: 0, restarts: 0, states: { CONFIRMED: 2 }, attention: [], error: null, transactions: [],
    audit: { expected: 2, paidOnce: 2, paidMoreThanOnce: 0, extraPayments: 0, missing: 0, unexpected: 0, failedTransactions: 0, ...audit }, ...more,
  });
  const report = (...rs: ReturnType<typeof make>[]) => ({
    runId: "chaos-x", result: "PASS", failures: [], error: null, command: "c", receiptContract: "C", startedAt: "2026-12-25T00:00:00Z", finishedAt: "2026-12-25T00:01:00Z",
    options: { payments: 2, payers: 1, seed: "1" }, timing: { timeoutMs: 1 }, amount: "0.01", setup: ["ab"], unexpected: [] as object[],
    scenarios: [{ id: "S1", title: "t", rules: { "*": { dropReply: 30 } }, workers: "one", seed: "1:S1", crashes: 0, runs: rs }],
  });

  it("passes when only the naive sender double-paid", () => {
    const data = report(make("naive", "S1 naive", { paidOnce: 1, paidMoreThanOnce: 1, extraPayments: 2 }), make("classic", "S1 classic", {}));
    expect(judge(data)).toEqual({ failures: [], result: "PASS" });
    expect(headline(data)).toContain("**PayOnce: 2 payments, 0 double payments, 0 missing**");
    expect(headline(data)).toContain("deliberately naive example (not any named project's code) made 2 payments and paid 1 of them more than once (2 extra payments; 0 missing)");
  });
  it.each([
    ["a double payment", { paidOnce: 1, paidMoreThanOnce: 1 }, {}, /1 paid more than once/],
    ["a missing payment", { paidOnce: 1, missing: 1 }, {}, /1 missing/],
    ["a payment it did not report", {}, { states: { CONFIRMED: 1, NEEDS_ATTENTION: 1 } }, /only 1 of 2/],
    ["a worker error", {}, { error: "boom" }, /boom/],
    ["faults that never happened", {}, { faults: { ...faults, dropReply: 0 } }, /no fault was injected/],
    ["a kill that never happened", {}, { crashes: 2, killsPlanned: 3 }, /2 of 3 planned kills happened/],
  ])("fails on %s", (_name, audit, more, why) => {
    const { result, failures } = judge(report(make("receipt", "S1 receipt", audit, more)));
    expect(result).toBe("FAIL");
    expect(failures.join()).toMatch(why);
  });
  it("fails on a payment nobody asked for, unless the naive sender made it", () => {
    const data = report(make("classic", "S1 classic", {}));
    data.unexpected.push({ payer: "P", recipient: "R", stroops: "1", why: "w", hash: "h" });
    expect(judge(data, []).result).toBe("FAIL");
    expect(judge(data, ["P"]).result).toBe("PASS");
  });
  it("reports the documented limit without judging it, and never hides it from the headline", () => {
    const unsafe = make("classic", "S5c classic", { paidOnce: 0, paidMoreThanOnce: 2, extraPayments: 2 }, { protected: false });
    const data = report(make("classic", "S1 classic", {}), unsafe);
    expect(judge(data).result).toBe("PASS");
    expect(headline(data)).toMatch(/Documented limit.*2 of 2 payments landed more than once/);
    expect(headline(data)).toContain("**PayOnce: 2 payments, 0 double payments");
    // On its own it tests nothing that PayOnce promises, so it must not end in PASS.
    expect(judge(report(unsafe))).toEqual({ result: "FAIL", failures: ["nothing here tests what PayOnce promises"] });
  });
  it("marks unfinished and dry runs", () => {
    const data = { ...report(make("classic", "S1 classic", {})), result: "INCOMPLETE", dryRun: "LOCAL DRY RUN." };
    expect(toMarkdown(data)).toMatch(/> \*\*LOCAL DRY RUN\.\*\*[\s\S]*has not finished/);
    expect(toMarkdown(data)).not.toContain("stellar.expert");
  });
});

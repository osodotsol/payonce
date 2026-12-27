// The live crash, race, expiry and fault scripts, run end to end without a network: real processes,
// real kills, SQLite files and the fault proxy, against the fake ledger behind a local RPC server.
// Proves the scripts and the recovery logic. Only a run on testnet says anything about testnet.

import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Keypair, Networks } from "@stellar/stellar-sdk";
import { describe, expect, it, type TestContext } from "vitest";
import * as lib from "../src/index.js";
import { FAKE_CONTRACT, FakeRpc } from "./support/fake-rpc.js";
import { FEE, startWireRpc } from "./support/wire-rpc.js";

const ROOT = new URL("../../../", import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(path, ROOT).href);
const { newReport, passes, recordingServer, toPaid } = await load("scripts/live/lib.mjs");
const { CRASH_POINTS, instrument } = await load("chaos/points.mjs");

const payer = Keypair.random();
const PAYEE = Keypair.random().publicKey();
const START = 1_000_000_0000000n;

/** Cleans up through the test's own context: the global hook would pick any of the concurrent tests. */
async function world(test: TestContext, name: string, ledgerMs = 60) {
  const fake = new FakeRpc();
  const wire = await startWireRpc(fake, ledgerMs);
  const workDir = mkdtempSync(join(tmpdir(), "payonce-chaos-"));
  test.onTestFinished(async () => {
    await wire.stop();
    rmSync(workDir, { recursive: true, force: true });
  });

  const calls: { method: string; worker?: string }[] = [];
  const report = newReport(name, () => {});
  /** Set to list payments that never happened, or hide ones that did. */
  const tamper = { operations: (ops: ReturnType<typeof toPaid>[]) => ops };
  const listed = () => tamper.operations(wire.operations().map(toPaid));
  const native = (n: bigint) => [{ asset_type: "native", balance: `${n / 10_000_000n}.${(n % 10_000_000n).toString().padStart(7, "0")}` }];
  const horizon = {
    latestLedger: async () => fake.ledger,
    account: async (id: string) => {
      const landed = listed();
      const paid = landed.filter((o) => o.successful).reduce((sum: bigint, o) => sum + o.units, 0n);
      const balance = id === PAYEE ? START + paid : START - paid - FEE * BigInt(landed.length);
      return { sequence: await fake.accountSequence(payer.publicKey()), balances: native(balance) };
    },
    lastOperation: async () => String(listed().length),
    operationsSince: async (_id: string, cursor: string) => listed().filter((o) => Number(o.id) > Number(cursor)),
    transaction: async (hash: string) => ({ hash, successful: listed().find((o) => o.hash === hash)?.successful, fee_charged: String(FEE), max_fee: "5100" }),
  };
  const ctx = {
    lib, report, calls, horizon, workDir, rpcUrl: wire.url, server: recordingServer(calls, wire.url),
    connect: (url: string, timeoutMs: number) => recordingServer(calls, url, timeoutMs),
    library: new URL("packages/payonce/.test-build/index.js", ROOT).href,
    workerEnv: { ...process.env, PAYER_SECRET: payer.secret() },
    artifact: (suffix: string) => join(workDir, suffix),
    passphrase: Networks.TESTNET, payer: payer.publicKey(), payee: PAYEE, receiptContract: FAKE_CONTRACT, runId: "test",
    signer: { publicKey: payer.publicKey(), sign: (tx: Parameters<lib.Signer["sign"]>[0]) => (tx.sign(payer), tx) },
    sleep: (ms: number) => new Promise((r) => setTimeout(r, ms / 100)),
    engineOptions: { pollMs: 20 } as Record<string, number>, timeoutMs: 150,
  };
  return { ctx, report, fake, tamper, run: async () => (await load(`scripts/live/${name}.mjs`)).scenario(ctx) };
}

const failures = (report: { data: { checks: { ok: boolean }[] } }) => report.data.checks.filter((c) => !c.ok);

// Each scenario has its own ledger, folder and processes, and mostly waits, so they run side by side.
describe.concurrent("live chaos scenarios on the fake ledger", () => {
  for (const mode of ["classic", "receipt"]) {
    it(`crash-recovery, ${mode} mode: killed at each of the 5 points, every payment is made once`, async (test) => {
      const { ctx, report, run, fake } = await world(test, "crash-recovery");
      Object.assign(ctx, { modes: [mode], timeoutMs: 5000, engineOptions: { pollMs: 20, lockTtlMs: 300 } });
      await run();
      expect(failures(report)).toEqual([]);
      expect(passes(report.data, null)).toBe(true);
      const cases = report.data.observations.cases as { label: string; killed: { point: string } }[];
      expect(cases.map((c) => c.label)).toEqual(Object.entries(CRASH_POINTS).map(([p, f]) => `${mode} ${f} ${p}`));
      expect(fake.history().filter((t) => t.status === "SUCCESS")).toHaveLength(5);
      // The workers' calls are part of the evidence.
      for (const mark of ["first process", "second process"]) expect(ctx.calls.some((c) => c.worker?.endsWith(mark))).toBe(true);
      // Reports hold everything the workers said, so none of it may contain the key.
      expect(JSON.stringify([report.data, ctx.calls], (_k, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain(payer.secret());
    }, 300_000);
  }

  it("race-receipt: both servers confirm, one pays, and the blocked duplicate is on the ledger", async (test) => {
    const { ctx, report, run, fake } = await world(test, "race-receipt", 250);
    ctx.timeoutMs = 5000;
    // In race 2 both servers sign first and send later. On a busy machine that gap can outlast 15 of these short ledgers (3.75 s):
    // B's transaction then expires unsent and never reaches the ledger (F-64). So there B keeps trying for longer than this test
    // may take. Race 1 keeps the short window, because its loser has to wait until the window has closed.
    const raceOneDone = () => "race 1, same sequence number" in report.data.observations;
    Object.defineProperty(ctx, "engineOptions", { get: () => ({ pollMs: 20, ledgerWindow: raceOneDone() ? 2_000 : 15 }) });
    await run();
    expect(raceOneDone()).toBe(true); // the name above is still the one the script uses
    expect(failures(report)).toEqual([]);
    expect(passes(report.data, null)).toBe(true);
    expect(fake.history().filter((t) => t.status === "SUCCESS")).toHaveLength(2);
    expect(report.data.observations["the blocked duplicate"]).toMatchObject({ resultCode: "invokeHostFunctionTrapped", feeCharged: "100" });
  }, 180_000);

  it("expiry: the lost transaction is proven dead, replaced, and paid once", async (test) => {
    const { report, run, fake } = await world(test, "expiry", 100);
    await run();
    expect(failures(report)).toEqual([]);
    expect(passes(report.data, null)).toBe(true);
    expect(report.data.observations["receipt, reply to an expired transaction"]).toEqual({ status: "ERROR", resultCode: "txTooLate" });
    expect(fake.history()).toHaveLength(2);
  }, 180_000);

  it("proxy-faults: ten payments through lost replies, 503s and false replies, each made once", async (test) => {
    const { ctx, report, run, fake } = await world(test, "proxy-faults", 100);
    await run();
    expect(failures(report)).toEqual([]);
    expect(passes(report.data, null)).toBe(true);
    expect(fake.history().filter((t) => t.status === "SUCCESS")).toHaveLength(10);
    const log = readFileSync(ctx.artifact("proxy-receipt.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(log.some((e) => e.faults.includes("dropReply") && e.method === "sendTransaction")).toBe(true);
  }, 300_000);

  it("mcp-agent: the real server process, a repeated tool call and a restart make one payment", async (test) => {
    const { ctx, report, run, fake } = await world(test, "mcp-agent", 100);
    Object.assign(ctx, {
      keypair: payer, horizonUrl: ctx.rpcUrl,
      serverArgs: ["--import", new URL("./support/use-test-build.mjs", import.meta.url).href, fileURLToPath(new URL("packages/payonce/.test-build/mcp.js", ROOT))],
    });
    await run();
    expect(failures(report)).toEqual([]);
    expect(passes(report.data, null)).toBe(true);
    expect(fake.history()).toHaveLength(1);
    expect(report.data.transactions).toHaveLength(1);
    expect(JSON.stringify(report.data, (_k, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain(payer.secret());
  }, 180_000);

  type Operations = { id: string; hash: string }[];
  const wrongLedgers: [string, (ops: Operations) => Operations][] = [
    ["paid twice", (ops) => [...ops, ...ops.slice(-1).map((o) => ({ ...o, id: "99", hash: "f".repeat(64) }))]],
    ["not paid at all", (ops) => ops.slice(0, -1)],
  ];
  for (const [name, change] of wrongLedgers) {
    it(`reports a payment that Horizon shows as ${name}`, async (test) => {
      const { report, run, tamper } = await world(test, "expiry", 100);
      tamper.operations = change as unknown as typeof tamper.operations;
      await run();
      const labels = failures(report).map((c) => (c as unknown as { label: string }).label);
      expect(labels).toContain("Horizon: the receipt payment was paid exactly once");
      expect(labels).not.toContain("Horizon: the classic payment was paid exactly once");
      expect(passes(report.data, null)).toBe(false);
    }, 180_000);
  }

  it("one lost connection while counting does not waste the run", async (test) => {
    const { ctx, report, run } = await world(test, "expiry", 100);
    const real = ctx.server.getLatestLedger.bind(ctx.server);
    let lost = 0;
    ctx.server.getLatestLedger = async () => (lost++ ? real() : Promise.reject(new Error("fetch failed")));
    await run();
    expect(lost).toBeGreaterThan(1);
    expect(passes(report.data, null)).toBe(true);
  }, 180_000);

  it("a worker that is not killed where it should be is a failure, not a pass", async (test) => {
    const { ctx } = await world(test, "crash-recovery");
    const { startWorker } = await load("chaos/run-worker.mjs");
    const base = { library: ctx.library, rpcUrl: ctx.rpcUrl, timeoutMs: 5000, mode: "classic", engine: { pollMs: 20 }, action: "pay" };
    const payment = { key: "k", to: PAYEE, asset: "native", amount: "1" };
    const alive = await startWorker({ ...base, payment, dbFile: join(ctx.workDir, "a.sqlite"), events: join(ctx.workDir, "a.jsonl"), crashAt: "nowhere" }, { env: ctx.workerEnv }).done;
    expect(alive).toMatchObject({ code: 0, diedAt: null, error: null, result: { state: "CONFIRMED" } });
    const broken = await startWorker({ ...base, payment: { ...payment, amount: "-1" }, dbFile: join(ctx.workDir, "b.sqlite"), events: join(ctx.workDir, "b.jsonl"), crashAt: "after-send" }, { env: ctx.workerEnv }).done;
    expect(broken).toMatchObject({ code: 1, diedAt: null, error: expect.stringMatching(/amount/) });
    expect(existsSync(join(ctx.workDir, "a.sqlite"))).toBe(true);
  }, 180_000);
});

describe("reading payments from Horizon", () => {
  it("understands real testnet records: a payment, a contract transfer and a failed payment", () => {
    const { records } = JSON.parse(readFileSync(new URL("evidence/horizon-operations.json", ROOT), "utf8"));
    const payee = "GCED3DX7CGVXJNZYUJY23Z7PWJBZ7PNDQRS6S4UBLM3K5LRZCDL63G6N";
    expect(records.map(toPaid)).toMatchObject([
      { type: "payment", successful: true, to: payee, units: 1_0000000n, key: null, ledger: 6417482 },
      { type: "invoke_host_function", successful: true, to: payee, units: 1_0000000n, key: "79b3eb4589631222e0ef7612ce33627c6e6a624d857f29d135e2c565765e4818", ledger: 6417571 },
      { type: "payment", successful: false, units: 1_0000000n, key: null, ledger: 6417575 },
    ]);
  });
});

describe("instrument", () => {
  it("still reaches after-send when the reply is lost, since the transaction may have arrived", async () => {
    const seen: unknown[] = [];
    const { rpc } = instrument({ store: {}, rpc: { send: () => Promise.reject(new Error("timeout")) }, reach: (...a: unknown[]) => seen.push(a) });
    await expect(rpc.send("AAAA")).rejects.toThrow("timeout");
    expect(seen).toEqual([["before-send", { signedXdr: "AAAA" }], ["after-send", { replyLost: true }]]);
  });

  const intent = { key: new Uint8Array(32), businessKey: "k", mode: "classic", payer: "p", to: "t", asset: "native", amount: "1", state: lib.State.INTENT_SAVED, createdAt: 1, updatedAt: 1 } as lib.Intent;

  it("reports a write only after its transaction has committed", () => {
    const inner = new lib.MemoryStore();
    const seen: [string, boolean][] = [];
    const { store } = instrument({ store: inner, rpc: {}, reach: (p: string) => seen.push([p, inner.get(intent.key) !== null]) });
    store.transaction(() => {
      store.createIntent(intent);
      store.transaction(() => store.setState(intent.key, lib.State.SIGNED));
      expect(seen).toEqual([["before-intent-saved", false]]);
    });
    expect(seen).toEqual([["before-intent-saved", false], ["after-intent-saved", true]]);
  });

  it("reports nothing for a transaction that was rolled back", () => {
    const seen: string[] = [];
    const { store } = instrument({ store: new lib.MemoryStore(), rpc: {}, reach: (p: string) => seen.push(p) });
    expect(() => store.transaction(() => { store.createIntent(intent); throw new Error("no"); })).toThrow("no");
    store.transaction(() => {});
    expect(seen).toEqual(["before-intent-saved"]);
  });
});

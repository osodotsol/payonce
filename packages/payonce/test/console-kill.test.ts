// scripts/live/console-kill.mjs on a pretend testnet: the real console process, really killed. Proves the
// script's logic, and that it can fail; only a real run says anything about testnet.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import * as lib from "../src/index.js";
import { FakeRpc } from "./support/fake-rpc.js";
import { startWireRpc } from "./support/wire-rpc.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(`../../../${path}`, import.meta.url).href);
const RECIPIENTS = 6;

/** Runs the scenario. `onLine` sees every line the script prints, and may interfere. */
async function run(onLine: (line: string, ctx: { url: string; payer: Keypair; list: () => { address: string; amount: string }[] }) => Promise<void> | void = () => {}) {
  const [{ scenario }, { newReport, passes }, { friendbotAccount }] = await Promise.all([load("scripts/live/console-kill.mjs"), load("scripts/live/lib.mjs"), load("chaos/accounts.mjs")]);
  const world = await startWireRpc(new FakeRpc(), 100);
  const workDir = mkdtempSync(join(tmpdir(), "payonce-console-kill-test-"));
  const waiting: (Promise<void> | void)[] = [];
  try {
    const payer: Keypair = await friendbotAccount(world.url);
    const list = () => (JSON.parse(readFileSync(join(workDir, "console-data", "batch.json"), "utf8")) as { rows: { address: string; amount: string }[] }).rows;
    const report = newReport("console-kill", () => {});
    await scenario({
      lib, report, keypair: payer, payer: payer.publicKey(), passphrase: Networks.TESTNET, rpcUrl: world.url, horizonUrl: world.url,
      say: (line: string) => waiting.push(onLine(line, { url: world.url, payer, list })),
      server: new rpc.Server(world.url, { allowHttp: true }), workDir, runId: "test", recipients: RECIPIENTS,
      sleep: (ms: number) => new Promise((r) => setTimeout(r, ms)), watchMs: 20, patienceMs: 150_000,
      nodeArgs: ["--import", new URL("./support/use-test-build.mjs", import.meta.url).href],
      workerEnv: { ...process.env, PAYER_SECRET: payer.secret() }, consoleEnv: { POLL_MS: "25", LOCK_TTL_MS: "600" },
    });
    await Promise.all(waiting);
    const { data } = report;
    return { data, passed: passes(data, null) as boolean, failed: data.checks.filter((c: { ok: boolean }) => !c.ok).map((c: { label: string }) => c.label.slice(0, 2)) as string[], secret: payer.secret() };
  } finally {
    await world.stop();
    rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

describe("the live console script on a pretend testnet", () => {
  it("passes when the killed console pays everyone once, and records what verify needs", async () => {
    const { data, passed, failed, secret } = await run();
    expect(failed).toEqual([]);
    expect(passed).toBe(true);
    expect(data.checks.map((c: { label: string }) => c.label.slice(0, 2))).toEqual(["R1", "R2", "R3", "R4", "R5", "R6"]);
    const before = data.observations["Horizon before the restart"];
    expect(before.paidOnce).toBeGreaterThan(0);
    expect(before.paidOnce).toBeLessThan(RECIPIENTS);
    expect(data.observations["Horizon after paying the same list again"]).toMatchObject({ expected: RECIPIENTS, paidOnce: RECIPIENTS, missing: 0, paidMoreThanOnce: 0, otherPayments: 0 });
    expect(data.transactions.filter((t: { status: string }) => t.status === "SUCCESS")).toHaveLength(RECIPIENTS + 1); // and the one that created the accounts
    for (const t of data.transactions) expect(t).toMatchObject({ hash: expect.stringMatching(/^[0-9a-f]{64}$/), ledger: expect.any(Number) });
    expect(JSON.stringify(data)).not.toContain(secret);
  }, 300_000);

  it("fails when a recipient is paid a second time, whoever sent it", async () => {
    const { passed, failed } = await run((line, { url, payer, list }) => {
      if (!line.includes("Horizon after the restart")) return;
      const [row] = list();
      const intruder = lib.createPayOnce({
        rpc: new lib.RpcClient({ rpcUrl: url, networkPassphrase: Networks.TESTNET, server: new rpc.Server(url, { allowHttp: true }) }),
        networkPassphrase: Networks.TESTNET, store: new lib.MemoryStore(), mode: "classic", pollMs: 25, namespace: "intruder",
        signer: { publicKey: payer.publicKey(), sign: (tx) => (tx.sign(payer), tx) },
      });
      return intruder.pay({ key: "again", to: row!.address, asset: "native", amount: row!.amount }).then(() => undefined);
    });
    expect(passed).toBe(false);
    expect(failed).toContain("R4");
  }, 300_000);
});

// scripts/live/token-kill.mjs on a pretend testnet: a payout in an issued asset, the console process really killed. Proves
// the script's logic, and that it can fail; only a real run says anything about testnet.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Asset, Keypair, Networks, rpc } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import * as lib from "../src/index.js";
import { FAKE_CONTRACT, FakeRpc } from "./support/fake-rpc.js";
import { startWireRpc } from "./support/wire-rpc.js";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (path: string): Promise<any> => import(/* @vite-ignore */ new URL(`../../../${path}`, import.meta.url).href);
const RECIPIENTS = 12; // more than fit into one transaction of trustlines

async function run(over: Record<string, unknown> = {}) {
  const [{ scenario }, { newReport, passes }, { friendbotAccount }] = await Promise.all([load("scripts/live/token-kill.mjs"), load("scripts/live/lib.mjs"), load("chaos/accounts.mjs")]);
  const world = await startWireRpc(new FakeRpc(), 100);
  const workDir = mkdtempSync(join(tmpdir(), "payonce-token-kill-test-"));
  try {
    const payer: Keypair = await friendbotAccount(world.url);
    const report = newReport("token-kill", () => {});
    await scenario({
      lib, report, keypair: payer, payer: payer.publicKey(), passphrase: Networks.TESTNET, rpcUrl: world.url, horizonUrl: world.url, say: () => {},
      server: new rpc.Server(world.url, { allowHttp: true }), workDir, runId: "test", recipients: RECIPIENTS, receiptContract: FAKE_CONTRACT,
      sleep: (ms: number) => new Promise((r) => setTimeout(r, ms)), watchMs: 20, patienceMs: 150_000,
      nodeArgs: ["--import", new URL("./support/use-test-build.mjs", import.meta.url).href],
      workerEnv: { ...process.env, PAYER_SECRET: payer.secret() }, consoleEnv: { POLL_MS: "25", LOCK_TTL_MS: "600" }, ...over,
    });
    const { data } = report;
    data.result = passes(data, null) ? "PASS" : "FAIL";
    const failed = data.checks.filter((c: { ok: boolean }) => !c.ok).map((c: { label: string }) => c.label.slice(0, 2)) as string[];
    return { data: { ...data, payer: payer.publicKey(), network: Networks.TESTNET, receiptContract: FAKE_CONTRACT }, failed };
  } finally {
    await world.stop();
    rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
}

describe("the live token script on a pretend testnet", () => {
  it("passes when the killed console pays everyone once in the token, and verify accepts the report", async () => {
    const { data, failed } = await run();
    expect(failed).toEqual([]);
    expect(data.checks.map((c: { label: string }) => c.label.slice(0, 2))).toEqual(["R1", "R2", "R3", "R4", "R5", "R6", "R7", "R8"]);
    const { token } = data.observations;
    const [code, issuer] = token.asset.split(":");
    expect(code).toBe("TUSD");
    expect(token.label).toMatch(/a USDC-style test token we issued\. It is not USDC/);
    expect(token.contract).toBe(new Asset(code, issuer).contractId(Networks.TESTNET));
    // Accounts, issuer, the payer's trustline, two sets of trustlines, the first tokens and the contract; then the payments.
    expect(data.transactions).toHaveLength(7 + RECIPIENTS);
    expect(JSON.stringify(data)).not.toMatch(/(?<![A-Z2-7])S[A-Z2-7]{55}(?![A-Z2-7])/);

    const { checkTokenKill } = await load("scripts/verify.mjs");
    expect(checkTokenKill(data)).toMatchObject({ problems: [], counted: { expected: RECIPIENTS, paidOnce: RECIPIENTS, missing: 0 } });
  }, 300_000);

  it("fails when a receipt in the contract does not fit its payment", async () => {
    class OtherReceipts extends lib.RpcClient {
      override async readReceipt(payer: string, key: Uint8Array) {
        const receipt = await super.readReceipt(payer, key);
        return receipt && { ...receipt, amount: "1" };
      }
    }
    const { data, failed } = await run({ lib: { ...lib, RpcClient: OtherReceipts } });
    expect(failed).toEqual(["R8"]);
    expect(data.result).toBe("FAIL");
  }, 300_000);

  it("needs receipt mode", async () => {
    await expect(run({ receiptContract: undefined })).rejects.toThrow("needs receipt mode");
  });
});

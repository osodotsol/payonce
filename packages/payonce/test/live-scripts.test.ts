// The live smoke scripts, run against the fake ledger. Proves their logic, not the network: only a
// real run on testnet can test the assumptions they list.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Keypair, Networks, SorobanDataBuilder, nativeToScVal, scValToNative, xdr, type Transaction } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import * as lib from "../src/index.js";
import { FAKE_CONTRACT, FakeRpc, NATIVE_SAC } from "./support/fake-rpc.js";

const DIR = new URL("../../../scripts/live/", import.meta.url);
const path = (name: string) => fileURLToPath(new URL(`${name}.mjs`, DIR));
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- plain JavaScript modules
const load = (name: string): Promise<any> => import(/* @vite-ignore */ new URL(`${name}.mjs`, DIR).href);

const NAMES = ["smoke-classic", "smoke-receipt", "smoke-failed", "crash-recovery", "race-receipt", "expiry", "proxy-faults", "console-kill", "token-kill"] as const;
const payer = Keypair.random();
const PAYEE = Keypair.random().publicKey();

/** The SDK server and Horizon, as thin layers over FakeRpc's ledger. */
async function world(name: string) {
  const { newReport } = await load("lib");
  const fake = new FakeRpc();
  fake.ledgersPerLookup = 1;
  if (name === "smoke-failed") fake.failNextLanding("paymentNoDestination");

  const calls: { method: string; params: { transaction?: string }; response?: unknown }[] = [];
  const paidTo = new Map<string, bigint>();
  const hashes: string[] = [];
  const server = {
    sendTransaction: async (tx: Transaction) => {
      calls.push({ method: "sendTransaction", params: { transaction: tx.toXdr() } });
      const hash = lib.txHashHex(tx);
      if (!hashes.includes(hash)) hashes.push(hash);
      fake.track(hash, new Uint8Array(32)); // one key per run, so any will do
      return fake.send(tx.toXdr());
    },
    getTransaction: async (hash: string) => {
      const { resultCode, ...rest } = { resultCode: "", ...(await fake.getTx(hash)) };
      const failed = { type: "txFailed", value: [{ type: "opInner", value: { type: "payment", value: { type: resultCode } } }] };
      return { ...rest, resultXdr: { result: resultCode === "txSuccess" ? { type: resultCode } : failed } };
    },
    getLatestLedger: async () => ({ sequence: await fake.latestLedger() }),
    getLedgerEntries: async () => ({
      entries: [{ val: { type: "account", value: { seqNum: BigInt(await fake.accountSequence(payer.publicKey())) } } }],
    }),
    simulateTransaction: async (tx: Transaction) => {
      const params = { transaction: tx.toXdr() };
      const op = tx.operations[0] as unknown as { func: { value: { args: xdr.ScVal[] } } };
      const { args } = op.func.value;
      let sim: Record<string, unknown>;
      if (args.length === 2) {
        // receipt(payer, key)
        const receipt = await fake.readReceipt(payer.publicKey(), scValToNative(args[1] as xdr.ScVal) as Uint8Array);
        const retval = receipt
          ? nativeToScVal(
              { ...receipt, amount: BigInt(receipt.amount) },
              { type: { token: ["symbol", "address"], to: ["symbol", "address"], amount: ["symbol", "i128"], ledger: ["symbol", "u32"] } },
            )
          : xdr.ScVal.scvVoid();
        sim = { id: "1", latestLedger: fake.ledger, events: [], _parsed: true, transactionData: new SorobanDataBuilder(), minResourceFee: "1", result: { auth: [], retval } };
      } else {
        sim = (await fake.simulate(tx)) as unknown as Record<string, unknown>;
      }
      calls.push({ method: "simulateTransaction", params, response: { result: { minResourceFee: sim.minResourceFee } } });
      return sim;
    },
  };
  const horizon = {
    latestLedger: async () => (fake.advance(1), fake.ledger),
    account: async (id: string) => {
      const sequence = await fake.accountSequence(payer.publicKey());
      if (id !== payer.publicKey() && id !== PAYEE) return null;
      // Balances come from the transactions that landed, not from what the library reports.
      let balance = 100_0000000n;
      if (id === PAYEE) for (const h of hashes) if ((await fake.getTx(h)).status === "SUCCESS") balance += 1_0000000n + (paidTo.get("extra") ?? 0n);
      const digits = balance.toString().padStart(8, "0");
      return { sequence, balances: [{ asset_type: "native", balance: `${digits.slice(0, -7)}.${digits.slice(-7)}` }] };
    },
  };
  const report = newReport(name, () => {});
  const ctx = {
    lib, report, calls, server, horizon, payer: payer.publicKey(), payee: PAYEE, receiptContract: FAKE_CONTRACT,
    passphrase: Networks.TESTNET, rpcUrl: "https://rpc.invalid", runId: "test", nativeTokenId: () => NATIVE_SAC,
    signer: { publicKey: payer.publicKey(), sign: (tx: Transaction) => (tx.sign(payer), tx) },
    sleep: async () => {}, engineOptions: { pollMs: 0 },
  };
  return { ctx, report, fake, paidTo };
}

describe("live smoke scenarios on the fake ledger", () => {
  it.each([
    ["smoke-classic", ["accountSequence"]],
    ["smoke-receipt", ["accountSequence", "baseFee", "ledgerBounds", "receiptShape", "simulationError"]],
    ["smoke-failed", ["accountSequence", "failedDecode"]],
  ])("%s passes and tests the assumptions it claims to", async (name, tested) => {
    const { passes, assumptionLines } = await load("lib");
    const { ctx, report } = await world(name);
    await (await load(name)).scenario(ctx);
    expect(report.data.checks.filter((c: { ok: boolean }) => !c.ok)).toEqual([]);
    expect(Object.keys(report.data.assumptions).sort()).toEqual(tested);
    expect(passes(report.data, null)).toBe(true);
    expect(assumptionLines(report.data).filter((l: string) => l.includes("HELD"))).toHaveLength(tested.length);
    expect(report.data.transactions).toHaveLength(1);
    expect(report.data.transactions[0].hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("fails when the payee's balance is wrong", async () => {
    const { passes } = await load("lib");
    for (const name of ["smoke-classic", "smoke-receipt"]) {
      const { ctx, report, paidTo } = await world(name);
      paidTo.set("extra", 1_0000000n); // as if it had been paid twice
      await (await load(name)).scenario(ctx);
      expect(report.data.checks.filter((c: { ok: boolean }) => !c.ok)).toMatchObject([{ label: expect.stringMatching(/exactly 1 XLM/) }]);
      expect(passes(report.data, null)).toBe(false);
    }
  });

  it("reports a broken assumption as a failure", async () => {
    const { passes, assumptionLines } = await load("lib");
    const { ctx, report } = await world("smoke-failed");
    const real = ctx.server.getTransaction;
    ctx.server.getTransaction = async (hash) => {
      const r = await real(hash);
      return { ...r, resultXdr: { result: { type: "txFailed" } } } as unknown as Awaited<ReturnType<typeof real>>; // no operation detail
    };
    await (await load("smoke-failed")).scenario(ctx);
    expect(assumptionLines(report.data).join("\n")).toContain("BROKE  FAILED result decodes");
    expect(passes(report.data, null)).toBe(false);
  });

  it("an error, or no checks at all, is never a pass", async () => {
    const { passes, newReport } = await load("lib");
    const { data } = newReport("x", () => {});
    expect(passes(data, null)).toBe(false);
    data.checks.push({ label: "a", ok: true });
    expect(passes(data, null)).toBe(true);
    expect(passes(data, "boom")).toBe(false);
  });
});

describe("live script safety", () => {
  const bare = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PAYER_SECRET|PAYEE|RECEIPT_CONTRACT|NETWORK_PASSPHRASE)$/.test(k)));
  /** Run a script for real, up to the point where it would first use the network. */
  const run = (name: string, env: Record<string, string>, ...args: string[]) =>
    new Promise<{ status: number | null; out: string }>((resolve) => {
      const child = spawn(process.execPath, [path(name), ...args], { env: { ...bare, ...env } as NodeJS.ProcessEnv });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("close", (status) => resolve({ status, out }));
    });

  it("--help works for every script without any environment", async () => {
    const results = await Promise.all(NAMES.map((name) => run(name, {}, "--help")));
    results.forEach((r, i) => expect(r).toMatchObject({ status: 0, out: expect.stringMatching(new RegExp(`^${NAMES[i]}:[^]*PAYER_SECRET`)) }));
  }, 90_000);

  it("every script refuses another network, before it looks at anything else", async () => {
    const results = await Promise.all(NAMES.map((name) => run(name, { NETWORK_PASSPHRASE: Networks.PUBLIC })));
    for (const r of results) expect(r).toMatchObject({ status: 2, out: expect.stringMatching(/refusing to run/) });
  }, 90_000);

  it("names missing or bad variables without echoing the secret", async () => {
    const secret = Keypair.random().secret();
    const good = { PAYER_SECRET: secret, PAYEE, RECEIPT_CONTRACT: FAKE_CONTRACT };
    const [none, badSecret, badContract, toSelf] = await Promise.all([
      run("smoke-receipt", {}),
      run("smoke-receipt", { ...good, PAYER_SECRET: `${secret}X` }),
      run("smoke-receipt", { ...good, RECEIPT_CONTRACT: "nope" }),
      run("smoke-receipt", { ...good, PAYEE: Keypair.fromSecret(secret).publicKey() }),
    ]);
    expect(none).toMatchObject({ status: 2, out: expect.stringMatching(/missing environment variable: PAYER_SECRET, PAYEE, RECEIPT_CONTRACT/) });
    expect(badSecret).toMatchObject({ status: 2, out: expect.stringMatching(/not a valid Stellar secret key/) });
    expect(badContract).toMatchObject({ status: 2, out: expect.stringMatching(/not a valid contract address/) });
    expect(toSelf).toMatchObject({ status: 2, out: expect.stringMatching(/must not be the payer/) });
    for (const { out } of [badSecret, badContract, toSelf]) expect(out).not.toContain(secret);
  }, 90_000);

  it("refuses to output a secret key, ours or any other", async () => {
    const { assertNoSecret } = await load("lib");
    const secret = Keypair.random().secret();
    expect(() => assertNoSecret(`{"a":"${secret}"}`, secret)).toThrow(/secret/);
    expect(() => assertNoSecret(`{"a":"${Keypair.random().secret()}"}`, secret)).toThrow(/secret/);
    expect(() => assertNoSecret(`{"payer":"${PAYEE}"}`, secret)).not.toThrow();
  });
});

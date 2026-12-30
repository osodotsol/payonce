import { Asset, Keypair, Networks, SorobanDataBuilder, Transaction, TransactionBuilder, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { intentKey } from "../src/key.js";
import { txHashHex } from "../src/stellar.js";
import {
  InvalidPayment,
  SimulationFailed,
  buildClassicPayment,
  buildReceiptPayment,
  signTx,
  toUnits,
  type BuildContext,
  type KeyedPaymentParams,
  type ReceiptPaymentParams,
  type Signer,
} from "../src/tx.js";
import { FAKE_CONTRACT, FakeRpc, NATIVE_SAC } from "./support/fake-rpc.js";

const payer = Keypair.random();
const to = Keypair.random().publicKey();
const issuer = Keypair.random().publicKey();
const ctx: BuildContext = { networkPassphrase: Networks.TESTNET, sequence: "100", latestLedger: 1000 };
const classic: KeyedPaymentParams = { payer: payer.publicKey(), to, asset: "native", amount: "10000000", key: intentKey("test", "k") };
const receipt: ReceiptPaymentParams = { ...classic, receiptContract: FAKE_CONTRACT };
const signer: Signer = { publicKey: payer.publicKey(), sign: (tx) => (tx.sign(payer), tx) };

/** Re-read the transaction from its bytes, so tests check what would actually be sent. */
const reparse = (tx: Transaction) => TransactionBuilder.fromXdr(tx.toXdr(), Networks.TESTNET) as Transaction;

function expectLedgerExpiryOnly(tx: Transaction, maxLedger: number) {
  expect(tx.ledgerBounds).toEqual({ minLedger: 0, maxLedger });
  expect(tx.timeBounds?.maxTime ?? "0").toBe("0"); // 0 means no time limit
}

describe("buildClassicPayment", () => {
  it("expires by ledger only, 60 ledgers out by default (D4)", () => {
    const built = buildClassicPayment(classic, ctx);
    expect(built).toMatchObject({ builtAtLedger: 1000, maxLedger: 1060 });
    expectLedgerExpiryOnly(reparse(built.tx), 1060);
  });

  it("uses the configured ledger window and the next sequence number", () => {
    const { tx } = buildClassicPayment(classic, { ...ctx, ledgerWindow: 5 });
    expectLedgerExpiryOnly(reparse(tx), 1005);
    expect(tx.sequence).toBe("101");
  });

  it("pays native and issued assets", () => {
    const native = reparse(buildClassicPayment(classic, ctx).tx).operations;
    expect(native).toHaveLength(1);
    expect(native[0]).toMatchObject({ type: "payment", destination: to, amount: "1.0000000" });
    const issued = reparse(buildClassicPayment({ ...classic, asset: `USDC:${issuer}` }, ctx).tx).operations[0];
    expect(issued).toMatchObject({ type: "payment", asset: new Asset("USDC", issuer) });
  });

  it.each([
    ["1", "0.0000001"],
    ["12345678", "1.2345678"],
    ["9223372036854775807", "922337203685.4775807"],
  ])("converts %s units to %s exactly", (amount, decimal) => {
    expect(reparse(buildClassicPayment({ ...classic, amount }, ctx).tx).operations[0]).toMatchObject({ amount: decimal });
  });
});

describe("a classic transaction belongs to one payment (F-66)", () => {
  it("carries the intent key as its memo, on the wire too", () => {
    const { memo } = reparse(buildClassicPayment(classic, ctx).tx);
    expect(memo.type).toBe("hash");
    expect(Buffer.from(memo.value as Uint8Array)).toEqual(Buffer.from(classic.key));
  });

  it("two keys with the same details never give the same transaction, and one key always does", () => {
    const hashOf = (key: Uint8Array) => txHashHex(buildClassicPayment({ ...classic, key }, ctx).tx);
    const [one, two] = [intentKey("ns", "invoice-1"), intentKey("ns", "invoice-2")];
    expect(hashOf(one)).not.toBe(hashOf(two));
    expect(hashOf(one)).toBe(hashOf(intentKey("ns", "invoice-1")));
    expect(hashOf(one)).not.toBe(hashOf(intentKey("other", "invoice-1")));
  });

  it.each([["of 31 bytes", new Uint8Array(31)], ["as hex", "ab".repeat(16) as unknown as Uint8Array], ["left out", undefined as unknown as Uint8Array]])("refuses a key %s", (_name, key) => {
    expect(() => buildClassicPayment({ ...classic, key }, ctx)).toThrow(InvalidPayment);
  });

  it("receipt mode has no memo: the key is an argument of the call", async () => {
    expect(reparse((await buildReceiptPayment(receipt, ctx, new FakeRpc())).tx).memo.type).toBe("none");
  });
});

describe("buildReceiptPayment", () => {
  it("keeps the ledger bounds through simulation and assembly", async () => {
    const built = await buildReceiptPayment(receipt, ctx, new FakeRpc());
    expect(built).toMatchObject({ builtAtLedger: 1000, maxLedger: 1060 });
    const tx = reparse(built.tx);
    expectLedgerExpiryOnly(tx, 1060);
    // Prove it is the assembled transaction: inclusion fee 100 + simulated resource fee 5000.
    expect(tx.fee).toBe("5100");
    expect(tx.sequence).toBe("101");
  });

  it("calls pay(payer, token, to, amount, key) on the receipt contract", async () => {
    const op = reparse((await buildReceiptPayment(receipt, ctx, new FakeRpc())).tx).operations[0];
    if (op?.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeInvokeContract") throw new Error("not a contract call");
    const args = op.func.value.args.map((a) => scValToNative(a) as unknown);
    expect(args.slice(0, 4)).toEqual([payer.publicKey(), NATIVE_SAC, to, 10_000_000n]);
    expect(Buffer.from(args[4] as Uint8Array)).toEqual(Buffer.from(receipt.key));
  });

  it("reports AlreadyPaid from simulation and builds nothing", async () => {
    const simulate = vi.fn().mockResolvedValue({ id: "1", latestLedger: 1, events: [], _parsed: true, error: "HostError: Error(Contract, #1)" });
    const failure = await buildReceiptPayment(receipt, ctx, { simulate }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(SimulationFailed);
    expect((failure as SimulationFailed).contractError).toBe(1);
  });

  it("has no contract error number for other simulation failures", () => {
    expect(new SimulationFailed("HostError: Error(Budget, ExceededLimit)").contractError).toBeNull();
  });

  it("accepts a contract as the recipient", async () => {
    await expect(buildReceiptPayment({ ...receipt, to: FAKE_CONTRACT }, ctx, new FakeRpc())).resolves.toBeDefined();
  });

  it("assembles when the simulation asks for a restore", async () => {
    const data = new SorobanDataBuilder().setResourceFee(7000);
    const sim = {
      id: "1", latestLedger: 1, events: [], _parsed: true, transactionData: data, minResourceFee: "7000",
      result: { auth: [], retval: xdr.ScVal.scvVoid() }, restorePreamble: { minResourceFee: "1", transactionData: data },
    } as rpc.Api.SimulateTransactionRestoreResponse;
    const { tx } = await buildReceiptPayment(receipt, ctx, { simulate: () => Promise.resolve(sim) });
    expectLedgerExpiryOnly(reparse(tx), 1060);
  });
});

describe("validation happens before simulation and signing", () => {
  const bad: [string, Partial<ReceiptPaymentParams>][] = [
    ["payer is not an address", { payer: "GNOPE" }],
    ["payer is a secret key", { payer: Keypair.random().secret() }],
    ["recipient is not an address", { to: "" }],
    ["amount is zero", { amount: "0" }],
    ["amount is negative", { amount: "-1" }],
    ["amount is a decimal", { amount: "1.5" }],
    ["amount is in exponent form", { amount: "1e7" }],
    ["amount has a leading zero", { amount: "01" }],
    ["amount has whitespace", { amount: "1\n" }],
    ["amount is empty", { amount: "" }],
    ["amount is a number", { amount: 5 as unknown as string }],
    ["amount is too large", { amount: (2n ** 127n).toString() }],
    ["asset has no issuer", { asset: "USDC" }],
    ["asset issuer is invalid", { asset: "USDC:GNOPE" }],
    ["asset code is too long", { asset: `ABCDEFGHIJKLM:${issuer}` }],
  ];

  it.each(bad)("both modes reject: %s", async (_name, change) => {
    const simulate = vi.fn();
    expect(() => buildClassicPayment({ ...classic, ...change }, ctx)).toThrow(InvalidPayment);
    await expect(buildReceiptPayment({ ...receipt, ...change }, ctx, { simulate })).rejects.toThrow(InvalidPayment);
    expect(simulate).not.toHaveBeenCalled();
  });

  it.each([
    ["key of 31 bytes", { key: new Uint8Array(31) }],
    ["key of 33 bytes", { key: new Uint8Array(33) }],
    ["key as hex", { key: "ab".repeat(16) as unknown as Uint8Array }],
    ["receipt contract that is an account", { receiptContract: to }],
  ])("receipt mode rejects a %s", async (_name, change) => {
    await expect(buildReceiptPayment({ ...receipt, ...change }, ctx, new FakeRpc())).rejects.toThrow(InvalidPayment);
  });

  it("classic mode rejects a contract recipient and more than int64", () => {
    expect(() => buildClassicPayment({ ...classic, to: FAKE_CONTRACT }, ctx)).toThrow(InvalidPayment);
    expect(() => buildClassicPayment({ ...classic, amount: (2n ** 63n).toString() }, ctx)).toThrow(InvalidPayment);
  });

  it.each([0, -1, 1.5, NaN, 2 ** 32])("rejects ledgerWindow %s", (ledgerWindow) => {
    expect(() => buildClassicPayment(classic, { ...ctx, ledgerWindow })).toThrow(InvalidPayment);
  });
});

describe("toUnits", () => {
  it.each([
    ["25.00", "250000000"],
    ["25", "250000000"],
    ["0.0000001", "1"],
    ["922337203685.4775807", "9223372036854775807"],
  ])("%s is %s", (decimal, units) => expect(toUnits(decimal)).toBe(units));

  it.each(["", "0", "0.0", "-1", "1.", ".5", "01", "1e3", "1,000", "1.00000001", " 1", "1\n", 5 as unknown as string])(
    "rejects %j",
    (bad) => expect(() => toUnits(bad)).toThrow(InvalidPayment),
  );
});

describe("signTx", () => {
  it("returns the bytes, hash and ledgers to save before sending (R2)", async () => {
    const built = buildClassicPayment(classic, ctx);
    const signed = await signTx(built, signer);
    const tx = TransactionBuilder.fromXdr(signed.signedXdr, Networks.TESTNET) as Transaction;
    expect(tx.signatures).toHaveLength(1);
    expect(signed).toMatchObject({ txHash: Buffer.from(tx.hash()).toString("hex"), builtAtLedger: 1000, maxLedger: 1060 });
    expect(JSON.stringify(signed)).not.toContain(payer.secret());
  });

  it("refuses a signer for another account, before asking it to sign", async () => {
    const sign = vi.fn();
    await expect(signTx(buildClassicPayment(classic, ctx), { publicKey: to, sign })).rejects.toThrow(InvalidPayment);
    expect(sign).not.toHaveBeenCalled();
  });

  it("refuses a signer that swaps the transaction or does not sign it", async () => {
    const other = buildClassicPayment({ ...classic, amount: "99" }, ctx).tx;
    const swap: Signer = { publicKey: payer.publicKey(), sign: () => (other.sign(payer), other) };
    await expect(signTx(buildClassicPayment(classic, ctx), swap)).rejects.toThrow(/changed the transaction/);
    await expect(signTx(buildClassicPayment(classic, ctx), { publicKey: payer.publicKey(), sign: (tx) => tx })).rejects.toThrow(/did not add a signature/);
  });
});

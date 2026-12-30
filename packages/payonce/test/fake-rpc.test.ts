import { Keypair, Networks } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { RpcUnavailable, judgeNotFound } from "../src/client.js";
import { intentKey } from "../src/key.js";
import { buildClassicPayment, buildReceiptPayment, signTx, type SignedTx } from "../src/tx.js";
import { FAKE_CONTRACT, FakeRpc, Killed, NATIVE_SAC } from "./support/fake-rpc.js";

const payer = Keypair.random();
const to = Keypair.random().publicKey();
const key = intentKey("test", "k");
const signer = { publicKey: payer.publicKey(), sign: (tx: Parameters<typeof signTx>[0]["tx"]) => (tx.sign(payer), tx) };

async function classicTx(rpc: FakeRpc, amount = "5", ledgerWindow = 10): Promise<SignedTx> {
  const ctx = { networkPassphrase: Networks.TESTNET, sequence: await rpc.accountSequence(payer.publicKey()), latestLedger: await rpc.latestLedger(), ledgerWindow };
  const signed = await signTx(buildClassicPayment({ key, payer: payer.publicKey(), to, asset: "native", amount }, ctx), signer);
  rpc.track(signed.txHash, key);
  return signed;
}

async function receiptTx(rpc: FakeRpc, sequence?: string): Promise<SignedTx> {
  const ctx = { networkPassphrase: Networks.TESTNET, sequence: sequence ?? (await rpc.accountSequence(payer.publicKey())), latestLedger: await rpc.latestLedger() };
  return signTx(await buildReceiptPayment({ payer: payer.publicKey(), to, asset: "native", amount: "5", receiptContract: FAKE_CONTRACT, key }, ctx, rpc), signer);
}

describe("FakeRpc", () => {
  it("replays the 23 Dec spike: resent bytes land once, and landed looks like TRY_AGAIN_LATER", async () => {
    const rpc = new FakeRpc();
    const tx = await classicTx(rpc);
    expect(await rpc.send(tx.signedXdr)).toEqual({ status: "PENDING" });
    expect(await rpc.send(tx.signedXdr)).toEqual({ status: "DUPLICATE" });
    expect((await rpc.getTx(tx.txHash)).status).toBe("NOT_FOUND");
    rpc.advance();
    expect(await rpc.send(tx.signedXdr)).toEqual({ status: "TRY_AGAIN_LATER" });
    rpc.advance();
    expect(await rpc.getTx(tx.txHash)).toMatchObject({ status: "SUCCESS", ledger: 1001, resultCode: "txSuccess" });
    expect(rpc.paidCount(key)).toBe(1);
  });

  it("replays the 24 Dec spike: an expired transaction is refused and never lands", async () => {
    const rpc = new FakeRpc();
    const tx = await classicTx(rpc, "5", 2);
    rpc.advance(3);
    expect(await rpc.send(tx.signedXdr)).toEqual({ status: "ERROR", resultCode: "txTooLate" });
    rpc.advance();
    expect((await rpc.getTx(tx.txHash)).status).toBe("NOT_FOUND");
    expect(rpc.landedCount(key)).toBe(0);
  });

  it.each(["timeout", "http5xx"] as const)("%s: the request may or may not have got through", async (kind) => {
    const rpc = new FakeRpc().script("send", { kind, delivered: false }, { kind, delivered: true });
    const tx = await classicTx(rpc);
    await expect(rpc.send(tx.signedXdr)).rejects.toThrow(RpcUnavailable);
    rpc.advance();
    expect(rpc.paidCount(key)).toBe(0);
    await expect(rpc.send(tx.signedXdr)).rejects.toThrow(RpcUnavailable);
    rpc.advance();
    expect(rpc.paidCount(key)).toBe(1);
  });

  it.each([
    ["DUPLICATE", undefined],
    ["TRY_AGAIN_LATER", undefined],
    ["ERROR", "txInternalError"],
  ] as const)("can reply %s while the transaction lands anyway", async (status, resultCode) => {
    const rpc = new FakeRpc().script("send", { kind: "reply", status, resultCode, delivered: true });
    const tx = await classicTx(rpc);
    expect((await rpc.send(tx.signedXdr)).status).toBe(status);
    rpc.advance();
    expect(rpc.paidCount(key)).toBe(1);
  });

  it("kills the caller before or after the network has the transaction", async () => {
    const rpc = new FakeRpc().killAt("before:send");
    const tx = await classicTx(rpc);
    await expect(rpc.send(tx.signedXdr)).rejects.toThrow(Killed);
    expect(rpc.received).toHaveLength(0);
    rpc.killAt("after:send");
    await expect(rpc.send(tx.signedXdr)).rejects.toThrow(Killed);
    rpc.advance();
    expect(rpc.paidCount(key)).toBe(1);
  });

  it("kills at a custom point, on the nth visit", () => {
    const rpc = new FakeRpc().killAt("after:save", 2);
    expect(() => rpc.reach("after:save")).not.toThrow();
    expect(() => rpc.reach("after:save")).toThrow(Killed);
    expect(() => rpc.reach("after:save")).not.toThrow();
  });

  it("counts two different transactions for one key as a double payment", async () => {
    const rpc = new FakeRpc();
    for (const amount of ["5", "6"]) {
      await rpc.send((await classicTx(rpc, amount)).signedXdr);
      rpc.advance();
    }
    expect(rpc.paidCount(key)).toBe(2);
  });

  it("refuses to count while a landed payment has no key", async () => {
    const rpc = new FakeRpc();
    const ctx = { networkPassphrase: Networks.TESTNET, sequence: "100", latestLedger: 1000 };
    await rpc.send((await signTx(buildClassicPayment({ key, payer: payer.publicKey(), to, asset: "native", amount: "5" }, ctx), signer)).signedXdr);
    rpc.advance();
    expect(() => rpc.paidCount(key)).toThrow(/no intent key/);
  });

  it("rejects a used sequence number", async () => {
    const rpc = new FakeRpc();
    const [a, b] = [await classicTx(rpc, "5"), await classicTx(rpc, "6")];
    await rpc.send(a.signedXdr);
    rpc.advance();
    expect(await rpc.send(b.signedXdr)).toEqual({ status: "ERROR", resultCode: "txBadSeq" });
  });

  it("receipt mode: of two racing transactions one pays and one fails on-chain", async () => {
    const rpc = new FakeRpc();
    const [a, b] = [await receiptTx(rpc, "100"), await receiptTx(rpc, "101")];
    await rpc.send(a.signedXdr);
    rpc.advance();
    await rpc.send(b.signedXdr);
    rpc.advance();
    expect(await rpc.getTx(b.txHash)).toMatchObject({ status: "FAILED", resultCode: "invokeHostFunctionTrapped" });
    expect([rpc.landedCount(key), rpc.paidCount(key)]).toEqual([2, 1]);
    expect(await rpc.readReceipt(payer.publicKey(), key)).toEqual({ token: NATIVE_SAC, to, amount: "5", ledger: 1001 });
    await expect(receiptTx(rpc)).rejects.toMatchObject({ contractError: 1 });
  });

  it("can fail a payment on-chain with a chosen code", async () => {
    const rpc = new FakeRpc().failNextLanding("paymentNoTrust");
    const tx = await classicTx(rpc);
    await rpc.send(tx.signedXdr);
    rpc.advance();
    expect(await rpc.getTx(tx.txHash)).toMatchObject({ status: "FAILED", resultCode: "paymentNoTrust" });
    expect(rpc.paidCount(key)).toBe(0);
  });

  it("a lagging lookup node never makes a landed payment look dead", async () => {
    const rpc = new FakeRpc();
    const tx = await classicTx(rpc, "5", 1);
    await rpc.send(tx.signedXdr);
    rpc.advance(5); // landed at 1001, maxLedger 1001
    rpc.lookupLag = 5;
    const seen = await rpc.getTx(tx.txHash);
    expect(seen).toMatchObject({ status: "NOT_FOUND", latestLedger: 1000 });
    expect(judgeNotFound(tx, seen)).toEqual({ kind: "alive" });
    // Judging the same lookup by a separate latestLedger() call would have been wrong.
    expect(judgeNotFound(tx, { ...seen, latestLedger: await rpc.latestLedger() }).kind).not.toBe("alive");
  });

  it("forgets transactions older than its history, which is not proof of death (F13)", async () => {
    const rpc = new FakeRpc({ retention: 20 });
    const tx = await classicTx(rpc);
    await rpc.send(tx.signedXdr);
    rpc.advance(50);
    const seen = await rpc.getTx(tx.txHash);
    expect(seen.status).toBe("NOT_FOUND");
    expect(judgeNotFound(tx, seen, 1040)).toEqual({ kind: "outsideHistory" });
    expect(rpc.paidCount(key)).toBe(1);
  });

  it("closes ledgers as lookups are made, when asked", async () => {
    const rpc = new FakeRpc();
    rpc.ledgersPerLookup = 1;
    const tx = await classicTx(rpc);
    await rpc.send(tx.signedXdr);
    expect((await rpc.getTx(tx.txHash)).status).toBe("NOT_FOUND");
    expect((await rpc.getTx(tx.txHash)).status).toBe("SUCCESS");
  });
});

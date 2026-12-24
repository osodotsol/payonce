import { Asset, Keypair, Networks, Operation, SorobanDataBuilder, TransactionBuilder, Account, nativeToScVal, rpc, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { AccountNotFound, RpcClient, RpcUnavailable, judgeNotFound, type RpcServerLike } from "../src/client.js";
import { intentKey } from "../src/key.js";
import { FAKE_CONTRACT, NATIVE_SAC } from "./support/fake-rpc.js";

const HASH = "ab".repeat(32);
const KEY = intentKey("test", "k");
const payer = Keypair.random();

function client(server: Partial<RpcServerLike>, receiptContract: string | undefined = FAKE_CONTRACT) {
  const unexpected = () => Promise.reject(new Error("unexpected RPC call"));
  const stub = {
    sendTransaction: unexpected,
    getTransaction: unexpected,
    getLatestLedger: unexpected,
    getLedgerEntries: unexpected,
    simulateTransaction: unexpected,
    ...server,
  } as RpcServerLike;
  return new RpcClient({ rpcUrl: "https://rpc.invalid", networkPassphrase: Networks.TESTNET, receiptContract, server: stub });
}

function signedXdr(): string {
  const tx = new TransactionBuilder(new Account(payer.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: payer.publicKey(), asset: Asset.native(), amount: "1" }))
    .setTimeout(0)
    .build();
  tx.sign(payer);
  return tx.toXdr();
}

describe("judgeNotFound (R4, F05, F06, F13)", () => {
  const attempt = { builtAtLedger: 1000, maxLedger: 1060 };
  const seen = (latestLedger: number, oldestLedger = 1) => ({ latestLedger, oldestLedger });

  it("is alive up to and including maxLedger", () => {
    expect(judgeNotFound(attempt, seen(1000))).toEqual({ kind: "alive" });
    expect(judgeNotFound(attempt, seen(1060))).toEqual({ kind: "alive" });
  });

  it("never declares dead on one observation, however late", () => {
    expect(judgeNotFound(attempt, seen(1061))).toEqual({ kind: "expiredOnce", firstSeenAt: 1061 });
    expect(judgeNotFound(attempt, seen(5000))).toEqual({ kind: "expiredOnce", firstSeenAt: 5000 });
  });

  it("is dead only when the second observation is at least one ledger later", () => {
    expect(judgeNotFound(attempt, seen(1061), 1061)).toEqual({ kind: "expiredOnce", firstSeenAt: 1061 });
    expect(judgeNotFound(attempt, seen(1062), 1061)).toEqual({ kind: "dead" });
  });

  it("does not count a first observation that was still in bounds", () => {
    expect(judgeNotFound(attempt, seen(1061), 1060)).toEqual({ kind: "expiredOnce", firstSeenAt: 1061 });
  });

  it("a lagging node cannot confirm death", () => {
    expect(judgeNotFound(attempt, seen(1059), 1061)).toEqual({ kind: "alive" });
    expect(judgeNotFound(attempt, seen(1062), 1065)).toEqual({ kind: "expiredOnce", firstSeenAt: 1065 });
  });

  it("needs history for every ledger it could have landed in", () => {
    // F-12: oldestLedger > builtAtLedger means NOT_FOUND proves nothing.
    expect(judgeNotFound(attempt, seen(9000, 1000), 8000)).toEqual({ kind: "dead" });
    expect(judgeNotFound(attempt, seen(9000, 1001), 8000)).toEqual({ kind: "outsideHistory" });
    expect(judgeNotFound(attempt, seen(9000, 2000), 8000)).toEqual({ kind: "outsideHistory" });
  });
});

describe("RpcClient.send", () => {
  it.each(["PENDING", "DUPLICATE", "TRY_AGAIN_LATER"] as const)("passes %s through as a hint", async (status) => {
    const c = client({ sendTransaction: vi.fn().mockResolvedValue({ status }) });
    expect(await c.send(signedXdr())).toEqual({ status });
  });

  it("submits exactly the bytes it was given (R5)", async () => {
    const sendTransaction = vi.fn().mockResolvedValue({ status: "PENDING" });
    const bytes = signedXdr();
    await client({ sendTransaction }).send(bytes);
    expect(sendTransaction.mock.calls[0]?.[0].toXdr()).toBe(bytes);
  });

  it("includes the result code on ERROR", async () => {
    const c = client({ sendTransaction: vi.fn().mockResolvedValue({ status: "ERROR", errorResult: { result: { type: "txBadSeq" } } }) });
    expect(await c.send(signedXdr())).toEqual({ status: "ERROR", resultCode: "txBadSeq" });
  });

  it("wraps transport errors", async () => {
    const c = client({ sendTransaction: vi.fn().mockRejectedValue(new Error("socket hang up")) });
    await expect(c.send(signedXdr())).rejects.toThrow(RpcUnavailable);
  });
});

describe("RpcClient.getTx", () => {
  const range = { latestLedger: 500, oldestLedger: 10 };

  it("returns NOT_FOUND with the ledger range from the same response", async () => {
    const getLatestLedger = vi.fn();
    const c = client({ getTransaction: vi.fn().mockResolvedValue({ status: "NOT_FOUND", ...range }), getLatestLedger });
    expect(await c.getTx(HASH)).toEqual({ status: "NOT_FOUND", ...range });
    expect(getLatestLedger).not.toHaveBeenCalled();
  });

  it("returns the ledger and code on SUCCESS and FAILED", async () => {
    const ok = client({ getTransaction: vi.fn().mockResolvedValue({ status: "SUCCESS", ledger: 42, ...range, resultXdr: { result: { type: "txSuccess" } } }) });
    expect(await ok.getTx(HASH)).toEqual({ status: "SUCCESS", ledger: 42, resultCode: "txSuccess", ...range });

    const resultXdr = { result: { type: "txFailed", value: [{ type: "opInner", value: { type: "payment", value: { type: "paymentNoTrust" } } }] } };
    const failed = client({ getTransaction: vi.fn().mockResolvedValue({ status: "FAILED", ledger: 43, ...range, resultXdr }) });
    expect(await failed.getTx(HASH)).toEqual({ status: "FAILED", ledger: 43, resultCode: "paymentNoTrust", ...range });
  });

  it("throws on an unrecognised status or a transport error, never NOT_FOUND", async () => {
    await expect(client({ getTransaction: vi.fn().mockResolvedValue({ status: "WAT", ...range }) }).getTx(HASH)).rejects.toThrow(RpcUnavailable);
    await expect(client({ getTransaction: vi.fn().mockRejectedValue({ code: -32603, message: "boom" }) }).getTx(HASH)).rejects.toThrow(/boom/);
  });

  it("rejects a malformed hash before calling the RPC", async () => {
    const getTransaction = vi.fn();
    await expect(client({ getTransaction }).getTx("173,227,177")).rejects.toThrow(/64 lowercase hex/);
    expect(getTransaction).not.toHaveBeenCalled();
  });
});

describe("RpcClient.readReceipt", () => {
  const simulated = (retval: xdr.ScVal) =>
    ({ id: "1", latestLedger: 5, events: [], _parsed: true, transactionData: new SorobanDataBuilder(), minResourceFee: "1", result: { auth: [], retval } }) as rpc.Api.SimulateTransactionSuccessResponse;

  it("decodes a receipt", async () => {
    const retval = nativeToScVal(
      { token: NATIVE_SAC, to: payer.publicKey(), amount: 10_000_000n, ledger: 77 },
      { type: { token: ["symbol", "address"], to: ["symbol", "address"], amount: ["symbol", "i128"], ledger: ["symbol", "u32"] } },
    );
    const c = client({ simulateTransaction: vi.fn().mockResolvedValue(simulated(retval)) });
    expect(await c.readReceipt(payer.publicKey(), KEY)).toEqual({ token: NATIVE_SAC, to: payer.publicKey(), amount: "10000000", ledger: 77 });
  });

  it("refuses a receipt without a token, from a contract deployed before F-24", async () => {
    const retval = nativeToScVal(
      { to: payer.publicKey(), amount: 10_000_000n, ledger: 77 },
      { type: { to: ["symbol", "address"], amount: ["symbol", "i128"], ledger: ["symbol", "u32"] } },
    );
    const read = client({ simulateTransaction: vi.fn().mockResolvedValue(simulated(retval)) }).readReceipt(payer.publicKey(), KEY);
    await expect(read).rejects.toThrow(/does not record the token/);
    await expect(read).rejects.not.toThrow(RpcUnavailable);
  });

  it("returns null when the contract says there is none", async () => {
    const c = client({ simulateTransaction: vi.fn().mockResolvedValue(simulated(xdr.ScVal.scvVoid())) });
    expect(await c.readReceipt(payer.publicKey(), KEY)).toBeNull();
  });

  it("throws rather than returning null when it cannot tell (R6)", async () => {
    const failed = { id: "1", latestLedger: 5, events: [], _parsed: true, error: "HostError: missing contract" };
    await expect(client({ simulateTransaction: vi.fn().mockResolvedValue(failed) }).readReceipt(payer.publicKey(), KEY)).rejects.toThrow(RpcUnavailable);
    await expect(client({ simulateTransaction: vi.fn().mockRejectedValue(new Error("timeout")) }).readReceipt(payer.publicKey(), KEY)).rejects.toThrow(RpcUnavailable);
  });

  it("needs a contract and a 32-byte key", async () => {
    const noContract = new RpcClient({ rpcUrl: "https://rpc.invalid", networkPassphrase: Networks.TESTNET });
    await expect(noContract.readReceipt(payer.publicKey(), KEY)).rejects.toThrow(/receiptContract/);
    await expect(client({}).readReceipt(payer.publicKey(), new Uint8Array(31))).rejects.toThrow(/32 bytes/);
  });
});

describe("RpcClient, the rest", () => {
  it("reads the latest ledger and the account sequence", async () => {
    const c = client({
      getLatestLedger: vi.fn().mockResolvedValue({ sequence: 123 }),
      getLedgerEntries: vi.fn().mockResolvedValue({ entries: [{ val: { type: "account", value: { seqNum: 456n } } }] }),
    });
    expect(await c.latestLedger()).toBe(123);
    expect(await c.accountSequence(payer.publicKey())).toBe("456");
  });

  it("tells a missing account from an outage", async () => {
    const missing = client({ getLedgerEntries: vi.fn().mockResolvedValue({ entries: [] }) });
    await expect(missing.accountSequence(payer.publicKey())).rejects.toThrow(AccountNotFound);
    const down = client({ getLedgerEntries: vi.fn().mockRejectedValue(new Error("timeout")) });
    await expect(down.accountSequence(payer.publicKey())).rejects.toThrow(RpcUnavailable);
  });
});

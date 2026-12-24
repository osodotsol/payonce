import { describe, expect, it } from "vitest";
import { Asset, BASE_FEE, Keypair, Networks, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { detailedResultCode, resultCode, txHashHex } from "../src/stellar.js";

function sampleTx() {
  const kp = Keypair.random();
  const account = {
    accountId: () => kp.publicKey(),
    sequenceNumber: () => "123",
    incrementSequenceNumber: () => {},
  };
  return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: Networks.TESTNET })
    .addOperation(Operation.payment({ destination: Keypair.random().publicKey(), asset: Asset.native(), amount: "1" }))
    .setTimeout(120)
    .build();
}

describe("txHashHex", () => {
  it("returns 64 lowercase hex characters for a real SDK 17.4 transaction", () => {
    const tx = sampleTx();
    const hex = txHashHex(tx);
    expect(hex).toMatch(/^[0-9a-f]{64}$/);
    // Same value as Buffer.from(tx.hash()).toString("hex") — the spike learning.
    expect(hex).toBe(Buffer.from(tx.hash()).toString("hex"));
  });

  it("does not fall into the Uint8Array.toString('hex') trap", () => {
    const tx = sampleTx();
    expect(txHashHex(tx)).not.toBe(String(tx.hash()));
  });

  it("is stable for the same transaction and differs between transactions", () => {
    const tx = sampleTx();
    expect(txHashHex(tx)).toBe(txHashHex(tx));
    expect(txHashHex(tx)).not.toBe(txHashHex(sampleTx()));
  });

  it("works with any object exposing hash()", () => {
    const bytes = new Uint8Array(32).fill(0xab);
    expect(txHashHex({ hash: () => bytes })).toBe("ab".repeat(32));
  });

  it("rejects a hash that is not 32 bytes", () => {
    expect(() => txHashHex({ hash: () => new Uint8Array(16) })).toThrow(/32-byte/);
  });
});

/** TransactionResult XDR: fee_charged 100, the given int32 words, then ext v0. */
function resultXdr(...words: number[]): string {
  const buf = Buffer.alloc(8 + 4 * (words.length + 1));
  buf.writeBigInt64BE(100n, 0);
  words.forEach((w, i) => buf.writeInt32BE(w, 8 + 4 * i));
  return buf.toString("base64");
}

describe("detailedResultCode", () => {
  it.each([
    // txFAILED, 1 op, opINNER, PAYMENT, code
    ["paymentNoTrust", [-1, 1, 0, 1, -6]],
    ["paymentUnderfunded", [-1, 1, 0, 1, -2]],
    ["paymentNoDestination", [-1, 1, 0, 1, -5]],
    // txFAILED, 1 op, opINNER, INVOKE_HOST_FUNCTION, TRAPPED
    ["invokeHostFunctionTrapped", [-1, 1, 0, 24, -2]],
    // txFAILED, 1 op, opNO_ACCOUNT
    ["opNoAccount", [-1, 1, -2]],
    // Not an operation failure: the top-level code is the answer.
    ["txBadSeq", [-5]],
  ])("reads %s from real XDR", (code, words) => {
    expect(detailedResultCode(xdr.TransactionResult.fromXdr(resultXdr(...words), "base64"))).toBe(code);
  });

  it("falls back to txFailed when there is no operation detail", () => {
    expect(detailedResultCode({ result: { type: "txFailed" } })).toBe("txFailed");
  });
});

describe("resultCode", () => {
  it.each([
    ["object, camelCase", { result: { type: "txTooLate" } }],
    ["object, snake_case", { result: { type: "tx_too_late" } }],
    ["JSON string form", { result: "tx_too_late" }],
  ])("gives txTooLate for the %s", (_name, errorResult) => {
    expect(resultCode(errorResult)).toBe("txTooLate");
  });

  it("reads a real SDK result, and the same result after a JSON round trip", () => {
    const real = xdr.TransactionResult.fromXdr(resultXdr(-3), "base64");
    expect(resultCode(real)).toBe("txTooLate");
    expect(resultCode(JSON.parse(JSON.stringify(real)))).toBe("txTooLate");
  });

  it("reads an XDR-style errorResult with result() and switch()", () => {
    const er = { result: () => ({ switch: () => ({ name: "txTooLate" }) }) };
    expect(resultCode(er)).toBe("txTooLate");
  });

  it("returns 'none' when there is no errorResult", () => {
    expect(resultCode(null)).toBe("none");
    expect(resultCode(undefined)).toBe("none");
  });

  it("returns 'unknown' when errorResult has no result", () => {
    expect(resultCode({})).toBe("unknown");
    expect(resultCode({ result: null })).toBe("unknown");
    expect(resultCode({ result: () => undefined })).toBe("unknown");
  });

  it("falls back to JSON for an unrecognised shape", () => {
    expect(resultCode({ result: { code: 7 } })).toBe('{"code":7}');
  });
});

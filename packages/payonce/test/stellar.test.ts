import { describe, expect, it } from "vitest";
import { Asset, BASE_FEE, Keypair, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { resultCode, txHashHex } from "../src/stellar.js";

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

describe("resultCode", () => {
  it("reads a plain object errorResult (SDK 17.4 form)", () => {
    expect(resultCode({ result: { type: "tx_too_late" } })).toBe("tx_too_late");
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

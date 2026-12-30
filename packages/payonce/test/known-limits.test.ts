// Known limits, found by the security review of 29 Dec 2026 and not fixed yet: docs/DECISIONS.md, F-66 to F-68.
// These tests do not say that the behaviour is right. They show it, so that a limit cannot be forgotten, and so that
// the test of a limit fails on the day it is fixed.

import { describe, expect, it } from "vitest";
import { intentKey } from "../src/index.js";
import { Proc, STORES, World, payment } from "./support/world.js";

const invoices = [payment({ key: "invoice-1" }), payment({ key: "invoice-2" })] as const; // same recipient, asset and amount

describe.each(STORES)("known limits (%s)", (kind) => {
  it("F-66: classic mode, two apps on one payer account, the same payment details at the same moment: one transaction, both CONFIRMED", async () => {
    const w = new World("classic", kind);
    const [first, second] = [w.start(), w.start(new Proc(), { store: w.newStore() })];
    const [a, b] = await Promise.all([first.pay(invoices[0]), second.pay(invoices[1])]);
    expect([a.state, b.state]).toEqual(["CONFIRMED", "CONFIRMED"]);
    expect(b.evidence?.txHash).toBe(a.evidence?.txHash);
    expect(w.rpc.history().filter((t) => t.status === "SUCCESS")).toHaveLength(1); // two invoices, one payment
  });

  it("F-66: classic mode, one store, a server that still shows the ledger before the first payment: one transaction, both CONFIRMED", async () => {
    const w = new World("classic", kind);
    const old = { sequence: await w.rpc.accountSequence(w.payer), ledger: await w.rpc.latestLedger() };
    const app = w.start();
    const a = await app.pay(invoices[0]);
    // The next two reads are answered by a node that is behind, as a load balancer may do.
    const { accountSequence, latestLedger } = w.rpc;
    w.rpc.accountSequence = async () => { w.rpc.accountSequence = accountSequence; return old.sequence; };
    w.rpc.latestLedger = async () => { w.rpc.latestLedger = latestLedger; return old.ledger; };
    const b = await app.pay(invoices[1]);
    expect([a.state, b.state]).toEqual(["CONFIRMED", "CONFIRMED"]);
    expect(b.evidence?.txHash).toBe(a.evidence?.txHash);
    expect(w.rpc.history()).toHaveLength(1);
  });

  it("F-66 does not reach receipt mode: the key is in the transaction, so both invoices are paid", async () => {
    const w = new World("receipt", kind);
    const [first, second] = [w.start(), w.start(new Proc(), { store: w.newStore() })];
    const [a, b] = await Promise.all([first.pay(invoices[0]), second.pay(invoices[1])]);
    expect([a.state, b.state]).toEqual(["CONFIRMED", "CONFIRMED"]);
    expect(b.evidence?.txHash).not.toBe(a.evidence?.txHash);
    expect([w.paid("invoice-1"), w.paid("invoice-2")]).toEqual([1, 1]);
  });

  it("F-67: payBatch with a wrong concurrency throws after the payments are saved, so resume() pays them", async () => {
    const w = new World("receipt", kind);
    const app = w.start();
    await expect(app.payBatch([payment()], { concurrency: 0 })).rejects.toThrow("concurrency");
    expect(w.sent()).toBe(0);
    expect(app.status("p1")?.state).toBe("INTENT_SAVED");
    await app.resume();
    expect(w.paid()).toBe(1);
  });
});

it("F-68: two business keys that are not well-formed Unicode can give the same payment key", () => {
  expect(intentKey("ns", "inv-\uD800")).toEqual(intentKey("ns", "inv-\uD801"));
});

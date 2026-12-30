import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Keypair, Networks, StrKey } from "@stellar/stellar-sdk";
import { describe, expect, it, vi } from "vitest";
import { MainnetRefused, SpendCapExceeded, createPayOnce, type BatchItem } from "../src/engine.js";
import { State } from "../src/model.js";
import { SqliteStore } from "../src/sqlite-store.js";
import { KeyConflict, StoreBusy, type Store } from "../src/store.js";
import { InvalidPayment } from "../src/tx.js";
import { FAKE_CONTRACT, FakeRpc, Killed, NATIVE_SAC } from "./support/fake-rpc.js";
import { PAYEE, Proc, STORES, World, payment } from "./support/world.js";

const lost = { kind: "timeout", delivered: false } as const;
const lostReply = { kind: "timeout", delivered: true } as const;
const CONFIRMED = { state: State.CONFIRMED, reason: null };
const MODES = ["classic", "receipt"] as const;

/** Start a payment and kill its process at `point`. */
async function crash(w: World, point: string, nth = 1): Promise<void> {
  await expect(w.start(new Proc().killAt(point, nth)).pay(payment())).rejects.toThrow(Killed);
}

/** Two payments that differ in nothing but their key. */
const invoices = [payment({ key: "invoice-1" }), payment({ key: "invoice-2" })] as const;

describe.each(STORES)("F-66: two payments with the same recipient, asset and amount are two transactions (%s)", (kind) => {
  const paidOnceEach = (w: World, a: { evidence: { txHash: string | null } | null }, b: typeof a) => {
    expect([a, b]).toMatchObject([CONFIRMED, CONFIRMED]);
    expect(b.evidence?.txHash).not.toBe(a.evidence?.txHash);
    expect([w.paid("invoice-1"), w.paid("invoice-2")]).toEqual([1, 1]);
    expect(w.rpc.history().filter((t) => t.status === "SUCCESS")).toHaveLength(2);
  };

  it.each(MODES)("two apps with stores of their own pay from one account at the same moment (%s)", async (mode) => {
    const w = new World(mode, kind);
    const [first, second] = [w.start(), w.start(new Proc(), { store: w.newStore() })];
    const [a, b] = await Promise.all([first.pay(invoices[0]), second.pay(invoices[1])]);
    paidOnceEach(w, a, b);
  });

  it.each(MODES)("one app, and a server that still shows the ledger before the first payment (%s)", async (mode) => {
    const w = new World(mode, kind);
    const old = { sequence: await w.rpc.accountSequence(w.payer), ledger: await w.rpc.latestLedger() };
    const app = w.start();
    const a = await app.pay(invoices[0]);
    // The next two reads are answered by a node that is behind, as a load balancer may do.
    const { accountSequence, latestLedger } = w.rpc;
    w.rpc.accountSequence = async () => { w.rpc.accountSequence = accountSequence; return old.sequence; };
    w.rpc.latestLedger = async () => { w.rpc.latestLedger = latestLedger; return old.ledger; };
    paidOnceEach(w, a, await app.pay(invoices[1]));
  });
});

describe.each(STORES)("failure states on %s", (kind) => {
  const world = (mode: "classic" | "receipt" = "classic", opts = {}) => new World(mode, kind, opts);

  it.each(MODES)("F01: timeout or 5xx on send, delivered or not, pays once (%s)", async (mode) => {
    for (const fault of [lost, lostReply, { kind: "http5xx", delivered: false }, { kind: "http5xx", delivered: true }] as const) {
      const w = world(mode);
      w.rpc.script("send", fault, fault);
      expect(await w.start().pay(payment())).toMatchObject(CONFIRMED);
      expect([w.paid(), w.sent()]).toEqual([1, 1]);
    }
  });

  it("F02: TRY_AGAIN_LATER is only a hint, even after the payment landed", async () => {
    const w = world();
    const again = { kind: "reply", status: "TRY_AGAIN_LATER", delivered: true } as const;
    w.rpc.script("send", again, again, again);
    expect(await w.start().pay(payment())).toMatchObject(CONFIRMED);
    expect([w.paid(), w.sent()]).toEqual([1, 1]);
  });

  it("F03: DUPLICATE is only a hint: it keeps looking the hash up", async () => {
    const w = world();
    // The first reply claims a duplicate, but the network never got the transaction.
    w.rpc.script("send", { kind: "reply", status: "DUPLICATE", delivered: false });
    expect(await w.start().pay(payment())).toMatchObject(CONFIRMED);
    expect([w.paid(), w.sent()]).toEqual([1, 1]);
  });

  it("F04: ERROR at submit does not start a new transaction while the first may land", async () => {
    for (const resultCode of ["txBadSeq", "txInsufficientBalance"]) {
      const w = world();
      w.rpc.script("send", { kind: "reply", status: "ERROR", resultCode, delivered: true });
      expect(await w.start().pay(payment())).toMatchObject(CONFIRMED);
      expect([w.paid(), w.sent()]).toEqual([1, 1]);
    }
  });

  it("F05: not found while still valid resends the same bytes", async () => {
    const w = world();
    w.rpc.script("send", lost, lost, lost);
    await w.start().pay(payment());
    expect(w.store.attemptsOf(w.keyOf())).toHaveLength(1);
    expect([w.paid(), w.sent()]).toEqual([1, 1]);
  });

  it.each(MODES)("F06: expired and never landed builds a new attempt that pays once (%s)", async (mode) => {
    const w = world(mode);
    let outage = true;
    w.rpc.chaos = (method) => (outage && method === "send" ? lost : null);
    const paying = w.start(undefined, { ledgerWindow: 3, sleep: async (ms) => {
      if (w.store.get(w.keyOf())?.state === State.PROVEN_DEAD || w.store.attemptsOf(w.keyOf()).length > 1) outage = false;
      await w.sleep(ms);
    } }).pay(payment());
    expect(await paying).toMatchObject(CONFIRMED);
    const [first, second] = w.store.attemptsOf(w.keyOf());
    expect(first?.result?.code).toBe("expired");
    expect(first?.result?.ledger).toBeGreaterThan((first?.maxLedger ?? 0) + 1); // two looks, a ledger apart
    expect(second?.txHash).not.toBe(first?.txHash);
    expect(w.paid()).toBe(1);
  });

  it("F07: a crash before the intent is saved sent nothing; the app's retry pays", async () => {
    for (const point of ["before:store.transaction", "before:store.createIntent", "after:store.createIntent"]) {
      const w = world();
      await crash(w, point);
      expect(w.start().status("p1")).toBeNull();
      expect(w.rpc.received).toEqual([]);
      expect(await w.start().pay(payment())).toMatchObject(CONFIRMED);
      expect(w.paid()).toBe(1);
    }
  });

  it.each(MODES)("F08: a crash after saving, before sending, resumes and pays once (%s)", async (mode) => {
    // Right after the intent; while signing; between the attempt and its state; before the send.
    for (const point of ["before:rpc.accountSequence", "before:store.addAttempt", "after:store.addAttempt", "before:rpc.send"]) {
      const w = world(mode);
      await crash(w, point);
      expect(w.rpc.received).toEqual([]);
      const saved = w.store.attemptsOf(w.keyOf());
      expect(saved).toHaveLength(point === "before:rpc.send" ? 1 : 0);
      expect(await w.start().resume()).toMatchObject([{ key: "p1", result: CONFIRMED }]);
      expect(w.paid()).toBe(1);
      if (saved[0]) expect(w.rpc.received[0]).toBe(saved[0].txHash); // the saved bytes
    }
  });

  it.each(MODES)("F09: a crash after sending, before the result is saved, does not pay again (%s)", async (mode) => {
    for (const point of ["after:rpc.send", "before:rpc.getTx", "after:rpc.getTx", "before:store.addEvidence", "after:store.addEvidence"]) {
      const w = world(mode);
      await crash(w, point);
      expect(w.start().status("p1")?.state).not.toBe(State.CONFIRMED);
      expect(await w.start().resume()).toMatchObject([{ key: "p1", result: CONFIRMED }]);
      expect([w.paid(), w.sent()]).toEqual([1, 1]);
      expect(w.store.evidenceOf(w.keyOf())).toHaveLength(1);
    }
  });

  it("F10: two workers on one store: one pays, the other waits and gets the same result", async () => {
    const w = world();
    const second = new Proc();
    const [a, b] = await Promise.all([w.start().pay(payment()), w.start(second).pay(payment())]);
    expect(a).toMatchObject(CONFIRMED);
    expect(b).toEqual(a);
    expect([w.paid(), w.sent()]).toEqual([1, 1]);
  });

  it("F10: does nothing at all while another worker holds the lock", async () => {
    const w = world();
    await crash(w, "before:rpc.accountSequence");
    w.now += 200_000; // the crashed worker's lock has expired
    w.store.tryLock(w.keyOf(), "another worker", 20_000);
    const sequence = vi.spyOn(w.rpc, "accountSequence");
    const callsWhileLocked: number[] = [];
    const lockedUntil = w.now + 20_000;
    const sleep = async (ms: number) => {
      if (w.now < lockedUntil) callsWhileLocked.push(sequence.mock.calls.length);
      await w.sleep(ms);
    };
    expect(await w.start(undefined, { sleep }).resume()).toMatchObject([{ result: CONFIRMED }]);
    expect(callsWhileLocked).toEqual(Array(20).fill(0));
    expect(w.paid()).toBe(1);
  });

  it("F10: a stalled worker that lost its lock cannot act on what it saw", async () => {
    const w = world();
    let stalled = false;
    // Its first lookup hangs past the lock's lifetime while another worker finishes the payment.
    const slow = new Proxy(w.rpc, {
      get: (rpc, prop) => {
        const value: unknown = Reflect.get(rpc, prop);
        if (typeof value !== "function") return value;
        return async (...args: unknown[]) => {
          const result: unknown = await Reflect.apply(value, rpc, args);
          if (prop === "latestLedger" && !stalled) {
            stalled = true;
            w.now += 200_000;
            await w.start().resume();
          }
          return result;
        };
      },
    });
    expect(await w.start(undefined, { rpc: slow }).pay(payment())).toMatchObject(CONFIRMED);
    expect(stalled).toBe(true);
    expect([w.paid(), w.sent()]).toEqual([1, 1]);
    expect(w.store.evidenceOf(w.keyOf())).toHaveLength(1);
  });

  it("F11: two servers with separate stores: one transaction pays, both end CONFIRMED", async () => {
    const w = world("receipt");
    const results = await Promise.all([
      w.start().pay(payment()),
      w.start(undefined, { store: w.newStore() }).pay(payment()),
    ]);
    expect(results).toMatchObject([CONFIRMED, CONFIRMED]);
    expect(w.paid()).toBe(1);
  });

  it("F12: no trustline, no destination, underfunded: stops with the code and a plain reason", async () => {
    for (const [code, words] of [
      ["paymentNoTrust", /no trustline/],
      ["paymentNoDestination", /does not exist/],
      ["paymentUnderfunded", /not have enough/],
    ] as const) {
      const w = world();
      w.rpc.failNextLanding(code);
      expect(await w.start().pay(payment())).toMatchObject({
        state: State.NEEDS_ATTENTION, evidence: { resultCode: code }, reason: expect.stringMatching(words),
      });
      expect([w.paid(), w.sent()]).toEqual([0, 1]);
    }
  });

  it("F12: found by simulation or a missing payer, before anything is sent", async () => {
    const sim = world("receipt");
    sim.rpc.failNextSimulation("HostError: Error(Contract, #13)");
    expect(await sim.start().pay(payment())).toMatchObject({ state: State.NEEDS_ATTENTION, evidence: { resultCode: "Error(Contract, #13)", txHash: null }, reason: expect.stringMatching(/no trustline/) });
    const gone = world();
    gone.rpc.missingAccounts.add(gone.payer);
    expect(await gone.start().pay(payment())).toMatchObject({ state: State.NEEDS_ATTENTION, evidence: { resultCode: "payerNotFound" } });
    expect([sim.sent(), gone.sent()]).toEqual([0, 0]);
  });

  it.each(MODES)("F13: older than the RPC's history: receipt decides, classic needs attention (%s)", async (mode) => {
    const w = world(mode, { retention: 20 });
    await crash(w, "after:rpc.send");
    w.rpc.advance(100); // it landed, and the RPC has since forgotten it
    const [item] = await w.start().resume();
    expect(item?.result).toMatchObject(
      mode === "receipt"
        ? { ...CONFIRMED, evidence: { resultCode: "receiptFound", receipt: { token: NATIVE_SAC, to: PAYEE, amount: "10000000", ledger: 1001 } } }
        : { state: State.NEEDS_ATTENTION, evidence: { resultCode: "outsideHistory" }, reason: expect.stringMatching(/before paying again/) },
    );
    expect([w.paid(), w.sent()]).toEqual([1, 1]);
  });

  it("F13: no receipt outside history needs attention, not another payment", async () => {
    const w = world("receipt", { retention: 20 });
    await crash(w, "before:rpc.send");
    w.rpc.advance(100);
    const [item] = await w.start().resume();
    expect(item?.result).toMatchObject({ state: State.NEEDS_ATTENTION, evidence: { resultCode: "outsideHistory" } });
    expect(w.paid()).toBe(0);
  });

  it("F14: same key, different recipient, amount or asset: KeyConflict, nothing sent", async () => {
    const w = world();
    const engine = w.start();
    await engine.pay(payment());
    for (const change of [{ to: Keypair.random().publicKey() }, { amount: "2" }, { asset: `USDC:${PAYEE}` }]) {
      await expect(engine.pay(payment(change))).rejects.toThrow(KeyConflict);
    }
    expect([w.paid(), w.sent()]).toEqual([1, 1]);
  });
});

describe.each(STORES)("rules on %s", (kind) => {
  const world = (mode: "classic" | "receipt" = "classic", opts = {}) => new World(mode, kind, opts);

  it("R1: one intent per key: paying again returns the stored result and never sends", async () => {
    const w = world();
    const first = await w.start().pay(payment());
    const calls = w.rpc.received.length;
    expect(await w.start().pay(payment({ amount: "1.00" }))).toEqual(first); // same amount, other spelling
    expect(w.rpc.received).toHaveLength(calls);
  });

  it("R1: paying an open key after a crash returns it as it is, without sending", async () => {
    const w = world();
    await crash(w, "before:rpc.send");
    expect(await w.start().pay(payment())).toEqual({ key: "p1", state: State.SIGNED, evidence: null, reason: null });
    expect(w.rpc.received).toEqual([]);
  });

  it("R2: the signed bytes, hash and ledgers are saved before the first send", async () => {
    const w = world();
    const send = w.rpc.send.bind(w.rpc);
    const savedAtSend: unknown[] = [];
    w.rpc.send = (xdr) => {
      savedAtSend.push(w.store.get(w.keyOf())?.state, w.store.attemptsOf(w.keyOf()).at(-1)?.signedXdr === xdr);
      return send(xdr);
    };
    await w.start().pay(payment());
    expect(savedAtSend.slice(0, 2)).toEqual([State.SIGNED, true]);
    expect(w.store.attemptsOf(w.keyOf())[0]).toMatchObject({ builtAtLedger: 1000, maxLedger: 1060 });
  });

  it("R3: replies never decide: any reply, true or false, gives the same outcome", async () => {
    for (const status of ["PENDING", "DUPLICATE", "TRY_AGAIN_LATER", "ERROR"] as const) {
      for (const delivered of [true, false]) {
        const w = world();
        w.rpc.script("send", { kind: "reply", status, delivered, resultCode: "txInsufficientBalance" });
        expect(await w.start().pay(payment())).toMatchObject(CONFIRMED);
        expect([w.paid(), w.sent()]).toEqual([1, 1]);
      }
    }
  });

  it("R4: no second attempt until the first is seen missing twice, a ledger apart, after expiry", async () => {
    const w = world();
    let landing = false;
    w.rpc.landsNow = () => landing;
    const ledgers: number[] = [];
    const addAttempt = w.store.addAttempt.bind(w.store);
    w.store.addAttempt = (a) => {
      ledgers.push(w.rpc.ledger);
      if (ledgers.length === 2) landing = true;
      addAttempt(a);
    };
    expect(await w.start(undefined, { ledgerWindow: 4 }).pay(payment())).toMatchObject(CONFIRMED);
    expect(ledgers[1]).toBeGreaterThanOrEqual(1000 + 4 + 2);
    expect(w.paid()).toBe(1);
  });

  it("R4: a lookup node that lags behind never causes a second attempt", async () => {
    const w = world();
    w.rpc.lookupLag = 8;
    expect(await w.start(undefined, { ledgerWindow: 2 }).pay(payment())).toMatchObject(CONFIRMED);
    expect([w.paid(), w.sent()]).toEqual([1, 1]);
  });

  it("R4: an on-chain failure that can be retried builds one new attempt", async () => {
    const w = world();
    w.rpc.failNextLanding("txBadSeq");
    expect(await w.start().pay(payment())).toMatchObject(CONFIRMED);
    expect(w.store.attemptsOf(w.keyOf()).map((a) => a.result?.code)).toEqual(["txBadSeq", "txSuccess"]);
    expect(w.paid()).toBe(1);
  });

  it("R5: every resend is the same bytes", async () => {
    const w = world();
    let waits = 0;
    w.rpc.landsNow = () => ++waits > 5;
    const sent: string[] = [];
    const send = w.rpc.send.bind(w.rpc);
    w.rpc.send = (xdr) => (sent.push(xdr), send(xdr));
    await w.start().pay(payment());
    expect(sent.length).toBeGreaterThan(5);
    expect(new Set(sent).size).toBe(1);
  });

  it("R6: receipt mode reads the receipt first; if it exists nothing is built", async () => {
    const w = world("receipt");
    await w.start(undefined, { store: w.newStore() }).pay(payment());
    const calls = w.rpc.received.length;
    const [sequence, simulate] = [vi.spyOn(w.rpc, "accountSequence"), vi.spyOn(w.rpc, "simulate")];
    expect(await w.start().pay(payment())).toMatchObject({ ...CONFIRMED, evidence: { txHash: null, receipt: { to: PAYEE } } });
    expect(w.rpc.received).toHaveLength(calls);
    expect(w.store.attemptsOf(w.keyOf())).toEqual([]);
    expect([sequence.mock.calls, simulate.mock.calls]).toEqual([[], []]);
  });

  it("R6: a failed receipt read is 'unknown', never 'no receipt'", async () => {
    const w = world("receipt");
    await w.start(undefined, { store: w.newStore() }).pay(payment());
    const sent = w.sent();
    w.rpc.script("readReceipt", lost, lost, lost);
    expect(await w.start().pay(payment())).toMatchObject(CONFIRMED);
    expect(w.sent()).toBe(sent);

    const down = world("receipt");
    down.rpc.chaos = (method) => (method === "readReceipt" ? lost : null);
    await expect(down.start().pay(payment())).rejects.toThrow(/readReceipt/);
    expect(down.start().status("p1")?.state).toBe(State.INTENT_SAVED);
    expect(down.sent()).toBe(0);
  });

  it("R6: looks at the receipt once more before giving up", async () => {
    const w = world("receipt");
    const other = w.start(undefined, { store: w.newStore() });
    w.rpc.failNextSimulation("HostError: Error(Contract, #10)");
    const latestLedger = w.rpc.latestLedger.bind(w.rpc);
    let reads = 0;
    w.rpc.latestLedger = async () => {
      // The second read is the one made when giving up. Another server pays just before it.
      if (++reads === 2) await other.pay(payment());
      return latestLedger();
    };
    expect(await w.start().pay(payment())).toMatchObject(CONFIRMED);
    expect(w.paid()).toBe(1);
  });

  it("R6: a receipt for another recipient or amount is not our payment", async () => {
    const w = world("receipt");
    await w.start(undefined, { store: w.newStore() }).pay(payment({ amount: "2" }));
    expect(await w.start().pay(payment())).toMatchObject({ state: State.NEEDS_ATTENTION, evidence: { resultCode: "receiptMismatch" } });
    expect(w.paid()).toBe(1);
  });

  it("R6: a receipt for another token is not our payment, even with the same recipient and amount (F-24)", async () => {
    const w = world("receipt");
    const usdc = payment({ asset: `USDC:${PAYEE}` });
    await w.start(undefined, { store: w.newStore() }).pay(usdc);
    expect(await w.start().pay(payment())).toMatchObject({
      state: State.NEEDS_ATTENTION, evidence: { resultCode: "receiptMismatch" }, reason: expect.stringMatching(/different recipient, amount or asset/),
    });
    // A server asking for the token that was paid does recognise it.
    expect(await w.start(undefined, { store: w.newStore() }).pay(usdc)).toMatchObject(CONFIRMED);
    expect(w.paid()).toBe(1);
  });

  it("F-10: a trapped pay reads the receipt: found confirms, missing tries again", async () => {
    const paid = world("receipt");
    const other = paid.start(undefined, { store: paid.newStore() });
    let raced = false;
    const send = paid.rpc.send.bind(paid.rpc);
    paid.rpc.send = async (xdr) => {
      if (!raced) {
        raced = true;
        await other.pay(payment()); // another server gets in between our build and our send
      }
      return send(xdr);
    };
    expect(await paid.start().pay(payment())).toMatchObject(CONFIRMED);
    expect(paid.paid()).toBe(1);

    const trapped = world("receipt");
    trapped.rpc.failNextLanding("invokeHostFunctionTrapped");
    expect(await trapped.start().pay(payment())).toMatchObject(CONFIRMED);
    expect([trapped.paid(), trapped.sent()]).toEqual([1, 2]);

    const direct = world("receipt");
    const readReceipt = vi.spyOn(direct.rpc, "readReceipt");
    direct.rpc.failNextLanding("invokeHostFunctionTrapped");
    direct.rpc.script("readReceipt", null, lost, lost); // the reads after the trap fail first
    expect(await direct.start().pay(payment())).toMatchObject(CONFIRMED);
    expect(readReceipt.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(direct.paid()).toBe(1);
  });

  it("F-10: once our pay has failed on-chain, the receipt decides, whatever the result code", async () => {
    for (const code of ["invokeHostFunctionTrapped", "somethingNew"]) {
      const w = world("receipt");
      const store = w.newStore();
      // Build ours for the sequence number after the other server's, so that both land.
      const sequence = w.rpc.accountSequence.bind(w.rpc);
      w.rpc.accountSequence = async (account) => String(BigInt(await sequence(account)) + 1n);
      await expect(w.start(new Proc().killAt("before:rpc.send"), { store }).pay(payment())).rejects.toThrow(Killed);
      w.rpc.accountSequence = sequence;
      await w.start().pay(payment());

      const states = vi.spyOn(store, "setState");
      if (code !== "invokeHostFunctionTrapped") w.rpc.failNextLanding(code); // else the contract itself refuses
      const [item] = await w.start(undefined, { store }).resume();
      expect(item?.result).toMatchObject({ ...CONFIRMED, evidence: { resultCode: "receiptFound" } });
      expect(store.attemptsOf(w.keyOf())).toMatchObject([{ result: { code } }]);
      expect(states.mock.calls.map((c) => c[1])).toEqual([State.SENT, State.CONFIRMED]);
      expect([w.paid(), w.sent()]).toEqual([1, 2]);
    }
  });

  it("R7: permanent and unknown errors stop; there is never a second transaction", async () => {
    for (const code of ["paymentNoTrust", "opNoAccount", "somethingNew"]) {
      const w = world();
      w.rpc.failNextLanding(code);
      const engine = w.start();
      expect((await engine.pay(payment())).state).toBe(State.NEEDS_ATTENTION);
      expect(await engine.resume()).toEqual([]);
      expect((await engine.pay(payment())).state).toBe(State.NEEDS_ATTENTION);
      expect([w.paid(), w.sent()]).toEqual([0, 1]);
    }
  });

  it("R3, R7: a submission error alone never stops a payment; running out of attempts does", async () => {
    const w = world();
    w.rpc.chaos = (m) => (m === "send" ? { kind: "reply", status: "ERROR", resultCode: "txInsufficientBalance", delivered: false } : null);
    const result = await w.start(undefined, { ledgerWindow: 3, maxAttempts: 2 }).pay(payment());
    expect(result).toMatchObject({ state: State.NEEDS_ATTENTION, evidence: { resultCode: "tooManyAttempts" } });
    expect(w.store.attemptsOf(w.keyOf()).map((a) => a.result?.code)).toEqual(["expired", "expired"]);
  });

  it("R8: a landed payment whose receipt is not visible yet stays open, then confirms with it", async () => {
    const w = world("receipt");
    const readReceipt = w.rpc.readReceipt.bind(w.rpc);
    w.rpc.readReceipt = async () => null;
    await expect(w.start(undefined, { maxRpcFailures: 8 }).pay(payment())).rejects.toThrow(/not visible yet/);
    expect(w.start().status("p1")?.state).toBe(State.SENT);
    w.rpc.readReceipt = readReceipt;
    expect(await w.start().resume()).toMatchObject([{ result: { ...CONFIRMED, evidence: { resultCode: "txSuccess", receipt: { to: PAYEE } } } }]);
    expect([w.paid(), w.sent()]).toEqual([1, 1]);
  });

  it("R7: gives up after maxAttempts", async () => {
    const w = world();
    w.rpc.failNextLanding("txBadSeq", "txBadSeq", "txBadSeq");
    const result = await w.start(undefined, { maxAttempts: 3 }).pay(payment());
    expect(result).toMatchObject({ state: State.NEEDS_ATTENTION, evidence: { resultCode: "tooManyAttempts" } });
    expect([w.paid(), w.sent()]).toEqual([0, 3]);
  });

  it.each(MODES)("R8: every final state has its evidence (%s)", async (mode) => {
    const w = world(mode);
    const { evidence } = await w.start().pay(payment());
    expect(evidence).toEqual({
      intentKey: w.keyOf(),
      txHash: w.store.attemptsOf(w.keyOf())[0]?.txHash,
      ledger: 1001,
      resultCode: "txSuccess",
      ...(mode === "receipt" && { receipt: { token: NATIVE_SAC, to: PAYEE, amount: "10000000", ledger: 1001 } }),
    });
    const bad = world(mode);
    bad.rpc.failNextLanding("opBadAuth");
    expect((await bad.start().pay(payment())).evidence).toMatchObject({ txHash: expect.any(String), ledger: 1001, resultCode: "opBadAuth" });
  });
});

describe.each(STORES)("payBatch and resume on %s", (kind) => {
  const payments = Array.from({ length: 6 }, (_, i) => payment({ key: `emp-${i}`, amount: String(i + 1) }));

  it.each(MODES)("pays everyone once (%s)", async (mode) => {
    const w = new World(mode, kind);
    const items = await w.start().payBatch(payments, { concurrency: 4 });
    expect(items.map((i) => i.key)).toEqual(payments.map((p) => p.key));
    for (const item of items) {
      expect(item.result).toMatchObject(CONFIRMED);
      expect(w.paid(item.key)).toBe(1);
    }
  });

  it.each(MODES)("resumes after a crash in the middle, nobody paid twice (%s)", async (mode) => {
    const w = new World(mode, kind);
    const items = await w.start(new Proc().killAt("after:rpc.send", 3)).payBatch(payments);
    expect(items.some((i) => i.error instanceof Killed)).toBe(true);
    const resumed = await w.start().resume();
    expect(resumed.length).toBeGreaterThan(0);
    const again = await w.start().payBatch(payments);
    for (const item of again) {
      expect(item.result).toMatchObject(CONFIRMED);
      expect(w.paid(item.key)).toBe(1);
    }
  });

  it("one bad item does not stop the rest; duplicates are paid once", async () => {
    const w = new World("classic", kind);
    const items = await w.start().payBatch([payment(), payment({ amount: "9" }), payment(), payment({ key: "x", to: "GNOPE" }), payment({ key: "p2" })]);
    expect(items[1]?.error).toBeInstanceOf(KeyConflict);
    expect(items[3]?.error).toBeInstanceOf(InvalidPayment);
    expect([items[0], items[2], items[4]]).toMatchObject([{ result: CONFIRMED }, { result: CONFIRMED }, { result: CONFIRMED }]);
    expect([w.paid("p1"), w.paid("p2"), w.sent()]).toEqual([1, 1, 2]);
  });

  it.each(MODES)("onItem reports each item once, as soon as it is known (%s)", async (mode) => {
    const w = new World(mode, kind);
    const seen: { item: BatchItem; index: number; paid: number }[] = [];
    const list = [payment(), payment({ amount: "9" }), payment(), payment({ key: "p2" })];
    const items = await w.start().payBatch(list, {
      concurrency: 1,
      onItem: (item, index) => seen.push({ item, index, paid: w.paid("p1") + w.paid("p2") }),
    });
    // The refused one first, before anything is paid; then the two new ones; then the repeat of p1.
    expect(seen.map((s) => [s.index, s.paid])).toEqual([[1, 0], [0, 1], [3, 2], [2, 2]]);
    for (const { item, index } of seen) expect(item).toEqual(items[index]);
  });

  it("an onItem that throws, rejects or edits its item changes nothing", async () => {
    const w = new World("classic", kind);
    let calls = 0;
    const items = await w.start().payBatch(payments, {
      onItem: (item) => {
        delete item.result;
        if (++calls % 2) throw new Error("broken screen");
        return Promise.reject(new Error("broken async screen"));
      },
    });
    expect(calls).toBe(payments.length);
    for (const item of items) {
      expect(item).toMatchObject({ result: CONFIRMED });
      expect(w.paid(item.key)).toBe(1);
    }
  });

  it("onItem reports a payment that stays open after a crash as an error", async () => {
    const w = new World("classic", kind);
    const seen: BatchItem[] = [];
    await w.start(new Proc().killAt("after:rpc.send", 1)).payBatch([payment()], { onItem: (item) => void seen.push(item) });
    expect(seen).toMatchObject([{ key: "p1", error: expect.any(Killed) }]);
  });

  it("rejects a bad concurrency", async () => {
    await expect(new World("classic", kind).start().payBatch(payments, { concurrency: 0 })).rejects.toThrow(/concurrency/);
  });

  it.each([0, -1, 1.5, NaN, Infinity, "4" as unknown as number])("F-67: concurrency %s is refused before anything is saved, so resume() has nothing to pay", async (concurrency) => {
    const w = new World("classic", kind);
    const app = w.start();
    await expect(app.payBatch([payment()], { concurrency })).rejects.toThrow(/concurrency/);
    expect(app.status("p1")).toBeNull();
    expect(await app.resume()).toEqual([]);
    expect(w.sent()).toBe(0);
  });

  it("an RPC outage throws and leaves the payment open; resume finishes it", async () => {
    const w = new World("classic", kind);
    w.rpc.chaos = () => lost;
    await expect(w.start(undefined, { maxRpcFailures: 3 }).pay(payment())).rejects.toThrow(/timeout/);
    delete w.rpc.chaos;
    expect(await w.start().resume()).toMatchObject([{ result: CONFIRMED }]);
    expect(w.paid()).toBe(1);
  });

  it("resume refuses payments saved under another network, mode or namespace", async () => {
    const w = new World("classic", kind);
    await crash(w, "before:rpc.send");
    for (const over of [{ namespace: "other" }, { mode: "receipt" as const }, { networkPassphrase: "Other Network" }]) {
      const [item] = await w.start(undefined, over).resume();
      expect(String(item?.error)).toMatch(/different configuration/);
    }
    expect(w.sent()).toBe(0);
  });
});

describe.each(STORES)("changing the receipt contract on %s", (kind) => {
  it("never continues or repeats a payment on another contract, which cannot see the first receipt", async () => {
    const w = new World("receipt", kind);
    const contractB = StrKey.encodeContract(Buffer.alloc(32, 9));
    await crash(w, "before:rpc.accountSequence");
    const [item] = await w.start(undefined, { receiptContract: contractB }).resume();
    expect(String(item?.error)).toMatch(/different configuration/);
    expect(w.sent()).toBe(0);

    // Back on the first contract it finishes. After switching again, the stored result stands.
    expect(await w.start().resume()).toMatchObject([{ result: CONFIRMED }]);
    expect(await w.start(undefined, { receiptContract: contractB }).pay(payment())).toMatchObject(CONFIRMED);
    expect([w.paid(), w.sent()]).toEqual([1, 1]);
  });
});

describe.each(STORES)("mainnet guard and spend cap on %s (fake network)", (kind) => {
  const mainnet = () => new World("classic", kind, { networkPassphrase: Networks.PUBLIC });

  it("refuses mainnet unless allowMainnet is true and a cap is set", () => {
    const w = mainnet();
    const cap = { native: "5" };
    const refused = [{}, { allowMainnet: true }, { spendCap: cap }, { allowMainnet: false, spendCap: cap }, { allowMainnet: true, spendCap: {} }, { allowMainnet: "yes" as unknown as boolean, spendCap: cap }];
    for (const over of refused) expect(() => w.start(undefined, over)).toThrow(MainnetRefused);
    expect(() => w.start(undefined, { allowMainnet: true, spendCap: cap })).not.toThrow();
  });

  it("refuses past the cap, counting across restarts, and sends nothing", async () => {
    const w = mainnet();
    const over = { allowMainnet: true, spendCap: { native: "5" } };
    expect(await w.start(undefined, over).pay(payment({ key: "a", amount: "3" }))).toMatchObject(CONFIRMED);
    await expect(w.start(undefined, over).pay(payment({ key: "b", amount: "2.0000001" }))).rejects.toThrow(SpendCapExceeded);
    expect(w.start(undefined, over).status("b")).toBeNull();
    expect(await w.start(undefined, over).pay(payment({ key: "a", amount: "3" }))).toMatchObject(CONFIRMED); // stored, not counted again
    expect(await w.start(undefined, over).pay(payment({ key: "c", amount: "2" }))).toMatchObject(CONFIRMED);
    await expect(w.start(undefined, over).pay(payment({ key: "d", amount: "0.0000001" }))).rejects.toThrow(SpendCapExceeded);
    expect(w.sent()).toBe(2);
  });

  it("refuses assets without a cap, and caps a batch", async () => {
    const w = mainnet();
    const engine = w.start(undefined, { allowMainnet: true, spendCap: { native: "2" } });
    await expect(engine.pay(payment({ asset: `USDC:${PAYEE}` }))).rejects.toThrow(SpendCapExceeded);
    const items = await engine.payBatch(["a", "b", "c"].map((key) => payment({ key })));
    expect(items.map((i) => i.result?.state ?? (i.error as Error).name)).toEqual([State.CONFIRMED, State.CONFIRMED, "SpendCapExceeded"]);
  });
});

describe.each(STORES)("a store that other processes keep busy, on %s", (kind) => {
  const WRITES = ["tryLock", "unlock", "transaction"];
  /** Throws StoreBusy instead of writing, on the calls that `busy` picks. Counts only outermost calls. */
  const contended = (store: Store, busy: (call: number, method: string) => boolean): Store => {
    let calls = 0;
    let inside = false;
    return new Proxy(store, {
      get: (target, prop) => {
        const value: unknown = Reflect.get(target, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          if (inside || !WRITES.includes(String(prop))) return Reflect.apply(value, target, args) as unknown;
          if (busy(++calls, String(prop))) throw new StoreBusy();
          inside = true;
          try { return Reflect.apply(value, target, args) as unknown; } finally { inside = false; }
        };
      },
    });
  };

  it.each(MODES)("pays once whichever write finds it busy (%s)", async (mode) => {
    let last = Infinity;
    for (let n = 1; n <= last; n++) {
      const w = new World(mode, kind);
      let calls = 0;
      const store = contended(w.store, (call) => { calls = call; return call === n; });
      expect(await w.start(undefined, { store }).pay(payment()), `write ${n}`).toMatchObject(CONFIRMED);
      expect([w.paid(), w.sent()], `write ${n}`).toEqual([1, 1]);
      last = Math.min(last, calls);
      if (n === 1) expect(calls).toBeGreaterThan(8);
    }
  });

  it("pays a batch once while 3 of 10 writes find it busy", async () => {
    const w = new World("classic", kind);
    let seed = 7;
    const store = contended(w.store, () => (seed = (seed * 48271) % 2147483647) % 100 < 30);
    const items = await w.start(undefined, { store }).payBatch([payment(), payment({ key: "p2" })]);
    expect(items.map((i) => i.result?.state ?? i.error)).toEqual([State.CONFIRMED, State.CONFIRMED]);
    expect([w.paid("p1"), w.paid("p2"), w.sent()]).toEqual([1, 1, 2]);
  });

  it("gives the result even if the locks cannot be given back", async () => {
    const w = new World("classic", kind);
    const store = contended(w.store, (_call, method) => method === "unlock");
    expect(await w.start(undefined, { store }).pay(payment())).toMatchObject(CONFIRMED);
  });

  it("gives up in the end, with nothing sent, if it never gets in", async () => {
    const w = new World("classic", kind);
    const store = contended(w.store, () => true);
    await expect(w.start(undefined, { store, maxRpcFailures: 3 }).pay(payment())).rejects.toThrow(StoreBusy);
    expect(w.sent()).toBe(0);
  });
});

describe("engine details", () => {
  it("receipt mode needs a contract", () => {
    const w = new World("receipt");
    expect(() => w.start(undefined, { receiptContract: "" })).toThrow(/receiptContract/);
  });

  it("rejects bad input before saving anything", async () => {
    const w = new World();
    for (const bad of [{ to: "GNOPE" }, { amount: "0" }, { amount: "1e7" }, { asset: "USDC" }]) {
      await expect(w.start().pay(payment(bad))).rejects.toThrow(InvalidPayment);
    }
    await expect(w.start().pay(payment({ key: "" }))).rejects.toThrow();
    expect(w.store.listOpen()).toEqual([]);
  });

  it("status is null for an unknown key and explains a stopped one", async () => {
    const w = new World();
    expect(w.start().status("nope")).toBeNull();
    w.rpc.failNextLanding("somethingNew");
    await w.start().pay(payment());
    expect(w.start().status("p1")?.reason).toContain("somethingNew");
  });

  it.each(MODES)("status tells what is paid, and the hash while it is open (%s)", async (mode) => {
    const w = new World(mode);
    const p = payment({ amount: "25.50" });
    await w.start(new Proc().killAt("after:rpc.send", 1)).payBatch([p]);
    const open = w.start().status("p1");
    const attempt = w.store.attemptsOf(w.store.listOpen()[0]!.key).at(-1)!;
    expect(open).toMatchObject({ to: p.to, asset: p.asset, amount: "25.5", txHash: attempt.txHash, evidence: null });
    await w.start().resume();
    const paid = w.start().status("p1");
    expect(paid).toMatchObject({ ...CONFIRMED, to: p.to, asset: p.asset, amount: "25.5", txHash: attempt.txHash });
    expect(paid?.txHash).toBe(paid?.evidence?.txHash);
  });

  it.each([["1", "1"], ["10", "10"], ["100.0000000", "100"], ["0.0000001", "0.0000001"], ["0.1", "0.1"], ["1200.0300", "1200.03"]])(
    "status gives the amount %s as %s",
    async (amount, shown) => {
      const w = new World();
      await w.start().pay(payment({ amount }));
      expect(w.start().status("p1")?.amount).toBe(shown);
    },
  );

  it("status has no hash before a transaction is built, or when another server paid", async () => {
    const down = new World();
    down.rpc.chaos = () => lost;
    await expect(down.start(undefined, { maxRpcFailures: 1 }).pay(payment())).rejects.toThrow();
    expect(down.start().status("p1")).toMatchObject({ state: State.INTENT_SAVED, to: payment().to, txHash: null });

    const w = new World("receipt");
    await w.start().pay(payment());
    const elsewhere = w.start(undefined, { store: w.newStore() });
    await elsewhere.pay(payment());
    expect(elsewhere.status("p1")).toMatchObject({ ...CONFIRMED, amount: "1", txHash: null });
  });

  it("works with real timers and a SQLite file, across two connections", async () => {
    const dir = mkdtempSync(join(tmpdir(), "payonce-engine-"));
    const kp = Keypair.random();
    const rpc = new FakeRpc();
    rpc.ledgersPerLookup = 1;
    const stores = [new SqliteStore(join(dir, "s.sqlite")), new SqliteStore(join(dir, "s.sqlite"))];
    try {
      const engines = stores.map((store) =>
        createPayOnce({ rpc, store, networkPassphrase: Networks.TESTNET, mode: "receipt", receiptContract: FAKE_CONTRACT, pollMs: 1, signer: { publicKey: kp.publicKey(), sign: (tx) => (tx.sign(kp), tx) } }),
      );
      const results = await Promise.all(engines.map((e) => e.pay(payment())));
      expect(results[0]).toMatchObject(CONFIRMED);
      expect(results[1]).toEqual(results[0]);
      expect(new Set(rpc.received).size).toBe(1);
    } finally {
      stores.forEach((s) => s.close());
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

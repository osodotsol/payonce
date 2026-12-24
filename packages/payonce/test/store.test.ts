import { describe, expect, it } from "vitest";
import { KeyConflict, MemoryStore } from "../src/store.js";
import { intentKey, keyToHex } from "../src/key.js";
import { State, type Attempt, type Evidence, type Intent } from "../src/model.js";

function makeIntent(overrides: Partial<Intent> = {}): Intent {
  return {
    key: intentKey("test", "payroll:emp-1"),
    businessKey: "payroll:emp-1",
    mode: "receipt",
    payer: "GPAYER",
    to: "GPAYEE",
    asset: "native",
    amount: "10000000",
    state: State.INTENT_SAVED,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

describe("MemoryStore", () => {
  it("creates and reads an intent", () => {
    const store = new MemoryStore();
    const intent = makeIntent();
    store.createIntent(intent);
    const got = store.get(intent.key);
    expect(got).not.toBeNull();
    expect(got?.businessKey).toBe("payroll:emp-1");
    expect(got?.state).toBe(State.INTENT_SAVED);
  });

  it("returns null for an unknown key", () => {
    expect(new MemoryStore().get(intentKey("test", "nope"))).toBeNull();
  });

  it("returns a copy so callers cannot mutate stored state", () => {
    const store = new MemoryStore();
    const intent = makeIntent();
    store.createIntent(intent);
    const got = store.get(intent.key);
    if (got) got.state = State.CONFIRMED;
    expect(store.get(intent.key)?.state).toBe(State.INTENT_SAVED);
  });

  it("throws KeyConflict on a duplicate key with different params (R1)", () => {
    const store = new MemoryStore();
    const intent = makeIntent();
    store.createIntent(intent);
    const conflicting = makeIntent({ to: "GOTHER", amount: "20000000" });

    let caught: unknown;
    try {
      store.createIntent(conflicting);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(KeyConflict);
    const kc = caught as KeyConflict;
    expect(kc.sameParams).toBe(false);
    expect(kc.existing.to).toBe("GPAYEE");
    // The original is untouched and the conflicting one was not stored.
    expect(store.get(intent.key)?.to).toBe("GPAYEE");
    expect(store.get(intent.key)?.amount).toBe("10000000");
  });

  it("throws KeyConflict on a duplicate key with identical params too (atomic-unique)", () => {
    const store = new MemoryStore();
    const intent = makeIntent();
    store.createIntent(intent);
    let caught: unknown;
    try {
      store.createIntent(makeIntent());
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(KeyConflict);
    expect((caught as KeyConflict).sameParams).toBe(true);
  });

  it("accepts the same business key under a different namespace", () => {
    const store = new MemoryStore();
    const a = makeIntent({ key: intentKey("ns-a", "k") });
    const b = makeIntent({ key: intentKey("ns-b", "k") });
    store.createIntent(a);
    store.createIntent(b);
    expect(store.get(a.key)).not.toBeNull();
    expect(store.get(b.key)).not.toBeNull();
  });

  it("setState updates state and updatedAt", () => {
    const store = new MemoryStore();
    const intent = makeIntent();
    store.createIntent(intent);
    store.setState(intent.key, State.SIGNED, 2000);
    const got = store.get(intent.key);
    expect(got?.state).toBe(State.SIGNED);
    expect(got?.updatedAt).toBe(2000);
    expect(got?.createdAt).toBe(1000);
  });

  it("setState throws for an unknown key", () => {
    const store = new MemoryStore();
    expect(() => store.setState(intentKey("test", "missing"), State.SIGNED)).toThrow();
  });

  it("addAttempt records attempts per intent", () => {
    const store = new MemoryStore();
    const intent = makeIntent();
    store.createIntent(intent);
    const attempt: Attempt = {
      intentKey: intent.key,
      n: 1,
      txHash: "ab".repeat(32),
      signedXdr: "AAAA",
      maxLedger: 1234,
      submittedAt: 2000,
    };
    store.addAttempt(attempt);
    store.addAttempt({ ...attempt, n: 2, txHash: "cd".repeat(32) });
    const list = store.attemptsOf(intent.key);
    expect(list.map((a) => a.n)).toEqual([1, 2]);
  });

  it("addAttempt throws for an unknown intent", () => {
    const store = new MemoryStore();
    expect(() =>
      store.addAttempt({
        intentKey: intentKey("test", "missing"),
        n: 1,
        txHash: "ab".repeat(32),
        signedXdr: "AAAA",
        maxLedger: 1,
        submittedAt: 1,
      }),
    ).toThrow();
  });

  it("listOpen returns only non-final intents, oldest first", () => {
    const store = new MemoryStore();
    const a = makeIntent({ key: intentKey("t", "a"), businessKey: "a", createdAt: 3000 });
    const b = makeIntent({ key: intentKey("t", "b"), businessKey: "b", createdAt: 1000 });
    const c = makeIntent({ key: intentKey("t", "c"), businessKey: "c", createdAt: 2000 });
    const d = makeIntent({ key: intentKey("t", "d"), businessKey: "d", createdAt: 500 });
    for (const i of [a, b, c, d]) store.createIntent(i);
    store.setState(a.key, State.CONFIRMED);
    store.setState(c.key, State.NEEDS_ATTENTION);

    expect(store.listOpen().map((i) => i.businessKey)).toEqual(["d", "b"]);
  });

  it("addEvidence records evidence on final states", () => {
    const store = new MemoryStore();
    const intent = makeIntent();
    store.createIntent(intent);
    const ev: Evidence = {
      intentKey: intent.key,
      txHash: "ef".repeat(32),
      ledger: 42,
      resultCode: "SUCCESS",
      receipt: { to: "GPAYEE", amount: "10000000", ledger: 42 },
    };
    store.addEvidence(ev);
    expect(store.evidenceOf(intent.key)).toEqual([ev]);
  });

  it("addEvidence throws for an unknown intent", () => {
    const store = new MemoryStore();
    expect(() =>
      store.addEvidence({ intentKey: intentKey("t", "missing"), txHash: "x", ledger: 1, resultCode: "SUCCESS" }),
    ).toThrow();
  });

  it("keys are compared by bytes, not object identity", () => {
    const store = new MemoryStore();
    const intent = makeIntent();
    store.createIntent(intent);
    expect(store.get(new Uint8Array(intent.key))?.businessKey).toBe(intent.businessKey);
    expect(keyToHex(intent.key)).toHaveLength(64);
  });
});

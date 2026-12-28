import { fork, spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { KeyConflict, MemoryStore, StoreBusy, type Store } from "../src/store.js";
import { SqliteStore } from "../src/sqlite-store.js";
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

function makeAttempt(intent: Intent, n = 1): Attempt {
  return { intentKey: intent.key, n, txHash: String(n).repeat(64), signedXdr: "AAAA", builtAtLedger: 1000, maxLedger: 1060 };
}

const stores: [string, (now?: () => number) => Store][] = [
  ["MemoryStore", (now) => new MemoryStore(now)],
  ["SqliteStore", (now) => new SqliteStore(":memory:", now)],
];

// One contract, every store.
describe.each(stores)("%s", (_name, make) => {
  it("creates and reads an intent", () => {
    const store = make();
    const intent = makeIntent();
    store.createIntent(intent);
    const got = store.get(intent.key);
    expect(got).not.toBeNull();
    expect(got?.businessKey).toBe("payroll:emp-1");
    expect(got?.state).toBe(State.INTENT_SAVED);
  });

  it("returns null for an unknown key", () => {
    expect(make().get(intentKey("test", "nope"))).toBeNull();
  });

  it("returns a copy so callers cannot mutate stored state", () => {
    const store = make();
    const intent = makeIntent();
    store.createIntent(intent);
    const got = store.get(intent.key);
    if (got) got.state = State.CONFIRMED;
    expect(store.get(intent.key)?.state).toBe(State.INTENT_SAVED);
  });

  it("throws KeyConflict on a duplicate key with different params (R1)", () => {
    const store = make();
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
    expect(kc.message).toContain(`payment ${JSON.stringify(intent.businessKey)} already exists with different parameters`);
    // The original is untouched and the conflicting one was not stored.
    expect(store.get(intent.key)?.to).toBe("GPAYEE");
    expect(store.get(intent.key)?.amount).toBe("10000000");
  });

  it("throws KeyConflict on a duplicate key with identical params too (atomic-unique)", () => {
    const store = make();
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
    expect((caught as KeyConflict).message).toContain(`payment ${JSON.stringify(intent.businessKey)} already exists with the same parameters`);
  });

  it("accepts the same business key under a different namespace", () => {
    const store = make();
    const a = makeIntent({ key: intentKey("ns-a", "k") });
    const b = makeIntent({ key: intentKey("ns-b", "k") });
    store.createIntent(a);
    store.createIntent(b);
    expect(store.get(a.key)).not.toBeNull();
    expect(store.get(b.key)).not.toBeNull();
  });

  it("setState updates state and updatedAt", () => {
    const store = make();
    const intent = makeIntent();
    store.createIntent(intent);
    store.setState(intent.key, State.SIGNED, 2000);
    const got = store.get(intent.key);
    expect(got?.state).toBe(State.SIGNED);
    expect(got?.updatedAt).toBe(2000);
    expect(got?.createdAt).toBe(1000);
  });

  it("setState throws for an unknown key", () => {
    const store = make();
    expect(() => store.setState(intentKey("test", "missing"), State.SIGNED)).toThrow();
  });

  it("records attempts in order, with every field", () => {
    const store = make();
    const intent = makeIntent();
    store.createIntent(intent);
    const first = makeAttempt(intent);
    store.addAttempt(first);
    expect(store.attemptsOf(intent.key)).toEqual([first]);
    store.updateAttempt(intent.key, 1, { submittedAt: 2000 });
    store.updateAttempt(intent.key, 1, { result: { code: "expired", ledger: 1061 } });
    store.addAttempt(makeAttempt(intent, 2));
    expect(store.attemptsOf(intent.key)).toEqual([
      { ...first, submittedAt: 2000, result: { code: "expired", ledger: 1061 } },
      makeAttempt(intent, 2),
    ]);
  });

  it("refuses a second attempt while one may still be live (R4)", () => {
    const store = make();
    const intent = makeIntent();
    store.createIntent(intent);
    store.addAttempt(makeAttempt(intent, 1));
    expect(() => store.addAttempt(makeAttempt(intent, 2))).toThrow();
    expect(store.attemptsOf(intent.key)).toHaveLength(1);
  });

  it("refuses to reuse an attempt number or update a missing attempt", () => {
    const store = make();
    const intent = makeIntent();
    store.createIntent(intent);
    store.addAttempt({ ...makeAttempt(intent), result: { code: "expired", ledger: 1 } });
    expect(() => store.addAttempt(makeAttempt(intent))).toThrow();
    expect(() => store.updateAttempt(intent.key, 9, { submittedAt: 1 })).toThrow();
  });

  it("locks a key for one worker until unlocked or expired (F10)", () => {
    let now = 0;
    const store = make(() => now);
    const [key, other] = [intentKey("test", "a"), intentKey("test", "b")];
    expect(store.tryLock(key, "w1", 100)).toBe(true);
    expect(store.tryLock(key, "w2", 100)).toBe(false);
    expect(store.tryLock(other, "w2", 100)).toBe(true);
    now = 90;
    expect(store.tryLock(key, "w1", 100)).toBe(true); // the holder renews
    now = 189;
    expect(store.tryLock(key, "w2", 100)).toBe(false);
    store.unlock(key, "w2"); // not the holder: no effect
    expect(store.tryLock(key, "w2", 100)).toBe(false);
    now = 190;
    expect(store.tryLock(key, "w2", 100)).toBe(true); // expired: a dead worker cannot block it
    expect(store.tryLock(key, "w1", 100)).toBe(false);
    store.unlock(key, "w2");
    expect(store.tryLock(key, "w1", 100)).toBe(true);
  });

  it("rolls a failed transaction back completely", () => {
    const store = make();
    const intent = makeIntent();
    store.createIntent(intent);
    expect(() =>
      store.transaction(() => {
        store.setState(intent.key, State.SIGNED);
        store.addAttempt(makeAttempt(intent));
        store.addSpend("s", 5n, 10n);
        store.createIntent(makeIntent({ key: intentKey("test", "second") }));
        throw new Error("crash");
      }),
    ).toThrow("crash");
    expect(store.get(intent.key)?.state).toBe(State.INTENT_SAVED);
    expect(store.attemptsOf(intent.key)).toEqual([]);
    expect(store.get(intentKey("test", "second"))).toBeNull();
    expect(store.addSpend("s", 10n, 10n)).toBe(true);
    expect(store.transaction(() => 7)).toBe(7);
  });

  it("adds spend up to the cap and no further, per scope", () => {
    const store = make();
    const huge = 2n ** 100n;
    expect(store.addSpend("a", 6n, 10n)).toBe(true);
    expect(store.addSpend("a", 5n, 10n)).toBe(false);
    expect(store.addSpend("a", 4n, 10n)).toBe(true); // the refusal was not counted
    expect(store.addSpend("a", 1n, 10n)).toBe(false);
    expect(store.addSpend("b", huge, huge)).toBe(true);
    expect(store.addSpend("b", 1n, huge)).toBe(false);
  });

  it("addAttempt throws for an unknown intent", () => {
    const store = make();
    expect(() =>
      store.addAttempt({
        intentKey: intentKey("test", "missing"),
        n: 1,
        txHash: "ab".repeat(32),
        signedXdr: "AAAA",
        builtAtLedger: 1,
        maxLedger: 1,
      }),
    ).toThrow();
  });

  it("listOpen returns only non-final intents, oldest first", () => {
    const store = make();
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
    const store = make();
    const intent = makeIntent();
    store.createIntent(intent);
    const ev: Evidence = {
      intentKey: intent.key,
      txHash: "ef".repeat(32),
      ledger: 42,
      resultCode: "SUCCESS",
      receipt: { token: "CTOKEN", to: "GPAYEE", amount: "10000000", ledger: 42 },
    };
    store.addEvidence(ev);
    expect(store.evidenceOf(intent.key)).toEqual([ev]);
  });

  it("addEvidence throws for an unknown intent", () => {
    const store = make();
    expect(() =>
      store.addEvidence({ intentKey: intentKey("t", "missing"), txHash: "x", ledger: 1, resultCode: "SUCCESS" }),
    ).toThrow();
  });

  it("keys are compared by bytes, not object identity", () => {
    const store = make();
    const intent = makeIntent();
    store.createIntent(intent);
    expect(store.get(new Uint8Array(intent.key))?.businessKey).toBe(intent.businessKey);
    expect(keyToHex(intent.key)).toHaveLength(64);
  });
});

describe("SqliteStore on disk", () => {
  const dir = mkdtempSync(join(tmpdir(), "payonce-store-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("keeps everything across a restart, in WAL mode with full sync (R2)", () => {
    const path = join(dir, "restart.sqlite");
    const intent = makeIntent({ receiptContract: "CRECEIPT" });
    const evidence: Evidence = { intentKey: intent.key, txHash: null, ledger: 7, resultCode: "x" };
    const first = new SqliteStore(path);
    expect(first["pragma"]("journal_mode")).toBe("wal");
    expect(first["pragma"]("synchronous")).toBe(2);
    first.createIntent(intent);
    first.addAttempt(makeAttempt(intent));
    first.addEvidence(evidence);
    first.close();

    const second = new SqliteStore(path);
    expect(second.get(intent.key)).toEqual(intent);
    expect(second.attemptsOf(intent.key)).toEqual([makeAttempt(intent)]);
    expect(second.evidenceOf(intent.key)).toEqual([evidence]);
    second.close();
  });

  it("says StoreBusy while another process is writing, has written nothing, and works again afterwards", () => {
    const dir = mkdtempSync(join(tmpdir(), "payonce-busy-"));
    const path = join(dir, "s.sqlite");
    const [a, b] = [new SqliteStore(path), new SqliteStore(path, Date.now, 20)];
    const key = new Uint8Array(32).fill(1);
    a.transaction(() => {
      a.tryLock(key, "a", 1000);
      expect(() => b.tryLock(key, "b", 1000)).toThrow(StoreBusy);
      expect(() => b.unlock(key, "b")).toThrow(StoreBusy);
      expect(() => b.transaction(() => { throw new Error("must not run"); })).toThrow(StoreBusy);
      a.unlock(key, "a");
    });
    expect(b.tryLock(key, "b", 1000)).toBe(true);
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("two connections share locks and the unique key", () => {
    const path = join(dir, "shared.sqlite");
    const [a, b] = [new SqliteStore(path), new SqliteStore(path)];
    a.createIntent(makeIntent());
    expect(() => b.createIntent(makeIntent({ to: "GOTHER" }))).toThrow(KeyConflict);
    expect(a.tryLock(makeIntent().key, "w1", 10_000)).toBe(true);
    expect(b.tryLock(makeIntent().key, "w2", 10_000)).toBe(false);
    a.close();
    b.close();
  });

  it("refuses a database from another schema version", () => {
    const path = join(dir, "future.sqlite");
    const store = new SqliteStore(path);
    store["pragma"]("user_version = 99");
    store.close();
    expect(() => new SqliteStore(path)).toThrow(/schema version 99/);
  });

  it("gives up opening after about five seconds, and says why", () => {
    const path = join(dir, "held.sqlite");
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    const holder = new DatabaseSync(path);
    holder.exec("BEGIN EXCLUSIVE");
    const began = Date.now();
    let error: unknown;
    try { new SqliteStore(path); } catch (e) { error = e; }
    const waited = Date.now() - began;
    expect(error).toBeInstanceOf(StoreBusy);
    expect((error as Error).message).toMatch(/could not open the store: other processes kept .*held\.sqlite locked for 5 s/);
    expect((error as Error).cause).toMatchObject({ errcode: 5 });
    expect(waited).toBeGreaterThanOrEqual(4_900);
    expect(waited).toBeLessThan(15_000);
    holder.exec("ROLLBACK");
    holder.close();
    const store = new SqliteStore(path, Date.now, 1234);
    expect(store["pragma"]("busy_timeout")).toBe(1234);
    store.close();
  });

  it("two processes open the same new file at the same moment, 25 times: both always can (F-65)", async () => {
    const child = join(dir, "open.mjs");
    writeFileSync(child, `
      const { SqliteStore } = await import(${JSON.stringify(new URL("../.test-build/index.js", import.meta.url).href)});
      process.on("message", ({ path, at }) => {
        while (Date.now() < at); // both leave at the same millisecond
        let said = "opened";
        try { new SqliteStore(path).close(); } catch (e) { said = e.message; }
        process.send(said);
      });
      process.send("ready");`);
    const says = (p: ChildProcess) => new Promise<unknown>((resolve, reject) => {
      const gone = () => reject(new Error("the process ended"));
      p.once("exit", gone).once("message", (m) => (p.off("exit", gone), resolve(m)));
    });
    const both = [fork(child), fork(child)];
    try {
      await Promise.all(both.map(says));
      const rounds: unknown[] = [];
      for (let i = 0; i < 25; i++) {
        const answers = Promise.all(both.map(says));
        const at = Date.now() + 20;
        for (const p of both) p.send({ path: join(dir, `new-${i}.sqlite`), at });
        rounds.push(await answers);
      }
      expect(rounds).toEqual(Array(25).fill(["opened", "opened"]));
    } finally {
      for (const p of both) p.kill();
    }
  }, 60_000);

  it("four processes racing for one lock: one gets it (F10)", async () => {
    const path = join(dir, "race.sqlite");
    new SqliteStore(path).close();
    // Plain SQL, the same statement tryLock uses, so the child needs no TypeScript loader.
    const script = `
      const { DatabaseSync } = require("node:sqlite");
      const db = new DatabaseSync(process.argv[1], { timeout: 5000 });
      const r = db.prepare(${JSON.stringify(SqliteStore.LOCK_SQL)}).run("k", String(process.pid), 1e15, 1);
      process.stdout.write(String(r.changes));`;
    const run = () =>
      new Promise<string>((resolve) => {
        const child = spawn(process.execPath, ["-e", script, path], { stdio: ["ignore", "pipe", "inherit"] });
        let out = "";
        child.stdout.on("data", (d: Buffer) => (out += d.toString()));
        child.on("close", () => resolve(out));
      });
    expect((await Promise.all([run(), run(), run(), run()])).sort()).toEqual(["0", "0", "0", "1"]);
  });
});

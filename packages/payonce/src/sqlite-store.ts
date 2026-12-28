// The durable store, on Node's built-in SQLite (D5).

import type { DatabaseSync } from "node:sqlite";
import { keyToHex } from "./key.js";
import {
  State,
  type Attempt,
  type Evidence,
  type Intent,
  type Mode,
} from "./model.js";
import { KeyConflict, StoreBusy, type Store } from "./store.js";

const SCHEMA_VERSION = 1;
/** How long opening the file is tried while other processes hold it. */
const OPEN_MS = 5000;
/** The low byte is the kind of error: 5 is SQLITE_BUSY, "database is locked". */
const isBusy = (e: unknown) => ((e as { errcode?: number }).errcode ?? 0) % 256 === 5;

const SCHEMA = `
  CREATE TABLE intents (
    key TEXT PRIMARY KEY,
    business_key TEXT NOT NULL,
    mode TEXT NOT NULL,
    receipt_contract TEXT,
    payer TEXT NOT NULL,
    recipient TEXT NOT NULL,
    asset TEXT NOT NULL,
    amount TEXT NOT NULL,
    state TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE attempts (
    intent_key TEXT NOT NULL REFERENCES intents(key),
    n INTEGER NOT NULL,
    tx_hash TEXT NOT NULL,
    signed_xdr TEXT NOT NULL,
    built_at_ledger INTEGER NOT NULL,
    max_ledger INTEGER NOT NULL,
    submitted_at INTEGER,
    result_code TEXT,
    result_ledger INTEGER,
    PRIMARY KEY (intent_key, n)
  );
  -- R4, enforced by the database: at most one attempt per intent without a result.
  CREATE UNIQUE INDEX one_live_attempt ON attempts(intent_key) WHERE result_code IS NULL;
  CREATE TABLE evidence (
    intent_key TEXT NOT NULL REFERENCES intents(key),
    tx_hash TEXT,
    ledger INTEGER NOT NULL,
    result_code TEXT NOT NULL,
    receipt TEXT
  );
  CREATE TABLE locks (key TEXT PRIMARY KEY, worker_id TEXT NOT NULL, expires_at INTEGER NOT NULL);
  CREATE TABLE spend (scope TEXT PRIMARY KEY, total TEXT NOT NULL);
`;

type Row = Record<string, string | number | null>;

function toIntent(r: Row): Intent {
  const intent: Intent = {
    key: fromHex(r.key as string),
    businessKey: r.business_key as string,
    mode: r.mode as Mode,
    payer: r.payer as string,
    to: r.recipient as string,
    asset: r.asset as string,
    amount: r.amount as string,
    state: r.state as State,
    createdAt: r.created_at as number,
    updatedAt: r.updated_at as number,
  };
  if (r.receipt_contract !== null) intent.receiptContract = r.receipt_contract as string;
  return intent;
}

const fromHex = (hex: string) => new Uint8Array(Buffer.from(hex, "hex"));

export class SqliteStore implements Store {
  /** Takes the lock if it is free, expired or already ours. Arguments: key, worker, expiry, now. */
  static readonly LOCK_SQL = `INSERT INTO locks (key, worker_id, expires_at) VALUES (?1, ?2, ?3)
    ON CONFLICT(key) DO UPDATE SET worker_id = excluded.worker_id, expires_at = excluded.expires_at
    WHERE locks.worker_id = excluded.worker_id OR locks.expires_at <= ?4`;

  private db!: DatabaseSync; // set by open()
  private inTransaction = false;

  /** `busyMs` is how long one call waits, and blocks, while another process writes. Opening waits up to 5 s. */
  constructor(path: string, private readonly now: () => number = Date.now, busyMs = 5000) {
    // SQLite does not always wait by itself while another process makes the same new file (F-65).
    const until = Date.now() + OPEN_MS;
    for (let pause = 5; ; pause = Math.min(pause * 2, 100)) {
      try {
        this.open(path, busyMs);
        return;
      } catch (e) {
        if (!isBusy(e) && !(e instanceof StoreBusy)) throw e;
        if (Date.now() >= until) {
          const busy = new StoreBusy(e instanceof StoreBusy ? e.cause : e);
          busy.message = `could not open the store: other processes kept ${path} locked for ${OPEN_MS / 1000} s`;
          throw busy;
        }
        // Blocks, like every call to this store. Not the same pause in every process, so that they do not meet again.
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, pause * (0.5 + Math.random()));
      }
    }
  }

  private open(path: string, busyMs: number): void {
    // Not a plain import: bundlers and test runners that strip "node:" then look for a package
    // called "sqlite", which exists only under the prefixed name.
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    this.db = new DatabaseSync(path);
    try {
      // Before anything that can meet another process. Short, because the constructor tries again.
      this.pragma("busy_timeout = 250");
      this.pragma("journal_mode = WAL");
      // WAL alone can lose the last commits on power loss, and R2 depends on them.
      this.pragma("synchronous = FULL");
      this.pragma("foreign_keys = ON");
      this.transaction(() => {
        const version = this.pragma("user_version");
        if (version === SCHEMA_VERSION) return;
        if (version !== 0) throw new Error(`unsupported store schema version ${version}, expected ${SCHEMA_VERSION}`);
        this.db.exec(SCHEMA);
        this.pragma(`user_version = ${SCHEMA_VERSION}`);
      });
      this.pragma(`busy_timeout = ${Math.trunc(busyMs)}`);
    } catch (e) {
      this.db.close();
      throw e;
    }
  }

  close(): void {
    this.db.close();
  }

  /** Run a PRAGMA and return its value, if it has one. */
  private pragma(text: string): string | number | null {
    const row = this.db.prepare(`PRAGMA ${text}`).get() as Row | undefined;
    return row ? (Object.values(row)[0] ?? null) : null;
  }

  createIntent(i: Intent): void {
    const added = this.db
      .prepare("INSERT INTO intents VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(key) DO NOTHING")
      .run(keyToHex(i.key), i.businessKey, i.mode, i.receiptContract ?? null, i.payer, i.to, i.asset, i.amount, i.state, i.createdAt, i.updatedAt);
    if (added.changes === 0) throw new KeyConflict(this.get(i.key) as Intent, i);
  }

  get(key: Uint8Array): Intent | null {
    const row = this.db.prepare("SELECT * FROM intents WHERE key = ?").get(keyToHex(key)) as Row | undefined;
    return row ? toIntent(row) : null;
  }

  setState(key: Uint8Array, state: State, updatedAt: number = this.now()): void {
    const r = this.db.prepare("UPDATE intents SET state = ?, updated_at = ? WHERE key = ?").run(state, updatedAt, keyToHex(key));
    if (r.changes === 0) throw new Error(`no intent for ${keyToHex(key)}`);
  }

  listOpen(): Intent[] {
    const rows = this.db
      .prepare("SELECT * FROM intents WHERE state NOT IN (?, ?) ORDER BY created_at, rowid")
      .all(State.CONFIRMED, State.NEEDS_ATTENTION) as Row[];
    return rows.map(toIntent);
  }

  addAttempt(a: Attempt): void {
    this.db
      .prepare("INSERT INTO attempts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(
        keyToHex(a.intentKey), a.n, a.txHash, a.signedXdr, a.builtAtLedger, a.maxLedger,
        a.submittedAt ?? null, a.result?.code ?? null, a.result?.ledger ?? null,
      );
  }

  updateAttempt(key: Uint8Array, n: number, change: Pick<Attempt, "submittedAt" | "result">): void {
    const r = this.db
      .prepare(
        `UPDATE attempts SET submitted_at = COALESCE(?, submitted_at), result_code = COALESCE(?, result_code),
         result_ledger = COALESCE(?, result_ledger) WHERE intent_key = ? AND n = ?`,
      )
      .run(change.submittedAt ?? null, change.result?.code ?? null, change.result?.ledger ?? null, keyToHex(key), n);
    if (r.changes === 0) throw new Error(`no attempt ${n} for ${keyToHex(key)}`);
  }

  attemptsOf(key: Uint8Array): Attempt[] {
    const rows = this.db.prepare("SELECT * FROM attempts WHERE intent_key = ? ORDER BY n").all(keyToHex(key)) as Row[];
    return rows.map((r) => {
      const a: Attempt = {
        intentKey: fromHex(r.intent_key as string),
        n: r.n as number,
        txHash: r.tx_hash as string,
        signedXdr: r.signed_xdr as string,
        builtAtLedger: r.built_at_ledger as number,
        maxLedger: r.max_ledger as number,
      };
      if (r.submitted_at !== null) a.submittedAt = r.submitted_at as number;
      if (r.result_code !== null) a.result = { code: r.result_code as string, ledger: r.result_ledger as number };
      return a;
    });
  }

  addEvidence(e: Evidence): void {
    this.db
      .prepare("INSERT INTO evidence VALUES (?, ?, ?, ?, ?)")
      .run(keyToHex(e.intentKey), e.txHash, e.ledger, e.resultCode, e.receipt ? JSON.stringify(e.receipt) : null);
  }

  evidenceOf(key: Uint8Array): Evidence[] {
    const rows = this.db.prepare("SELECT * FROM evidence WHERE intent_key = ? ORDER BY rowid").all(keyToHex(key)) as Row[];
    return rows.map((r) => {
      const e: Evidence = {
        intentKey: fromHex(r.intent_key as string),
        txHash: r.tx_hash as string | null,
        ledger: r.ledger as number,
        resultCode: r.result_code as string,
      };
      if (r.receipt !== null) e.receipt = JSON.parse(r.receipt as string) as NonNullable<Evidence["receipt"]>;
      return e;
    });
  }

  tryLock(key: Uint8Array, workerId: string, ttl: number): boolean {
    return this.transaction(() => {
      const now = this.now();
      return this.db.prepare(SqliteStore.LOCK_SQL).run(keyToHex(key), workerId, now + ttl, now).changes === 1;
    });
  }

  unlock(key: Uint8Array, workerId: string): void {
    this.transaction(() => this.db.prepare("DELETE FROM locks WHERE key = ? AND worker_id = ?").run(keyToHex(key), workerId));
  }

  addSpend(scope: string, amount: bigint, cap: bigint): boolean {
    return this.transaction(() => {
      // Totals are text: they can pass SQLite's 64-bit integers.
      const row = this.db.prepare("SELECT total FROM spend WHERE scope = ?").get(scope) as Row | undefined;
      const total = BigInt(row?.total ?? 0) + amount;
      if (total > cap) return false;
      this.db.prepare("INSERT OR REPLACE INTO spend VALUES (?, ?)").run(scope, total.toString());
      return true;
    });
  }

  transaction<T>(fn: () => T): T {
    if (this.inTransaction) return fn();
    // IMMEDIATE takes the write lock now, so nothing read inside can go stale before the write.
    try {
      this.db.exec("BEGIN IMMEDIATE");
      this.inTransaction = true;
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (e) {
      if (this.db.isTransaction) this.db.exec("ROLLBACK");
      throw isBusy(e) ? new StoreBusy(e) : e;
    } finally {
      this.inTransaction = false;
    }
  }
}

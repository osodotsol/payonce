// Intent store: durable records for intents, attempts and evidence.
// MemoryStore is for tests and local use; SqliteStore is the durable default.
// Everything is synchronous, so nothing else in the process can run inside a transaction.

import { keyToHex } from "./key.js";
import { isOpen, intentParams, type Attempt, type Evidence, type Intent, type State } from "./model.js";

/** Thrown when a key already exists in the store (R1, F14). Nothing is sent. */
export class KeyConflict extends Error {
  readonly existing: Intent;
  /** True when the existing intent has identical immutable parameters. */
  readonly sameParams: boolean;

  constructor(existing: Intent, incoming: Intent) {
    const same = JSON.stringify(intentParams(existing)) === JSON.stringify(intentParams(incoming));
    super(
      same
        ? `payment ${JSON.stringify(existing.businessKey)} already exists with the same parameters (intent ${keyToHex(existing.key)})`
        : `payment ${JSON.stringify(existing.businessKey)} already exists with different parameters (intent ${keyToHex(existing.key)})`,
    );
    this.name = "KeyConflict";
    this.existing = existing;
    this.sameParams = same;
  }
}

/**
 * Other processes kept the store busy for too long. Nothing was written, so it is safe to try again; the
 * engine does so by itself.
 */
export class StoreBusy extends Error {
  constructor(cause?: unknown) {
    super("the store is busy: other processes are writing to it", { cause });
    this.name = "StoreBusy";
  }
}

export interface Store {
  /**
   * Atomically create an intent. The key is unique: if it already exists, throws KeyConflict
   * and stores nothing (R1).
   */
  createIntent(intent: Intent): void;
  get(key: Uint8Array): Intent | null;
  setState(key: Uint8Array, state: State, updatedAt?: number): void;
  /** Intents in non-final states, oldest first. */
  listOpen(): Intent[];

  /** Throws if an earlier attempt has no result, because it may still be live (R4). */
  addAttempt(attempt: Attempt): void;
  updateAttempt(key: Uint8Array, n: number, change: Pick<Attempt, "submittedAt" | "result">): void;
  /** Oldest first. */
  attemptsOf(key: Uint8Array): Attempt[];

  addEvidence(evidence: Evidence): void;
  evidenceOf(key: Uint8Array): Evidence[];

  /**
   * Take or renew the lock on a key for `ttl` ms. False if another worker holds it (F10).
   * An expired lock can be taken, so a crashed worker never blocks a payment for good.
   */
  tryLock(key: Uint8Array, workerId: string, ttl: number): boolean;
  /** Release the lock if `workerId` holds it. */
  unlock(key: Uint8Array, workerId: string): void;

  /** Add to a running total unless it would pass `cap`. False, and nothing added, if so. */
  addSpend(scope: string, amount: bigint, cap: bigint): boolean;

  /** Run `fn` so that all of its writes happen or none do, even across a crash. */
  transaction<T>(fn: () => T): T;
}

const copyIntent = (i: Intent): Intent => ({ ...i, key: new Uint8Array(i.key) });
const copyAttempt = (a: Attempt): Attempt => ({ ...a, intentKey: new Uint8Array(a.intentKey) });
const copyEvidence = (e: Evidence): Evidence => ({ ...e, intentKey: new Uint8Array(e.intentKey) });

interface Tables {
  intents: Map<string, Intent>;
  attempts: Map<string, Attempt[]>;
  evidence: Map<string, Evidence[]>;
  locks: Map<string, { workerId: string; expiresAt: number }>;
  spend: Map<string, bigint>;
}

export class MemoryStore implements Store {
  private t: Tables = { intents: new Map(), attempts: new Map(), evidence: new Map(), locks: new Map(), spend: new Map() };
  private inTransaction = false;

  constructor(private readonly now: () => number = Date.now) {}

  createIntent(intent: Intent): void {
    const id = keyToHex(intent.key);
    const existing = this.t.intents.get(id);
    if (existing) throw new KeyConflict(copyIntent(existing), intent);
    this.t.intents.set(id, copyIntent(intent));
  }

  get(key: Uint8Array): Intent | null {
    const found = this.t.intents.get(keyToHex(key));
    return found ? copyIntent(found) : null;
  }

  setState(key: Uint8Array, state: State, updatedAt: number = this.now()): void {
    const id = this.requireIntent(key);
    this.t.intents.set(id, { ...(this.t.intents.get(id) as Intent), state, updatedAt });
  }

  listOpen(): Intent[] {
    return [...this.t.intents.values()]
      .filter((i) => isOpen(i.state))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(copyIntent);
  }

  addAttempt(attempt: Attempt): void {
    const id = this.requireIntent(attempt.intentKey);
    const list = this.t.attempts.get(id) ?? [];
    if (list.some((a) => a.n === attempt.n)) throw new Error(`attempt ${attempt.n} already exists for ${id}`);
    if (list.some((a) => !a.result)) throw new Error(`an attempt for ${id} may still be live`);
    this.t.attempts.set(id, [...list, copyAttempt(attempt)]);
  }

  updateAttempt(key: Uint8Array, n: number, change: Pick<Attempt, "submittedAt" | "result">): void {
    const id = keyToHex(key);
    const list = this.t.attempts.get(id) ?? [];
    if (!list.some((a) => a.n === n)) throw new Error(`no attempt ${n} for ${id}`);
    this.t.attempts.set(id, list.map((a) => (a.n === n ? { ...a, ...change } : a)));
  }

  attemptsOf(key: Uint8Array): Attempt[] {
    return (this.t.attempts.get(keyToHex(key)) ?? []).map(copyAttempt);
  }

  addEvidence(evidence: Evidence): void {
    const id = this.requireIntent(evidence.intentKey);
    this.t.evidence.set(id, [...(this.t.evidence.get(id) ?? []), copyEvidence(evidence)]);
  }

  evidenceOf(key: Uint8Array): Evidence[] {
    return (this.t.evidence.get(keyToHex(key)) ?? []).map(copyEvidence);
  }

  tryLock(key: Uint8Array, workerId: string, ttl: number): boolean {
    const id = keyToHex(key);
    const held = this.t.locks.get(id);
    if (held && held.workerId !== workerId && held.expiresAt > this.now()) return false;
    this.t.locks.set(id, { workerId, expiresAt: this.now() + ttl });
    return true;
  }

  unlock(key: Uint8Array, workerId: string): void {
    const id = keyToHex(key);
    if (this.t.locks.get(id)?.workerId === workerId) this.t.locks.delete(id);
  }

  addSpend(scope: string, amount: bigint, cap: bigint): boolean {
    const total = (this.t.spend.get(scope) ?? 0n) + amount;
    if (total > cap) return false;
    this.t.spend.set(scope, total);
    return true;
  }

  transaction<T>(fn: () => T): T {
    if (this.inTransaction) return fn();
    // Rows are replaced, never edited in place, so copying the maps is a full snapshot.
    const before: Tables = {
      intents: new Map(this.t.intents),
      attempts: new Map(this.t.attempts),
      evidence: new Map(this.t.evidence),
      locks: new Map(this.t.locks),
      spend: new Map(this.t.spend),
    };
    this.inTransaction = true;
    try {
      return fn();
    } catch (e) {
      this.t = before;
      throw e;
    } finally {
      this.inTransaction = false;
    }
  }

  private requireIntent(key: Uint8Array): string {
    const id = keyToHex(key);
    if (!this.t.intents.has(id)) throw new Error(`no intent for ${id}`);
    return id;
  }
}

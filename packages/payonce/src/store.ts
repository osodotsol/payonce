// Intent store: durable records for intents, attempts and evidence.
// MemoryStore is for tests and local use; the default node:sqlite store lands in M2.

import { keyToHex } from "./key.js";
import { isFinal, isOpen, intentParams, type Attempt, type Evidence, type Intent, type State } from "./model.js";

/** Thrown when a key already exists in the store (R1, F14). Nothing is sent. */
export class KeyConflict extends Error {
  readonly existing: Intent;
  /** True when the existing intent has identical immutable parameters. */
  readonly sameParams: boolean;

  constructor(existing: Intent, incoming: Intent) {
    const same = JSON.stringify(intentParams(existing)) === JSON.stringify(intentParams(incoming));
    super(
      same
        ? `intent ${keyToHex(existing.key)} already exists with the same parameters`
        : `intent ${keyToHex(existing.key)} already exists with different parameters`,
    );
    this.name = "KeyConflict";
    this.existing = existing;
    this.sameParams = same;
  }
}

export interface Store {
  /**
   * Atomically create an intent. The key is unique: if it already exists, throws KeyConflict
   * and stores nothing (R1).
   */
  createIntent(intent: Intent): void;
  get(key: Uint8Array): Intent | null;
  addAttempt(attempt: Attempt): void;
  setState(key: Uint8Array, state: State, updatedAt?: number): void;
  /** Intents in non-final states, oldest first. */
  listOpen(): Intent[];
  addEvidence(evidence: Evidence): void;
}

function cloneIntent(i: Intent): Intent {
  return { ...i, key: new Uint8Array(i.key) };
}

export class MemoryStore implements Store {
  private readonly intents = new Map<string, Intent>();
  private readonly attempts = new Map<string, Attempt[]>();
  private readonly evidence = new Map<string, Evidence[]>();

  createIntent(intent: Intent): void {
    const id = keyToHex(intent.key);
    const existing = this.intents.get(id);
    if (existing) throw new KeyConflict(existing, intent);
    this.intents.set(id, cloneIntent(intent));
  }

  get(key: Uint8Array): Intent | null {
    const found = this.intents.get(keyToHex(key));
    return found ? cloneIntent(found) : null;
  }

  addAttempt(attempt: Attempt): void {
    const id = keyToHex(attempt.intentKey);
    if (!this.intents.has(id)) throw new Error(`no intent for ${id}`);
    const list = this.attempts.get(id) ?? [];
    list.push({ ...attempt, intentKey: new Uint8Array(attempt.intentKey) });
    this.attempts.set(id, list);
  }

  setState(key: Uint8Array, state: State, updatedAt: number = Date.now()): void {
    const id = keyToHex(key);
    const found = this.intents.get(id);
    if (!found) throw new Error(`no intent for ${id}`);
    found.state = state;
    found.updatedAt = updatedAt;
  }

  listOpen(): Intent[] {
    return [...this.intents.values()]
      .filter((i) => isOpen(i.state) && !isFinal(i.state))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(cloneIntent);
  }

  addEvidence(evidence: Evidence): void {
    const id = keyToHex(evidence.intentKey);
    if (!this.intents.has(id)) throw new Error(`no intent for ${id}`);
    const list = this.evidence.get(id) ?? [];
    list.push({ ...evidence, intentKey: new Uint8Array(evidence.intentKey) });
    this.evidence.set(id, list);
  }

  /** Test helpers: attempts and evidence recorded for a key. */
  attemptsOf(key: Uint8Array): Attempt[] {
    return [...(this.attempts.get(keyToHex(key)) ?? [])];
  }

  evidenceOf(key: Uint8Array): Evidence[] {
    return [...(this.evidence.get(keyToHex(key)) ?? [])];
  }
}

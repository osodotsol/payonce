// A fake network, clock and store, plus processes that can be killed at any call.

import { Keypair, Networks } from "@stellar/stellar-sdk";
import { createPayOnce, type PayOnce, type PayOnceOptions, type Payment } from "../../src/engine.js";
import { intentKey } from "../../src/key.js";
import type { Attempt, Mode } from "../../src/model.js";
import { SqliteStore } from "../../src/sqlite-store.js";
import { MemoryStore, type Store } from "../../src/store.js";
import type { Signer } from "../../src/tx.js";
import { FAKE_CONTRACT, FakeRpc, Killed, type FakeRpcOptions } from "./fake-rpc.js";

const LEDGER_MS = 5000;

export type StoreKind = "MemoryStore" | "SqliteStore";
export const STORES: StoreKind[] = ["MemoryStore", "SqliteStore"];

const PAYER = Keypair.random();
export const PAYEE = Keypair.random().publicKey();
export const payment = (over: Partial<Payment> = {}): Payment => ({ key: "p1", to: PAYEE, asset: "native", amount: "1", ...over });

/** One operating-system process. Once killed, nothing it holds works any more. */
export class Proc {
  dead = false;
  calls = 0;
  private readonly kills = new Map<string, number>();
  /** Die on this call, whatever it is. */
  killAtCall = Infinity;

  /** Die the nth time `point` is reached, e.g. "before:rpc.send" or "after:store.addAttempt". */
  killAt(point: string, nth = 1): this {
    this.kills.set(point, nth);
    return this;
  }

  private hit(point: string): void {
    if (this.dead) throw new Killed(point);
    const left = (this.kills.get(point) ?? Infinity) - 1;
    if (this.kills.has(point)) this.kills.set(point, left);
    if (left === 0 || ++this.calls >= this.killAtCall) {
      this.dead = true;
      throw new Killed(point);
    }
  }

  wrap<T extends object>(target: T, name: string): T {
    return new Proxy(target, {
      get: (obj, prop) => {
        const value: unknown = Reflect.get(obj, prop);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          const point = `${name}.${String(prop)}`;
          this.hit(`before:${point}`);
          const result: unknown = Reflect.apply(value, obj, args);
          if (result instanceof Promise) {
            return result.then((r: unknown) => {
              this.hit(`after:${point}`);
              return r;
            });
          }
          this.hit(`after:${point}`);
          return result;
        };
      },
    });
  }
}

export class World {
  now = 0;
  private sleeps = 0;
  readonly rpc: FakeRpc;
  readonly passphrase: string;
  readonly payer = PAYER.publicKey();

  constructor(readonly mode: Mode = "classic", readonly storeKind: StoreKind = "MemoryStore", opts: FakeRpcOptions = {}) {
    this.passphrase = opts.networkPassphrase ?? Networks.TESTNET;
    this.rpc = new FakeRpc(opts);
    this.store = this.newStore();
  }

  readonly store: Store;

  newStore(): Store {
    const clock = () => this.now;
    const store = this.storeKind === "MemoryStore" ? new MemoryStore(clock) : new SqliteStore(":memory:", clock);
    // Tell the fake network which payment each transaction is for, as soon as it is saved.
    const addAttempt = store.addAttempt.bind(store);
    store.addAttempt = (a: Attempt) => {
      this.rpc.track(a.txHash, a.intentKey);
      addAttempt(a);
    };
    return store;
  }

  /** An engine in its own process. */
  start(proc = new Proc(), over: Partial<PayOnceOptions> = {}): PayOnce {
    const signer: Signer = { publicKey: PAYER.publicKey(), sign: (tx) => (tx.sign(PAYER), tx) };
    return createPayOnce({
      networkPassphrase: this.passphrase,
      signer,
      mode: this.mode,
      receiptContract: FAKE_CONTRACT,
      now: () => this.now,
      sleep: (ms) => this.sleep(ms),
      ...over,
      rpc: proc.wrap(over.rpc ?? this.rpc, "rpc"),
      store: proc.wrap(over.store ?? this.store, "store"),
    });
  }

  /** Time passes and ledgers close; nothing really waits. */
  async sleep(ms: number): Promise<void> {
    // Without this, workers that block each other for ever would hang the test run.
    if (++this.sleeps > 50_000) throw new Error("runaway: 50,000 sleeps without finishing");
    const before = Math.floor(this.now / LEDGER_MS);
    this.now += ms;
    this.rpc.advance(Math.floor(this.now / LEDGER_MS) - before);
    await Promise.resolve();
  }

  keyOf(businessKey = "p1"): Uint8Array {
    return intentKey(`${this.passphrase}|payonce`, businessKey);
  }

  /** Times money really moved for this payment, according to the ledger. */
  paid(businessKey = "p1"): number {
    return this.rpc.paidCount(this.keyOf(businessKey));
  }

  /** Different transactions that reached the network. */
  sent(): number {
    return new Set(this.rpc.received).size;
  }
}

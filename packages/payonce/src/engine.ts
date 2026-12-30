// The state machine (R1-R8) and the public API. Only the ledger decides: replies to
// sendTransaction are never used to finish a payment or to start a new attempt.

import { randomUUID } from "node:crypto";
import { Networks } from "@stellar/stellar-sdk";
import {
  AccountNotFound,
  RpcUnavailable,
  judgeNotFound,
  type StellarClient,
  type TxSource,
} from "./client.js";
import { intentKey, keyToHex } from "./key.js";
import {
  State,
  isFinal,
  type Attempt,
  type AttemptResult,
  type Evidence,
  type Intent,
  type Mode,
  type ReceiptData,
} from "./model.js";
import { explain, isRetryable } from "./reasons.js";
import { KeyConflict, StoreBusy, type Store } from "./store.js";
import { next, type TransitionEvent } from "./transitions.js";
import {
  SimulationFailed,
  buildClassicPayment,
  buildReceiptPayment,
  signTx,
  toUnits,
  tokenContract,
  validatePayment,
  type SignedTx,
  type Signer,
} from "./tx.js";

export interface PayOnceOptions {
  rpc: StellarClient & TxSource;
  networkPassphrase: string;
  store: Store;
  signer: Signer;
  mode: Mode;
  /** Required in receipt mode. */
  receiptContract?: string;
  /** Ledgers each transaction stays valid for. Default 60. */
  ledgerWindow?: number;
  /** Must be true, with a spendCap, to run on mainnet. */
  allowMainnet?: boolean;
  /**
   * The most this payer may ever spend from this store, per asset, as decimal strings:
   * { native: "20" }. Counted when a payment is accepted and never given back, even if the
   * payment fails. Assets not listed are refused. Network fees are not counted.
   */
  spendCap?: Record<string, string>;
  /** Separates apps that share a payer. Default "payonce". */
  namespace?: string;
  /** Inclusion fee in stroops. */
  fee?: string;
  /** Time between lookups. Default 1000 ms. */
  pollMs?: number;
  /** How long a crashed worker's payments stay locked. Default 120000 ms. */
  lockTtlMs?: number;
  /** Attempts before giving up. Default 10. */
  maxAttempts?: number;
  /** Failures in a row, of the RPC server or a busy store, before pay() throws and leaves the payment open. Default 30. */
  maxRpcFailures?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export interface Payment {
  /** Your own ID for this payment, e.g. "payroll-2026-12:emp-23". */
  key: string;
  to: string;
  /** "native" or "CODE:ISSUER". */
  asset: string;
  /** Decimal string, e.g. "25.00". */
  amount: string;
}

export interface PayResult {
  key: string;
  state: State;
  /** Present once the payment is final. */
  evidence: Evidence | null;
  /** Why it needs attention, in plain words. */
  reason: string | null;
}

/** One entry of a batch: exactly one of `result` and `error` is set. */
export interface BatchItem {
  key: string;
  result?: PayResult;
  error?: unknown;
}

/** What status() returns: the result so far, and what the payment is. */
export interface PaymentStatus extends PayResult {
  to: string;
  asset: string;
  /** Decimal string, e.g. "25". Trailing zeros are not kept. */
  amount: string;
  /**
   * The transaction that settled a final payment, or the newest one built for an open payment, which may
   * or may not have landed. Null if there is none, e.g. another server's receipt settled it.
   */
  txHash: string | null;
}

export interface BatchOptions {
  /** Payments worked on at once. Default 4. */
  concurrency?: number;
  /**
   * Called once for each payment, as soon as its result or error is known. For showing progress only: a promise
   * it returns is not waited for, and an error in it is ignored. Keep it short: while it blocks, every payment in
   * this process stands still. If that outlasts the lock (`lockTtlMs`), another worker may take the payment over.
   * The lock is checked again before every state change, so the stalled worker then changes nothing.
   * `index` is the place in the list, because a key may be in it twice.
   */
  onItem?: (item: BatchItem, index: number) => void;
}

export interface PayOnce {
  /**
   * Pay once. For a key that is already stored this never sends: it returns the stored result,
   * waiting first if another worker is paying it right now. After a crash, call resume().
   */
  pay(payment: Payment): Promise<PayResult>;
  /** Pay a list. Every payment is saved before the first is sent, so resume() can finish it. */
  payBatch(payments: Payment[], opts?: BatchOptions): Promise<BatchItem[]>;
  /** Drive every open payment to a final state. Call it at startup. */
  resume(): Promise<BatchItem[]>;
  /** What the store knows about a payment, or null. Asks no server. */
  status(key: string): PaymentStatus | null;
}

export class MainnetRefused extends Error {
  constructor() {
    super("mainnet needs allowMainnet: true and a spendCap");
    this.name = "MainnetRefused";
  }
}

export class SpendCapExceeded extends Error {
  constructor(asset: string) {
    super(`this payment would pass the spend cap for ${asset}; nothing was sent`);
    this.name = "SpendCapExceeded";
  }
}

/** Another worker took the payment over, so this one must stop acting on what it saw. */
class LockLost extends Error {}

/** What one run remembers about the current attempt. Losing it in a crash is always safe. */
interface Memory {
  /** When an expired attempt was first seen missing (R4 needs two looks). */
  firstSeenAt: number | null;
  /** Times simulation said AlreadyPaid while the receipt could not be found. */
  contradictions: number;
}

/** Smallest units as a decimal string without trailing zeros: "255000000" is "25.5". */
function plainAmount(units: string): string {
  const digits = units.padStart(8, "0");
  return `${digits.slice(0, -7)}.${digits.slice(-7)}`.replace(/\.?0+$/, "");
}

/** Tell the app about a finished item. An error in its callback, thrown or rejected, stops no payment. */
function report(onItem: BatchOptions["onItem"], item: BatchItem, index: number): void {
  try {
    // An async callback fits the type too, so its rejection must not go unhandled.
    Promise.resolve(onItem?.({ ...item }, index)).catch(() => {});
  } catch {
    // Only progress is lost: the item is still in the list that payBatch returns.
  }
}

const newMemory = (): Memory => ({ firstSeenAt: null, contradictions: 0 });
const MAX_CONTRADICTIONS = 5;

/** The intent and its attempts, read together while holding the lock. */
interface View {
  intent: Intent;
  attempts: Attempt[];
  owner: string;
}

export function createPayOnce(options: PayOnceOptions): PayOnce {
  return new Engine(options);
}

class Engine implements PayOnce {
  private readonly o: PayOnceOptions;
  private readonly store: Store;
  private readonly payer: string;
  private readonly payerLock: Uint8Array;
  private readonly caps: Map<string, bigint> | null;
  private readonly workerId = randomUUID();
  private readonly now: () => number;
  private readonly pollMs: number;
  private readonly lockTtlMs: number;
  private calls = 0;

  constructor(o: PayOnceOptions) {
    const capped = o.spendCap !== undefined && Object.keys(o.spendCap).length > 0;
    if (o.networkPassphrase === Networks.PUBLIC && !(o.allowMainnet === true && capped)) throw new MainnetRefused();
    if (o.mode === "receipt" && !o.receiptContract) throw new Error("receipt mode needs a receiptContract");
    this.o = o;
    this.store = o.store;
    this.payer = o.signer.publicKey;
    this.payerLock = intentKey("payonce/payer-lock", `${o.networkPassphrase}|${this.payer}`);
    this.caps = o.spendCap ? new Map(Object.entries(o.spendCap).map(([a, max]) => [a, BigInt(toUnits(max))])) : null;
    this.now = o.now ?? Date.now;
    this.pollMs = o.pollMs ?? 1000;
    this.lockTtlMs = o.lockTtlMs ?? 120_000;
  }

  // ---------- Public API ----------

  async pay(payment: Payment): Promise<PayResult> {
    const owner = this.newOwner();
    const intent = this.toIntent(payment);
    // Saved and locked together, so another worker never sees it saved but unattended.
    return (await this.untilFree(() => this.save(intent, owner))) ? this.drive(intent.key, owner) : this.waitForStored(intent.key);
  }

  async payBatch(payments: Payment[], opts: BatchOptions = {}): Promise<BatchItem[]> {
    // Before anything is saved: a payment that is saved will be paid, now or by resume() (F-67).
    const concurrency = opts.concurrency ?? 4;
    if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error("concurrency must be a positive integer");
    const items: BatchItem[] = payments.map((p) => ({ key: p.key }));
    const done = (item: BatchItem) => report(opts.onItem, item, items.indexOf(item));
    const mine: [BatchItem, Uint8Array][] = [];
    const stored: [BatchItem, Uint8Array][] = [];
    for (const [i, p] of payments.entries()) {
      const item = items[i] as BatchItem;
      try {
        const intent = this.toIntent(p);
        ((await this.untilFree(() => this.save(intent, null))) ? mine : stored).push([item, intent.key]);
      } catch (e) {
        item.error = e;
        done(item);
      }
    }
    await this.each(mine, concurrency, (key) => this.drive(key, this.newOwner()), done);
    await this.each(stored, 1, (key) => this.waitForStored(key), done);
    return items;
  }

  async resume(): Promise<BatchItem[]> {
    const open = this.store.listOpen();
    const items: BatchItem[] = open.map((i) => ({ key: i.businessKey }));
    await this.each(
      open.map((intent, i) => [items[i] as BatchItem, intent.key]),
      1,
      (key, i) => {
        // Never carry a payment over to another network, payer, mode or contract.
        if (!this.isOurs(open[i] as Intent)) {
          throw new Error("this payment was saved by a different configuration (network, payer, mode, receipt contract or namespace)");
        }
        return this.drive(key, this.newOwner());
      },
    );
    return items;
  }

  status(key: string): PaymentStatus | null {
    const intent = this.store.get(this.keyFor(key));
    if (!intent) return null;
    const result = this.toResult(intent);
    const { to, asset, amount } = intent;
    const txHash = result.evidence ? result.evidence.txHash : (this.store.attemptsOf(intent.key).at(-1)?.txHash ?? null);
    return { ...result, to, asset, amount: plainAmount(amount), txHash };
  }

  // ---------- Intents ----------

  /** The network is part of the key, so a testnet record can never stand for a mainnet payment. */
  private keyFor(businessKey: string): Uint8Array {
    return intentKey(`${this.o.networkPassphrase}|${this.o.namespace ?? "payonce"}`, businessKey);
  }

  private isOurs(i: Intent): boolean {
    return (
      i.payer === this.payer &&
      i.mode === this.o.mode &&
      (i.mode === "classic" || i.receiptContract === this.o.receiptContract) &&
      keyToHex(i.key) === keyToHex(this.keyFor(i.businessKey))
    );
  }

  private toIntent(p: Payment): Intent {
    const now = this.now();
    const intent: Intent = {
      key: this.keyFor(p.key),
      businessKey: p.key,
      mode: this.o.mode,
      ...(this.o.mode === "receipt" && { receiptContract: this.o.receiptContract as string }),
      payer: this.payer,
      to: p.to,
      asset: p.asset,
      amount: toUnits(p.amount),
      state: next(null, "PAY_CALLED") as State,
      createdAt: now,
      updatedAt: now,
    };
    validatePayment(intent, intent.mode);
    return intent;
  }

  /** True if saved, false if already there. Throws KeyConflict or SpendCapExceeded, saving nothing. */
  private save(intent: Intent, lockFor: string | null): boolean {
    return this.store.transaction(() => {
      const existing = this.store.get(intent.key);
      if (existing) {
        const conflict = new KeyConflict(existing, intent);
        if (!conflict.sameParams) throw conflict;
        return false;
      }
      if (this.caps) {
        const scope = `${this.o.networkPassphrase}|${intent.payer}|${intent.asset}`;
        const cap = this.caps.get(intent.asset) ?? 0n;
        if (!this.store.addSpend(scope, BigInt(intent.amount), cap)) throw new SpendCapExceeded(intent.asset);
      }
      this.store.createIntent(intent);
      if (lockFor) this.store.tryLock(intent.key, lockFor, this.lockTtlMs);
      return true;
    });
  }

  private toResult(intent: Intent): PayResult {
    const evidence = isFinal(intent.state) ? (this.store.evidenceOf(intent.key).at(-1) ?? null) : null;
    let reason: string | null = null;
    if (intent.state === State.NEEDS_ATTENTION) {
      reason = explain(evidence?.resultCode ?? "unknown");
      // True when written, but a server with its own store can still pay the key later.
      if (intent.mode === "receipt") reason += " If other servers use this key, check its receipt before paying by hand.";
    }
    return { key: intent.businessKey, state: intent.state, evidence, reason };
  }

  // ---------- Running ----------

  private newOwner(): string {
    return `${this.workerId}:${++this.calls}`;
  }

  private sleep(): Promise<void> {
    return this.o.sleep ? this.o.sleep(this.pollMs) : new Promise((r) => setTimeout(r, this.pollMs));
  }

  /** Run a job per item, at most `limit` at once. One failure never stops the others. */
  private async each(
    work: [BatchItem, Uint8Array][],
    limit: number,
    job: (key: Uint8Array, index: number) => Promise<PayResult>,
    done: (item: BatchItem) => void = () => {},
  ): Promise<void> {
    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < work.length) {
        const index = nextIndex++;
        const [item, key] = work[index] as [BatchItem, Uint8Array];
        try {
          item.result = await job(key, index);
        } catch (e) {
          item.error = e;
        }
        done(item);
      }
    };
    await Promise.all(Array.from({ length: limit }, worker));
  }

  /** Repeat work on the store while other processes keep it busy. Nothing was written when it says so. */
  private async untilFree<T>(work: () => T, tries = this.o.maxRpcFailures ?? 30): Promise<T> {
    for (;;) {
      try {
        return work();
      } catch (e) {
        if (!(e instanceof StoreBusy) || --tries <= 0) throw e;
        await this.sleep();
      }
    }
  }

  /** Give a lock back. If the store stays busy the lock runs out by itself: no reason to lose the result. */
  private async release(key: Uint8Array, owner: string): Promise<void> {
    try {
      await this.untilFree(() => this.store.unlock(key, owner), 5);
    } catch (e) {
      if (!(e instanceof StoreBusy)) throw e;
    }
  }

  /** Wait while a live worker is on it. Never sends (F10). */
  private async waitForStored(key: Uint8Array): Promise<PayResult> {
    const owner = this.newOwner();
    for (;;) {
      const intent = this.store.get(key) as Intent;
      if (isFinal(intent.state)) return this.toResult(intent);
      if (await this.untilFree(() => this.store.tryLock(key, owner, this.lockTtlMs))) {
        // Nobody is working on it, so waiting longer will not help.
        await this.release(key, owner);
        return this.toResult(this.store.get(key) as Intent);
      }
      await this.sleep();
    }
  }

  /** Take the payment from wherever it is to a final state. */
  private async drive(key: Uint8Array, owner: string): Promise<PayResult> {
    const memory = newMemory();
    let failures = 0;
    try {
      for (;;) {
        try {
          const locked = this.store.tryLock(key, owner, this.lockTtlMs);
          const intent = this.store.get(key) as Intent;
          if (isFinal(intent.state)) return this.toResult(intent);
          // One payment at a time per payer: the network takes one transaction per account per
          // ledger, and two built together would use the same sequence number.
          if (!locked || !this.store.tryLock(this.payerLock, owner, this.lockTtlMs)) {
            failures = 0; // the store answered: only failures in a row count
            await this.sleep();
            continue;
          }
          const moved = await this.step({ intent, attempts: this.store.attemptsOf(key), owner }, memory);
          failures = 0;
          if (!moved) await this.sleep();
        } catch (e) {
          if (e instanceof LockLost) {
            Object.assign(memory, newMemory());
          } else if (!(e instanceof RpcUnavailable || e instanceof StoreBusy) || ++failures >= (this.o.maxRpcFailures ?? 30)) {
            throw e; // still open in the store, for resume()
          }
          await this.sleep();
        }
      }
    } finally {
      await this.release(key, owner);
      await this.release(this.payerLock, owner);
    }
  }

  /** One step. True if the state changed, false to wait and look again. */
  private async step(view: View, memory: Memory): Promise<boolean> {
    const attempt = view.attempts.at(-1);
    switch (view.intent.state) {
      case State.INTENT_SAVED:
      case State.PROVEN_DEAD:
        return this.startAttempt(view, memory);
      case State.SIGNED:
        await this.submit(attempt as Attempt);
        // Even with no reply it may have got through, so from here only lookups count (F01).
        return this.move(view, "TX_SUBMITTED", () =>
          this.store.updateAttempt(view.intent.key, (attempt as Attempt).n, { submittedAt: this.now() }),
        );
      case State.SENT:
        return this.check(view, attempt as Attempt, memory);
      default:
        throw new Error(`no step for ${view.intent.state}`);
    }
  }

  /**
   * The only place a state changes. Does nothing unless this worker still holds the lock and
   * the payment is exactly as it was when `view` was read, so a stalled worker cannot act late.
   */
  private move(view: View, event: TransitionEvent, write: () => void = () => {}): true {
    const { key, state } = view.intent;
    this.store.transaction(() => {
      if (!this.store.tryLock(key, view.owner, this.lockTtlMs)) throw new LockLost();
      const unchanged =
        this.store.get(key)?.state === state && this.store.attemptsOf(key).length === view.attempts.length;
      if (!unchanged) throw new LockLost();
      const to = next(state, event);
      if (!to) throw new Error(`transition ${state} + ${event} is not allowed`);
      write();
      this.store.setState(key, to, this.now());
    });
    return true;
  }

  /** Move to a final state with its evidence (R8). */
  private finish(
    view: View,
    event: TransitionEvent,
    evidence: Omit<Evidence, "intentKey">,
    attemptResult?: AttemptResult,
  ): true {
    const { key } = view.intent;
    return this.move(view, event, () => {
      const attempt = view.attempts.at(-1);
      if (attempt && attemptResult) this.store.updateAttempt(key, attempt.n, { result: attemptResult });
      this.store.addEvidence({ intentKey: key, ...evidence });
    });
  }

  // ---------- Before sending ----------

  private async startAttempt(view: View, memory: Memory): Promise<boolean> {
    const { intent, attempts } = view;
    if (intent.mode === "receipt") {
      // R6: if this throws, we do not know, and must not build anything.
      const receipt = await this.o.rpc.readReceipt(intent.payer, intent.key);
      if (receipt) return this.settle(view, receipt, "RECEIPT_FOUND", "BLOCKED_BEFORE_SEND");
    }
    if (attempts.length >= (this.o.maxAttempts ?? 10)) return this.block(view, "tooManyAttempts");

    let signed: SignedTx;
    try {
      signed = await this.build(intent);
    } catch (e) {
      if (e instanceof AccountNotFound) return this.block(view, "payerNotFound");
      if (!(e instanceof SimulationFailed)) throw e;
      // Maybe AlreadyPaid, but only the receipt can say so: go round and read it again.
      if (e.contractError === 1 && ++memory.contradictions < MAX_CONTRADICTIONS) return false;
      return this.block(view, /Error\([^)]*\)/.exec(e.message)?.[0] ?? "simulationFailed");
    }

    // R2: saved, with its state, before the first send.
    this.move(view, intent.state === State.INTENT_SAVED ? "TX_SIGNED" : "NEW_ATTEMPT", () =>
      this.store.addAttempt({ intentKey: intent.key, n: attempts.length + 1, ...signed }),
    );
    Object.assign(memory, newMemory());
    return true;
  }

  private async build(intent: Intent): Promise<SignedTx> {
    const { rpc, networkPassphrase, ledgerWindow, fee, receiptContract, signer } = this.o;
    const context = {
      networkPassphrase,
      sequence: await rpc.accountSequence(intent.payer),
      latestLedger: await rpc.latestLedger(),
      ...(ledgerWindow !== undefined && { ledgerWindow }),
      ...(fee !== undefined && { fee }),
    };
    const built =
      intent.mode === "classic"
        ? buildClassicPayment(intent, context)
        : await buildReceiptPayment({ ...intent, receiptContract: receiptContract as string }, context, rpc);
    return signTx(built, signer);
  }

  /** It cannot be paid, and nothing of ours can still land (R7). */
  private async block(view: View, resultCode: string): Promise<true> {
    const ledger = await this.o.rpc.latestLedger();
    if (view.intent.mode === "receipt") {
      // Last look: another server may have paid since the first one.
      const receipt = await this.o.rpc.readReceipt(view.intent.payer, view.intent.key);
      if (receipt) return this.settle(view, receipt, "RECEIPT_FOUND", "BLOCKED_BEFORE_SEND");
    }
    return this.finish(view, "BLOCKED_BEFORE_SEND", {
      txHash: view.attempts.at(-1)?.txHash ?? null,
      ledger,
      resultCode,
    });
  }

  // ---------- After sending ----------

  /** Send the saved bytes, always the same ones (R5). The reply is ignored: it proves nothing (R3). */
  private async submit(attempt: Attempt): Promise<void> {
    try {
      await this.o.rpc.send(attempt.signedXdr);
    } catch (e) {
      if (!(e instanceof RpcUnavailable)) throw e;
    }
  }

  private async check(view: View, attempt: Attempt, memory: Memory): Promise<boolean> {
    const { intent } = view;
    const { txHash } = attempt;
    const isReceiptMode = intent.mode === "receipt";
    const seen = await this.o.rpc.getTx(txHash);

    if (seen.status === "SUCCESS") {
      const { ledger, resultCode } = seen;
      const receipt = isReceiptMode ? await this.o.rpc.readReceipt(intent.payer, intent.key) : null;
      // It landed, so the receipt exists: that node is behind. Never final without evidence (R8).
      if (isReceiptMode && !receipt) {
        throw new RpcUnavailable("readReceipt", new Error("the payment landed but its receipt is not visible yet"));
      }
      const evidence = { txHash, ledger, resultCode, ...(receipt && { receipt }) };
      return this.finish(view, "LOOKUP_SUCCESS", evidence, { code: resultCode, ledger });
    }

    if (seen.status === "FAILED") {
      const result = { code: seen.resultCode, ledger: seen.ledger };
      if (isReceiptMode) {
        const receipt = await this.o.rpc.readReceipt(intent.payer, intent.key);
        if (receipt) return this.settle(view, receipt, "LOOKUP_FAILED_RECEIPT_FOUND", "LOOKUP_FAILED_PERMANENT", result);
      }
      if (isRetryable(result.code)) {
        return this.move(view, "LOOKUP_FAILED_RETRYABLE", () =>
          this.store.updateAttempt(intent.key, attempt.n, { result }),
        );
      }
      return this.finish(view, "LOOKUP_FAILED_PERMANENT", { txHash, ledger: result.ledger, resultCode: result.code }, result);
    }

    const verdict = judgeNotFound(attempt, seen, memory.firstSeenAt);
    switch (verdict.kind) {
      case "alive":
        await this.submit(attempt);
        return false;
      case "expiredOnce":
        memory.firstSeenAt = verdict.firstSeenAt;
        return false;
      case "dead":
        return this.move(view, "LOOKUP_NOT_FOUND_EXPIRED", () =>
          this.store.updateAttempt(intent.key, attempt.n, { result: { code: "expired", ledger: seen.latestLedger } }),
        );
      case "outsideHistory": {
        const receipt = isReceiptMode ? await this.o.rpc.readReceipt(intent.payer, intent.key) : null;
        if (receipt) return this.settle(view, receipt, "RECEIPT_FOUND", "HISTORY_WINDOW_EXCEEDED");
        return this.finish(view, "HISTORY_WINDOW_EXCEEDED", {
          txHash,
          ledger: seen.latestLedger,
          resultCode: "outsideHistory",
        });
      }
    }
  }

  /** The key is paid on-chain. Confirm it, unless the receipt is for a different payment. */
  private settle(
    view: View,
    receipt: ReceiptData,
    found: TransitionEvent,
    mismatch: TransitionEvent,
    attemptResult?: AttemptResult,
  ): true {
    const { to, amount, asset } = view.intent;
    const token = tokenContract(asset, this.o.networkPassphrase);
    const matches = receipt.token === token && receipt.to === to && receipt.amount === amount;
    return this.finish(
      view,
      matches ? found : mismatch,
      { txHash: null, ledger: receipt.ledger, resultCode: matches ? "receiptFound" : "receiptMismatch", receipt },
      attemptResult,
    );
  }
}

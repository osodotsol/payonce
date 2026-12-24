// A scriptable, in-memory Stellar for tests. It keeps its own ledger, so tests can check
// what really happened there rather than what the library believes happened.

import {
  Asset,
  Networks,
  SorobanDataBuilder,
  StrKey,
  Transaction,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  AccountNotFound,
  RpcUnavailable,
  type SendReply,
  type SendStatus,
  type StellarClient,
  type TxLookup,
  type TxSource,
} from "../../src/client.js";
import { keyToHex } from "../../src/key.js";
import type { ReceiptData } from "../../src/model.js";
import { txHashHex } from "../../src/stellar.js";

type Method = "send" | "getTx" | "latestLedger" | "readReceipt" | "accountSequence" | "simulate";
/** "after:send" means the network has the transaction but the caller died before the reply. */
export type KillPoint = `${"before" | "after"}:${Method}` | (string & {});

/** Thrown at a kill point. Stands for process death: library code must never catch it. */
export class Killed extends Error {
  constructor(readonly point: string) {
    super(`killed at ${point}`);
    this.name = "Killed";
  }
}

export type Fault =
  /** No reply. `delivered` says whether the request got through anyway. */
  | { kind: "timeout" | "http5xx"; delivered: boolean }
  /** (send only) A forced reply, whatever really happened to the transaction. */
  | { kind: "reply"; status: SendStatus; resultCode?: string; delivered: boolean };

interface Landed {
  hash: string;
  ledger: number;
  status: "SUCCESS" | "FAILED";
  resultCode: string;
  key: string;
}

export interface FakeRpcOptions {
  ledger?: number;
  /** How many ledgers back lookups can see. */
  retention?: number;
  networkPassphrase?: string;
}

export class FakeRpc implements StellarClient, TxSource {
  ledger: number;
  /** How far behind the ledger the node answering getTx is. */
  lookupLag = 0;
  /** Ledgers to close after each getTx, so polling loops make progress. */
  ledgersPerLookup = 0;
  /** Accounts that do not exist. */
  readonly missingAccounts = new Set<string>();
  /** Called when no scripted fault is queued. */
  chaos?: (method: Method) => Fault | null;
  /** False keeps a pending transaction waiting for a later ledger, as in a congested network. */
  landsNow: () => boolean = () => true;
  /** Every submission that reached the network, in order. */
  readonly received: string[] = [];

  private readonly retention: number;
  private readonly passphrase: string;
  private readonly pending = new Map<string, Transaction>();
  private readonly landed = new Map<string, Landed>();
  private readonly receipts = new Map<string, ReceiptData>();
  private readonly sequences = new Map<string, bigint>();
  private readonly keys = new Map<string, string>();
  private readonly faults = new Map<Method, (Fault | null)[]>();
  private readonly landingFailures: string[] = [];
  private readonly simulationFailures: string[] = [];
  private readonly kills = new Map<string, number>();

  constructor(opts: FakeRpcOptions = {}) {
    this.ledger = opts.ledger ?? 1000;
    this.retention = opts.retention ?? 120_960;
    this.passphrase = opts.networkPassphrase ?? Networks.TESTNET;
  }

  // ---------- Scripting ----------

  /** Queue faults for the next calls to `method`, in order; null means a normal call. */
  script(method: Method, ...faults: (Fault | null)[]): this {
    this.faults.set(method, [...(this.faults.get(method) ?? []), ...faults]);
    return this;
  }

  /** Make the next transactions to land fail on-chain with these codes. */
  failNextLanding(...codes: string[]): this {
    this.landingFailures.push(...codes);
    return this;
  }

  /** Make the next simulations fail with these errors. */
  failNextSimulation(...errors: string[]): this {
    this.simulationFailures.push(...errors);
    return this;
  }

  /** Kill the caller the nth time it reaches `point`. */
  killAt(point: KillPoint, nth = 1): this {
    this.kills.set(point, nth);
    return this;
  }

  /** A named point. Methods hit their own; code under test can report others through a hook. */
  reach(point: KillPoint): void {
    const left = this.kills.get(point);
    if (left === undefined) return;
    if (left > 1) {
      this.kills.set(point, left - 1);
      return;
    }
    this.kills.delete(point);
    throw new Killed(point);
  }

  /** Say which intent a classic transaction pays. Receipt-mode keys are read from the call. */
  track(hash: string, key: Uint8Array): this {
    this.keys.set(hash, keyToHex(key));
    return this;
  }

  /** Close `n` ledgers. Pending transactions land in the next one if still in bounds. */
  advance(n = 1): this {
    for (let i = 0; i < n; i++) {
      this.ledger++;
      for (const [hash, tx] of this.pending) {
        const expired = this.ledger > (tx.ledgerBounds?.maxLedger || Infinity);
        if (!expired && !this.landsNow()) continue;
        this.pending.delete(hash);
        if (!expired) this.close(hash, tx);
      }
    }
    return this;
  }

  // ---------- What the ledger says ----------

  /** Transactions included in a ledger for this key, failed ones too. */
  landedCount(key: Uint8Array): number {
    return this.landedFor(key).length;
  }

  /** Transactions that moved money for this key. Must never exceed 1. */
  paidCount(key: Uint8Array): number {
    return this.landedFor(key).filter((t) => t.status === "SUCCESS").length;
  }

  /** Every transaction included in a ledger, oldest first. */
  history(): Readonly<Landed>[] {
    return [...this.landed.values()];
  }

  private landedFor(key: Uint8Array): Landed[] {
    const untracked = [...this.landed.values()].find((t) => t.key === "");
    // An unattributed payment would make a double payment invisible.
    if (untracked) throw new Error(`landed tx ${untracked.hash} has no intent key; call track()`);
    return [...this.landed.values()].filter((t) => t.key === keyToHex(key));
  }

  // ---------- StellarClient ----------

  send(signedXdr: string): Promise<SendReply> {
    return this.run("send", () => this.submit(signedXdr));
  }

  getTx(hash: string): Promise<TxLookup> {
    return this.run("getTx", () => {
      const latestLedger = this.ledger - this.lookupLag;
      const range = { latestLedger, oldestLedger: Math.max(1, latestLedger - this.retention + 1) };
      const tx = this.landed.get(hash);
      const visible = tx && tx.ledger <= range.latestLedger && tx.ledger >= range.oldestLedger;
      this.advance(this.ledgersPerLookup);
      if (!visible) return { ...range, status: "NOT_FOUND" };
      return { ...range, status: tx.status, ledger: tx.ledger, resultCode: tx.resultCode };
    });
  }

  latestLedger(): Promise<number> {
    return this.run("latestLedger", () => this.ledger);
  }

  readReceipt(payer: string, key: Uint8Array): Promise<ReceiptData | null> {
    return this.run("readReceipt", () => this.receipts.get(`${payer}:${keyToHex(key)}`) ?? null);
  }

  // ---------- TxSource ----------

  accountSequence(account: string): Promise<string> {
    return this.run("accountSequence", () => {
      if (this.missingAccounts.has(account)) throw new AccountNotFound(account);
      return this.sequenceOf(account).toString();
    });
  }

  simulate(tx: Transaction): Promise<rpc.Api.SimulateTransactionResponse> {
    return this.run("simulate", () => {
      const base = { id: "1", latestLedger: this.ledger, events: [], _parsed: true };
      const failure = this.simulationFailures.shift();
      if (failure) return { ...base, error: failure };
      const pay = receiptCall(tx);
      if (pay && this.receipts.has(`${pay.payer}:${pay.key}`)) {
        return { ...base, error: "HostError: Error(Contract, #1)" };
      }
      return {
        ...base,
        transactionData: new SorobanDataBuilder().setResourceFee(5000),
        minResourceFee: "5000",
        result: { auth: [], retval: xdr.ScVal.scvVoid() },
      };
    });
  }

  // ---------- Internals ----------

  private async run<T>(method: Method, real: () => T): Promise<T> {
    this.reach(`before:${method}`);
    const queued = this.faults.get(method);
    const fault = queued?.length ? (queued.shift() ?? null) : (this.chaos?.(method) ?? null);
    let result: T | undefined;
    if (!fault || fault.delivered) result = real();
    this.reach(`after:${method}`);
    if (!fault) return result as T;
    if (fault.kind === "reply") {
      if (method !== "send") throw new Error("reply faults only apply to send");
      const reply: SendReply = { status: fault.status };
      if (fault.resultCode !== undefined) reply.resultCode = fault.resultCode;
      return reply as T;
    }
    throw new RpcUnavailable(method, new Error(fault.kind === "timeout" ? "timeout" : "HTTP 503"));
  }

  private submit(signedXdr: string): SendReply {
    const tx = TransactionBuilder.fromXdr(signedXdr, this.passphrase);
    if (!(tx instanceof Transaction)) throw new Error("fee bumps are not supported");
    const hash = txHashHex(tx);
    this.received.push(hash);

    // Same replies as the 23 Dec spike: DUPLICATE while queued, TRY_AGAIN_LATER once landed.
    if (this.pending.has(hash)) return { status: "DUPLICATE" };
    if (this.landed.has(hash)) return { status: "TRY_AGAIN_LATER" };
    if (this.ledger > (tx.ledgerBounds?.maxLedger || Infinity)) return { status: "ERROR", resultCode: "txTooLate" };
    if (BigInt(tx.sequence) !== this.sequenceOf(tx.source) + 1n) return { status: "ERROR", resultCode: "txBadSeq" };
    if ([...this.pending.values()].some((p) => p.source === tx.source)) return { status: "TRY_AGAIN_LATER" };
    this.pending.set(hash, tx);
    return { status: "PENDING" };
  }

  private close(hash: string, tx: Transaction): void {
    this.sequences.set(tx.source, BigInt(tx.sequence));

    const pay = receiptCall(tx);
    const id = pay && `${pay.payer}:${pay.key}`;
    let failure = this.landingFailures.shift();
    if (id && this.receipts.has(id)) failure ??= "invokeHostFunctionTrapped";
    if (!failure && pay && id) this.receipts.set(id, { token: pay.token, to: pay.to, amount: pay.amount, ledger: this.ledger });

    this.landed.set(hash, {
      hash,
      ledger: this.ledger,
      status: failure ? "FAILED" : "SUCCESS",
      resultCode: failure ?? "txSuccess",
      key: pay?.key ?? this.keys.get(hash) ?? "",
    });
  }

  private sequenceOf(account: string): bigint {
    return this.sequences.get(account) ?? 100n;
  }
}

/** The arguments of a receipt-contract `pay` call, or null for any other transaction. */
function receiptCall(tx: Transaction): { payer: string; token: string; to: string; amount: string; key: string } | null {
  const op = tx.operations[0];
  if (op?.type !== "invokeHostFunction" || op.func.type !== "hostFunctionTypeInvokeContract") return null;
  const [payer, token, to, amount, key] = op.func.value.args.map((a) => scValToNative(a) as unknown);
  return {
    payer: payer as string,
    token: token as string,
    to: to as string,
    amount: String(amount),
    key: keyToHex(key as Uint8Array),
  };
}

/** Fixed, valid testnet identifiers that belong to nobody. */
export const FAKE_CONTRACT = StrKey.encodeContract(Buffer.alloc(32, 7));
export const NATIVE_SAC = Asset.native().contractId(Networks.TESTNET);

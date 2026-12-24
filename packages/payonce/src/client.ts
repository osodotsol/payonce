// The Stellar client: the only part of the library that talks to the network, and the only
// source of outcomes (R3). See PLAN.md → "How the parts connect".

import {
  Account,
  BASE_FEE,
  Contract,
  Keypair,
  TimeoutInfinite,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { ReceiptData } from "./model.js";
import { detailedResultCode, resultCode } from "./stellar.js";

export type SendStatus = "PENDING" | "DUPLICATE" | "TRY_AGAIN_LATER" | "ERROR";

/** A reply to a submission. Only ever a hint: it never decides an outcome (R3). */
export interface SendReply {
  status: SendStatus;
  /** Present when status is ERROR. */
  resultCode?: string;
}

/** The ledger range the answering node knew about, taken from the same response. */
export interface LedgerRange {
  latestLedger: number;
  oldestLedger: number;
}

export type TxLookup = LedgerRange &
  (
    | { status: "SUCCESS" | "FAILED"; ledger: number; resultCode: string }
    | { status: "NOT_FOUND" }
  );

export interface StellarClient {
  /** Submit signed transaction XDR (base64). */
  send(signedXdr: string): Promise<SendReply>;
  /** Look a transaction up by its 64-character hex hash. */
  getTx(hash: string): Promise<TxLookup>;
  latestLedger(): Promise<number>;
  /**
   * The receipt for (payer, key), or null when the contract says there is none. Any failure
   * to find out throws: "unknown" must never look like "not paid" (R6).
   */
  readReceipt(payer: string, key: Uint8Array): Promise<ReceiptData | null>;
}

/** What building a transaction needs from the network. Kept apart from StellarClient. */
export interface TxSource {
  /** The account's current sequence number. Throws AccountNotFound only if it surely has none. */
  accountSequence(account: string): Promise<string>;
  simulate(tx: Transaction): Promise<rpc.Api.SimulateTransactionResponse>;
}

/** The RPC gave no usable answer (timeout, 5xx, bad response). Says nothing about the payment. */
export class RpcUnavailable extends Error {
  constructor(method: string, cause: unknown) {
    const detail =
      typeof cause === "object" && cause !== null && "message" in cause ? String(cause.message) : String(cause);
    super(`RPC ${method} failed: ${detail}`, { cause });
    this.name = "RpcUnavailable";
  }
}

/** The ledger was read and the account is not on it. */
export class AccountNotFound extends Error {
  constructor(account: string) {
    super(`account ${account} does not exist`);
    this.name = "AccountNotFound";
  }
}

// ---------- Expiry and retention (R4, F05, F06, F13) ----------

export interface AttemptWindow {
  /** Latest ledger when the transaction was built, so it can only land after this one. */
  builtAtLedger: number;
  /** Last ledger that can include it. */
  maxLedger: number;
}

export type NotFoundVerdict =
  /** It can still land: resend the same bytes (F05). */
  | { kind: "alive" }
  /** Past maxLedger, seen once. Look again after another ledger, passing this back. */
  | { kind: "expiredOnce"; firstSeenAt: number }
  /** Past maxLedger, seen twice: a new attempt is safe (F06). */
  | { kind: "dead" }
  /** The node no longer holds every ledger it could have landed in, so NOT_FOUND proves nothing (F13). */
  | { kind: "outsideHistory" };

/**
 * What a NOT_FOUND lookup proves. Uses only the ledger range from that same response: a
 * separate latestLedger() call can be answered by a node that is ahead of the one that did
 * the lookup, which would declare a landed transaction dead and pay twice.
 *
 * @param firstSeenAt `firstSeenAt` from an earlier "expiredOnce" verdict for this attempt.
 */
export function judgeNotFound(
  attempt: AttemptWindow,
  seen: LedgerRange,
  firstSeenAt: number | null = null,
): NotFoundVerdict {
  if (seen.latestLedger <= attempt.maxLedger) return { kind: "alive" };
  if (seen.oldestLedger > attempt.builtAtLedger) return { kind: "outsideHistory" };
  if (firstSeenAt === null || firstSeenAt <= attempt.maxLedger) {
    return { kind: "expiredOnce", firstSeenAt: seen.latestLedger };
  }
  return seen.latestLedger > firstSeenAt ? { kind: "dead" } : { kind: "expiredOnce", firstSeenAt };
}

// ---------- Real client ----------

/** The SDK server methods RpcClient uses. Tests pass a stub; nothing else should. */
export type RpcServerLike = Pick<
  rpc.Server,
  "sendTransaction" | "getTransaction" | "getLatestLedger" | "getLedgerEntries" | "simulateTransaction"
>;

export interface RpcClientOptions {
  rpcUrl: string;
  networkPassphrase: string;
  /** Needed for readReceipt (receipt mode). */
  receiptContract?: string;
  /** Per-request limit. The SDK default is no limit, which could hang a payment. */
  timeoutMs?: number;
  server?: RpcServerLike;
}

const DEFAULT_TIMEOUT_MS = 30_000;

async function call<T>(method: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    throw new RpcUnavailable(method, e);
  }
}

export class RpcClient implements StellarClient, TxSource {
  private readonly server: RpcServerLike;
  private readonly networkPassphrase: string;
  private readonly receiptContract: string | undefined;

  constructor(opts: RpcClientOptions) {
    this.server = opts.server ?? new rpc.Server(opts.rpcUrl, { timeout: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS });
    this.networkPassphrase = opts.networkPassphrase;
    this.receiptContract = opts.receiptContract;
  }

  async send(signedXdr: string): Promise<SendReply> {
    const tx = TransactionBuilder.fromXdr(signedXdr, this.networkPassphrase);
    const reply = await call("sendTransaction", () => this.server.sendTransaction(tx));
    return reply.status === "ERROR"
      ? { status: "ERROR", resultCode: resultCode(reply.errorResult) }
      : { status: reply.status };
  }

  async getTx(hash: string): Promise<TxLookup> {
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("transaction hash must be 64 lowercase hex characters");
    const r = await call("getTransaction", () => this.server.getTransaction(hash));
    const range = { latestLedger: r.latestLedger, oldestLedger: r.oldestLedger };
    switch (r.status) {
      case rpc.Api.GetTransactionStatus.NOT_FOUND:
        return { ...range, status: "NOT_FOUND" };
      case rpc.Api.GetTransactionStatus.SUCCESS:
      case rpc.Api.GetTransactionStatus.FAILED:
        return { ...range, status: r.status, ledger: r.ledger, resultCode: detailedResultCode(r.resultXdr) };
      default:
        throw new RpcUnavailable("getTransaction", new Error("unrecognised transaction status"));
    }
  }

  async latestLedger(): Promise<number> {
    return (await call("getLatestLedger", () => this.server.getLatestLedger())).sequence;
  }

  async readReceipt(payer: string, key: Uint8Array): Promise<ReceiptData | null> {
    if (!this.receiptContract) throw new Error("receiptContract is required to read receipts");
    if (key.length !== 32) throw new Error(`key must be 32 bytes, got ${key.length}`);

    // Simulation only: never signed or sent, so the sequence number does not matter.
    const tx = new TransactionBuilder(new Account(payer, "0"), {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(
        new Contract(this.receiptContract).call(
          "receipt",
          nativeToScVal(payer, { type: "address" }),
          xdr.ScVal.scvBytes(key),
        ),
      )
      .setTimeout(TimeoutInfinite)
      .build();

    const sim = await this.simulate(tx);
    if (!rpc.Api.isSimulationSuccess(sim) || !sim.result) {
      const reason = rpc.Api.isSimulationError(sim) ? sim.error : "no return value";
      throw new RpcUnavailable("receipt simulation", new Error(reason));
    }
    const value: unknown = scValToNative(sim.result.retval);
    if (value === null || value === undefined) return null;
    const { token, to, amount, ledger } = value as { token?: string; to: string; amount: bigint; ledger: number };
    // Contracts deployed before F-24 leave the token out. Not an outage, so do not retry it.
    if (!token) throw new Error(`receipt contract ${this.receiptContract} does not record the token; deploy the current one`);
    return { token, to, amount: amount.toString(), ledger };
  }

  async accountSequence(account: string): Promise<string> {
    // Not server.getAccount(): SDK 17.4 reports every failure there, even a timeout, as
    // "Account not found", which would turn an outage into a permanent error.
    const key = xdr.LedgerKey.account(
      new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(account).xdrPublicKey() }),
    );
    const { entries } = await call("getLedgerEntries", () => this.server.getLedgerEntries(key));
    const entry = entries[0]?.val;
    if (!entry) throw new AccountNotFound(account);
    if (entry.type !== "account") throw new RpcUnavailable("getLedgerEntries", new Error("not an account entry"));
    return entry.value.seqNum.toString();
  }

  simulate(tx: Transaction): Promise<rpc.Api.SimulateTransactionResponse> {
    return call("simulateTransaction", () => this.server.simulateTransaction(tx));
  }
}

// Builds and signs payment transactions. Ledger bounds are the only expiry (D4, F-07).

import {
  Account,
  Asset,
  BASE_FEE,
  Contract,
  Memo,
  Operation,
  StrKey,
  TimeoutInfinite,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import type { TxSource } from "./client.js";
import type { Mode } from "./model.js";
import { txHashHex } from "./stellar.js";

export const DEFAULT_LEDGER_WINDOW = 60;

const INT64_MAX = 2n ** 63n - 1n;
const INT128_MAX = 2n ** 127n - 1n;
const UINT32_MAX = 2 ** 32 - 1;

/** Supplied by the app. The library never sees or stores a secret key. */
export interface Signer {
  readonly publicKey: string;
  /** Add a signature to `tx` and return it. Must not change anything else. */
  sign(tx: Transaction): Transaction | Promise<Transaction>;
}

export interface PaymentParams {
  payer: string;
  to: string;
  /** "native" or "CODE:ISSUER". */
  asset: string;
  /** Smallest units, integer string. */
  amount: string;
}

export interface BuildContext {
  networkPassphrase: string;
  /** The payer's current sequence number; the transaction uses the next one. */
  sequence: string;
  latestLedger: number;
  /** Ledgers the transaction stays valid for. Default 60. */
  ledgerWindow?: number;
  /** Inclusion fee in stroops. */
  fee?: string;
}

export interface KeyedPaymentParams extends PaymentParams {
  /** The 32-byte intent key: a hash of the network, the namespace and the business key. */
  key: Uint8Array;
}

export interface ReceiptPaymentParams extends KeyedPaymentParams {
  receiptContract: string;
}

export interface BuiltTx {
  tx: Transaction;
  builtAtLedger: number;
  maxLedger: number;
}

export interface SignedTx {
  signedXdr: string;
  txHash: string;
  builtAtLedger: number;
  maxLedger: number;
}

/** Bad input, caught before anything is signed. */
export class InvalidPayment extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPayment";
  }
}

/** The contract call failed in simulation, so nothing was signed or sent. */
export class SimulationFailed extends Error {
  /** The contract's error number, if it gave one (AlreadyPaid = 1, BadAmount = 2). */
  readonly contractError: number | null;

  constructor(reason: string) {
    super(`simulation failed: ${reason}`);
    this.name = "SimulationFailed";
    const match = /Error\(Contract, #(\d+)\)/.exec(reason);
    this.contractError = match ? Number(match[1]) : null;
  }
}

// ---------- Validation ----------

function parseAmount(amount: string, max: bigint): bigint {
  // No leading zeros, so that equal amounts are equal strings when checked for KeyConflict.
  if (typeof amount !== "string" || !/^[1-9][0-9]*$/.test(amount)) {
    throw new InvalidPayment("amount must be a positive integer string in the smallest unit");
  }
  const value = BigInt(amount);
  if (value > max) throw new InvalidPayment("amount is too large");
  return value;
}

function parseAsset(asset: string): Asset {
  if (asset === "native") return Asset.native();
  const [code, issuer, ...rest] = asset.split(":");
  if (!code || !issuer || rest.length > 0 || !/^[A-Za-z0-9]{1,12}$/.test(code) || !StrKey.isValidEd25519PublicKey(issuer)) {
    throw new InvalidPayment('asset must be "native" or "CODE:ISSUER"');
  }
  return new Asset(code, issuer);
}

/** The token contract (SAC) behind an asset, which is what a receipt records. */
export function tokenContract(asset: string, networkPassphrase: string): string {
  return parseAsset(asset).contractId(networkPassphrase);
}

/**
 * Check a payment before anything is saved, simulated or signed. Contracts can only be paid
 * in receipt mode; classic payments go to accounts.
 */
export function validatePayment(params: PaymentParams, mode: Mode): { asset: Asset; amount: bigint } {
  checkAccount("payer", params.payer);
  if (mode === "classic" || !StrKey.isValidContract(params.to)) checkAccount("to", params.to);
  return { asset: parseAsset(params.asset), amount: parseAmount(params.amount, mode === "classic" ? INT64_MAX : INT128_MAX) };
}

/** "25.00" to "250000000". Classic assets, and so their token contracts, have 7 decimals. */
export function toUnits(decimal: string): string {
  const match = typeof decimal === "string" ? /^(0|[1-9][0-9]*)(?:\.([0-9]{1,7}))?$/.exec(decimal) : null;
  if (!match || match[0] !== decimal) throw new InvalidPayment('amount must be a decimal string with at most 7 decimals, e.g. "25.00"');
  const units = BigInt(`${match[1]}${(match[2] ?? "").padEnd(7, "0")}`);
  if (units === 0n) throw new InvalidPayment("amount must be more than zero");
  return units.toString();
}

function checkAccount(name: string, address: string): void {
  if (!StrKey.isValidEd25519PublicKey(address)) throw new InvalidPayment(`${name} must be a Stellar account address (G...)`);
}

function maxLedgerFor(ctx: BuildContext): number {
  const window = ctx.ledgerWindow ?? DEFAULT_LEDGER_WINDOW;
  if (!Number.isInteger(window) || window < 1) throw new InvalidPayment("ledgerWindow must be a positive integer");
  if (!Number.isInteger(ctx.latestLedger) || ctx.latestLedger < 1) throw new InvalidPayment("latestLedger must be a positive integer");
  const maxLedger = ctx.latestLedger + window;
  if (maxLedger > UINT32_MAX) throw new InvalidPayment("ledgerWindow is too large");
  return maxLedger;
}

/** Smallest units to the 7-decimal string classic operations take, without floats. */
function toDecimal(units: bigint): string {
  const digits = units.toString().padStart(8, "0");
  return `${digits.slice(0, -7)}.${digits.slice(-7)}`;
}

// ---------- Building ----------

function buildTx(payer: string, operation: xdr.Operation, ctx: BuildContext, maxLedger: number, memo: Memo = Memo.none()): Transaction {
  return (
    new TransactionBuilder(new Account(payer, ctx.sequence), {
      fee: ctx.fee ?? BASE_FEE,
      networkPassphrase: ctx.networkPassphrase,
      memo,
    })
      .addOperation(operation)
      .setLedgerbounds(0, maxLedger)
      // Time bounds are off on purpose; the SDK insists on being told so (F-07).
      .setTimeout(TimeoutInfinite)
      .build()
  );
}

/** A transaction that never expires could land after its replacement and pay twice. */
function assertExpiry(tx: Transaction, maxLedger: number): void {
  if (tx.ledgerBounds?.maxLedger !== maxLedger) throw new Error("built transaction lost its ledger bounds");
  if (tx.timeBounds && tx.timeBounds.maxTime !== "0") throw new Error("built transaction has a time bound");
}

function checkKey(key: Uint8Array): void {
  if (!(key instanceof Uint8Array) || key.length !== 32) throw new InvalidPayment("key must be 32 bytes");
}

/**
 * A native or issued-asset payment (classic mode). Its memo is the intent key. Without it, two payments of the same amount
 * to the same recipient could be one and the same transaction, which pays once and confirms both (F-66).
 */
export function buildClassicPayment(params: KeyedPaymentParams, ctx: BuildContext): BuiltTx {
  const { asset, amount } = validatePayment(params, "classic");
  checkKey(params.key);
  const maxLedger = maxLedgerFor(ctx);

  const tx = buildTx(params.payer, Operation.payment({ destination: params.to, asset, amount: toDecimal(amount) }), ctx, maxLedger, Memo.hash(Buffer.from(params.key)));
  assertExpiry(tx, maxLedger);
  return { tx, builtAtLedger: ctx.latestLedger, maxLedger };
}

/**
 * A `pay` call on the receipt contract (receipt mode), simulated and ready to sign.
 * Throws SimulationFailed if the contract refuses, e.g. contractError 1 for AlreadyPaid.
 */
export async function buildReceiptPayment(
  params: ReceiptPaymentParams,
  ctx: BuildContext,
  source: Pick<TxSource, "simulate">,
): Promise<BuiltTx> {
  const { amount } = validatePayment(params, "receipt");
  if (!StrKey.isValidContract(params.receiptContract)) throw new InvalidPayment("receiptContract must be a contract address (C...)");
  checkKey(params.key);
  const token = tokenContract(params.asset, ctx.networkPassphrase);
  const maxLedger = maxLedgerFor(ctx);

  const call = new Contract(params.receiptContract).call(
    "pay",
    nativeToScVal(params.payer, { type: "address" }),
    nativeToScVal(token, { type: "address" }),
    nativeToScVal(params.to, { type: "address" }),
    nativeToScVal(amount, { type: "i128" }),
    xdr.ScVal.scvBytes(params.key),
  );
  const raw = buildTx(params.payer, call, ctx, maxLedger);

  const sim = await source.simulate(raw);
  if (rpc.Api.isSimulationError(sim)) throw new SimulationFailed(sim.error);
  // SDK 17.4 carries the ledger bounds over from `raw`; assertExpiry catches it if that changes.
  const tx = rpc.assembleTransaction(raw, sim).build();
  assertExpiry(tx, maxLedger);
  return { tx, builtAtLedger: ctx.latestLedger, maxLedger };
}

// ---------- Signing ----------

/** Sign a built transaction. The result is what must be saved before the first send (R2). */
export async function signTx(built: BuiltTx, signer: Signer): Promise<SignedTx> {
  if (signer.publicKey !== built.tx.source) throw new InvalidPayment("signer does not match the payer");
  const txHash = txHashHex(built.tx);
  const signed = await signer.sign(built.tx);
  if (txHashHex(signed) !== txHash) throw new Error("signer changed the transaction");
  if (signed.signatures.length === 0) throw new Error("signer did not add a signature");
  return { signedXdr: signed.toXdr(), txHash, builtAtLedger: built.builtAtLedger, maxLedger: built.maxLedger };
}

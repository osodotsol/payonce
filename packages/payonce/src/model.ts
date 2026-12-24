// Data model: mirrors PLAN.md → "Data model, contract and library API" → "Records (store)"
// and the canonical transition table in PLAN.md → "Payment lifecycle".

/** Canonical states. Final states are CONFIRMED and NEEDS_ATTENTION. */
export enum State {
  INTENT_SAVED = "INTENT_SAVED",
  SIGNED = "SIGNED",
  SENT = "SENT",
  CONFIRMED = "CONFIRMED",
  PROVEN_DEAD = "PROVEN_DEAD",
  NEEDS_ATTENTION = "NEEDS_ATTENTION",
}

export const FINAL_STATES: readonly State[] = [State.CONFIRMED, State.NEEDS_ATTENTION];

export const OPEN_STATES: readonly State[] = [
  State.INTENT_SAVED,
  State.SIGNED,
  State.SENT,
  State.PROVEN_DEAD,
];

export function isFinal(state: State): boolean {
  return FINAL_STATES.includes(state);
}

export function isOpen(state: State): boolean {
  return OPEN_STATES.includes(state);
}

export type Mode = "classic" | "receipt";

/**
 * One record per payment intent. `key` is the 32-byte hash from intentKey().
 * Parameters are immutable after creation (R1).
 */
export interface Intent {
  key: Uint8Array;
  businessKey: string;
  mode: Mode;
  /**
   * The contract holding this payment's receipt (receipt mode). Another contract knows nothing
   * about it, so the payment must never be continued there.
   */
  receiptContract?: string;
  payer: string;
  to: string;
  asset: string;
  /** Smallest units, integer string. */
  amount: string;
  state: State;
  createdAt: number;
  updatedAt: number;
}

export interface AttemptResult {
  code: string;
  ledger: number;
}

/** One signed transaction built for an intent. At most one attempt not proven dead per intent (R4). */
export interface Attempt {
  intentKey: Uint8Array;
  /** Attempt number, 1-based, per intent. */
  n: number;
  txHash: string;
  signedXdr: string;
  /** Latest ledger when it was built. It can only land after this one (F-12). */
  builtAtLedger: number;
  maxLedger: number;
  /** Unset until the first submission: attempts are saved before they are sent (R2). */
  submittedAt?: number;
  /** Set once the attempt can no longer land. Unset means it may still be live (R4). */
  result?: AttemptResult;
}

/** The on-chain receipt returned by the receipt contract: { token, to, amount, ledger }. */
export interface ReceiptData {
  /** Contract address (C...) of the token that was paid. */
  token: string;
  to: string;
  /** Smallest units, integer string. */
  amount: string;
  ledger: number;
}

/** Written on every final state (R8). `receipt` is present in receipt mode. */
export interface Evidence {
  intentKey: Uint8Array;
  /** Null when this store never sent the payment, e.g. another server's receipt settled it. */
  txHash: string | null;
  /** Ledger the payment landed in, or the ledger the outcome was read at. */
  ledger: number;
  resultCode: string;
  receipt?: ReceiptData;
}

/** The immutable parameters of an intent, compared for KeyConflict (R1). */
export function intentParams(i: Intent): Pick<Intent, "businessKey" | "mode" | "payer" | "to" | "asset" | "amount"> {
  return {
    businessKey: i.businessKey,
    mode: i.mode,
    payer: i.payer,
    to: i.to,
    asset: i.asset,
    amount: i.amount,
  };
}

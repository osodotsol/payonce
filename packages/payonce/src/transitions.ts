// The canonical transition table from PLAN.md → "Payment lifecycle", as data.
// Every row of that table appears exactly once in PLAN_TRANSITIONS. ADDED_TRANSITIONS holds the
// rows PLAN's own rules need but its table lacks (docs/DECISIONS.md, F-17).

import { State } from "./model.js";

/** `null` means "no state yet" (the intent does not exist before pay() is called). */
export type From = State | null;

/** Matches every open state: INTENT_SAVED, SIGNED, SENT, PROVEN_DEAD. */
export const ANY_OPEN = "*open*" as const;
export type FromSpec = From | typeof ANY_OPEN;

export type TransitionEvent =
  | "PAY_CALLED"
  | "TX_SIGNED"
  | "TX_SUBMITTED"
  | "LOOKUP_SUCCESS"
  | "LOOKUP_FAILED_RECEIPT_FOUND"
  | "LOOKUP_NOT_FOUND_ALIVE"
  | "LOOKUP_NOT_FOUND_EXPIRED"
  | "LOOKUP_FAILED_RETRYABLE"
  | "LOOKUP_FAILED_PERMANENT"
  | "RECEIPT_FOUND"
  | "BLOCKED_BEFORE_SEND"
  | "NEW_ATTEMPT"
  | "HISTORY_WINDOW_EXCEEDED";

export const EVENTS: readonly TransitionEvent[] = [
  "PAY_CALLED",
  "TX_SIGNED",
  "TX_SUBMITTED",
  "LOOKUP_SUCCESS",
  "LOOKUP_FAILED_RECEIPT_FOUND",
  "LOOKUP_NOT_FOUND_ALIVE",
  "LOOKUP_NOT_FOUND_EXPIRED",
  "LOOKUP_FAILED_RETRYABLE",
  "LOOKUP_FAILED_PERMANENT",
  "RECEIPT_FOUND",
  "BLOCKED_BEFORE_SEND",
  "NEW_ATTEMPT",
  "HISTORY_WINDOW_EXCEEDED",
];

export interface Transition {
  /** PLAN.md "From" column. */
  from: FromSpec;
  /** PLAN.md "Event" column. */
  event: TransitionEvent;
  /** PLAN.md "To" column. */
  to: State;
  /** Rule or failure-state reference from PLAN.md. */
  ref: string;
}

export const PLAN_TRANSITIONS: readonly Transition[] = [
  { from: null, event: "PAY_CALLED", to: State.INTENT_SAVED, ref: "pay() called, intent saved" },
  { from: State.INTENT_SAVED, event: "TX_SIGNED", to: State.SIGNED, ref: "transaction built, signed, persisted (bytes, hash, maxLedger)" },
  { from: State.SIGNED, event: "TX_SUBMITTED", to: State.SENT, ref: "submitted to RPC (any reply)" },
  { from: State.SENT, event: "LOOKUP_SUCCESS", to: State.CONFIRMED, ref: "lookup by hash: SUCCESS" },
  { from: State.SENT, event: "LOOKUP_FAILED_RECEIPT_FOUND", to: State.CONFIRMED, ref: "lookup by hash: FAILED with AlreadyPaid, receipt found (R6)" },
  { from: State.SENT, event: "LOOKUP_NOT_FOUND_ALIVE", to: State.SENT, ref: "lookup by hash: NOT_FOUND, latest ledger <= maxLedger (resend same bytes, R5)" },
  { from: State.SENT, event: "LOOKUP_NOT_FOUND_EXPIRED", to: State.PROVEN_DEAD, ref: "lookup by hash: NOT_FOUND, latest ledger > maxLedger, confirmed after one more ledger" },
  { from: State.SENT, event: "LOOKUP_FAILED_RETRYABLE", to: State.PROVEN_DEAD, ref: "lookup by hash: FAILED, retryable result" },
  { from: State.SENT, event: "LOOKUP_FAILED_PERMANENT", to: State.NEEDS_ATTENTION, ref: "lookup by hash: FAILED, permanent result (R7)" },
  { from: State.PROVEN_DEAD, event: "RECEIPT_FOUND", to: State.CONFIRMED, ref: "receipt mode: receipt exists (R6)" },
  { from: State.PROVEN_DEAD, event: "NEW_ATTEMPT", to: State.SIGNED, ref: "new attempt built with fresh sequence" },
  { from: ANY_OPEN, event: "HISTORY_WINDOW_EXCEEDED", to: State.NEEDS_ATTENTION, ref: "lookup outside RPC history window (F13), no receipt" },
];

export const ADDED_TRANSITIONS: readonly Transition[] = [
  { from: State.INTENT_SAVED, event: "RECEIPT_FOUND", to: State.CONFIRMED, ref: "R6, F11: another server already paid this key" },
  { from: State.SENT, event: "RECEIPT_FOUND", to: State.CONFIRMED, ref: "R6, F13: lookup outside history, but the receipt exists" },
  { from: State.INTENT_SAVED, event: "BLOCKED_BEFORE_SEND", to: State.NEEDS_ATTENTION, ref: "R7, F12: cannot be paid, found before sending" },
  { from: State.PROVEN_DEAD, event: "BLOCKED_BEFORE_SEND", to: State.NEEDS_ATTENTION, ref: "R7, F12: no new attempt can succeed" },
];

export const TRANSITIONS: readonly Transition[] = [...PLAN_TRANSITIONS, ...ADDED_TRANSITIONS];

const OPEN: readonly State[] = [State.INTENT_SAVED, State.SIGNED, State.SENT, State.PROVEN_DEAD];

function matches(spec: FromSpec, from: From): boolean {
  if (spec === ANY_OPEN) return from !== null && OPEN.includes(from);
  return spec === from;
}

/** The destination state for (from, event), or null if the transition is not in the table. */
export function next(from: From, event: TransitionEvent): State | null {
  for (const t of TRANSITIONS) {
    if (t.event === event && matches(t.from, from)) return t.to;
  }
  return null;
}

/** True when the table allows (from, event). */
export function canTransition(from: From, event: TransitionEvent): boolean {
  return next(from, event) !== null;
}

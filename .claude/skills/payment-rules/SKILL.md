---
name: payment-rules
description: PayOnce payment invariants — rules R1–R8, failure states F01–F14 and the canonical state transition table. Use when implementing or reviewing any code that creates, signs, submits, retries or finalizes a payment intent, or when reasoning about a failure case.
---

# Payment rules

Source: `docs/PLAN.md` → "Payment lifecycle", "Rules and failure states", "Data model,
contract and library API". This skill copies those sections; PLAN stays canonical.

**One principle drives every rule: only the ledger decides.** Replies from
`sendTransaction` (PENDING, DUPLICATE, TRY_AGAIN_LATER, ERROR) are hints. Outcomes come
only from a lookup by transaction hash and from the current ledger number.

## Transition table (PLAN → "Payment lifecycle")

| From | Event | To | Table event name |
| --- | --- | --- | --- |
| (none) | `pay()` called, intent saved | INTENT_SAVED | `PAY_CALLED` |
| INTENT_SAVED | transaction built, signed, persisted (bytes, hash, maxLedger) | SIGNED | `TX_SIGNED` |
| SIGNED | submitted to RPC (any reply) | SENT | `TX_SUBMITTED` |
| SENT | lookup by hash: SUCCESS | CONFIRMED | `LOOKUP_SUCCESS` |
| SENT | lookup by hash: FAILED with AlreadyPaid, receipt found (R6) | CONFIRMED | `LOOKUP_FAILED_RECEIPT_FOUND` |
| SENT | lookup by hash: NOT_FOUND, latest ledger <= maxLedger | SENT (resend same bytes) | `LOOKUP_NOT_FOUND_ALIVE` |
| SENT | lookup by hash: NOT_FOUND, latest ledger > maxLedger, confirmed after one more ledger | PROVEN_DEAD | `LOOKUP_NOT_FOUND_EXPIRED` |
| SENT | lookup by hash: FAILED, retryable result | PROVEN_DEAD | `LOOKUP_FAILED_RETRYABLE` |
| SENT | lookup by hash: FAILED, permanent result (R7) | NEEDS_ATTENTION | `LOOKUP_FAILED_PERMANENT` |
| PROVEN_DEAD | receipt mode: receipt exists (R6) | CONFIRMED | `RECEIPT_FOUND` |
| PROVEN_DEAD | new attempt built with fresh sequence | SIGNED | `NEW_ATTEMPT` |
| any open state | lookup outside RPC history window (F13), no receipt | NEEDS_ATTENTION | `HISTORY_WINDOW_EXCEEDED` |

Four more rows live in `ADDED_TRANSITIONS` because the rules need them (DECISIONS F-17):
`RECEIPT_FOUND` from INTENT_SAVED or SENT → CONFIRMED, and `BLOCKED_BEFORE_SEND` from
INTENT_SAVED or PROVEN_DEAD → NEEDS_ATTENTION.

Final states: CONFIRMED, NEEDS_ATTENTION. Open states: INTENT_SAVED, SIGNED, SENT, PROVEN_DEAD.
Replies from sendTransaction never cause a transition on their own (R3).

A payment that may still land is resent as the same bytes. A new transaction is built only
after the old one is proven dead, so two live attempts never exist for one key.

The table lives in code as `TRANSITIONS` in `packages/payonce/src/transitions.ts`; use
`canTransition(from, event)` and `next(from, event)` — never hard-code state moves elsewhere.

## Rules (PLAN → "Rules")

| # | Rule |
| --- | --- |
| R1 | **One intent per key.** The app supplies a business key (e.g. `payroll-2026-12:emp-23`); PayOnce hashes it with a namespace to 32 bytes. The same key with a different recipient, asset or amount is refused (`KeyConflict`) and never paid. |
| R2 | **Persist before send.** The intent, signed XDR, hash and `maxLedger` are written durably before the first submission. |
| R3 | **Replies never decide.** Only `getTransaction(hash)` and the latest ledger number move an intent to a final state. |
| R4 | **At most one live attempt per key.** A new transaction is built only when the current one is proven dead: expired (latest ledger > `maxLedger` and the hash not found, rechecked after one more ledger closes), or failed on-chain for a retryable reason. |
| R5 | **Resend the same bytes.** While an attempt can still land, retries resend the identical signed transaction. |
| R6 | **Receipt first.** In receipt mode, read `receipt(payer, key)` before building any new attempt; if it exists, the intent is confirmed. An on-chain `AlreadyPaid` is resolved by reading the receipt. |
| R7 | **Permanent errors stop.** A missing trustline, missing destination account, underfunded payer or bad authorisation becomes `NEEDS_ATTENTION`, never an automatic new transaction. |
| R8 | **Evidence on every final state.** Hash, ledger, result code and, in receipt mode, the receipt. |

## Failure states (PLAN → "Failure states")

| ID | Situation | PayOnce does |
| --- | --- | --- |
| F01 | Network timeout or RPC 5xx on send | Intent stays submitted/unknown; look up by hash; resend the same bytes while live (R5) |
| F02 | TRY_AGAIN_LATER | Treated as a hint only; look up by hash (the spike saw this reply *after* the payment had landed) |
| F03 | DUPLICATE | Hint only; keep polling the hash |
| F04 | ERROR at submit (e.g. `txBadSeq`) | Evidence about that submission only; look up by hash before deciding |
| F05 | Hash not found, ledger still <= `maxLedger` | Resend the same bytes |
| F06 | Hash not found, ledger > `maxLedger` (confirmed twice) | Expired → build a new attempt with a fresh sequence number |
| F07 | Crash before the intent is saved | Nothing was sent; the app’s retry creates the intent |
| F08 | Crash after save, before send | On restart, resume: send the saved bytes |
| F09 | Crash after send, before the result is saved | On restart: look up by hash (F05 or F06) |
| F10 | Two workers, classic mode | The store’s unique key lets one worker claim the intent; the other waits (single-machine guarantee) |
| F11 | Two workers, receipt mode | The contract lets only one transaction pay; the other fails with `AlreadyPaid` and resolves to CONFIRMED by receipt |
| F12 | Missing trustline, no destination, underfunded | NEEDS_ATTENTION with the result code |
| F13 | Hash older than the RPC history window (about 7 days) | Receipt mode: read the receipt. Classic: NEEDS_ATTENTION (documented limit) |
| F14 | Same key, different parameters | `KeyConflict`; nothing sent |

Note: the F01/F06 prose uses older names (SUBMITTED, UNKNOWN, EXPIRED). In code the
canonical states are the transition table’s: SENT and PROVEN_DEAD.

## Receipt contract (PLAN → "Contract")

- `pay(payer, token, to, amount, key) -> Result<(), Error>`: requires the payer’s auth,
  refuses if a receipt exists (`AlreadyPaid`, #1), transfers through the token’s SAC,
  stores the receipt (about 7 days on testnet, `evidence/receipt-lifetime.md`).
- `receipt(payer, key) -> Option<Receipt>`: `{ token, to, amount, ledger }` (token added in F-31).
  A receipt settles a payment only if token, recipient and amount all match.
- Errors: `AlreadyPaid = 1`, `BadAmount = 2`. `amount <= 0` returns `BadAmount`.
- A blocked duplicate (tx B) still pays a network fee and moves no funds.

## Records (PLAN → "Records (store)")

- `Intent`: `key` (32-byte hash), `businessKey`, `mode` (classic, receipt), `payer`, `to`,
  `asset`, `amount` (string, smallest units), `state`, `createdAt`, `updatedAt`. `key`
  unique; parameters immutable after creation (R1).
- `Attempt`: `intentKey`, `n`, `txHash`, `signedXdr`, `maxLedger`, `submittedAt`,
  `result` (code, ledger). At most one attempt not proven dead per intent (R4).
- `Evidence`: `intentKey`, `txHash`, `ledger`, `resultCode`, `receipt` (receipt mode).
  Written on every final state (R8).

## Limits to state plainly

Testnet only; single-machine guarantee in classic mode; RPC history window about 7 days;
a fee for each blocked duplicate; no recovery of transactions older than the RPC window.

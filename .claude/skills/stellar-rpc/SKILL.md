---
name: stellar-rpc
description: Stellar RPC and SDK 17.4 behaviour for PayOnce — sendTransaction/getTransaction statuses, result codes, ledger bounds, and the binding learnings from the 23 Dec testnet spike. Use when writing or reviewing code that submits transactions, interprets RPC replies, polls transaction hashes, reads the latest ledger, or calls the receipt contract.
---

# Stellar RPC and SDK notes

Sources: `docs/PLAN.md` → "Rules and failure states", "How the parts connect";
`docs/proof/spike-2026-12-23.md` → "Learnings (binding for the build)".

## Endpoints and network (testnet)

- RPC: `https://soroban-testnet.stellar.org`
- Horizon: `https://horizon-testnet.stellar.org`
- Passphrase: `Networks.TESTNET` (`Test SDF Network ; September 2015`)
- SDK: `@stellar/stellar-sdk@17.4.0`, pinned. Node 24.

## What the RPC calls do

| Call | Purpose | What it is allowed to decide |
| --- | --- | --- |
| `sendTransaction(tx)` | Submit signed bytes. Returns `status`: `PENDING`, `DUPLICATE`, `TRY_AGAIN_LATER`, `ERROR` (with `errorResult`), or `TRY_AGAIN_LATER`-style throttles. | **Nothing** about the payment (R3). It is a hint. |
| `getTransaction(hash)` | Look up by hash. Returns `status`: `SUCCESS`, `FAILED`, `NOT_FOUND`. | The outcome (R3). |
| `getLatestLedger()` | `{ sequence }`, the current ledger number. | Expiry: ledger > `maxLedger` (R4, D4). |
| `getAccount(id)` | Source account + current sequence number. | — |
| `prepareTransaction(tx)` | Simulate and assemble Soroban tx (auth, resource fee, footprint). | Simulation failure can block a call before sending (e.g. `Error(Contract, #1)`). |
| `simulateTransaction(tx)` | Simulation only. | — |
| Horizon `loadAccount(id)` | Balances, for the ledger audit and balance checks. | Independent of PayOnce’s store. |

`NOT_FOUND` is ambiguous: the transaction may not have landed *yet*, or may never land.
Decide with the latest ledger number:
- latest ledger <= `maxLedger` → it may still land: resend the same bytes (R5, F05).
- latest ledger > `maxLedger` and still `NOT_FOUND`, confirmed after one more ledger closes
  → PROVEN_DEAD (F06); only then build a new attempt with a fresh sequence number (R4).

## Result codes

`errorResult` at submit comes in two shapes; handle both:

```js
// SDK 17.4: plain object
{ result: { type: "txTooLate" } }            // → "txTooLate" (JSON form "tx_too_late" too)

// XDR-style object: result() then switch().name
{ result: () => ({ switch: () => ({ name: "txTooLate" }) }) }  // → "txTooLate"
```

`packages/payonce/src/stellar.ts` exposes `resultCode(errorResult)` and `txHashHex(tx)` for
both shapes. The ledger-bounds spike observed `txTooLate` at submit; see
`docs/proof/spike-ledgerbounds.md` for the exact code and lookup result.

Known codes:
- `txTooLate` / `tx_too_late` — ledger bounds passed at submit; hash lookup `NOT_FOUND`.
- `txBadSeq` — sequence number wrong (e.g. another tx consumed it); an ERROR about that
  submission only (F04), look up the hash before deciding.
- `AlreadyPaid` = contract error #1 (`Error(Contract, #1)` in simulation); resolve by
  reading `receipt(payer, key)` (R6, F11).

## Learnings from the 23 Dec spike (binding)

1. After a tx landed, resending returned `TRY_AGAIN_LATER`, which looks like "not sent".
   Never decide by send status; decide by `getTransaction(hash)` (R3).
2. SDK 17.4: `tx.hash()` returns a `Uint8Array`. Use `Buffer.from(tx.hash()).toString("hex")`.
   Calling `.toString("hex")` directly produces a wrong value (a comma-separated list of
   decimal bytes) and RPC rejects it with "unexpected hash length".
3. SDK 17.4: `errorResult.result` is a plain object (`{ type: "tx_too_late" }`), not
   `.result().switch()`. Handle both forms.
4. A blocked duplicate (tx B) still pays a network fee and moves no funds. Document it.
5. The spike measured expiry with the local clock (`setTimeout`). The build uses ledger
   bounds (D4): `TransactionBuilder.setLedgerbounds(minLedger, maxLedger)`.
6. `TransactionBuilder.build()` increments the source account’s sequence number, so two
   txs from one `Account` object get n+1 and n+2. Two servers racing on one key therefore
   produce two different valid-sequence txs; the receipt contract lets only one pay.
7. `sendTransaction` statuses seen in the spike for one landed tx resent 6 times:
   `PENDING, PENDING, DUPLICATE, DUPLICATE, TRY_AGAIN_LATER, TRY_AGAIN_LATER` — paid once.

## Architecture rule (PLAN → "How the parts connect")

The Stellar client is the only part that talks to the network. The state machine learns
outcomes only through it. The ledger audit reads Horizon directly and never the store.

## Cost notes

Deploy and receipt-`pay` cost figures measured with `--cost` live in `docs/proof/`; use
those numbers, never estimate in docs or UI.

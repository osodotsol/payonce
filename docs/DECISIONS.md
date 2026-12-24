# Decisions

`docs/PLAN.md` is canonical and is never edited. Deviations, confirmations and new
findings are recorded here. Statuses copied from PLAN → "Status and decisions".

## Decisions D1–D10

| # | Decision | Status | Notes |
| --- | --- | --- | --- |
| D1 | Name PayOnce; tagline “Retry anything. Pay once.” | Decided 23 Dec | — |
| D2 | Build a TypeScript library and a Soroban receipt contract, not a hosted service | Decided 23 Dec | — |
| D3 | Networks: build and demo on testnet; one small mainnet proof run in M5 (receipt contract on mainnet plus a few payments between Samuel’s own accounts; about 15–20 XLM; spending cap in code; each mainnet step only with Samuel’s approval) | Decided 24 Dec | Testnet cost measurements in `docs/proof/testnet-costs.md` feed the budget |
| D4 | Judge expiry by ledger bounds (the ledger number), not the local clock | **Confirmed on testnet** 24 Dec (classic payment) | `docs/proof/spike-ledgerbounds.md`: maxLedger 6412915, submitted at ledger 6412916 → ERROR `tx_too_late` / `txTooLate`, lookup NOT_FOUND, payee balance unchanged |
| D5 | Default store: Node’s built-in `node:sqlite`; a store interface for others | Proposed; **confirmed by the M0 spike** | `docs/proof/spike-sqlite.md`: 4 processes racing one key, exactly 1 winner, losers `ERR_SQLITE_ERROR` (UNIQUE constraint) |
| D6 | Publish to npm at the final stage | Approved 24 Dec, for 28 Dec | — |
| D7 | Where PayOnce is shown running: our own payout console, an example app in the repo. No fork of or PR to other projects in v1 | Decided 24 Dec | — |
| D8 | Host the site (landing, docs, Lab, Explorer) on Vercel’s free tier, with testnet keys server-side | Approved 24 Dec, for 28 Dec | — |
| D9 | Build orchestration moves to a separate Claude chat (handoff prompt); the research chat stays for research | Decided 24 Dec | — |
| D10 | Add-ons (wallet signer, no-trustline fallback, agent-safe payments) | Open: decide at the M3 gate | — |

## M0 findings

- **F-01 — State names in F01/F06 prose.** PLAN → "Failure states" F01 says the intent
  stays “SUBMITTED → UNKNOWN” and F06 says “EXPIRED”; the canonical transition table uses
  `SENT` and `PROVEN_DEAD`. The code and skills follow the canonical table. No PLAN edit
  made; flagged for Samuel.
- **F-02 — `node:sqlite` unique key.** Confirmed on Node v24.23.0 / Windows 11: a
  `PRIMARY KEY` lets exactly one of 4 racing processes insert; losers fail with
  `ERR_SQLITE_ERROR` (“UNIQUE constraint failed”). Evidence: `docs/proof/spike-sqlite.md`.
- **F-03 — Deploy cost excludes the WASM upload when the hash is already installed.**
  `stellar contract deploy --cost` printed “Skipping install because wasm already
  installed” (same wasm as the 23 Dec spike). Charged 14,815 stroops for the instance;
  the one-time upload fee was not measured. Evidence: `docs/proof/testnet-costs.md`.
- **F-04 — Receipt `pay` cost.** Charged 39,687 stroops (proposed 49,105), plus the 1 XLM
  transferred. Evidence: `docs/proof/testnet-costs.md`.
- **F-05 — Ledger-bounds expiry works on testnet (classic payment).** maxLedger 6412915,
  submitted at ledger 6412916 → ERROR `tx_too_late` / `txTooLate`, lookup NOT_FOUND, payee
  balance unchanged, tx `217137ba2ad45738bc4a266622fc196c139535f034a0c5becba94956780398a3`.
  The raw result shows `fee_charged` 100, but the payer balance was not checked, so nothing
  is claimed about the cost of a rejected submission. Evidence:
  `docs/proof/spike-ledgerbounds.md`.
- **F-06 — Contract test module wiring.** The spike `lib.rs` had no `#[cfg(test)] mod
  test;`; added so `cargo test` runs `contracts/receipt/src/test.rs` (8 tests). Setup
  change only; contract logic unchanged.
- **F-07: SDK requires setTimeout(TimeoutInfinite) when only ledgerBounds are set; tx.ts
  must do the same.** `TransactionBuilder.build()` throws “TimeBounds has to be set or you
  must call setTimeout(TimeoutInfinite)” when only ledger bounds are set. The
  ledger-bounds spike now calls `.setTimeout(TimeoutInfinite)` alongside
  `.setLedgerbounds(0, maxLedger)`, so ledger bounds remain the only expiry (D4).

## M0 deviations from PLAN

- None in product scope. M0 implemented a `MemoryStore` only (the `node:sqlite` store is
  scheduled for M2 per PLAN → "Build order" step 3 / M1–M2); the spike confirms the design.
- CI workflow is added but will not run until a remote exists (per the task).

## M1 findings

- **F-08 — npm audit, 24 Dec.** `npm audit fix` (no `--force`) moved tsup's esbuild from
  0.27.7 to 0.27.2, which is outside the affected range. The count is still 8 (3 critical,
  2 high, 3 moderate); every remaining fix is a breaking upgrade.

  | Package | Severity | Comes from | Reachable in production |
  | --- | --- | --- | --- |
  | `axios` 1.20.0 (and `@stellar/stellar-sdk`, flagged for depending on it) | high | SDK 17.4.0 | No. It is installed with the SDK, but only the SDK's `/axios` entry points import it. A module trace of the default entry, the only one we import, loads `feaxios` and never `axios` |
  | `tinypool`, `vite`, `vitest` | critical | vitest 2.1.9 | No, dev only |
  | `vite-node`, `@vitest/mocker`, `esbuild` 0.21.5 | moderate | vitest 2.1.9 | No, dev only |

  npm's suggested fixes are a downgrade to SDK 15.0.0 (rejected: 17.4.0 is pinned and
  spiked) and an upgrade to vitest 5.1.2 (breaking; open for Samuel). Never import
  `@stellar/stellar-sdk/axios` or `/http-client/axios`.
- **F-09 — One spelling for result codes.** The SDK gives `txTooLate` as an object and
  `tx_too_late` in JSON. `resultCode` accepts both and always returns camelCase. This changed
  one M0 test, which expected `tx_too_late` back unchanged.
- **F-10 — A failed contract call does not say `AlreadyPaid`.** The on-chain result is only
  `invokeHostFunctionTrapped`; the contract's error number appears in simulation errors, not
  in the result code. The state machine must read the receipt after any trapped `pay` (R6).
- **F-11 — `TxSource` added next to `StellarClient`.** Building needs the account sequence and
  simulation, which the four-method `StellarClient` does not cover. `RpcClient` implements both.
- **F-12 — `builtAtLedger` is needed for F13 (open for Samuel).** NOT_FOUND proves a
  transaction dead only if the node still holds every ledger it could have landed in, and that
  range starts when it was built. `judgeNotFound` needs `builtAtLedger`, but PLAN's `Attempt`
  has only `maxLedger`. Proposal: add `builtAtLedger` to `Attempt` and the SQLite schema.
  Deriving it from `ledgerWindow` breaks if the config changes between restarts.

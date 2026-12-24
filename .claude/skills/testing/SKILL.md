---
name: testing
description: PayOnce test suites, chaos run, independent ledger audit and honesty rules. Use when adding or reviewing tests, writing a proof report under docs/proof/, reporting results in docs or UI, or deciding what must be proven before a milestone is done.
---

# Testing and proof

Source: `docs/PLAN.md` → "Proof and test strategy", "Milestones and schedule", "Scope and
non-goals".

## Suites

| Suite | What it proves | Where it runs |
| --- | --- | --- |
| Unit (Vitest) | Every state transition and rule R1–R8, with a mocked RPC that returns each reply and failure F01–F14 | Local, CI |
| Contract (Rust) | `pay` once per key, `AlreadyPaid`, `BadAmount`, auth required, receipt stored and readable | Local, CI |
| Crash recovery | The process is killed at each point (F07–F09), then `resume()` reaches a final state with no double pay | Local with a testnet RPC |
| Chaos (testnet) | A batch of N payments with dropped replies, slow RPC, killed workers and two racing workers, in both modes | Testnet, scripted |
| Ledger audit | An independent script that reads Horizon and counts payments per recipient and key; it doesn’t trust PayOnce’s own store | Testnet |
| Naive baseline | The same faults with naive retry code, showing that double payments really happen | Testnet |

## What exists today (M3)

- `packages/payonce/test/`: `transitions.test.ts` (table-driven: every row allowed, every
  other pair rejected, final states never leave), `key.test.ts`, `store.test.ts`
  (including `KeyConflict` for duplicate key with different params, R1), `stellar.test.ts`.
- M1 added `client`, `tx`, `fake-rpc`, `engine` (every F01–F14 and R1–R8 by name, on both
  stores) and `fuzz` tests. Replay a fuzz failure with `$env:FUZZ_SEED = "classic:12"`.
- M2 added `live-scripts` and `chaos-scripts` (the live scripts, offline; the second one uses real
  processes on a local RPC server that speaks the real wire format), `proxy` and `cli`. Tests that
  start processes use `.test-build/`, built fresh by `test/support/build.ts`, never `dist/`.
- M3 added `audit` (on real Horizon records), `naive`, `chaos-run` (all scenarios on the fake ledger,
  with real processes) and `demo` (the scripts people run). Try a change by hand with
  `node scripts/live/chaos.mjs --dry-run --payments 6 --scenarios S4`. A dry run is never proof.
- `contracts/receipt/src/test.rs`: pays once per key; second pay returns `AlreadyPaid` and
  moves no money; `BadAmount` for 0 and negative; pay without the payer’s auth fails; the
  same key under a different payer is independent; different keys under the same payer are
  both paid; `receipt()` returns `{token, to, amount, ledger}`.
- `bench/`: `spike-sqlite.mjs`, `spike-ledgerbounds.mjs` (results in `docs/proof/`).

## Commands

```powershell
npm test              # vitest
npm run typecheck     # tsc --noEmit
npm run lint          # eslint
npm run test:contract # cargo test
stellar contract build
```

## Test rules

- Every module gets tests in the same task that adds it.
- Tests assert behaviour from PLAN (rules R1–R8, failure states F01–F14, the transition
  table) — not implementation details.
- Never edit a test to make a check pass. If a test is wrong, report it and fix the spec
  question in `docs/DECISIONS.md`; if code is wrong, fix the code.
- Tests never touch mainnet, never print secrets, and use throwaway keys.
- The transition tests must cover every row of the table and reject invalid transitions.
- Contract tests use `env.mock_all_auths()` for positive paths and drop the mocked auth to
  prove `pay` fails without the payer’s authorisation.

## Ledger audit (`chaos/audit/`, never cut)

- Reads Horizon payment history directly, never the PayOnce store.
- Counts payments per recipient and key; outputs a table with transaction hashes.
- Anyone can rerun it. No hardcoded results.

## Honesty rules (PLAN → "Proof and test strategy")

- **No invented numbers:** the README and UI show only figures from `docs/proof/` reports,
  with hashes. Never estimate or round up.
- The naive baseline is labelled as a deliberately naive example, not any named project’s
  code.
- Limits are stated plainly: testnet only, single-machine guarantee in classic mode, RPC
  history window (about 7 days), and a fee for each blocked duplicate.
- No hardcoded results: the audit reads the ledger live, and anyone can rerun it.
- Every proof report in `docs/proof/` records the date, the script or command, the exact
  output, and the hashes.

## Never cut (PLAN → "Milestones and schedule")

The ledger audit, the naive baseline, crash recovery, honest limits.

Cut list, in order, if time runs short: chaos controls in the Lab (keep the scripted chaos
run) → batch concurrency → the slow-RPC fault → the video.

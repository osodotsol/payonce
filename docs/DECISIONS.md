# Decisions

`docs/PLAN.md` is canonical and is never edited (two exceptions, both asked for by Samuel: the addendum D12, and the receipt lifetime, F-69). Deviations, confirmations and new
findings are recorded here. Statuses copied from PLAN → "Status and decisions".

## Decisions D1–D12

| # | Decision | Status | Notes |
| --- | --- | --- | --- |
| D1 | Name PayOnce; tagline “Retry anything. Pay once.” | Decided 23 Dec | — |
| D2 | Build a TypeScript library and a Soroban receipt contract, not a hosted service | Decided 23 Dec | — |
| D3 | Networks: build, demo and prove on testnet, which is the primary proof. A small mainnet run is **optional**: only if everything else is done by 28 Dec, 12:00 (receipt contract on mainnet plus a few payments between Samuel’s own accounts; about 15–20 XLM; spending cap in code; each mainnet step only with Samuel’s approval) | Decided 24 Dec; **updated 25 Dec (Samuel):** optional. The official rules (9 Dec) accept testnet or mainnet and give no points for mainnet | Testnet cost measurements in `evidence/testnet-costs.md` feed the budget |
| D4 | Judge expiry by ledger bounds (the ledger number), not the local clock | **Confirmed on testnet** 24 Dec (classic payment) | `evidence/spike-ledgerbounds.md`: maxLedger 6412915, submitted at ledger 6412916 → ERROR `tx_too_late` / `txTooLate`, lookup NOT_FOUND, payee balance unchanged |
| D5 | Default store: Node’s built-in `node:sqlite`; a store interface for others | Proposed; **confirmed by the M0 spike** | `evidence/spike-sqlite.md`: 4 processes racing one key, exactly 1 winner, losers `ERR_SQLITE_ERROR` (UNIQUE constraint) |
| D6 | Publish to npm at the final stage | Approved 24 Dec, for 28 Dec | — |
| D7 | Where PayOnce is shown running: our own payout console, an example app in the repo. No fork of or PR to other projects in v1 | Decided 24 Dec | — |
| D8 | Host the site (landing, docs, Lab, Explorer) on Vercel’s free tier, with testnet keys server-side | Approved 24 Dec, for 28 Dec | — |
| D9 | Build orchestration moves to a separate Claude chat (handoff prompt); the research chat stays for research | Decided 24 Dec | — |
| D10 | Add-ons (wallet signer, no-trustline fallback, agent-safe payments) | **Decided 25 Dec (Samuel).** Agent-safe payments: yes, as a stretch item at the end of M4. Wallet signer: not for now. No-trustline fallback: no | Capped at about 2 hours and the first thing to be cut. Add-ons never touch the proven core |
| D11 | Evidence-first documentation: proof lives in `evidence/`; every script and report writes a header (date UTC, command, what it proves); pass rules are fixed in `evidence/PROTOCOL-*.txt` before live runs; `evidence/README.md` and `evidence/COSTS.md` are generated from the files; `evidence/SHA256SUMS` is written by `npm run evidence:sums` (the chaos runner runs it at the end); the README stats block is filled by `npm run stats` from the latest chaos report; failed runs and any rerun are reported | Decided 24 Dec | Replaces `docs/proof/` (moved with `git mv`; history kept). `docs/PLAN.md` still says `docs/proof/`; not edited, deviation logged below |
| D12 | Scope change: "check your account" and an MCP server, additive only, cutoff 27 Dec 12:00 WAT; commits without a co-author line; Node 24 on Vercel | Decided 26 Dec (Samuel) | See "D12" below and the addendum in `docs/PLAN.md` |

## M0 findings

- **F-01 — State names in F01/F06 prose.** PLAN → "Failure states" F01 says the intent
  stays “SUBMITTED → UNKNOWN” and F06 says “EXPIRED”; the canonical transition table uses
  `SENT` and `PROVEN_DEAD`. The code and skills follow the canonical table. No PLAN edit
  made; flagged for Samuel.
- **F-02 — `node:sqlite` unique key.** Confirmed on Node v24.23.0 / Windows 11: a
  `PRIMARY KEY` lets exactly one of 4 racing processes insert; losers fail with
  `ERR_SQLITE_ERROR` (“UNIQUE constraint failed”). Evidence: `evidence/spike-sqlite.md`.
- **F-03 — Deploy cost excludes the WASM upload when the hash is already installed.**
  `stellar contract deploy --cost` printed “Skipping install because wasm already
  installed” (same wasm as the 23 Dec spike). Charged 14,815 stroops for the instance;
  the one-time upload fee was not measured. Evidence: `evidence/testnet-costs.md`.
- **F-04 — Receipt `pay` cost.** Charged 39,687 stroops (proposed 49,105), plus the 1 XLM
  transferred. Evidence: `evidence/testnet-costs.md`.
- **F-05 — Ledger-bounds expiry works on testnet (classic payment).** maxLedger 6412915,
  submitted at ledger 6412916 → ERROR `tx_too_late` / `txTooLate`, lookup NOT_FOUND, payee
  balance unchanged, tx `217137ba2ad45738bc4a266622fc196c139535f034a0c5becba94956780398a3`.
  The raw result shows `fee_charged` 100, but the payer balance was not checked, so nothing
  is claimed about the cost of a rejected submission. Evidence:
  `evidence/spike-ledgerbounds.md`.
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
- **F-12 — `builtAtLedger` added to `Attempt` and the SQLite table (approved by Samuel).**
  If a lookup's `oldestLedger` > `builtAtLedger`, NOT_FOUND does not prove the transaction
  dead: receipt mode reads the receipt, classic mode goes to NEEDS_ATTENTION.
- **F-10, amended by Samuel.** After any failed receipt-mode `pay`, read the receipt (R6);
  never infer `AlreadyPaid` from the result code. A failed receipt read throws, and the engine
  treats a throw as "unknown", never as "no receipt".
- **F-13 — Store interface extended.** Added `tryLock` / `unlock` (F10), `updateAttempt`,
  `attemptsOf`, `evidenceOf`, `addSpend` (mainnet cap) and `transaction` (state, attempt and
  evidence are written together or not at all). Both stores refuse a second attempt while an
  earlier one has no result; in SQLite that is a unique index (R4).
- **F-14 — SQLite runs in WAL mode with `synchronous = FULL`.** WAL's cheaper setting can lose
  the last commits on power loss, and R2 depends on them. The schema version is in
  `user_version`; an unknown version is refused.
- **F-15 — SDK `getAccount` hides outages.** SDK 17.4 reports every failure, even a timeout, as
  "Account not found". `RpcClient` reads the ledger entry itself, so only a real absence counts.
- **F-16 — `Attempt.submittedAt` is optional and `Evidence.txHash` can be null.** An attempt is
  saved before it is submitted (R2). When a receipt settles a payment, the hash of the
  transaction that paid is not known, and naming our own failed one would mislead.
- **F-17 — Four rows added to the transition table (proposed for PLAN).** PLAN's rules need them
  but its table lacks them. PLAN's 12 rows are unchanged; the additions are kept apart in
  `ADDED_TRANSITIONS`.

  **Status: proposed for PLAN.** The event names in brackets are the ones in `transitions.ts`.

  | From | Event | To | Why | Rule / failure state |
  | --- | --- | --- | --- | --- |
  | INTENT_SAVED | receipt exists, found before building (`RECEIPT_FOUND`) | CONFIRMED | Another server already paid this key. PLAN allows this only from PROVEN_DEAD, but R6 reads the receipt before the first attempt too | R6, F11 |
  | SENT | lookup outside the history window, receipt exists (`RECEIPT_FOUND`) | CONFIRMED | PLAN covers only the "no receipt" half of F13; the receipt proves the payment | R6, F13 |
  | INTENT_SAVED | cannot be paid, found before sending (`BLOCKED_BEFORE_SEND`) | NEEDS_ATTENTION | A missing payer account, a refused simulation or a receipt for a different payment is known before anything is sent, so there is no lookup to wait for | R7, F12 |
  | PROVEN_DEAD | no new attempt can succeed (`BLOCKED_BEFORE_SEND`) | NEEDS_ATTENTION | The last attempt is dead and the next one is refused, or `maxAttempts` is reached | R7, F12 |

- **F-18 — `pay()` on a stored key never sends, even if the payment is still open.** It waits
  while a live worker is on it, then returns the stored state. After a crash, `resume()` is what
  finishes payments, so apps must call it at startup.
- **F-19 — One payment in flight per payer.** The network takes one transaction per account per
  ledger, so the engine holds a payer lock and `concurrency` does not speed up a batch from one
  payer. Expect at most about one payment per ledger. Faster batches need several sending
  accounts, which is not in v1.
- **F-20 — API amounts are decimal strings** ("25.00", as in PLAN's example); the store and the
  chain use whole smallest units. At most 7 decimals.
- **F-21 — Spend cap.** `spendCap` is per asset, e.g. `{ native: "20" }`; unlisted assets are
  refused. A payment counts when it is accepted and is never given back, even if it fails.
  Network fees are not counted. It also applies on testnet when set.
- **F-22 — The network is part of the payment key.** A testnet record can never stand for a
  mainnet payment. `resume()` reports, and does not touch, payments saved under another network,
  payer, mode or namespace.
- **F-23 — NEEDS_ATTENTION is only final for this store.** Found by the fuzz (receipt seeds 104
  and 142): server B stopped with no receipt on-chain, and server A, with its own store, paid the
  same key later. Nothing was paid twice, but someone could have paid by hand after reading B's
  status. The engine now looks at the receipt once more before stopping, and the reason tells the
  reader to check the receipt first.
- **F-24 — The receipt does not record the token.** It holds `{to, amount, ledger}`, so two servers
  using one key for the same recipient and amount in different assets would look like one payment.
  Fixing it means changing the contract. **Fixed in M2a, approved by Samuel: see F-31.**
- **F-25 — `node:sqlite` is loaded with `process.getBuiltinModule`.** vitest 2 strips the `node:`
  prefix and then cannot find the module. Still needed after F-28: vitest 5 loads a plain import, but
  tsup rewrites `node:sqlite` to `sqlite` in the build.
- **F-26 — The receipt contract is stored on the intent.** Found by the M1 security review.
  `resume()` with a different `receiptContract` could have paid an open key again, because the
  new contract has no receipt from the old one. It now refuses. The contract is not part of the
  payment key: if it were, every old key would look unpaid after a contract change. Servers with
  separate stores must all use the same contract; nothing on-chain links two contracts.
- **F-27 — Fixes from the M1 plan review.** (1) The engine used the last submission error to
  stop after an attempt was proven dead. That broke R3 and was removed: replies are now ignored
  completely. The cost is time: a payer without XLM for fees is retried until `maxAttempts`
  (10 attempts of 60 ledgers by default), and holds up other payments from that payer meanwhile.
  (2) A landed receipt-mode payment is no longer confirmed without its receipt (R8); it stays
  open until the receipt can be read.
- **F-28 — vitest 2.1.9 → 5.1.2, kept.** The trial took under 15 minutes and needed no code or
  test changes: 322 tests, typecheck, lint and build pass. It cleared all 3 critical and
  3 moderate advisories in F-08. `npm audit` and `npm audit --omit=dev` now both report 2 high:
  `axios`, and `@stellar/stellar-sdk` for depending on it. Our import does not load `axios`
  (F-08). npm's only fix is a downgrade to SDK 15.0.0, still rejected.

## M2 findings

- **F-29 — `npm test` failed from a folder with a lowercase drive letter; pool is now
  `vmThreads`.** Windows only. VS Code opens the repo as `c:\...`, and there vitest 5.1.2's
  `forks` (default) and `threads` pools fail every file with "Cannot read properties of undefined
  (reading 'config')". From `C:\...` all three pools pass, which is why F-28 looked fine and the
  failure looked random. Two runs per pool and casing: `vmThreads` passed from both. No downgrade
  was needed, so no dev advisories return.
- **F-30 — axios lifted to 1.23.0 with an npm override.** `npm audit` and `npm audit --omit=dev` went
  from 2 high to 0; all tests, typecheck and build pass. Two traps: npm ignores a new override while
  the lockfile pins the old version, and deleting that lock entry made npm drop axios from the lockfile
  altogether, which also reads as "0 vulnerabilities". The entry was set to 1.23.0 with its published
  integrity hash and checked with `npm ci` and `npm ls axios`. The override covers this repo only,
  not apps that install the package (README, "Known advisories").
- **F-31 — The receipt now records the token (deviation from PLAN, fixes F-24).** The contract stores
  `{ token, to, amount, ledger }`; PLAN has `{ to, amount, ledger }`. The engine confirms from a receipt
  only if token, recipient and amount all match; otherwise it stops with `receiptMismatch`. A key is
  still paid in one token only: the token is not part of the receipt's storage key. New testnet
  contract `CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU`, deploy tx
  `8e2cc794e7417fa404935065803d65f828cc687775db544a16b0e0a7a8ed807f`, wasm hash
  `90f71f4c76a7a80a3f3a1544300674d44253fe0863220808b3fb257c99e92dd3`, 2,564,809 stroops charged in all.
  Evidence: `evidence/receipt-contract-token.md`. The library refuses to read receipts from older
  contracts, which lack the token.
- **F-32 — The wasm upload fee is now measured (completes F-03).** 2,549,994 stroops, about 0.255 XLM,
  once per wasm. It is by far the largest part of a first deploy, so the mainnet budget (D3) must
  include it. Evidence: `evidence/receipt-contract-token.md`.
- **F-33 — Live smoke scripts written, not yet run.** `scripts/live/smoke-{classic,receipt,failed}.mjs`
  use the built library and `RpcClient` on testnet. They refuse any other network (checked against the
  environment, the RPC server and Horizon), record every raw JSON-RPC response, count submissions on
  the wire, and check balances and sequence numbers through Horizon. Reports go to `evidence/live/`.
  Samuel runs them. Their logic is tested on the fake ledger (`test/live-scripts.test.ts`), which says
  nothing about the network. While building them, read-only calls to testnet (no key, nothing signed)
  gave `null` from `readReceipt` for an unknown key and an `accountSequence` equal to Horizon's.

- **F-34 — The M2a smoke scripts passed on testnet (24 Dec, run by Samuel).** Every assumption in F-33 held:
  ledger bounds survive `assembleTransaction`, the receipt has the expected shape, a failed payment
  decodes to `paymentNoDestination`, a repeated `pay` is refused in simulation with
  `Error(Contract, #1)`, and `BASE_FEE` is accepted. Evidence: `evidence/live/`.
- **F-35 — Real faults and crashes: four live scripts, not yet run.** `crash-recovery`, `race-receipt`,
  `expiry` and `proxy-faults` count payments on Horizon by recipient, amount (different for every
  payment in a run) and, in receipt mode, the payment key, which Horizon lists. The reader is
  tested on real records of the M2a payments (`evidence/horizon-operations.json`). The M2b brief says five live scripts but describes these four.
- **F-36 — An ordinary race between two servers often never reaches the contract.** Both read the same
  sequence number, so they may build the same transaction, or two that the network cannot both take.
  Then no blocked duplicate lands and no fee is charged for one. The contract's protection is needed
  when the sequence numbers differ. `race-receipt` therefore races twice, the second time with server B
  on the next number, so that both transactions are valid.
- **F-37 — A crashed worker's payment waits for its lock.** The payer lock and the payment lock last
  `lockTtlMs` (default 120 s), so `resume()` right after a crash can wait that long. The crash script
  uses 10 s. Safe either way: a worker that lost its lock can no longer change the payment.
- **F-38 — CLI choices.** Config holds `network`, `rpcUrl`, `mode`, `receiptContract`, `store` and
  `namespace`. Mainnet is refused by argument, by config and by asking the RPC server. `status` needs
  no key. `resume` exits 1 unless every payment ends CONFIRMED. `deploy-receipt` derives the contract's
  address from the deployer and the wasm hash, so repeating it cannot create a second contract.
  `init` and `deploy-receipt` were checked on testnet, except the
  upload step (`evidence/cli-deploy-receipt.md`); `status` and `resume` only offline.
- **F-39 — M2b gate reviews.** The plan review found nine points in the live scripts, the CLI and the
  docs; all are fixed. Among them: a lost send reply would have made `crash-recovery` fail although the
  library was right, and `expiry` would have accepted any error as proof of expiry. The security review
  found no key exposure. It noted that live reports hold signed transactions; accepted, see SECURITY.md.

- **F-40 — The four M2b scripts passed on testnet (24 Dec, run by Samuel).** Evidence: `evidence/README.md`.
  - `expiry`: an expired **Soroban** transaction is refused with `txTooLate`, as M0 saw for a classic one.
  - `race-receipt`: the blocked duplicate landed as `invokeHostFunctionTrapped`, moved nothing and was charged
    9296 stroops of a 55390 maximum. Horizon's fees equal what left the payer's balance.
  - `crash-recovery`: 10 of 10 processes killed at the named point; every payment made exactly once.
  - `proxy-faults`: 8 + 26 replies lost, 10 + 10 calls answered 503, 7 + 10 send replies falsified (classic + receipt); 10 of 10 payments made exactly once.
  - In the first race both servers built the **same transaction** (same sequence number, same ledger), so
    the network itself kept it to one payment. This confirms F-36. It also means that two servers with
    separate stores in classic mode can look safe by luck.

## M3 findings

- **F-41 — What the ledger audit can and cannot tie to a key.** In receipt mode Horizon shows the payment key
  in the contract call, so the match is exact. A classic payment has no key on the ledger: it is matched by
  payer, recipient, amount and asset, and the audit refuses a manifest where two keys share all four. The
  chaos run gives every key its own recipient. The audit imports nothing from the library.
- **F-42 — The naive baseline's one mistake.** It takes a lost reply, a 5xx, TRY_AGAIN_LATER or ERROR to
  mean "not sent", and sends a new transaction, up to 3 tries. Everything else is done with care: reads
  are repeated, transactions expire, a payment it saw land is never sent again. A clumsier baseline would
  make the comparison worth less. Tests show that each of the four replies makes it pay twice.
- **F-43 — Chaos run design.** One set of payers per sender, so that a naive sender's leftover transactions
  cannot disturb PayOnce's sequence numbers. The naive sender's transactions stay valid for 60 s, so the
  count waits until they have expired by the ledger's own clock: a late second payment is still found. Kills come right after the
  network took a transaction and before the worker hears back. Results are written after every scenario.
- **F-44 — The S5c result depends on timing.** With separate stores, two servers
  can build the same transaction (F-40), so the number of double payments there depends on timing, for the
  naive sender too. In classic mode it can be as high as every payment. The report shows whatever happened.
- **F-45 — The dry run also has to survive a lowercase drive letter.** esbuild finds no files from `c:\...`
  (compare F-29), so the fake ledger is built in a process with its own folder.
- **F-46 — M3 gate reviews.** The plan review found nine points, all fixed. The main ones: a run of S5c alone,
  or one in which no fault happened, would have ended in PASS; a stalled server could have made a run
  wait for ever; the demo would have deployed a new contract after a mere outage; the audit did not check
  which contract had been called. The security review found no key that leaks in normal use, and one gap: the
  CLI's check for a secret key missed one that follows another "S". Fixed, with tests. Also fixed: text from
  servers and manifests is stripped of terminal control characters, and manifest addresses are checked.
- **F-47 — A busy SQLite file could end `pay()` (library bug, found by the S5a dry run, fixed).** Two processes
  on one store, on a loaded machine: one waited SQLite's full 5 s for its turn to write and got "database is
  locked", and `pay()` threw. No payment was lost or doubled, since nothing had been written and
  `resume()` would have finished it, but one server alone should not stop another. The store now throws
  `StoreBusy`, and the engine waits and tries again, as in an RPC outage. A lock that cannot be given back is
  left to run out. The M1 tests had two connections and four racing processes, but never a long wait.

- **F-48 — Flake hunt (10 × `npm test`, M3 close-out).** First 10 runs: 7 passed, 3 failed. All 3 failures
  were the same test, `demo.test.ts` → "chaos.mjs names missing or wrong variables": a timeout at 20 s
  (vitest's default), while the same test passes alone in about 1.5 s. It spawns a Node process in a
  `describe.concurrent` block next to the two dry-run tests (60–100 s each, many child processes), so under
  that load the spawn can take longer than 20 s. Not the suspected S4 kill timing: no S4 test failed in any
  of the 10 runs. A second 10-run pass after that timeout fix showed two more load flakes: two other
  process-spawning tests at their 20 s / 30 s timeouts (`cli.test.ts` "the built command runs";
  `live-scripts.test.ts` "every script refuses another network"), and the race-receipt flake in F-49.
  Fix: every process-spawning test now has a generous explicit timeout (60–180 s); no product code changed
  for the timeouts. After all fixes, 10 more runs: 10 passed, 0 failed (517 tests each). Logs are in the gitignored `.test-runs/` folder.
- **F-49 — The blocked duplicate's lookup raced the receipt (found by the flake hunt, fixed).** In
  `race-receipt` server B can settle the payment from the receipt before its own blocked transaction is
  visible to `getTransaction` (the fake ledger has the same lag as real RPC nodes; the live run happened not
  to hit it). The script did one lookup, got NOT_FOUND and failed "the blocked duplicate reached the ledger
  and FAILED". It now waits for the transaction to appear, up to 20 ledgers (its validity window is 15), so
  a transaction that really never landed still fails. Script fix only; no library change.
- **F-50 — More tests at their time limits on a busy machine (tests only, fixed).** After the live runs one
  `npm test` had 6 failures in 3 files, and a later one had 1, in `proxy.test.ts`. Cause shown by experiment: the
  unchanged suite passed 540 of 540 on an idle machine, and with 24 CPU-bound processes on 12 cores it failed 12
  tests in `chaos-run`, `chaos-scripts` and `demo`, every one of them "Test timed out". The proxy test failed
  because its own client gave up after 5 s. Fix: limits of 180 to 300 s in those three files; in `proxy.test.ts`
  60 s for a call that should be answered and 120 s for a test. No library or chaos code changed. Then three full
  runs in a row passed, 545 of 545 each.
- **F-51 — Second M3 gate, 25 Dec (reviews of everything since the first one).** Security review: `verify` could
  say VERIFY OK for a report whose manifest was missing or incomplete, because the check for left-out payments was
  then skipped. It now needs a complete manifest of the same run that plans exactly the payments the report counts,
  a payment for every protected sender, a payer of the run as the sender of every payment, and an answer from
  Horizon for every payer. Its output can no longer be spoofed with control characters. `check-repo` finds a seed
  inside a longer run of letters (it checks the seed's checksum), refuses `.ENV` too, and runs in CI; the live
  scripts use the same strict secret check as the chaos run. JUDGES.md no longer says that nobody could fake the
  ledger check. Plan review: `stats` skipped only dry runs, so an unfinished run would have stopped it; the
  evidence generators had no tests of their own; and the headline said "under the same seeded faults", although
  S5a to S5c inject none. It now says "over the whole run", since the naive total includes S5c. The recorded reports keep the old wording.

## M4a findings (from building the console on the public API only)

- **F-52 — No way to follow a batch but to ask again and again.** `payBatch()` answers when the whole list is done and
  reports nothing on the way, so the console reads `status()` for each row twice a second. That works. Errors
  such as `KeyConflict` arrive only at the end, so a row whose id was used before is shown as `CHECKING` until
  then. A callback for each finished item would remove both. Not added: the core stays as it is.
- **F-53 — `status()` tells the state but not what was paid.** Address, amount and asset are missing, and so is
  the hash of a transaction that is still open. There is also no call that lists stored payments. An app must keep
  its own list, as the console does in `batch.json`.
- **F-54 — The `KeyConflict` message names the hash of the key, not the key.** Of no use to an operator. The
  console writes its own text. In the same way, `InvalidPayment` says "to" where a list says "address".
- **F-55 — `RpcClient` refuses `http://` addresses,** because the SDK does, and has no option for it. Only a local test
  network needs it; the console passes its own `server` then.

- **F-56 — Setup steps still had vitest's own limit (tests only, fixed).** F-50 raised the limits of tests, not of
  `beforeEach`. On 25 Dec one full run had one failure ("Test timed out in 60000ms", in `check-repo`) and the next had
  two others ("Hook timed out in 10000ms", in `site` and `verify`, whose setup copies `evidence/`). Run alone, the
  `check-repo` file takes 3 s. Fix: 120 s for setup steps, 180 s for that test.

- **F-57 — The Lab could count an earlier run's payments (fixed before any live use).** It told runs apart by the
  amount, which carries the number of the run. When the counter store was emptied, the numbers began again, and the
  naive sender was shown as paying 5 of 5 twice although it had sent each payment once. Found in a browser check on the
  pretend ledger. Now only payments in ledgers after the start of the run count, and the amount still differs.

**Settled in M4b (Samuel, 25 Dec): additive changes only.** The engine's steps, the state machine, the stores' behaviour
and the contract are as they were.
- F-52: `payBatch(payments, { onItem })` calls back once for each payment, as soon as its result or error is known. It
  is not waited for, and an error in it is ignored. It reports finished items, not every state on the way.
- F-53: `status()` also returns `to`, `asset`, `amount` and `txHash`, for open payments too. There is still no call
  that lists stored payments.
- F-54: the `KeyConflict` message names the payment ID first, and still gives the hash.
- F-55: left as it is.

- **F-58 — The `onItem` comment promised too much (comment only, fixed).** It said that a callback "can never disturb a
  payment". An error in it cannot, but a callback that blocks stalls every payment in its process. If that outlasts the
  lock, another worker may take the payment over. The lock is checked again before every state change, so the stalled
  worker then changes nothing. No test covers a callback that outlasts the lock.

**Console kill run on testnet (25 Dec, PASS).** All six rules held. The kill landed between payments: 5 `CONFIRMED`, 15
`INTENT_SAVED`, none `SENT`. So this run says nothing about a kill with a payment in flight; S4 and `crash-recovery` do.
`verify` now counts this run again, from its transactions and from Horizon. `check-repo --history` looks for secret keys
and `.env` files in everything ever committed, for the first push.

## D10 — Add-ons: feasibility and decision

**Decision (Samuel, 25 Dec):** agent-safe payments yes, as a stretch item at the end of M4, capped at about 2 hours and
the first thing to be cut. Wallet signer no, for now. No-trustline fallback no. Add-ons never touch the proven core:
the library's state machine and store, the receipt contract and the chaos and audit code stay as they are. PLAN still
lists D10 as open; it is not edited. The text below is the write-up the decision was made on.

Hours are Claude's build time with offline tests. Samuel's live runs and review come on top.

**Wallet signer** (pay with Freighter or another browser wallet instead of a key)
1. For judges: they pay from their own wallet in the Lab, which looks like a product rather than a script.
2. Needs: a small adapter, since `Signer.sign` may already be async and the engine already refuses a signer that
   changes the transaction; and the M4 site, because wallets live in the browser.
3. Risk: a person may take longer than the ledger window (then PayOnce rebuilds and asks again), and a wallet
   that changes the fee is refused.
4. Risk: it can only be tested by hand, with a real wallet, close to the deadline.
5. Estimate: 1 hour, after the site exists.

**No-trustline fallback** (pay a claimable balance when the recipient has no trustline)
1. For judges: a payment that now ends in NEEDS_ATTENTION (F12) would reach the recipient anyway.
2. Needs: a new operation, a new kind of evidence, changes to the state machine, and support in the audit.
3. Risk: it bends R7 ("permanent errors stop") in the one part that is proven, days before the freeze.
4. Risk: "claimable" is not "paid", so the core claim gets a footnote; and it does not fit the receipt contract,
   so it would be classic mode only.
5. Estimate: 3 hours, plus repeating the live and chaos runs.

**Agent-safe payments** (a tool that an AI agent can call twice without paying twice)
1. For judges: a timely use. Agents repeat tool calls, which is exactly the problem PayOnce solves.
2. Needs: a thin tool server over `pay` and `status`, using the spend cap that exists, plus a recipient allowlist.
3. Risk: the promise holds only if the repeat has the same key, so the key must come from the task, not from
   the agent's imagination.
4. Risk: it invites security questions (prompt injection); the cap and the allowlist are the answer.
5. Estimate: 2 hours. The library itself does not change.

Recommendation: none before M4 is done. If there is time then, agent-safe payments first; not the trustline fallback.

## D11 — Evidence-first documentation

- `evidence/` replaces `docs/proof/`. `docs/PLAN.md` and the other docs stay in `docs/`; every reference
  outside PLAN was updated. PLAN itself still says `docs/proof/` (deviation, not edited).
- Every script writes a header into its report (and prints it): date UTC, command, what it proves.
  Scripts carry `// Command:` and `// Proves:` lines; `chaos/header.mjs` reads and writes them.
- Pass rules are committed in `evidence/PROTOCOL-chaos.txt` and `evidence/PROTOCOL-demo.txt` before any
  live run. PayOnce senders: 0 double payments, 0 missing, every key final after `resume()`. Naive and S5c:
  no pass rule; report whatever happens, including zero double payments. Failed runs are reported; a rerun
  is allowed only if it is also reported.
- `npm run evidence:sums` regenerates `evidence/README.md` (file | what it shows | how to rerun, from the
  headers; the M2 live files use their own `script`/`startedAt`/`result` fields and the script's header)
  and `evidence/COSTS.md` (Horizon `fee_charged` of every transaction in the reports, plus the measured
  deploy, upload and blocked-duplicate costs; no estimates), then writes `evidence/SHA256SUMS` for every
  file under `evidence/` except itself. The chaos runner calls it at the end of a live run.
- `npm run stats` fills `<!-- stats:start -->` … `<!-- stats:end -->` in the README from the latest
  finished chaos report in `evidence/reports/`. It replaces the manual `scripts/readme-headline.mjs` step.

## D12 — Scope change, 26 Dec: two add-ons, authorship, Node 24

Decided by Samuel on 26 Dec 2026.

- **Two add-ons:** A1, check an account for possible duplicates; A2, an MCP server for AI agents. Goals, non-goals,
  done-when and cut rules are in the addendum at the end of `docs/PLAN.md`. Appending it was a one-time exception to the
  rule that PLAN is never edited; nothing above it was changed.
- **Cutoff:** 27 Dec 2026, 12:00 WAT (11:00 UTC). What is not green then is removed or marked experimental.
- **Additive only:** no change to the engine, the stores, the state machine or the receipt contract.
- **Pass rules first:** `evidence/PROTOCOL-audit-account.txt` and `evidence/PROTOCOL-mcp.txt` are committed before the code.
- **Authorship:** from this commit on, commits have Samuel as their only author and carry no `Co-Authored-By` line
  (`attribution` in `.claude/settings.json`). History is not rewritten: earlier commits keep theirs. That AI writes code
  here has not changed.
- **Node 24 on Vercel:** the project's Node.js version is 24.x, the version everything here is tested on. Vercel's default
  for new projects is newer and untested by us (`docs/DEPLOY.md`, section 4).
- **The naive sender of the full chaos run is ten accounts, not one.** The live check of A1 therefore reads all ten and
  compares each of them with the report.
- **"Same memo" counts as strong** by Samuel's rule. A deposit address at an exchange, or a salary, may carry the same
  memo every time, so a strong result is still only a *possible* duplicate, and the output says so.
- **The npm name `payonce-mcp` is taken** by an unrelated project (seen 26 Dec 2026, version 0.3.0; it is about Concordium
  and calls itself PayOnce too). Our package keeps the name inside this repo only and is `private`, so that it cannot be
  published by mistake. Nothing may tell people to run `npx payonce-mcp`.

- **First run of the hosted Lab, as Samuel reports it:** 26 Dec 2026, 13:54:02 UTC, <https://payonce-lemon.vercel.app/lab/>,
  counted at ledger 6453927, about 2 minutes. Naive sender: 1 of 5 paid twice. PayOnce: 5 of 5 paid once. Its output was
  not kept, so it is not evidence, and the README, JUDGES.md and the site do not quote it. `scripts/live/lab-hosted.mjs`
  records a run with the rules of `docs/DEPLOY.md`, section 7, which were written on 25 Dec.
- **Output of our own checks** is kept in `evidence/runs/` (`npm run record -- test typecheck verify check-repo`). The files
  are written after the last check has ended, and the checksums after that. So a recorded `verify` was made just before its own
  file was added; run `npm run verify` to check the state with it.
- **How a tool call gets its ID (A2):** the host sends it as `_meta["payonce/toolCallId"]`; without that the model gives
  `callId`. MCP itself has no tool call ID that survives a retry: its request ID is new each time. The run ID comes from
  whoever starts the server, and the model never sees it as an input.
- **Limits of A1:** only payments made in transactions that Horizon lists for the account. Payments that a contract makes
  from the account inside somebody else's transaction may be missing. Self-payments (swaps) are left out. At most 10,000
  operations are read by default, newest first, and the output says when that was not all. Memo texts are never shown,
  because they are free text by strangers and one reader is an AI agent.
- **`payonce/agent` is not changed.** Each payment is asked about after the cap for one payment has been checked. The rest
  of the run's cap is counted after the approval, so a person can be asked about a payment that is then refused.

- **F-59: nine processes at once passed the time limit (tests only, fixed).** The first recorded `npm test` failed on
  26 Dec: the MCP settings tests started nine Node processes side by side while other checks ran, and each took longer than
  20 s. The settings are now a module that is tested directly, and two tests start the real program. The failed run is kept
  in `evidence/runs/`.

- **F-60: `npm install` crashes in an older `node_modules` (npm 11.21.3, "edgesOut").** Seen on 26 Dec in this folder after
  the new package was added. The lockfile is sound: `npm ci` in a fresh clone works, and so do `site:build` and `build:mcp`
  there. Nothing in the repo was changed for it; `npm ci` makes a clean `node_modules`.
- **F-61: the hosted Lab pays the same accounts in every run.** The first version of the new check in `verify` counted all
  payments between them and failed, because Horizon also lists the run of 13:54 UTC. The recount now looks only at the
  time between the start and the end of the recorded run.
- **F-62: a test failed once under load, "fetch failed" (tests only, fixed).** One of 764 tests failed in the recorded run of
  15:18 UTC, and its file passed 5 of 5 times alone. The fake RPC server closed an idle connection after Node's default of 5 s, just
  as the client used it again. Reproduced with a pause of 6.5 s: 4 of 4 failed, and 0 of 4 with a longer limit. The fake
  server now waits 120 s. The failed run is kept in `evidence/runs/`.
- **Live results, 26 Dec (Samuel ran the scripts):** the account check, the MCP server and one hosted Lab run each ended in
  PASS (`evidence/live/`). Both add-ons are now labelled "tested live on testnet" (D12). `verify` counts all three again.
- **npm:** the name `payonce` was free on 26 Dec (Samuel's check). `payonce-mcp` belongs to another project, so that package stays private.
- **Site design, 26 Dec:** black for what was owed, red only for what was paid again or never paid, blue for links. Two fonts, Besley and
  Public Sans, are files in `apps/site/fonts/` (SIL Open Font License), so a build needs no font server. A drawing shows
  one column for each recipient, from the same rows as the tables.

## Site redesign, 26 Dec (Samuel's brief)

- The Lab and the Explorer are now pages of an app under `/app/`. `/lab/` and `/explorer/...` redirect there, so the links
  in `JUDGES.md` and `docs/DEPLOY.md` work before and after the next deploy.
- "Re-check the full run now" (first called "Re-check every run now") checks the newest full chaos report, in the browser. The caption says so; `npm run verify`
  checks the demo, the live reports and all checksums too.
- The landing page says "every payment" and "0 paid twice in 1,000". The setup that is not protected (S5c, 5 of 100) is
  not in the 1,000, so a caption next to each such figure names it, and Limits gives its numbers.
- "Stellar teams dealing with this problem" (first called "Who has this bug") lists all 11 links that can be opened (10 projects). Its caption says that some are fixes or requests.
- Besley is replaced by Newsreader (SIL Open Font License), also a file in the repo.
- **F-63: the repo's address on GitHub gives a 404 to visitors** (seen 26 Dec). The site links to it from the header, the
  footer and the app. It has to be public before submission (Samuel).
- **Hero photo, 27 Dec (Samuel's decision).** The hero, and only the hero, has a stock photo: light trails at night by Markus
  Spiske, from Pexels. This replaces the earlier rule "no stock photos" for that one place. The files are in
  `apps/site/public/hero/`; source and licence are in `docs/CREDITS.md`, with a credit in the footer. The photo's red
  tail lights are turned to amber, so that in the hero red still means only a second payment, and green means paid once.
- **F-64: `race-receipt` failed once under load (tests only, fixed).** One of 779 tests failed in the recorded run of 26 Dec, 17:59
  UTC, which is kept in `evidence/runs/`. The blocked duplicate was not late: it never reached the ledger, so waiting longer
  for it would not have helped. Both servers sign first and send later, and a transaction there is valid for 15 ledgers,
  3.75 s on the fake ledger. On a busy machine server B sent too late, its transaction expired, and B then found the
  receipt. That is correct behaviour: one payment, both confirmed. Reproduced in 3 of 20 copies run next to other suites, and in 4 of 4
  with a window of 1 ledger (result `expired`). In that race the test now gives B 2,000 ledgers, longer than the test may
  take, so B keeps trying until its duplicate lands. 20 of 20 copies then passed under load, one of them after a pause of 61
  ledgers. No library code and no live script changed.

## M2a deviations from PLAN

- The receipt has a `token` field that PLAN's data model lacks (F-31).
- Four transition rows are proposed for PLAN (F-17).
- `scripts/live/` is not in PLAN's folder list. It holds hand-run checks, kept apart from `chaos/` (M3).

## Final documentation pass, 28 Dec

- No product, library or contract change. New: `hackathon.md`, `docs/images/`, `npm run test:attack` (only the named attack
  tests), `npm run check-links`, and `npm test` ends with a count for each type of test.
- `npm run stats` now fills four blocks of the README: stats, receipts, tests and attacks. Each test counts once: a named attack is
  counted as an attack, not under the type of its file. The list is `packages/payonce/test/support/test-types.mjs`.
- `package.json`'s "exactly-once" and the invariant's "never pays twice" both have one exception, S5c. README and `JUDGES.md` say so right below the invariant.
- The links in `docs/market-evidence.md` were opened again through GitHub's API. The official rules page on DoraHacks refuses automated
  requests, so the summary in `hackathon.md` was made from a copy of the hackathon page and from Samuel's reading of the official Rules page.
- **F-65: two processes that open a new SQLite file at the same moment could fail (library, fixed 28 Dec).** Seen once in a test of
  the chaos dry run: a worker of S5a stopped with `database is locked` in the constructor of `SqliteStore`, at `PRAGMA
  journal_mode = WAL`, although a busy timeout was set: SQLite did not wait there. No payment was lost or doubled, because the worker stopped before it
  sent anything. F-47 covers a store that is busy after it is open, not while it opens. Now opening sets the busy timeout before
  every other pragma, and if the file is still locked it closes, pauses for a short random time and tries again, for about 5 s. Then it
  throws `StoreBusy` with the file's name. The test lets two processes open 25 new files at the same millisecond: before the fix, 21
  of 25 rounds failed; now none may. Only the open path of `SqliteStore` changed.

## README rebuild, 29 Dec (Samuel's brief)

- The README tells one story and shows fewer tables. The full receipts table, the honesty table, the claims ledger and the
  comparison with other tools are in `docs/CLAIMS.md`; the attacks with their full test names are in `docs/SECURITY-LAB.md`.
- `npm run stats` fills nine blocks of the README, and one each in `JUDGES.md` and those two files. CI runs `npm run stats:check`. After
  `npm run record -- test` or `verify`, run `npm run stats` again, because the README links to the newest recorded run.
- **"11 issues" are 8 issues and 3 pull requests** in 10 projects (`docs/market-evidence.md`), so the README says "issues and pull requests".
- **The live run in `docs/images/live-run.png`** (28 Dec, 23:30 UTC) is a demo, not evidence. The caption says only what the picture shows. A line
  that the naive sender had said "not paid" about a person it paid three times was removed, because no recorded file shows it: the
  chaos and demo reports hold only totals of what it said, and in the recorded Lab run (26 Dec) it said "paid" for all five.
- **The demo on the final code** (29 Dec, 07:51 UTC) is in `evidence/demo/` next to the one of 24 Dec. The library, the contract and the
  chaos code did not change after `b0d419b`. `verify` now checks every finished demo report, not only the newest.
- **`check-repo` also reads commits** after `ee6330c`: the author must be Samuel, and co-author and AI attribution lines are
  refused (D12). `.githooks/commit-msg` does the same before a commit.

## Upgrade round 1, 29 Dec (Samuel's brief)

- Round 1 was additive only and changed nothing in the library or the contract. On 30 Dec Samuel asked for F-66 and F-67 to be fixed, so `tx.ts` and `engine.ts` changed
  after the demo of 29 Dec. `npm run stats` calls a demo "on the final code" only if it ran after that change.
- **Token payout:** `scripts/live/token-kill.mjs`, pass rules in `evidence/PROTOCOL-token.txt`. It uses the console kill's scenario with TUSD, a
  USDC-style test token we issue in the run. Horizon does not show what a contract stores, so rule R8 reads the receipts through RPC; every payment is still counted from Horizon.
- **Mainnet scan:** `scripts/live/mainnet-scan.mjs`, method in `evidence/PROTOCOL-mainnet-scan.txt`. It uses the same judging function as `check-account`, not the command
  itself, because the command reads back from now: accounts that were busy after the range would use up its limit on operations that do not count. Totals only.
- **Reproducible build:** `rust-toolchain.toml` pins Rust 1.99.1. CI used "stable", which was 1.101.0 and gave another wasm (`f31e2aad…`). See
  `evidence/reproducible-build.md`.
- **The deadline** is now 1 Jan 2027, 18:00 UTC+1 (Rules, section 2; read by Samuel).
- **The demo on the fixed code** (30 Dec, 06:22 UTC) passed and is in `evidence/demo/`. Its 20 classic payments carry the hash memo on Horizon. The full run of 24 Dec
  is older than the memo, and the README's limits say so.
- **The first live token run failed** (30 Dec, 06:31 UTC) and is kept. Its only network call, `getNetwork`, ended in "fetch failed" after about 11 seconds. No check was reached,
  no account or token was made and no transaction was sent; Horizon shows none by the payer after 06:18:32 UTC that day (read 31 Dec, 15:14 UTC). A failed connection says nothing about the token payout, in either direction.
  `verify` used to refuse any report without a transaction. It now accepts one only if the run failed, its record holds no `sendTransaction`, and Horizon shows nothing by the payer during it.
- **The second live token run passed** (31 Dec, 15:26 UTC): R1 to R8, all `ok`. It shows receipt mode with one test token. Classic mode with an issued asset, and real USDC, stay unmeasured.
- **The mainnet scan passed** (31 Dec, 15:34 UTC): S1 to S4. PASS means that the count was made as described. Its totals are in `docs/market-evidence.md`, written by `npm run stats`, and not among the results,
  because the sample is of busy accounts and a repeat can be legitimate. The raw list stays outside the repo; it was compared with every git object and file here, and nothing of it is in them.
- **The site** no longer says that receipts last about a month, or 31 days, which it read from the comment in the contract (F-69). It now reads the measured record. Its list of testnet checks leaves the mainnet scan out. Both take effect with the next deploy.
- **Two recorded checks failed on 31 Dec** (15:16 UTC, `npm test` and `verify`) and are kept in `evidence/runs/`: `verify` had that rule, and a site test expected exactly 11 live reports. The library was not involved.

## The site is for users, 31 Dec (Samuel's brief)

- **Landing page and app speak to users, the repo speaks to judges.** The path for judges, the counts, run links, limits, pass rules, scenario codes and F numbers are gone from the
  user pages. They were all in README, `JUDGES.md`, `docs/CLAIMS.md` or `apps/site/README.md` already, except the names of two tools and one tip about speed, which the README now has.
- **Runs and Verify keep their addresses and their content,** but no menu leads there. README and `JUDGES.md` link to both.
- **"0 of 1,000 paid twice" is not on the landing page.** That figure leaves out classic mode with separate stores, and without the note that says so it would mislead.
- **One limit stays in the site's docs, as advice on which mode to choose:** two servers with separate stores can pay twice in classic mode. Without it a user could lose money.
- **The chart in the footer** says "Without PayOnce" for our deliberately naive sender, and its caption says that this is a simple app that tries again. A test compares its figures with the README's.

## Security review, 29 Dec

By the `security-reviewer` agent, without our own conclusions as input: the contract, `engine`, `store`, `sqlite-store`, `tx` and `client`. It is not an independent audit. F-66 and
F-67 were reproduced first and then fixed on 30 Dec; the low findings are written down and not fixed. F-68 is reproduced in `packages/payonce/test/known-limits.test.ts`; F-69 was checked on testnet; the others were found by reading. No new way to pay twice was found in receipt mode.

- **F-66, critical: in classic mode, two equal payments could become one transaction (library, fixed 30 Dec).** Nothing of the payment key was in a classic
  transaction. Two keys with the same recipient, asset and amount, built with the same sequence number and at the same ledger, gave the same bytes and the same hash. The
  ledger paid once, both lookups found that hash, and both payments ended as `CONFIRMED`: one was never made. It took two apps or stores
  on one payer account, or one store and an RPC server that answers from before the first payment. Receipt mode was never affected, because the key is an
  argument of the call. Our audits count on the ledger, so a payment lost like this would have shown up as missing there; none was in the recorded PayOnce runs.
  **Fix:** the memo of every classic transaction is `MemoHash` of the 32-byte payment key, SHA-256 of network, namespace and business key. Two keys can no longer give the same
  transaction, and one key still gives the same one. Tests: two apps on one account, and a server that is behind, on both stores (`engine.test.ts`); the memo in the
  bytes (`tx.test.ts`). They fail without the fix. **What follows:** the hash is public, so somebody who guesses a name and the namespace can check the guess;
  transactions signed before the update keep their bytes and are still followed by hash; `check-account` now marks a classic payment of PayOnce that landed twice as "same memo". The proposed
  unique `tx_hash` in the store was left out: with the memo it would guard against nothing, and the store stays as it is.
- **F-67, medium: `payBatch` checked `concurrency` too late (library, fixed 30 Dec).** With 0 or `NaN` it saved every payment and then threw, so the app believed that nothing
  had happened, and the next `resume()` paid. **Fix:** checked before anything is saved. The test tries six wrong values and then calls `resume()`.
- **F-68, low: names that are not well-formed Unicode can share a key (library, open).** A lone surrogate becomes U+FFFD in UTF-8. The agent layer is safe, because it
  writes its IDs as JSON. Proposed fix: refuse such names with `isWellFormed()`.
- **F-69, low: receipts live about 7 days on testnet, not 31 (documents fixed 31 Dec, contract unchanged).** `extend_ttl` acts only when less than 17,280 ledgers are left, and a new entry
  already gets the network's minimum of 120,960. So the extension never runs. Measured in `evidence/receipt-lifetime.md`. README, `docs/CLAIMS.md`, `SECURITY.md` and, on 31 Dec at Samuel's
  request, `docs/PLAN.md` are corrected. **One stale comment stays:** `TTL_EXTEND` in `contracts/receipt/src/lib.rs` is still marked "~31 days of ledgers". That is what the contract asks for, not what
  testnet gives. The source is left exactly as it was when it built the deployed hash: comments of the `///` kind go into the wasm's spec and change the hash. This one is a plain `//`, which should not, but we did not test it. What a second payment does after that time is not measured. Proposed fix: a threshold just below the extension.
- **F-70, low: one failed simulation is final (engine, open).** A passing fault, for example a node that has not seen a new account yet, ends a payment as `NEEDS_ATTENTION`,
  and its key cannot be used again. Nothing was sent. Proposed fix: only known errors are final.
- **F-71, low: the receipt contract is configured in the engine and in `RpcClient`, and nobody compares them (library, open).** If they differ, a paid payment is never confirmed,
  or is confirmed from another contract's receipt. The CLI, the console and the MCP server pass one value to both.
- **F-72, low: the app cannot set a memo (library, open).** A payment to an exchange address that needs a memo arrives without the right one, as before. **With F-66:** a
  transaction has room for one memo, and in classic mode the payment's key now takes it. So a memo option can only come for receipt mode, where the key is in
  the call, or as muxed addresses (M...), which name the customer in the address and leave the memo free. Until then: do not pay such addresses.
- **F-73, low: money sent to the receipt contract or to a token's contract is lost (fixed in the console, open in the library).** Neither can give it back. The
  payout console now refuses such rows, with a test. The agent layer only pays accounts, so it was never affected.
- **F-74, low: lock times follow the machine's clock, and waits have no limit (library, open).** A lock taken while the clock was hours ahead holds up later payments. It delays and
  cannot pay twice.
- **F-75, medium: nothing keeps the deployed contract alive (operations, fixed 30 Dec for the deployed contract).** Its instance and its code have a lifetime of their own on the ledger. On testnet both would have run out at about 31 Dec,
  10:26 UTC (`evidence/receipt-lifetime.md`). What receipt mode does with an archived contract was not measured. **Fix:**
  `stellar contract extend`, run by Samuel on 30 Dec: the instance now lives until ledger 7053248 ([0bccf891…](https://stellar.expert/explorer/testnet/tx/0bccf8913e691df9f1586d366caf04cede6c5858204b62e16564cf05c985f877)), the
  code until ledger 7053250 ([f44d9032…](https://stellar.expert/explorer/testnet/tx/f44d903291bbf8ec9f4ef8518f1fec711581730b6b65b87a3330e6acef1193d9)), about 30 Jan 2027. It is not automatic:
  whoever runs the contract has to do it again before then.
- **Info, open:** the ledger range in a lookup is not checked to be a number; the resource fee that the RPC server proposes has no upper limit; a success in receipt mode does not
  compare the receipt with the payment again; fee-bumped copies are not recognised; a wrong signing key shows up only as `tooManyAttempts`; the cause of an RPC error may hold the server's URL; a busy store outside
  a transaction is not always reported as `StoreBusy`.

## M2b deviations from PLAN

- The fault proxy is in `chaos/` as planned, but arrives in M2 (PLAN's build order says M3, its milestone
  table says M2).
- PLAN's CLI list has `init`, `deploy-receipt`, `chaos` and `audit`. `status` and `resume` are added.
  `chaos` and `audit` are stubs until M3.
- Crash recovery covers one more point than the brief: before the intent is saved, which is F07 itself.

## M3 deviations from PLAN and from the brief

- Each sender has payers of its own, so a run with `--payers 10` creates 30 payer accounts, still in one
  transaction (F-43). `--payers` is therefore at most 33.
- `chaos.mjs` does not use `PAYEE`: every payment goes to a new recipient.
- `--quick` means 20 payments per sender in each of S1 and S5b, so that each comparison has enough payments,
  from 20 payers instead of 10, so that it stays short.
- In S5b and S5c a PayOnce transaction is valid for 8 ledgers instead of 60. Two servers often take the same
  sequence number, and the loser must wait until its transaction has expired.
- The `payonce` package carries the chaos code, with the naive example in it, because `payonce chaos` needs it.
  It is loaded only by that command, and it is not exported.
- The demo's RPC client gives up after 2.5 s instead of 4 s, to stay short. Its report says so.
- `npm run demo` writes to `demo-reports/` (gitignored), not to `evidence/`. A demo run counts as evidence only if its files are copied to `evidence/reports/` with its command.
- The recorded demo run of 24 Dec is in `evidence/demo/`, not in `evidence/reports/` as `PROTOCOL-demo.txt` says
  (Samuel's decision, 25 Dec). It is newer than the full chaos run, so in `evidence/reports/` it would have replaced
  that run in `stats` and `verify`. The protocol file is fixed and was not edited; the pass rules are unaffected.
  `verify` checks the demo report in the same way, and `COSTS.md` includes its transactions.
- PLAN says "at least 11 Stellar projects". The README says 10: Fortexa's link cannot be opened, so it is not counted
  (`docs/market-evidence.md`). All links are checked again in M5.
- Proof files moved from `docs/proof/` (PLAN's path) to `evidence/` (D11). PLAN is not edited; every other reference is updated.
- `scripts/readme-headline.mjs` is replaced by `npm run stats` (`scripts/stats.mjs`), which fills the README `stats` block from the latest chaos report.
- The demo makes one Friendbot call (retried with backoff on failure, exit 1); all other demo accounts are funded from that account with `createAccount` operations in multi-operation transactions.
- PLAN lists the mainnet proof script under `chaos/`. It belongs to M5 and is not built.

## M4a deviations from PLAN (decided by Samuel, 25 Dec)

- Lab design (Samuel, 25 Dec): one request is one live run of about 5 recipients, naive sender and PayOnce (receipt
  mode), streamed, ending in the count from Horizon. It cannot show a crash and restart, because the store lives only as
  long as the request; the page says so and replays recorded crash runs. PLAN has 20 recipients and chaos controls.
  Limits per IP, payments and XLM per day, and the lock on the payer are counted in Upstash Redis: 3 runs per IP per
  hour, 300 payments and 100 XLM a day, 0.1 XLM for each payment. Each run is counted at its worst case, 20 payments, so
  300 a day is 15 runs. The lock comes first and only its holder touches the counters. The two senders have an account
  each, because one account can send only one transaction at a time and the audit tells them apart by it. When a limit or the lock stops a run, the Lab shows a
  recorded run and says so; it does not show an error.
- M4 is split: M4a needs no server, and the Lab is M4b. The site was a static export until
  then. Now `app/api/lab/` needs a server; every page is still made at build time.
- Agent-safe payments (D10) are a separate entry point, `payonce/agent`, on top of the public API. The payment ID is
  made from the agent's run ID and the tool call ID; there is a cap for each run and an approval hook, both required. A
  model that decides to pay again makes a new call, which is a new payment: the cap and the approval are for that.
  It has not run on testnet.
- The Lab has no chaos controls (first on the cut list): the fault is fixed, half of the replies to a send are lost.
- The Explorer looks up any payment live, from the visitor's browser: by transaction hash at Horizon, and by payment ID
  at the RPC server, which allows browsers. By ID works in receipt mode only: in classic mode the ledger holds no ID.
  It shows the receipt or the result, not the states on the way, which only the sender's own store knows.
- The Explorer shows the recorded runs, with a search over their hashes and recipients. Looking up any payment
  live, as PLAN describes, moves to M4b.
- The console has PLAN's proof file but no button that makes 20 testnet recipients: that means creating funded
  accounts, which PayOnce does not do. The dry run makes its own list.
- The landing page has the before/after code; the diagram of the states is on the docs page.
- "Before" is the pattern of an issue in `docs/market-evidence.md` (the hash is dropped after a timeout and a new
  transaction is built), written by us. Both samples are files that the tests run.
- Motion on the site (Samuel, 31 Dec): CSS and small observers, no animation package. Reduced motion turns all of it off. The hero's loop is
  decoration, hidden from screen readers; the headline says the same in words. The landing page shows no `npm i payonce`, because
  the package is not published: it says how to install from GitHub. "Built with" uses logos from Simple Icons, see `docs/CREDITS.md`.
- Payout console (Samuel, 31 Dec): only its presentation changed; the library was not touched. The page learns what is sent and
  answered from a thin layer around the console's own `RpcClient`, which changes neither, and whose errors never reach a payment.
  After a restart the console still goes on by itself, so its banner says "Going on finishes them"; it says "Go on finishes
  them" only when it has stopped and the button is needed. "Paid twice" comes from the console's own records while it pays, and
  from the public history once the list is done; the page says which.
- `npm run console:testnet` uses receipt mode with our testnet contract. That works for any payer: `pay` needs only the payer's
  own signature, and receipts are kept for each payer apart.
- Ctrl+C on `npm run console:testnet` used to lose the payer, whose key was only in memory (1 Jan). Each run now has a folder in
  `console-data/`, which git ignores, with the throwaway key in `.env.local`, and prints the command that goes on with it. Tested on a
  pretend ledger only. `scripts/mcp-settings.mjs` makes settings for an MCP client and never shows the key on a screen.
- Fonts (Samuel, 1 Jan): Urbanist for headings and Jost for text, both SIL Open Font License, replace Newsreader and Public Sans. The site
  takes them with `next/font/google`, so a build needs Google's font server and a visitor's browser does not. The payout console serves
  its own copies from `apps/site/fonts/`. Text shows in a stand-in font until the real one arrives (`swap`), because the other
  choice (`optional`) keeps the stand-in for the whole visit on a slow network.
- Site header and footer (Samuel, 1 Jan): a product header and footer, with no link to the repository. Its address is on the site only where
  it is needed to install: the developer section and the quickstart in Docs. The chart moved from the footer to its own section,
  "The difference", before the last call to action. The footer ends with "Run on Stellar testnet."; the photo credit is in `docs/CREDITS.md` only.
- README, JUDGES.md and hackathon.md (Samuel, 1 Jan): one table of features and one of the criteria, generated from `evidence/` and the same in each. The README
  tells the story first and keeps rule and finding codes below "Under the hood". The mainnet sample, 63 of 73 busy accounts with payments that look repeated, is now in the
  README too, always next to "not a rate of double payments". "1,000 payments, 0 paid twice" says that it counts the setups PayOnce protects.
- Screenshots (Samuel, 1 Jan): the pictures of the console are from a dry run and say so; those of the testnet run of 31 Dec are in git's history. The picture of a live run is
  still that of 28 Dec, because a new one needs a new live run on the deployed site.
- `docs/PLAN.md` still shows D10 as open and names `docs/proof/`. It is never edited; this file holds the status.

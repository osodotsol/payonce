# PayOnce — product requirements (Stellar Hacks: Full Orbit)

Dec 23, 2026 · @Samuel Oti

## Status and decisions

PayOnce is approved to build. The feasibility spike passed 5/5 on testnet, the target is to submit by 28 Dec 2026, 21:00 WAT, and the official deadline is 29 Dec, 21:00 WAT.

| # | Decision | Status |
| --- | --- | --- |
| D1 | Name PayOnce; tagline “Retry anything. Pay once.” | Decided 23 Dec |
| D2 | Build a TypeScript library and a Soroban receipt contract, not a hosted service | Decided 23 Dec |
| D3 | Networks: build and demo on testnet; one small mainnet proof run in M5 (receipt contract deployed on mainnet plus a few payments between Samuel’s own accounts; about 15–20 XLM; spending cap in code; each mainnet step only with Samuel’s approval) | Decided 24 Dec |
| D4 | Judge expiry by ledger bounds (the ledger number), not the local clock | Proposed; confirmed by the M0 spike |
| D5 | Default store: Node’s built-in `node:sqlite`; a store interface for others | Proposed; confirmed by the M0 spike |
| D6 | Publish to npm at the final stage | Approved 24 Dec, for 28 Dec |
| D7 | Where PayOnce is shown running: our own payout console, an example app in the repo. No fork of or PR to other projects in v1 | Decided 24 Dec |
| D8 | Host the site (landing, docs, Lab, Explorer) on Vercel’s free tier, with testnet keys server-side | Approved 24 Dec, for 28 Dec |
| D9 | Build orchestration moves to a separate Claude chat (handoff prompt); the research chat stays for research | Decided 24 Dec |
| D10 | Add-ons (wallet signer, no-trustline fallback, agent-safe payments) | Open: decide at the M3 gate |

## Overview

**PayOnce: “Retry anything. Pay once.”** It’s a TypeScript library plus a small Soroban contract that makes every payment a Stellar app sends land exactly once, through timeouts, crashes, restarts and two servers retrying at the same time. Every payment gets an on-chain receipt as proof.

**The user:** a developer of a Stellar app that sends money (payroll, payouts, rewards, marketplaces, refunds). They write “pay this person, payment #23” and need certainty that #23 is paid once and only once.

**The pain, with evidence:**

- At least 11 Stellar projects have open issues or hand-written fixes for duplicate or lost payments under retries. One marks it p0; another calls it “the single highest financial-risk bug”.
- SDF’s own payment docs example mishandled DUPLICATE and TRY\_AGAIN\_LATER until a recent fix.
- Our spike reproduced the trap on testnet. After a payment landed, resending it returned TRY\_AGAIN\_LATER, which looks like “not sent yet”. An app that trusts that reply builds a new transaction and pays twice.

**Why it isn’t solved:**

- SDF’s Disbursement Platform is a full platform you deploy, not a library.
- OpenZeppelin Relayer tracks a transaction after it is submitted, not the business payment behind it.
- Portal’s idempotency keys work only inside its commercial wallet API.
- The old `stellar-payments` npm package predates Soroban and RPC.

**Proof that it works:** the feasibility spike passed 5/5 on testnet (23 Dec). Resend is safe, expiry is detected, and the receipt contract lets only one of two racing transactions pay.

## Skeptical review

The biggest risk is that judges see “just a library” with weak market fit. The plan answers that with adoption evidence and a demo that shows real double payments happening without PayOnce.

| Objection | Answer | Residual risk |
| --- | --- | --- |
| “Stellar already makes a signed transaction land once.” | True, and PayOnce relies on it. The bugs come from apps building a *new* transaction for the same payment after an ambiguous reply. PayOnce owns the mapping from payment to transaction across crashes and servers. | Low |
| “SDF’s Disbursement Platform already retries.” | It’s a platform you deploy, and it retries payments marked FAILED. PayOnce is a library for apps that send money from their own code, and it handles the ambiguous cases (timeout, DUPLICATE, PENDING). | Medium: say it clearly in the README |
| “RetryProof does a similar receipt.” | RetryProof is one app for bounty batches. PayOnce is a reusable library with a chaos-test proof and adoption pull requests. Credit it as related work. | Medium |
| “Old prior art exists (`stellar-payments`).” | Pre-Soroban, Horizon-only and unmaintained. Credit it in the README. | Low |
| “Who would use a library? Market fit is hard to prove.” | 11+ projects have this bug today. Opening pull requests that adopt PayOnce in two or three of them gives direct evidence. | High: depends on D7 and maintainer response |
| “Is the receipt contract worth the extra fee?” | Optional. Classic mode protects one coordinator; receipt mode also protects two servers racing. | Low |
| “Testnet demos aren’t real.” | Judges can verify every transaction hash. Honest README. | Medium |

## Scope and non-goals

v1 is one library with two modes, one contract, one demo app and a chaos-test suite. Nothing hosted holds user funds.

**In scope**

- **Classic mode:** exactly-once for native Stellar payments (XLM and issued assets) with one coordinator, using a durable intent store and lookups by transaction hash.
- **Receipt mode:** payments through the Soroban receipt contract (any SAC token). The contract refuses a second payment with the same key, so two servers racing still pay once.
- **Batch payouts:** a list of payments with per-item states, resumable after a crash.
- **Store interface,** with `node:sqlite` as the default and an in-memory store for tests.
- **Payout console:** an ordinary example app that pays a list of recipients through PayOnce, showing how a developer integrates it.
- **Site:** landing page, docs (quickstart, API, concepts), PayOnce Lab (naive retries next to PayOnce, chaos controls, ledger audit) and an Explorer (look up a payment’s lifecycle and receipt).
- **Chaos suite and audit script,** with a published report of transaction hashes.
- **Mainnet proof run:** the receipt contract deployed on mainnet and a capped batch of payments between Samuel’s own accounts, audited from the ledger.

**Non-goals (v1)**

- Custody, key management, or signing in the browser: the app passes its own signer.
- Mainnet in the Lab or console demo (mainnet appears only in the capped proof run).
- Path payments, claimable balances, multi-operation transactions and fee-bump sponsorship (later).
- Store adapters for Postgres or Redis (later; the interface allows them).
- Forking or opening PRs in other projects (v1).
- Recovering transactions older than the RPC history window, about 7 days (documented limit).

## Payment lifecycle

Every payment follows one path. It is saved before it is signed and signed before it is sent, and it only moves on after a lookup by transaction hash.

State transitions (canonical; the code must match this table):

| From | Event | To |
| --- | --- | --- |
| (none) | `pay()` called, intent saved | INTENT_SAVED |
| INTENT_SAVED | transaction built, signed, persisted (bytes, hash, maxLedger) | SIGNED |
| SIGNED | submitted to RPC (any reply) | SENT |
| SENT | lookup by hash: SUCCESS | CONFIRMED |
| SENT | lookup by hash: FAILED with AlreadyPaid, receipt found (R6) | CONFIRMED |
| SENT | lookup by hash: NOT_FOUND, latest ledger <= maxLedger | SENT (resend same bytes) |
| SENT | lookup by hash: NOT_FOUND, latest ledger > maxLedger, confirmed after one more ledger | PROVEN_DEAD |
| SENT | lookup by hash: FAILED, retryable result | PROVEN_DEAD |
| SENT | lookup by hash: FAILED, permanent result (R7) | NEEDS_ATTENTION |
| PROVEN_DEAD | receipt mode: receipt exists (R6) | CONFIRMED |
| PROVEN_DEAD | new attempt built with fresh sequence | SIGNED |
| any open state | lookup outside RPC history window (F13), no receipt | NEEDS_ATTENTION |

Final states: CONFIRMED, NEEDS_ATTENTION. Replies from sendTransaction never cause a transition on their own (R3).

A payment that may still land is resent as the same bytes. A new transaction is built only after the old one is proven dead, so two live attempts never exist for one key.

## Rules and failure states

One principle drives every rule: **only the ledger decides.** Replies from `sendTransaction` (PENDING, DUPLICATE, TRY\_AGAIN\_LATER, ERROR) are hints. Outcomes come only from a lookup by transaction hash and from the current ledger number.

### Rules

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

### Failure states

| ID | Situation | PayOnce does |
| --- | --- | --- |
| F01 | Network timeout or RPC 5xx on send | Intent stays SUBMITTED → UNKNOWN; look up by hash; resend the same bytes while live (R5) |
| F02 | TRY\_AGAIN\_LATER | Treated as a hint only; look up by hash (the spike saw this reply *after* the payment had landed) |
| F03 | DUPLICATE | Hint only; keep polling the hash |
| F04 | ERROR at submit (e.g. `txBadSeq`) | Evidence about that submission only; look up by hash before deciding |
| F05 | Hash not found, ledger still ≤ `maxLedger` | Resend the same bytes |
| F06 | Hash not found, ledger > `maxLedger` (confirmed twice) | EXPIRED → build a new attempt with a fresh sequence number |
| F07 | Crash before the intent is saved | Nothing was sent; the app’s retry creates the intent |
| F08 | Crash after save, before send | On restart, resume: send the saved bytes |
| F09 | Crash after send, before the result is saved | On restart: look up by hash (F05 or F06) |
| F10 | Two workers, classic mode | The store’s unique key lets one worker claim the intent; the other waits (single-machine guarantee) |
| F11 | Two workers, receipt mode | The contract lets only one transaction pay; the other fails with `AlreadyPaid` and resolves to CONFIRMED by receipt |
| F12 | Missing trustline, no destination, underfunded | NEEDS\_ATTENTION with the result code |
| F13 | Hash older than the RPC history window (about 7 days) | Receipt mode: read the receipt. Classic: NEEDS\_ATTENTION (documented limit) |
| F14 | Same key, different parameters | `KeyConflict`; nothing sent |

## Data model, contract and library API

The library keeps one record per payment intent and one per attempt; the contract keeps one receipt per (payer, key).

### Records (store)

| Record | Fields | Rules |
| --- | --- | --- |
| `Intent` | `key` (32-byte hash), `businessKey`, `mode` (classic, receipt), `payer`, `to`, `asset`, `amount` (string, smallest units), `state`, `createdAt`, `updatedAt` | `key` unique; parameters immutable after creation (R1) |
| `Attempt` | `intentKey`, `n`, `txHash`, `signedXdr`, `maxLedger`, `submittedAt`, `result` (code, ledger) | At most one attempt not proven dead per intent (R4) |
| `Evidence` | `intentKey`, `txHash`, `ledger`, `resultCode`, `receipt` (receipt mode) | Written on every final state (R8) |

### Contract (Soroban, from the spike)

- `pay(payer, token, to, amount, key) -> Result<(), Error>`: requires the payer’s auth, refuses if a receipt exists (`AlreadyPaid`, #1), transfers through the token’s SAC, stores the receipt and extends its TTL (about 7 days on testnet).
- `receipt(payer, key) -> Option<Receipt>`: `{ to, amount, ledger }`.
- Errors: `AlreadyPaid = 1`, `BadAmount = 2`.

### Library API (TypeScript)

```ts
const payonce = createPayOnce({ rpcUrl, networkPassphrase, store, signer, mode: 'receipt', receiptContract });
const r = await payonce.pay({ key: 'payroll-2026-12:emp-23', to, asset, amount: '25.00' });
// r.state: 'CONFIRMED' | 'NEEDS_ATTENTION'; r.evidence: { txHash, ledger, receipt? }
await payonce.payBatch(items, { concurrency: 4 });   // resumable
await payonce.resume();                               // after a crash: drive every open intent to a final state
await payonce.status('payroll-2026-12:emp-23');
```

- `signer` is supplied by the app (a keypair or an external signer); PayOnce never stores secret keys.
- Calling `pay` again with the same key returns the existing result; it never sends twice.

## Architecture and the judge demo

The repo is a small monorepo. Judges run one command and see the core claim in about 3 minutes: naive retries double-pay, PayOnce pays once.

| Part | What it is |
| --- | --- |
| `packages/payonce` | The library: state machine, RPC client wrapper, store interface, `node:sqlite` and memory stores, and a small CLI (`init`, `deploy-receipt`, chaos, `audit`) |
| `contracts/receipt` | The Soroban receipt contract and its Rust tests |
| `apps/site` | One Next.js app: landing, docs, PayOnce Lab and Explorer (server-side signing with testnet keys from env vars) |
| `apps/console` | The payout console example app that uses PayOnce like any customer would |
| `chaos/` | A fault-injecting RPC proxy, chaos scenarios, the ledger audit script and the mainnet proof script (capped) |
| `docs/` | PLAN (this PRD), DECISIONS, ROADMAP, the proof reports |

### PayOnce Lab: what the judge sees

1. **Setup:** one click creates and funds testnet accounts (Friendbot) and shows the deployed receipt contract.
2. **Side by side:** a 20-recipient payout runs twice under the same faults, “Naive retry” on the left and “PayOnce” on the right.
3. **Chaos controls:** drop X% of replies, kill the worker mid-batch, start a second worker, slow the RPC.
4. **Live states:** each payment shows its state (SIGNED, SUBMITTED, UNKNOWN, CONFIRMED) as it changes.
5. **Ledger audit:** reads Horizon and shows, per recipient, how many times they were paid. Naive shows some 2s; PayOnce shows all 1s. Every hash links to stellar.expert.

The naive side uses real testnet transactions. It shows the bug happening, which is stronger than describing it.

## How the parts connect

An app calls the library. The library saves each payment first, then drives it with the state machine, and the Stellar client is the only part that talks to the network. The audit reads the ledger directly, so the proof never depends on PayOnce’s own records.

Component connections (canonical):

| From | To | What flows |
| --- | --- | --- |
| Developer's app (e.g. payout console) | Library public API | `pay()`, `payBatch()`, `resume()`, `status()` |
| PayOnce site (Lab, Explorer) | Library public API | same API; Lab also uses the fault proxy and audit |
| State machine | Intent store (`node:sqlite`) | read/write intents, attempts, evidence (saved before send) |
| State machine | Stellar client | send signed bytes, look up by hash, latest ledger, read receipt |
| Stellar client | Stellar RPC | `sendTransaction`, `getTransaction`, `getLatestLedger`, simulate |
| Stellar RPC | Receipt contract | receipt mode: `pay` and `receipt` calls |
| Ledger audit | Horizon | reads payment history directly (never the library store) |
| Ledger audit | Proof report | counts per key/recipient with hashes, written to `docs/proof/` |

The state machine sits in the middle. It reads and writes the store, and it learns outcomes only through the Stellar client (rule R3).

### Build order: each part gives the next its ground

| Step | Part | What it gives the next part | Milestone |
| --- | --- | --- | --- |
| 1 | Receipt contract (from the spike) | The on-chain “pay once per key” guarantee and a contract ID for receipt mode | M0 |
| 2 | Data model and transition table | The shared states and events every other part uses | M0 |
| 3 | Payment key and store (`node:sqlite`) | A durable record saved before sending; the unique key enforces R1 and lets two workers coordinate | M0 |
| 4 | Stellar client: send, look up by hash, latest ledger, read receipt | The only source of outcomes (R3) | M1 |
| 5 | State machine (R1–R8) | Drives each payment using the store, the client and the transition table | M1 |
| 6 | Public API: `pay`, `payBatch`, `resume`, `status` | What apps call | M1–M2 |
| 7 | CLI: `init`, `deploy-receipt`, `chaos`, `audit` | The developer’s tools, wrapping the API and the contract | M2 |
| 8 | Fault proxy, chaos scenarios and naive baseline | Stress the API under F01–F14 and show the bug without PayOnce | M3 |
| 9 | Ledger audit (reads Horizon, not the store) | Independent proof and the proof reports | M3 |
| 10 | Payout console | An ordinary app built on the API | M4 |
| 11 | Site: landing, docs, Lab, Explorer | What judges and developers see; the Lab reuses steps 6, 8 and 9 | M4 |
| 12 | Mainnet proof run | Steps 6 and 9 on mainnet, capped, with approval | M5 |

## User journeys

PayOnce has four kinds of users. Each step below is what that person sees or does.

### 1. Developer integrating PayOnce (the main user)

1. **Finds it:** sees the landing page or the repo. The headline before/after code snippet shows the problem in their own code.
2. **Tries it without installing:** opens the Lab and watches naive retries pay some recipients twice while PayOnce pays everyone once.
3. **Reads the quickstart (5 steps):** install, deploy the receipt contract, swap the payment call, add `resume()` at startup, read `status()`.
4. **Installs:** `npm install payonce`, then `npx payonce init`, which writes a config file and checks the RPC connection.
5. **Deploys the receipt contract** (receipt mode): `npx payonce deploy-receipt --network testnet` prints the contract ID to put in the config.
6. **Swaps the code:** replaces their own build/sign/send/retry code with `payonce.pay({ key, to, asset, amount })` and `payBatch`. The `key` is their own business ID for the payment.
7. **Tests it:** runs `npx payonce chaos --network testnet` against their setup and gets a report showing every payment landed once.
8. **Goes live:** switches the config to mainnet with `allowMainnet: true` and a spending cap.
9. **Operates it:** when a payment ends in NEEDS\_ATTENTION, `status()` explains why in plain words (e.g. “recipient has no USDC trustline”) and what to do. `npx payonce audit` checks any batch against the ledger.

### 2. Judge or visitor on the site

1. **Landing:** the problem in one line, the before/after code, the lifecycle diagram, and proof figures taken from the published chaos report.
2. **Open app → Lab:** one click sets up funded testnet accounts. Then they start a 20-recipient payout and see two columns, Naive retry and PayOnce.
3. **Break it:** they use the chaos controls (drop replies, kill the worker, start a second worker) and watch each payment’s state change live.
4. **Audit:** a table, read from the ledger, shows how many times each recipient was paid: some 2s under Naive, all 1s under PayOnce. Every hash links to stellar.expert.
5. **Explorer:** they paste any payment key or hash to see its full lifecycle and on-chain receipt.
6. **Verify locally:** clone the repo, run one command (`npm run demo`), and get the same result on their machine.

### 3. Operator using an app built with PayOnce (the payout console example)

1. Uploads a list of recipients (name, address, amount) or generates 20 testnet recipients.
2. Presses **Pay all** and sees each row move from Sent to Confirmed.
3. Closes the browser mid-batch and reopens it later: the batch resumes, and nobody is paid twice.
4. Downloads a proof file listing every payment with its hash and receipt.

### 4. Recipient of a payment

1. Receives the money in their wallet.
2. Opens the Explorer link from the payer (or pastes the hash) and sees proof that they were paid exactly once: amount, ledger and receipt.

## Proof and test strategy

The headline proof is a chaos run on testnet: hundreds of payments under injected faults, then an independent ledger audit showing every recipient paid exactly once. Every number in the README comes from a published report.

| Suite | What it proves | Where it runs |
| --- | --- | --- |
| Unit (Vitest) | Every state transition and rule R1–R8, with a mocked RPC that returns each reply and failure F01–F14 | Local, CI |
| Contract (Rust) | `pay` once per key, `AlreadyPaid`, `BadAmount`, auth required, receipt stored and readable | Local, CI |
| Crash recovery | The process is killed at each point (F07–F09), then `resume()` reaches a final state with no double pay | Local with a testnet RPC |
| Chaos (testnet) | A batch of N payments with dropped replies, slow RPC, killed workers and two racing workers, in both modes | Testnet, scripted |
| Ledger audit | An independent script that reads Horizon and counts payments per recipient and key; it doesn’t trust PayOnce’s own store | Testnet |
| Naive baseline | The same faults with naive retry code, showing that double payments really happen | Testnet |

**Honesty rules:**

- No invented numbers: the README shows only figures from `docs/proof/` reports, with hashes.
- The naive baseline is labelled as a deliberately naive example, not any named project’s code.
- Limits are stated plainly: testnet only, single-machine guarantee in classic mode, RPC history window, and a fee for each blocked duplicate.
- No hardcoded results: the audit reads the ledger live, and anyone can rerun it.

## Security and privacy

PayOnce never holds funds or secret keys. The app signs, and PayOnce stores only public data about payments.

- **Keys:** the signer is passed in by the app; no secret key is written to the store, logs or reports. The demo app uses throwaway testnet keys in server env vars only, never in the browser bundle.
- **Store contents:** public payment data (addresses, amounts, hashes, signed transaction XDR). The signed XDR can be resubmitted by anyone who holds it, but it can only ever land once, so the store is treated as sensitive but not secret.
- **Contract:** `require_auth` on the payer; checks the amount; no admin, no upgrade function, no funds held. The receipt key is scoped per payer, so one payer can’t block another’s keys.
- **Inputs:** keys, amounts and addresses are validated before signing; amounts are integer strings in the smallest unit.
- **Demo app:** testnet only; it refuses the mainnet passphrase; Friendbot-funded accounts; no user data collected.
- **Supply chain:** pinned dependencies; secrets blocked from the repo (`.gitignore`, Claude Code read-deny rules).

## Milestones and schedule

Six milestones from 24 Dec morning to submission on 28 Dec, with feature freeze at 12:00 on 28 Dec. Times are WAT and assume the build runs alongside other work.

| Milestone | When | Done when |
| --- | --- | --- |
| M0 Setup | 24 Dec, morning | Monorepo, CLAUDE.md, skills and permissions; contract from the spike with Rust tests; library foundations; SQLite and ledger-bounds spikes; CI green |
| M1 Core library | 24 Dec, afternoon to night | State machine, rules R1–R8; unit tests for F01–F14 against a mocked RPC |
| M2 Live on testnet | 25 Dec | Classic and receipt modes pass against testnet; crash-recovery tests; fault-injecting proxy; CLI |
| M3 Chaos and audit | 26 Dec | Chaos scenarios plus naive baseline; ledger audit; first proof report; add-on decision (D10) |
| M4 Site and console | 27 Dec | Landing, docs, Lab with chaos controls and audit, Explorer; payout console example; all run with one command |
| M5 Proof and ship | 28 Dec, freeze 12:00, submit by 21:00 | Mainnet proof run (capped, with approval); npm publish and Vercel deploy (approved); README, AGENTS.md, contract IDs and hashes; DoraHacks submission |

**Cut list, if time runs short (in order):** chaos controls in the Lab (keep the scripted chaos run) → batch concurrency → the slow-RPC fault → the video.

**Never cut:** the ledger audit, the naive baseline, crash recovery, honest limits.

## Risks and open questions

| Risk | Effect | Mitigation |
| --- | --- | --- |
| Judges see weak market fit (“just a library”) | Lower Market fit score (25) | Adoption PRs (D7), evidence of 11+ projects, Lab demo |
| Similarity to RetryProof | Lower Innovation score | Library plus chaos proof plus naive baseline; credit it as related work |
| Ledger bounds and `node:sqlite` behave differently than expected on Windows | Delays in M1 and M2 | Spike both in M0; fall back to `maxTime` and a JSON-file store |
| Testnet reset or Friendbot outage near the deadline | Demo breaks | Check SDF’s announcements; script redeployment; keep the proof report with hashes |
| Running alongside other work | Slipped milestones | Cut list; freeze at 12:00 on 28 Dec |
| RPC rate limits during chaos runs | Flaky proof | Throttle; use smaller batches; retry the audit only |

**Open questions**

- D10: which add-ons, if any (decide at the M3 gate).
- Is a testnet reset scheduled before 29 Dec?
- Is the npm name `payonce` free? If not, use a scoped name such as `@payonce/core`.
- Exact mainnet costs: measure the testnet deploy and a receipt payment with `--cost` before buying XLM.

## Sources

- Research behind this PRD: [Safe payouts on Stellar — packaging research](https://claude.ai/artifact/6EWEnQCQxsx45iYWEBVCkQ) (evidence, competitors, gap check)
- Feasibility spike, 23 Dec: contract `CDYQCQVNX2ZEUZWPIHVRBALDIKAQ4MOMTERBLMG5KGSCTJDGXV5JTVSI` on testnet; race transactions [9a51e5e2…](https://stellar.expert/explorer/testnet/tx/9a51e5e231cfbfdc46b8455cbd1be5c481fe2852470559a81a04dba273dd5b29) (succeeded) and [375ff1c3…](https://stellar.expert/explorer/testnet/tx/375ff1c3d91bddc6749adb405680ce627fd254eff822111718ab7bd702b8563f) (failed as expected)
- Stellar docs: [Send and receive payments](https://developers.stellar.org/docs/build/guides/transactions/send-and-receive-payments), [Disbursement Platform](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform)
- Related work: [RetryProof](https://github.com/RafalW3bCraft/RetryProof), [stellar-payments (npm, legacy)](https://www.npmjs.com/package/stellar-payments), [OpenZeppelin Relayer](https://www.openzeppelin.com/news/expanding-stellar-support-with-relayer-service)

## Addendum, 26 Dec 2026: scope change

Approved by Samuel on 26 Dec 2026. Nothing above this line was changed; appending this section is a one-time exception
to the rule that this file is not edited. Two small add-ons join the scope. Reasons and details: `docs/DECISIONS.md`, D12.

**Hard cutoff: 27 Dec 2026, 12:00 WAT (11:00 UTC).** An add-on is green when its tests, typecheck and lint pass. It may
be described as proven only with a live testnet PASS in `evidence/live/`. At the cutoff, whatever is not green is removed,
and whatever is green without a live PASS is marked "experimental" everywhere it is named.

**Additive only.** No change to the engine, the stores, the state machine or the receipt contract.

### A1. Check your account

`payonce check-account <G...>`, a library function and a page in the Explorer: which payments of an account look like the
same payment made more than once?

- **Goals:** let a team look at its own past payments without installing anything into its app. Read Horizon only, on
  testnet or mainnet. Report *possible duplicates*, each with its reason, a strength (strong or weak), asset, amount,
  count, dates and every transaction hash.
- **Non-goals:** deciding whether a payment was a mistake; the ledger does not show intent, and recurring payments look
  the same. No signing, no refunds, no monitoring, no accounts other than the one asked about. The page is testnet only.
- **Done when:** tests pass, including a recurring salary that is reported as weak, and `scripts/live/check-account.mjs`
  finds on testnet exactly the repeated payments of the naive sender that the full chaos report of 24 Dec lists
  (`evidence/PROTOCOL-audit-account.txt`).
- **Cut rule:** the page goes first, then the mainnet option, then the whole add-on.

### A2. MCP server for AI agents

`packages/payonce-mcp`: a small server for the Model Context Protocol, so that an agent's repeated tool call pays once.

- **Goals:** three tools, `payonce_pay`, `payonce_status` and `payonce_check_account`, built on the public API only
  (`payonce/agent`). The payment key is made from a run ID and a tool call ID. A spending cap is required, and a payment is
  asked about before it is made. The key is read from the environment only, and is never logged or returned.
- **Non-goals:** mainnet payments, a hosted server, holding keys for others, other tools, recognising a model that decides
  to pay again under a new ID (the cap and the approval are for that). Not published to npm.
- **Done when:** tests pass, and `scripts/live/mcp-agent.mjs` calls `payonce_pay` twice with one key and once more after a
  simulated retry, and Horizon shows one payment (`evidence/PROTOCOL-mcp.txt`).
- **Cut rule:** without a live PASS it is "experimental"; if its tests are not green at the cutoff, the package is removed.
  A1 comes first if there is time for only one.

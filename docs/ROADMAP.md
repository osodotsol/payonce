# PayOnce roadmap

Milestones copied from `docs/PLAN.md` → "Milestones and schedule". Dates are WAT.
Feature freeze: 28 Dec 2026, 12:00. Submit by 28 Dec 2026, 21:00 (official deadline then 29 Dec, 21:00; now 1 Jan 2027, 18:00 UTC+1, Rules section 2).

## [x] M0 — Setup (24 Dec, morning)

Done when: Monorepo, CLAUDE.md, skills and permissions; contract from the spike with Rust
tests; library foundations; SQLite and ledger-bounds spikes; CI green (the CI file exists;
it will run once a remote exists).

- [x] Monorepo (npm workspaces + cargo workspace), docs copied to `docs/`
- [x] Receipt contract with Rust tests; `stellar contract build`
- [x] Library foundations: model, transitions, key, store, stellar helpers + tests
- [x] Spikes: `bench/spike-sqlite.mjs`, `bench/spike-ledgerbounds.mjs`; results in `evidence/`
- [x] CLAUDE.md, AGENTS.md, SECURITY.md, `.claude/settings.json`, skills, agents
- [x] ROADMAP, DECISIONS, README stub, `.gitignore`, `.env.example`, CI workflow
- [x] Testnet cost of deploy and one receipt `pay` recorded in `evidence/`
- [x] Gate: checked together with M1 on 24 Dec (it had not been run for M0)

## [x] M1 — Core library (24 Dec, afternoon to night)

Done when: State machine, rules R1–R8; unit tests for F01–F14 against a mocked RPC.

- [x] Stellar client, transaction building and signing (`client.ts`, `tx.ts`)
- [x] SQLite and memory stores, one contract suite for both
- [x] Engine and API: `pay`, `payBatch`, `resume`, `status`; mainnet guard and spend cap
- [x] A named test for each of F01–F14 and R1–R8, on both stores (`test/engine.test.ts`)
- [x] Invariant fuzz: 200 seeded runs per mode (`test/fuzz.test.ts`)

Everything in M1 ran against a fake network. The first testnet runs were in M2a.

## [x] M2 — Live on testnet (24 Dec)

Done when: Classic and receipt modes pass against testnet; crash-recovery tests;
fault-injecting proxy; CLI.

### [x] M2a — Green gate, token in the receipt, live scripts (24 Dec)

- [x] `npm test` passes from any Windows path (F-29); axios override, audit clean (F-30)
- [x] Receipt records the token; new testnet contract (F-31, `evidence/receipt-contract-token.md`)
- [x] F-17 transition rows written up as proposed for PLAN
- [x] Live smoke scripts written and tested on the fake ledger (F-33)

- [x] Samuel ran the three scripts on testnet: all PASS, every assumption held (`evidence/live/`)

### [x] M2b — Real faults, real crashes, CLI (24 Dec)

- [x] Fault proxy with tests (`chaos/proxy/`)
- [x] Crash worker: a real process, a SQLite file, a hard kill at five named points (`chaos/`)
- [x] Four live scripts written and tested offline: `crash-recovery`, `race-receipt`, `expiry`, `proxy-faults` (F-35)
- [x] CLI: `init`, `status`, `resume`, `deploy-receipt`; `chaos` and `audit` are stubs until M3
- [x] Samuel ran the four scripts on testnet: all PASS, nothing had to be fixed (`evidence/README.md`)

## [x] M3 — Chaos and audit (completed 25 Dec)

Done when: Chaos scenarios plus naive baseline; ledger audit; first proof report; add-on
decision (D10).

- [x] M2 closed with its four live results (F-40)
- [x] Ledger audit from Horizon alone, tested on real testnet records; `payonce audit` (F-41)
- [x] Naive baseline, shown by test to double-pay (F-42)
- [x] Chaos run: seven scenarios, three senders, generated report; `payonce chaos` (F-43)
- [x] `npm run demo`
- [x] Library fix from the S5a dry run: a busy store no longer ends `pay()` (F-47)
- [x] Gate, 24 Dec: 514 TypeScript and 9 Rust tests, `npm test` three times in a row; both reviews, all findings fixed (F-46)
- [x] D10 written up; Samuel decides (`docs/DECISIONS.md`)
- [x] M3 close-out: `docs/proof/` moved to `evidence/`; pass rules fixed in `evidence/PROTOCOL-chaos.txt` and `PROTOCOL-demo.txt` (D11)
- [x] Evidence-first docs (D11): report headers, `npm run evidence:sums` (generated `evidence/README.md`, `evidence/COSTS.md`, `evidence/SHA256SUMS`), `npm run stats` replaces the manual README headline
- [x] Demo uses one Friendbot call; other accounts funded with createAccount multi-op transactions; Friendbot retries with backoff and exits 1 on failure
- [x] Flake hunt: 10 × `npm test`; found and fixed test timeouts under load (F-48) and a race-receipt lookup race (F-49); 10 of 10 passed after the fixes (517 tests each)
- [x] Samuel ran the chaos set and the demo on testnet; reports in `evidence/reports/` and `evidence/demo/`
- [x] README stats filled from the full run (`npm run stats`)
- [x] `npm run verify` also checks the demo report; test time limits raised after load failures (F-50)
- [x] Second gate, 25 Dec: 559 TypeScript and 9 Rust tests; both reviews, all findings fixed (F-51)
- [x] D10 decided by Samuel, 25 Dec: agent-safe payments as a stretch item in M4; the other two are not built
- Evidence: `evidence/reports/chaos-2026-12-24T15-57-28-877Z.md` (full run), `evidence/demo/`, commits `a02937d` to `82b15af`

## [ ] M4 — Site and console (27 Dec) ← current

Done when: Landing, docs, Lab with chaos controls and audit, Explorer; payout console
example; all run with one command.

- [x] M4a, 25 Dec: landing, docs, evidence Explorer (`apps/site`), payout console (`apps/console`), looked at in a browser at 1280 and 390 px (F-52 to F-55)
- [ ] M4b, begun 25 Dec
  - [x] Additive library changes: `onItem` in `payBatch()`, more in `status()`, clearer `KeyConflict` (F-52 to F-54)
  - [x] Console kill script, tested offline; pass rules fixed first in `evidence/PROTOCOL-console.txt`
  - [x] Console kill run on testnet (Samuel, 25 Dec): PASS, 20 of 20 paid once. The kill landed between payments (5 `CONFIRMED`, 15 `INTENT_SAVED`, none `SENT`); `evidence/live/console-kill-2026-12-25T13-06-56-544Z.json`
  - [x] Lab server side: caps, lock, network refusal, recorded run when blocked; tested on a pretend testnet
  - [x] Lab page and live lookup in the Explorer, looked at in a browser at 1280 and 390 px
  - [x] Lab live on testnet, on the deployed site (Samuel, 26 Dec). The recorded run is under M5
- [x] Stretch (D10): agent-safe payments, `payonce/agent`, a separate entry point on the public API. Tested offline only

## [x] Add-ons (D12, 26 Dec) — cutoff 27 Dec, 12:00 WAT

- [x] Scope change written down, pass rules fixed first (`docs/PLAN.md` addendum, `evidence/PROTOCOL-audit-account.txt`, `evidence/PROTOCOL-mcp.txt`)
- [x] A1: `payonce check-account`, library function, Explorer page, tests
- [x] A1 live on testnet (Samuel, 26 Dec): PASS, 234 repeats, the same as in the full run; `evidence/live/check-account-2026-12-26T14-48-08-886Z.json`
- [x] A2: `packages/payonce-mcp`, tests
- [x] A2 live on testnet (Samuel, 26 Dec): PASS, three equal calls, one payment; `evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json`

## [ ] M5 — Proof and ship (28 Dec, freeze 12:00, submit by 21:00)

Done when: npm publish and Vercel deploy (approved); README, AGENTS.md, contract IDs and
hashes; DoraHacks submission. Testnet is the primary proof.

- [x] Deploy steps written down, build commands tried on a clean clone (`docs/DEPLOY.md`)
- [x] First push and Vercel deploy: <https://payonce-lemon.vercel.app> (Samuel, 26 Dec)
- [x] One recorded run of the deployed Lab (Samuel, 26 Dec): PASS, PayOnce 5 of 5 once; `evidence/live/lab-hosted-2026-12-26T14-49-46-575Z.json`
- [ ] npm publish (Samuel)
- [x] Every open M5 mark closed: `npm run check-repo:final`
- [x] Final documentation pass, 28 Dec: README, `JUDGES.md`, `hackathon.md`, Security Lab, screenshots, generated tables, link check
- [x] Repo made public before the deadline (Samuel, F-63). Opened without a login on 29 Dec
- [ ] Optional: a small mainnet run (capped, with approval), only if everything else is done by 28 Dec, 12:00 (D3)

## Cut list (in order, if time runs short)

chaos controls in the Lab (keep the scripted chaos run) → batch concurrency → the slow-RPC
fault → the video.

**Never cut:** the ledger audit, the naive baseline, crash recovery, honest limits.

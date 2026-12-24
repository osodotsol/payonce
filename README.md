# PayOnce

**Retry anything. Pay once.** A TypeScript library plus a small Soroban receipt contract
that makes every Stellar payment land exactly once through timeouts, crashes, restarts and
two servers retrying at the same time. Every payment gets an on-chain receipt.

Spec: [docs/PLAN.md](docs/PLAN.md) · Roadmap: [docs/ROADMAP.md](docs/ROADMAP.md) ·
Decisions: [docs/DECISIONS.md](docs/DECISIONS.md) · Proof: [docs/proof/](docs/proof/)

## Status (M1 — Core library)

| Part | State | Where |
| --- | --- | --- |
| Receipt contract (`pay`, `receipt`) | **Built, tested, on testnet** | `contracts/receipt/` |
| Library: `pay()`, `payBatch()`, `resume()`, `status()`, SQLite store, Stellar client, mainnet guard and spend cap | **Built, tested against a fake network only** (testnet in M2) | `packages/payonce/` |
| Live testnet smoke scripts | **Written, not yet run** | `scripts/live/` |
| Feasibility spikes (23 Dec: 5/5; 24 Dec: sqlite, ledger bounds) | **Done** | `docs/proof/` |
| CLI, fault proxy, chaos scenarios, ledger audit | Not built (M2–M3) | `chaos/` |
| Payout console, site (landing, docs, Lab, Explorer) | Not built (M4) | `apps/console/`, `apps/site/` |
| Mainnet proof run, npm publish, Vercel deploy | Not built (M5, needs approval) | — |

**What is live:** the receipt contract on Stellar testnet (contract ID and hashes in
`docs/proof/`). **What is sample:** the in-memory store (tests only). **What is not built:**
everything marked M2–M5 above.

Testnet only. No invented numbers: every figure in this repo comes from a file in
`docs/proof/`.

## Known advisories

None open in this repo: `npm audit` and `npm audit --omit=dev` report 0. That depends on an
`overrides` entry in the root `package.json` that lifts `axios` to 1.23.0. `@stellar/stellar-sdk`
17.4.0 pins 1.20.0, which has two high-severity advisories
([GHSA-6746-99mh-37fc](https://github.com/advisories/GHSA-6746-99mh-37fc),
[GHSA-26pv-57r2-4g6r](https://github.com/advisories/GHSA-26pv-57r2-4g6r)).

npm ignores a dependency's overrides, so an app that installs `payonce` still gets axios 1.20.0 and
the audit warning. The library does not load it: only the SDK's `/axios` entry points do, and
PayOnce imports the default entry, which uses `feaxios` (F-08, F-30). To clear the warning, add the
same override to your own `package.json`.

## Develop

```powershell
npm install
npm test              # vitest (packages/payonce)
npm run typecheck
npm run lint
npm run build
npm run test:contract # cargo test
stellar contract build
```

`npm test` works from any shell; the vitest pool is set in `packages/payonce/vitest.config.ts`
(F-29 in the decisions log).

Requires Node 24, Rust with the `wasm32v1-none` target, and Stellar CLI ≥ 30.0.1.

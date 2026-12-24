# PayOnce

**Retry anything. Pay once.** A TypeScript library plus a small Soroban receipt contract
that makes every Stellar payment land exactly once through timeouts, crashes, restarts and
two servers retrying at the same time. Every payment gets an on-chain receipt.

Spec: [docs/PLAN.md](docs/PLAN.md) · Roadmap: [docs/ROADMAP.md](docs/ROADMAP.md) ·
Decisions: [docs/DECISIONS.md](docs/DECISIONS.md) · Proof: [docs/proof/](docs/proof/)

## Status (M0 — Setup)

| Part | State | Where |
| --- | --- | --- |
| Receipt contract (`pay`, `receipt`) | **Built, tested, on testnet** | `contracts/receipt/` |
| Library foundations (model, transitions, key, store interface + memory store, stellar helpers) | **Built, tested** | `packages/payonce/` |
| Feasibility spikes (23 Dec: 5/5; 24 Dec: sqlite, ledger bounds) | **Done** | `docs/proof/` |
| State machine, `pay()` / `payBatch()` / `resume()` / `status()` | Not built (M1) | — |
| `node:sqlite` store, Stellar client | Not built (M1–M2) | — |
| CLI, fault proxy, chaos scenarios, ledger audit | Not built (M2–M3) | `chaos/` |
| Payout console, site (landing, docs, Lab, Explorer) | Not built (M4) | `apps/console/`, `apps/site/` |
| Mainnet proof run, npm publish, Vercel deploy | Not built (M5, needs approval) | — |

**What is live:** the receipt contract on Stellar testnet (contract ID and hashes in
`docs/proof/`). **What is sample:** the in-memory store (tests only). **What is not built:**
everything marked M1–M5 above.

Testnet only. No invented numbers: every figure in this repo comes from a file in
`docs/proof/`.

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

Requires Node 24, Rust with the `wasm32v1-none` target, and Stellar CLI ≥ 30.0.1.

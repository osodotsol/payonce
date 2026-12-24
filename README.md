# PayOnce

**Retry anything. Pay once.** A TypeScript library plus a small Soroban receipt contract
that makes every Stellar payment land exactly once through timeouts, crashes, restarts and
two servers retrying at the same time. Every payment gets an on-chain receipt.

Spec: [docs/PLAN.md](docs/PLAN.md) · Roadmap: [docs/ROADMAP.md](docs/ROADMAP.md) ·
Decisions: [docs/DECISIONS.md](docs/DECISIONS.md) · Proof: [docs/proof/](docs/proof/)

## Status (M2 — Live on testnet, in progress)

| Part | State | Where |
| --- | --- | --- |
| Receipt contract (`pay`, `receipt`) | **Live on testnet** | `contracts/receipt/`, [record](docs/proof/receipt-contract-token.md) |
| Library: `pay()`, `payBatch()`, `resume()`, `status()`, Stellar client | **Live on testnet** for single payments in classic and receipt mode and for a payment that fails; `payBatch()` and `resume()` tested offline only | `packages/payonce/`, [runs](docs/proof/README.md) |
| SQLite store, mainnet guard, spend cap | **Built**, tested offline only | `packages/payonce/` |
| Crash recovery, two-process race, expiry and fault-proxy scripts | **Written**, tested offline; not run on testnet yet | `scripts/live/`, `chaos/` |
| CLI: `init`, `deploy-receipt` | **Live on testnet** ([record](docs/proof/cli-deploy-receipt.md)) | `packages/payonce/src/cli/` |
| CLI: `status`, `resume` | **Built**, tested offline only | `packages/payonce/src/cli/` |
| CLI: `chaos`, `audit` | Not built (M3); they print so and exit 2 | — |
| In-memory store, fake ledger | **Sample**: for tests and local use, nothing durable | `packages/payonce/` |
| Chaos run, naive baseline, ledger audit | Not built (M3) | `chaos/` |
| Payout console, site (landing, docs, Lab, Explorer) | Not built (M4) | `apps/console/`, `apps/site/` |
| Mainnet proof run, npm publish, Vercel deploy | Not built (M5, needs approval) | — |

"Live on testnet" means a run on the real network is recorded in
[docs/proof/](docs/proof/README.md), which lists what each script proves.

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

## Command line

Not on npm yet. After `npm run build`, run it as `node packages/payonce/dist/cli.js`:

```text
payonce init                               check the RPC server, write payonce.config.json
payonce status <key>                       show one payment; needs no secret key
payonce resume                             finish every open payment
payonce deploy-receipt --network testnet   put the receipt contract on testnet
```

`resume` and `deploy-receipt` read the secret key from `PAYONCE_SECRET` only. It is never written.
Mainnet is refused.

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

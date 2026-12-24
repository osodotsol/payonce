# PayOnce

**Retry anything. Pay once.** A TypeScript library plus a small Soroban receipt contract
that makes every Stellar payment land exactly once through timeouts, crashes, restarts and
two servers retrying at the same time. Every payment gets an on-chain receipt.

Spec: [docs/PLAN.md](docs/PLAN.md) · Roadmap: [docs/ROADMAP.md](docs/ROADMAP.md) ·
Decisions: [docs/DECISIONS.md](docs/DECISIONS.md) · Proof: [evidence/](evidence/)

## Proof

<!-- stats:start -->
No testnet chaos run has been recorded yet.
<!-- stats:end -->

This block is filled by `npm run stats` from the latest chaos report, never typed. What each script
proves, with its results, is in [evidence/README.md](evidence/README.md); costs are in
[evidence/COSTS.md](evidence/COSTS.md).

## See it yourself

```powershell
npm install
npm run demo
```

No account or key needed. The demo makes its own testnet accounts, pays people through a network that
loses replies and from two servers at once, first with a deliberately naive sender (an example, not
any named project's code) and then with PayOnce, and counts on the public ledger how often each person
was paid. Add `-- --dry-run` to see it on a fake ledger without a network.

## Limits

- Classic mode is safe with one store: one machine, or several workers on one SQLite file. Servers with
  **separate stores** need receipt mode; in classic mode they can pay twice. The chaos run includes
  that case (S5c) and reports what happened.
- Everything here has run on testnet only.
- A duplicate that the receipt contract blocks still costs its sender a network fee.
- RPC servers remember transactions for about 7 days. An older unfinished payment ends in
  NEEDS_ATTENTION instead of being sent again.

## Status (M3 — Chaos and audit, in progress)

| Part | State | Where |
| --- | --- | --- |
| Receipt contract (`pay`, `receipt`) | **Live on testnet** | `contracts/receipt/`, [record](evidence/receipt-contract-token.md) |
| Library: `pay()`, `payBatch()`, `resume()`, `status()`, Stellar client | **Live on testnet** for single payments in classic and receipt mode, a payment that fails, batches through injected faults, and `resume()` after a real crash | `packages/payonce/`, [runs](evidence/README.md) |
| SQLite store | **Live on testnet**, through real process kills | `packages/payonce/` |
| Mainnet guard, spend cap | **Built**, tested offline only | `packages/payonce/` |
| Crash recovery, two-process race, expiry and fault-proxy scripts | **Live on testnet**, all PASS | `scripts/live/`, `chaos/` |
| Ledger audit | **Built**, tested on [recorded testnet operations](evidence/horizon-operations-m2b.json) | `chaos/audit/` |
| Chaos run, naive baseline, `npm run demo` | **Built**, dry runs on a fake ledger only; not run on testnet yet | `chaos/`, `scripts/` |
| CLI: `init`, `deploy-receipt` | **Live on testnet** ([record](evidence/cli-deploy-receipt.md)) | `packages/payonce/src/cli/` |
| CLI: `status`, `resume` | **Built**, tested offline only | `packages/payonce/src/cli/` |
| CLI: `chaos`, `audit` | **Built**, tested offline only | `packages/payonce/src/cli/` |
| In-memory store, fake ledger, `--dry-run` | **Sample**: for tests and local use, nothing durable, proves nothing about testnet | `packages/payonce/` |
| Payout console, site (landing, docs, Lab, Explorer) | Not built (M4) | `apps/console/`, `apps/site/` |
| Mainnet proof run, npm publish, Vercel deploy | Not built (M5, needs approval) | — |

"Live on testnet" means a run on the real network is recorded in
[evidence/](evidence/README.md), which lists what each script proves.

Testnet only. No invented numbers: every figure in this repo comes from a file in
`evidence/`.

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
payonce audit --manifest <file>            count on Horizon how often each payment landed
payonce chaos --quick                      the chaos run, on throwaway testnet accounts
```

`resume` and `deploy-receipt` read the secret key from `PAYONCE_SECRET` only. It is never written.
`chaos` uses it too if it is set, and otherwise asks Friendbot for a new account.
Mainnet is refused.

## Develop

```powershell
npm install
npm test              # vitest (packages/payonce)
npm run typecheck
npm run lint
npm run build
npm run test:contract # cargo test
npm run demo          # builds, then runs the demo on testnet
stellar contract build
```

`npm test` works from any shell; the vitest pool is set in `packages/payonce/vitest.config.ts`
(F-29 in the decisions log).

Requires Node 24, Rust with the `wasm32v1-none` target, and Stellar CLI ≥ 30.0.1.

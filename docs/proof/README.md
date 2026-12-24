# Proof index

Every script or command that produces evidence, what it proves, and where its result is. A script
without a result proves nothing yet.

## Live testnet scripts (`scripts/live/`)

Samuel runs these. Each writes `docs/proof/live/<name>-<timestamp>.json` with the checks, hashes,
ledgers and raw RPC replies, and ends with `PASS` or `FAIL`. Balances, sequence numbers and payment
counts come from Horizon, not from PayOnce's store.

| Script | What it proves | Result |
| --- | --- | --- |
| `smoke-classic.mjs` | A classic payment lands once; the same key again sends nothing | [PASS, 24 Dec](live/smoke-classic-2026-12-24T11-17-44-716Z.json) |
| `smoke-receipt.mjs` | A receipt-mode payment lands once; a second server and a direct repeat are refused | [PASS, 24 Dec](live/smoke-receipt-2026-12-24T11-25-09-126Z.json) |
| `smoke-failed.mjs` | A payment that fails on the ledger stops with a plain reason and is never rebuilt | [PASS, 24 Dec](live/smoke-failed-2026-12-24T11-25-30-736Z.json) |
| `crash-recovery.mjs` | A process killed at five points (F07, F08, F09), in both modes: a new process finishes the payment, and it is made once | Not run yet |
| `race-receipt.mjs` | Two processes with separate stores pay one key at once: both confirm, one transfer; the fee of the blocked duplicate | Not run yet |
| `expiry.mjs` | A transaction that never reached the network is proven dead before it is replaced (F06), in both modes | Not run yet |
| `proxy-faults.mjs` | Ten payments through lost replies, 503s and false `TRY_AGAIN_LATER` replies, each made once (F01, F02) | Not run yet |

`expiry` and `proxy-faults` also write the fault proxy's log, one JSON line per call, next to the
report, one file per mode. The same seven scripts are tested offline on a fake ledger (`test/live-scripts.test.ts`,
`test/chaos-scripts.test.ts`). That proves their logic and says nothing about testnet.

## Spikes, contracts and costs

| File | What it shows | Made by |
| --- | --- | --- |
| [spike-2026-12-23.md](spike-2026-12-23.md) | Feasibility, 5/5 on testnet: safe resend, expiry, one of two racing transactions pays | `spike.mjs` |
| [spike-sqlite.md](spike-sqlite.md) | Four processes race one key in SQLite; one wins | `bench/spike-sqlite.mjs` |
| [spike-ledgerbounds.md](spike-ledgerbounds.md), [raw output](spike-ledgerbounds-output.txt) | An expired classic transaction is refused with `txTooLate` | `bench/spike-ledgerbounds.mjs` |
| [testnet-costs.md](testnet-costs.md) | Cost of a deploy and of one receipt `pay` (M0 contract) | Stellar CLI, `--cost` |
| [receipt-contract-token.md](receipt-contract-token.md) | The current receipt contract: ID, hashes, upload and deploy cost | Stellar CLI, `--cost` |
| [cli-deploy-receipt.md](cli-deploy-receipt.md) | `payonce deploy-receipt` works on testnet and is safe to repeat | the PayOnce CLI |
| [horizon-operations.json](horizon-operations.json) | How Horizon lists the three M2a payments; used to test the payment counter | read from Horizon |

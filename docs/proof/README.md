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
| `crash-recovery.mjs` | A process killed at five points (F07, F08, F09), in both modes: a new process finishes the payment, and it is made once | [PASS, 24 Dec](live/crash-recovery-2026-12-24T12-45-03-530Z.json): 32 of 32 checks. 10 of 10 kills, 10 of 10 payments made exactly once |
| `race-receipt.mjs` | Two processes with separate stores pay one key at once: both confirm, one transfer; the fee of the blocked duplicate | [PASS, 24 Dec](live/race-receipt-2026-12-24T12-44-17-807Z.json): 8 of 8 checks. The blocked duplicate failed with `invokeHostFunctionTrapped` and cost 9296 stroops, tx `d1db070e34a9e1e8134eaa67d74fd64d3b69bbe2fe84495fd77003aa6791787d` |
| `expiry.mjs` | A transaction that never reached the network is proven dead before it is replaced (F06), in both modes | [PASS, 24 Dec](live/expiry-2026-12-24T12-42-24-339Z.json): 12 of 12 checks. An expired Soroban transaction is refused with `txTooLate`, like a classic one |
| `proxy-faults.mjs` | Ten payments through lost replies, 503s and false `TRY_AGAIN_LATER` replies, each made once (F01, F02) | [PASS, 24 Dec](live/proxy-faults-2026-12-24T12-56-12-060Z.json): 16 of 16 checks. 8 + 26 replies lost, 10 + 10 calls answered 503, 7 + 10 send replies falsified (classic + receipt); 10 of 10 payments made exactly once |

`expiry` and `proxy-faults` also write the fault proxy's log, one JSON line per call, next to the
report, one file per mode. The same seven scripts are tested offline on a fake ledger (`test/live-scripts.test.ts`,
`test/chaos-scripts.test.ts`). That proves their logic and says nothing about testnet.

## Chaos runs (`docs/proof/reports/`)

| Script | What it proves | Result |
| --- | --- | --- |
| `scripts/live/chaos.mjs` | Under the same seeded faults, how often a deliberately naive sender and PayOnce pay each person, counted from Horizon | Not run on testnet yet |

Each run writes a report (`.md`), its data (`.json`) and a manifest. Anyone can count again:
`node packages/payonce/dist/cli.js audit --manifest docs/proof/reports/<run>.manifest.json`. It exits 1
when the naive sender paid somebody twice, as it should: the manifest covers all three senders.
`npm run demo` writes the same files to `demo-reports/`, which is not committed.

## Spikes, contracts and costs

| File | What it shows | Made by |
| --- | --- | --- |
| [spike-2026-12-23.md](spike-2026-12-23.md) | Feasibility, 5/5 on testnet: safe resend, expiry, one of two racing transactions pays | `spike.mjs` |
| [spike-sqlite.md](spike-sqlite.md) | Four processes race one key in SQLite; one wins | `bench/spike-sqlite.mjs` |
| [spike-ledgerbounds.md](spike-ledgerbounds.md), [raw output](spike-ledgerbounds-output.txt) | An expired classic transaction is refused with `txTooLate` | `bench/spike-ledgerbounds.mjs` |
| [testnet-costs.md](testnet-costs.md) | Cost of a deploy and of one receipt `pay` (M0 contract) | Stellar CLI, `--cost` |
| [receipt-contract-token.md](receipt-contract-token.md) | The current receipt contract: ID, hashes, upload and deploy cost | Stellar CLI, `--cost` |
| [cli-deploy-receipt.md](cli-deploy-receipt.md) | `payonce deploy-receipt` works on testnet and is safe to repeat | the PayOnce CLI |
| [horizon-operations-m2b.json](horizon-operations-m2b.json) | Every operation of the four M2b runs as Horizon lists them; used to test the ledger audit | read from Horizon |
| [horizon-operations.json](horizon-operations.json) | How Horizon lists the three M2a payments; used to test the payment counter | read from Horizon |

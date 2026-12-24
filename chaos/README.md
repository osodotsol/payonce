# chaos/

Tools that break things on purpose, and the audit that counts what happened. None of this is part of the
library; the `payonce chaos` and `payonce audit` commands carry a copy.

| File | What it does |
| --- | --- |
| `proxy/proxy.mjs` | Fault-injecting JSON-RPC proxy: `startProxy({ upstream, seed, rules, log })` gives `{ url, stats, setRules, stop }` |
| `points.mjs` | Named points inside a payment, seen through wrappers around the store and the client |
| `crash-worker.mjs` | One server as a process of its own; it can kill itself, without cleanup, at a named point |
| `run-worker.mjs` | Starts a crash worker and reads back what it did |
| `audit/audit.mjs` | The ledger audit: reads a manifest and Horizon, nothing else, and counts payments |
| `naive/naive-sender.mjs` | The baseline: a **deliberately naive example, not any named project's code** |
| `scenarios/scenarios.mjs` | What each scenario of the chaos run does |
| `run.mjs` | The chaos run: accounts, proxies, worker processes, kills, audit |
| `batch-worker.mjs` | One sending server of the chaos run, as a process of its own |
| `report.mjs` | The verdict, the report and the headline, computed from the run's data |
| `accounts.mjs`, `secrets.mjs` | Throwaway accounts; the check that nothing printed or written holds a key |
| `dry-run.mjs` | A fake ledger on this machine, for `--dry-run` |
| `launch.mjs`, `cli.mjs` | What the scripts and the `payonce` command use |

The live scripts that use them are in `scripts/live/`.

## Proxy rules

Set per JSON-RPC method, or under `"*"` for every method without its own entry (an own entry replaces
`"*"`, it does not add to it). Which calls are hit depends only on the seed, the method and how many
calls that method has had.

| Rule | Effect |
| --- | --- |
| `dropRequest: 0-100` | Percent never forwarded; the client gets no answer and times out |
| `dropReply: 0-100` | Percent forwarded, with the reply thrown away; the client times out |
| `http5xx: 0-100` | Percent answered 503 and never forwarded |
| `delayMs: 500` or `[0, 4500]` | Every call waits first: a fixed time, or one drawn per call. It is forwarded even if the client has given up |
| `rewriteSendStatus: { PENDING: "TRY_AGAIN_LATER" }` | `sendTransaction` only: the transaction is forwarded, but its reply is falsified. A list of statuses means one of them |
| `rewritePercent: 0-100` | How many of the matching replies are falsified; 100 if left out |

## The chaos run

`scripts/live/chaos.mjs` runs the scenarios (`--help` lists them). In each, the naive sender and
PayOnce pay the same recipients under the same faults: PayOnce in both modes in S1 to S4, in the mode the
scenario is about in S5a to S5c. Every sender has payers of its own, and
a proxy per payer and worker, seeded alike, so payer 3's fifth `sendTransaction` meets the same fault
whoever sends it.

In S4 the parent kills the worker process right after the network got a transaction and before the
worker hears back, the worst moment. (If a mark is passed while the worker is being restarted, the new
worker is killed at its first call.) Two workers (S5) start their lists at the same time.

A run PASSes only if the ledger shows every PayOnce payment exactly once, wherever PayOnce promises that,
PayOnce says so too, and the faults and kills really happened. The naive sender and S5c are reported, not judged.

## The ledger audit

`payonce audit --manifest <file>` needs a manifest: the payers, the receipt contract and the payments that should have
happened.
The chaos run writes one next to its report. Receipt-mode payments are found by the contract called and
the payment key, both on the ledger. **Classic payments carry no key on the ledger**, so they are matched by payer, recipient,
amount and asset, and a manifest in which two keys share all four is refused.

# Claims, records and limits

The full version of the short tables in the [README](../README.md#what-is-real-and-what-we-do-not-claim).

## Receipts

Every row is read from the file it links to by `npm run stats`. The naive sender is
[our own example](../chaos/naive/naive-sender.mjs), not a measurement of any real project. Its counts change from run to run, because they depend on timing.

<!-- receipts:start -->
| What we did | What the ledger shows | Where | Proof |
| --- | --- | --- | --- |
| **PayOnce, full chaos run:** lost replies, false replies, slow servers, 6 process kills, two workers | **0 of 1,000 paid more than once, 0 missing** | testnet, recorded 24 Dec | [report](../evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| Naive sender, same run and faults | 234 of 700 paid more than once, 1 missing | testnet, recorded 24 Dec | [report](../evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| Two servers with separate stores (S5b): PayOnce in receipt mode, then naive | 0 of 100 paid more than once, 0 missing; naive: 68 of 100 paid more than once, 0 missing | testnet, recorded 24 Dec | [report](../evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| **Known limit (S5c):** the same in classic mode, which does not protect this | 5 of 100 paid more than once, 0 missing | testnet, recorded 24 Dec | [report](../evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| Quick run: PayOnce, then naive | 0 of 60 paid more than once, 0 missing; naive: 9 of 40 paid more than once, 0 missing | testnet, recorded 24 Dec | [report](../evidence/reports/chaos-2026-12-24T15-40-50-044Z.md) |
| Demo run: PayOnce, then naive | 0 of 60 paid more than once, 0 missing; naive: 4 of 40 paid more than once, 0 missing | testnet, recorded 24 Dec | [report](../evidence/demo/chaos-2026-12-24T18-25-08-448Z.md) |
| Demo run on the final code: PayOnce, then naive | 0 of 60 paid more than once, 0 missing; naive: 20 of 40 paid more than once, 0 missing | testnet, recorded 29 Dec | [report](../evidence/demo/chaos-2026-12-29T07-51-59-950Z.md) |
| One signed payment sent 6 times | Paid once, although 2 of 6 replies were `TRY_AGAIN_LATER` | testnet, recorded 23 Dec | [spike](../evidence/spike-2026-12-23.md) |
| Process killed at a named point inside a payment, 10 times | 10 of 10 paid once | testnet, recorded 24 Dec | [record](../evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json) |
| Payout app killed between two payments and started again, then the same list paid again | 20 of 20 paid once | testnet, recorded 25 Dec | [record](../evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| Lost replies, 503 errors and false replies | 10 of 10 paid once | testnet, recorded 24 Dec | [record](../evidence/live/proxy-faults-2026-12-24T12-56-12-060Z.json) |
| First transaction expired, a new one was built | 2 of 2 paid once | testnet, recorded 24 Dec | [record](../evidence/live/expiry-2026-12-24T12-42-24-339Z.json) |
| Two servers race; the contract blocks the duplicate | 2 of 2 paid once. The blocked one moved no money and cost 9,296 stroops | testnet, recorded 24 Dec | [record](../evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json) |
| An agent's tool call sent 3 times through an MCP client, once after a restart | 1 payment | testnet, recorded 26 Dec | [record](../evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json) |
| One run of the hosted Lab, 50% of send replies lost | PayOnce 5 of 5 paid once; naive: 1 of 5 paid more than once | testnet, recorded 26 Dec | [record](../evidence/live/lab-hosted-2026-12-26T14-49-46-575Z.json) |
| Account check, from public history alone | Found 234 of the 234 repeats in the full run | testnet, recorded 26 Dec | [record](../evidence/live/check-account-2026-12-26T14-48-08-886Z.json) |
| Network fee of one payment | 45,269 stroops in receipt mode, 100 in classic mode | testnet, recorded 24 Dec | [report](../evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
<!-- receipts:end -->

The pass rules were [written before the runs](../evidence/PROTOCOL-chaos.txt). The full run used one seed.

## What is real and what is not

| Part | Status | Detail |
| --- | --- | --- |
| Library, stores, contract, account check, MCP server | **Real** | Working code, tested offline and on testnet |
| Every result under [Receipts](#receipts) | **Testnet** | Real transactions on a public ledger, with test money. Recorded, and open to a new check |
| Live run in the hosted Lab | **Testnet** | New transactions each time. Limited per visitor and per day, then a recorded run is shown |
| Replay a crash | **Recorded** | A testnet run of 25 Dec. The hosted Lab cannot kill its own server |
| Faults: lost replies, false replies, slow servers | **Simulated** | Our [fault proxy](../chaos/proxy/proxy.mjs) causes them on purpose, in front of the real testnet |
| Process kills | **Real** | The operating system ends a real process |
| `npm test`, `npm run test:attack`, every `--dry-run` | **Simulated** | A fake ledger on your machine. It tests the logic and proves nothing about testnet |
| Naive sender | **Simplified** | Our own example, with one deliberate mistake |
| Payout console | **Simplified** | An example app: one user, no login |

## Claims ledger

| Claim | Status | Proof |
| --- | --- | --- |
| One key lands at most once through lost replies, false replies and crashes | SUPPORTED | [Full run](../evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), [crash recovery](../evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json) |
| Two servers with separate stores pay once in receipt mode | SUPPORTED | [Full run, S5b](../evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), [race](../evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json) |
| A second server never pays twice, in every setup | PARTIAL | Yes with receipt mode or one shared store. Classic mode with separate stores can pay twice: [S5c](../evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| Every payment also arrives | PARTIAL | None was missing in our runs. If PayOnce cannot be sure, it stops with `NEEDS_ATTENTION` and does not guess: [engine tests](../packages/payonce/test/engine.test.ts) |
| An agent's repeated tool call pays once | SUPPORTED | Tested with an MCP client, one run: [record](../evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json) |
| Works with Claude Desktop | UNMEASURED | Not tried there. Tested with an MCP client: [record](../evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json) |
| The account check finds repeats | SUPPORTED | On our naive sender's accounts: [record](../evidence/live/check-account-2026-12-26T14-48-08-886Z.json). It cannot tell what was intended |
| A receipt stops a retry after its storage time of about 31 days | UNMEASURED | The time is set in the [contract](../contracts/receipt/src/lib.rs). We have not tested what happens later |
| USDC and other issued assets work on a real network | UNMEASURED | Every recorded payment was in XLM. Issued assets are tested offline: [tx tests](../packages/payonce/test/tx.test.ts) |
| How often this happens to real projects | UNMEASURED | [Market evidence](market-evidence.md) lists reports, not a rate |
| Live crash in the hosted Lab | NOT_CLAIMED | A [recorded replay](https://payonce-lemon.vercel.app/app/replay/) instead: [record](../evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| Runs on mainnet | NOT_CLAIMED | Nothing here has paid on mainnet. The library refuses it unless you allow it and set a cap, tested offline only |
| Independent security audit, npm package | NOT_CLAIMED | Neither exists yet |

## Where it fits

These tools solve related problems, and each may suit you better. Checked on 28 Dec 2026.

| Tool | Choose it when | Choose PayOnce when |
| --- | --- | --- |
| [Stellar Disbursement Platform](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform) | You want a full platform for bulk payments that you deploy and operate | You send money from your own code and want a library |
| [OpenZeppelin Relayer and Channels](https://docs.openzeppelin.com/relayer/stellar) | You want a service that submits transactions in parallel and handles fees | You want to follow one payment across every transaction built for it |
| [Portal idempotency keys](https://docs.portalhq.io/resources/idempotency-keys) | You already use Portal's wallet API | You sign with your own key |
| [RetryProof](https://github.com/RafalW3bCraft/RetryProof) | You want to resume a bounty batch with on-chain receipts. A project of this same hackathon, with a similar receipt idea | You want a library for any payment in your app, also without a contract |

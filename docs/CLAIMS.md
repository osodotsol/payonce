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
| Demo run: PayOnce, then naive | 0 of 60 paid more than once, 0 missing; naive: 20 of 40 paid more than once, 0 missing | testnet, recorded 29 Dec | [report](../evidence/demo/chaos-2026-12-29T07-51-59-950Z.md) |
| Demo run on the final code: PayOnce, then naive | 0 of 60 paid more than once, 0 missing; naive: 10 of 40 paid more than once, 0 missing | testnet, recorded 30 Dec | [report](../evidence/demo/chaos-2026-12-30T06-22-09-815Z.md) |
| One signed payment sent 6 times | Paid once, although 2 of 6 replies were `TRY_AGAIN_LATER` | testnet, recorded 23 Dec | [spike](../evidence/spike-2026-12-23.md) |
| Process killed at a named point inside a payment, 10 times | 10 of 10 paid once | testnet, recorded 24 Dec | [record](../evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json) |
| Payout app killed between two payments and started again, then the same list paid again | 20 of 20 paid once | testnet, recorded 25 Dec | [record](../evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| The same kill, paid in TUSD, a USDC-style test token we issued | 20 of 20 paid once, 20 receipts | testnet, recorded 31 Dec | [record](../evidence/live/token-kill-2026-12-31T15-26-21-246Z.json) |
| Our own run of `npm run console:testnet`: the console killed in the middle of the list, then the same list paid again | 10 of 10 paid once | testnet, recorded 31 Dec | [record](../evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json) |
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
| `CONFIRMED` means that this very payment was made | SUPPORTED | Every transaction carries the key of its payment: as an argument in receipt mode, as a memo in classic mode since 30 Dec ([F-66](DECISIONS.md#security-review-29-dec)). Tests: [tx](../packages/payonce/test/tx.test.ts), [engine](../packages/payonce/test/engine.test.ts). On testnet with the memo: the [demo of 30 Dec](../evidence/demo/chaos-2026-12-30T06-22-09-815Z.md) |
| A receipt stops a retry after its storage time | UNMEASURED | The storage time on testnet is [about 7 days](../evidence/receipt-lifetime.md). We have not tested what happens later |
| The deployed contract can be built again from this source | SUPPORTED | Same hash with the pinned compiler: [record](../evidence/reproducible-build.md). CI compares it on every push |
| A payout in an issued asset lands once on testnet, through a kill | SUPPORTED | One run, 20 payments in receipt mode in TUSD, a USDC-style test token we issued ([contract](https://stellar.expert/explorer/testnet/contract/CBKMFELTPFW3DBSQJNTP7FBNDVT54SJOPROZ5ZJNSR7QVVEC5W6KFWQ3)): [record](../evidence/live/token-kill-2026-12-31T15-26-21-246Z.json). An [earlier attempt](../evidence/live/token-kill-2026-12-30T06-31-26-875Z.json) stopped at its first network call and sent nothing |
| Issued assets in classic mode, on a real network | UNMEASURED | Tested offline: [tx tests](../packages/payonce/test/tx.test.ts) |
| Real USDC works | UNMEASURED | It has not been paid. The code path is the same as for any issued asset |
| How often this happens to real projects | UNMEASURED | [Market evidence](market-evidence.md) lists reports, and counts repeated payments of a fixed sample of busy mainnet accounts. Repeats can be legitimate, so neither is a rate |
| Live crash in the hosted Lab | NOT_CLAIMED | A [recorded replay](https://payonce-lemon.vercel.app/app/replay/) instead: [record](../evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| Runs on mainnet | NOT_CLAIMED | Nothing here has paid on mainnet. The library refuses it unless you allow it and set a cap, tested offline only |
| Independent security audit, npm package | NOT_CLAIMED | Neither exists yet |

## Findings of our security review

A fresh review of the contract and the payment code by an AI agent on 29 Dec, not an independent audit. The two serious findings were fixed on 30 Dec, each with
a test that fails without the fix. The low ones are documented here. Details, and the findings of level "info": [DECISIONS](DECISIONS.md#security-review-29-dec).

| Finding | Severity | Status |
| --- | --- | --- |
| F-66: in classic mode, two equal payments could become one transaction, and both ended as `CONFIRMED` | Critical | **Fixed** 30 Dec: the memo is the payment's key. [Tests](../packages/payonce/test/engine.test.ts) |
| F-67: `payBatch` with a wrong `concurrency` threw after it had saved the payments, so a later `resume()` paid them | Medium | **Fixed** 30 Dec: checked before anything is saved. [Test](../packages/payonce/test/engine.test.ts) |
| F-68: names that are not well-formed Unicode can share one key | Low | Open, [reproduced](../packages/payonce/test/known-limits.test.ts) |
| F-69: receipts live about 7 days on testnet, not about 31 | Low | Documents corrected. The contract itself is unchanged |
| F-70: one failed simulation ends a payment as `NEEDS_ATTENTION` | Low | Open |
| F-71: the receipt contract is configured in two places that are not compared | Low | Open. Give both the same value, as our apps do |
| F-72: the app cannot set a memo, so an exchange address that needs one cannot be credited | Low | Open. Do not pay such addresses. In classic mode the memo is taken by F-66 |
| F-73: money sent to the receipt contract or to a token's own contract is lost | Low | Fixed in the payout console, open in the library |
| F-75: the deployed contract has a lifetime on the ledger too, and nothing extends it by itself | Medium | **Fixed** 30 Dec for the deployed contract: extended until ledger 7053248 ([instance](https://stellar.expert/explorer/testnet/tx/0bccf8913e691df9f1586d366caf04cede6c5858204b62e16564cf05c985f877)) and 7053250 ([code](https://stellar.expert/explorer/testnet/tx/f44d903291bbf8ec9f4ef8518f1fec711581730b6b65b87a3330e6acef1193d9)), about 30 Jan 2027. It has to be [extended again](../evidence/receipt-lifetime.md) before then |
| F-74: a lock taken with a wrong clock can hold up later payments | Low | Open. It delays and never pays twice |

## Where it fits

These tools solve related problems, and each may suit you better. Checked on 28 Dec 2026.

| Tool | Choose it when | Choose PayOnce when |
| --- | --- | --- |
| [Stellar Disbursement Platform](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform) | You want a full platform for bulk payments that you deploy and operate | You send money from your own code and want a library |
| [OpenZeppelin Relayer and Channels](https://docs.openzeppelin.com/relayer/stellar) | You want a service that submits transactions in parallel and handles fees | You want to follow one payment across every transaction built for it |
| [Portal idempotency keys](https://docs.portalhq.io/resources/idempotency-keys) | You already use Portal's wallet API | You sign with your own key |
| [RetryProof](https://github.com/RafalW3bCraft/RetryProof) | You want to resume a bounty batch with on-chain receipts. A project of this same hackathon, with a similar receipt idea | You want a library for any payment in your app, also without a contract |

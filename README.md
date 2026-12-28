# PayOnce

**Retry anything. Pay once.** A TypeScript library and a small Soroban contract that stop a Stellar app from paying the same person twice.

[![CI](https://github.com/osodotsol/payonce/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/osodotsol/payonce/actions/workflows/ci.yml)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

[Live demo](https://payonce-lemon.vercel.app) · [Judges guide](JUDGES.md) · [Verify](https://payonce-lemon.vercel.app/app/verify/) · [Contract on stellar.expert](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU) · Video: optional, not included

> **One payment key lands at most once on the ledger. A retry, crash or second server never pays twice, and the ledger decides, not the reply.**

- **You name each payment,** such as `payroll-2026-12:emp-23`. Asking for that name again gives you the first result.
- **After a timeout or crash, call `resume()`.** PayOnce looks the transaction up on the ledger before it does anything else.
- **Two servers need one shared store, or receipt mode.** Classic mode with two separate stores is not covered. We tested that limit and show it [below](#receipts).

## Judges: start here (3 minutes)

No wallet, no keys, nothing to install.

1. **[Watch it live](https://payonce-lemon.vercel.app/app/live/).** Press **Start a live run**. A naive sender and PayOnce pay the same five testnet
   accounts while replies are thrown away. PayOnce must show 0 paid twice. If a limit is reached you see a recorded run, and the page says so.
2. **[Replay a crash](https://payonce-lemon.vercel.app/app/replay/).** A payout app was killed in the middle of a list and started again. This is a recording.
3. **[Re-check our numbers](https://payonce-lemon.vercel.app/app/verify/).** Press **Re-check the full run now**. Your own browser compares every
   transaction of our largest run with Stellar's public server and ends in `VERIFY OK`.

With a terminal: [How to run](#how-to-run). Step by step, with what you should see: [JUDGES.md](JUDGES.md). Rules and criteria, mapped to files: [hackathon.md](hackathon.md).

## The problem

*An illustration, not a real case.* A company pays 40 people. After payment 23 the app hears nothing back, and it stops. Did number 23 get the money?
The operator starts the list again. If the first transaction did land, that person is now paid twice, and Stellar payments cannot be called back.

The trap behind it is real:

- **We recorded it on 23 Dec 2026, on testnet.** A payment had landed, and sending it again was answered with `TRY_AGAIN_LATER`, which reads like
  "not sent yet" ([record](evidence/spike-2026-12-23.md),
  [transaction](https://stellar.expert/explorer/testnet/tx/87869726bffa90553620814977e5701f36035bfdcf22c046df039ec3f38f6ae8)).
- **Stellar's own payment example had the gap.** It said that `DUPLICATE` and `TRY_AGAIN_LATER` need handling, and then threw an error on both
  ([issue #2963](https://github.com/stellar/stellar-docs/issues/2963), since fixed).
- **Other Stellar projects met it too.** The list, with links and what it does not show: [docs/market-evidence.md](docs/market-evidence.md).

## Who it's for

| You are | You use | You get |
| --- | --- | --- |
| Building a payout app: payroll, rewards, refunds | The [library](#how-it-works), as in the [payout console](apps/console/README.md) | A list you can stop and start again |
| Building an AI agent that pays | The [MCP server](packages/payonce-mcp/README.md) or [`payonce/agent`](packages/payonce/src/agent.ts) | One payment for each tool call, a spending cap and an approval |
| The owner of any Stellar account | [Check an account](https://payonce-lemon.vercel.app/app/check/) | A list of past payments that look like duplicates. No key needed |

## What it looks like

Taken on 28 Dec 2026 from a local build of the site. All data is from testnet.

| | |
| --- | --- |
| ![Landing page of PayOnce](docs/images/landing.webp) **Landing page** | ![A recorded run: the naive sender paid 3 of 20 people more than once, PayOnce none](docs/images/lab-recorded.webp) **Watch it live,** here with a *recorded* run, because the local build has no keys |
| ![Replay of a killed payout app that finished its list](docs/images/replay-crash.webp) **Replay a crash** (recorded) | ![Possible duplicates found on an account of the naive sender](docs/images/check-account.webp) **Check an account** (read live from Horizon) |
| ![The browser check ends in VERIFY OK](docs/images/verify-ok.webp) **Verify** (read live from Horizon) | |

## Receipts

<!-- stats:start -->
**PayOnce: 1000 payments, 0 double payments, 0 missing**, through 6 process kills (scenarios S1, S2, S3, S4, S5a, S5b).

Over the whole run, a deliberately naive example (not any named project's code) made 700 payments and paid 234 of them more than once (244 extra payments; 1 missing).

Documented limit, S5c: two workers with separate stores in classic mode are not protected; 5 of 100 payments landed more than once. Use receipt mode or a shared store there.

Counted from Horizon alone, seed 20261225, 2026-12-24, testnet.



Result: PASS. Report: [chaos-2026-12-24T15-57-28-877Z.md](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md).
<!-- stats:end -->

Every row below is read from the file it links to by `npm run stats`. The naive sender is
[our own example](chaos/naive/naive-sender.mjs), not a measurement of any real project. Its counts change from run to run, because they depend on timing.

<!-- receipts:start -->
| What we did | What the ledger shows | Where | Proof |
| --- | --- | --- | --- |
| **PayOnce, full chaos run:** lost replies, false replies, slow servers, 6 process kills, two workers | **0 of 1,000 paid more than once, 0 missing** | testnet, recorded 24 Dec | [report](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| Naive sender, same run and faults | 234 of 700 paid more than once, 1 missing | testnet, recorded 24 Dec | [report](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| Two servers with separate stores (S5b): PayOnce in receipt mode, then naive | 0 of 100 paid more than once, 0 missing; naive: 68 of 100 paid more than once, 0 missing | testnet, recorded 24 Dec | [report](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| **Known limit (S5c):** the same in classic mode, which does not protect this | 5 of 100 paid more than once, 0 missing | testnet, recorded 24 Dec | [report](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| Quick run: PayOnce, then naive | 0 of 60 paid more than once, 0 missing; naive: 9 of 40 paid more than once, 0 missing | testnet, recorded 24 Dec | [report](evidence/reports/chaos-2026-12-24T15-40-50-044Z.md) |
| Demo run: PayOnce, then naive | 0 of 60 paid more than once, 0 missing; naive: 4 of 40 paid more than once, 0 missing | testnet, recorded 24 Dec | [report](evidence/demo/chaos-2026-12-24T18-25-08-448Z.md) |
| One signed payment sent 6 times | Paid once, although 2 of 6 replies were `TRY_AGAIN_LATER` | testnet, recorded 23 Dec | [spike](evidence/spike-2026-12-23.md) |
| Process killed at a named point inside a payment, 10 times | 10 of 10 paid once | testnet, recorded 24 Dec | [record](evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json) |
| Payout app killed between two payments and started again, then the same list paid again | 20 of 20 paid once | testnet, recorded 25 Dec | [record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| Lost replies, 503 errors and false replies | 10 of 10 paid once | testnet, recorded 24 Dec | [record](evidence/live/proxy-faults-2026-12-24T12-56-12-060Z.json) |
| First transaction expired, a new one was built | 2 of 2 paid once | testnet, recorded 24 Dec | [record](evidence/live/expiry-2026-12-24T12-42-24-339Z.json) |
| Two servers race; the contract blocks the duplicate | 2 of 2 paid once. The blocked one moved no money and cost 9,296 stroops | testnet, recorded 24 Dec | [record](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json) |
| An agent's tool call sent 3 times through an MCP client, once after a restart | 1 payment | testnet, recorded 26 Dec | [record](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json) |
| One run of the hosted Lab, 50% of send replies lost | PayOnce 5 of 5 paid once; naive: 1 of 5 paid more than once | testnet, recorded 26 Dec | [record](evidence/live/lab-hosted-2026-12-26T14-49-46-575Z.json) |
| Account check, from public history alone | Found 234 of the 234 repeats in the full run | testnet, recorded 26 Dec | [record](evidence/live/check-account-2026-12-26T14-48-08-886Z.json) |
| Network fee of one payment | 45,269 stroops in receipt mode, 100 in classic mode | testnet, recorded 24 Dec | [report](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
<!-- receipts:end -->

The pass rules were [written before the runs](evidence/PROTOCOL-chaos.txt). The full run used one seed. All files: [evidence/README.md](evidence/README.md). All fees: [evidence/COSTS.md](evidence/COSTS.md).

## Verify it yourself

Needs Node 24 and git. No `npm install`, no key, no account.

```powershell
npm run verify                # checksums, counts, and every transaction compared with Horizon
npm run verify -- --offline   # checksums and counts only
```

The last line should be `VERIFY OK`. To see it fail, change one character in a file in `evidence/` and run the second command. Testnet is reset from
time to time; after a reset the first command fails, because the old transactions are gone.

## How it works

```mermaid
flowchart LR
  App["Your app<br/>(keeps the key, signs)"] -->|"pay(key, to, amount)"| P[PayOnce]
  P -->|"save first"| S[("Store<br/>SQLite")]
  P -->|"then send, and look up by hash"| R["Stellar RPC"]
  R -->|"receipt mode"| C["Receipt contract<br/>one payment per key"]
  C --> L[("Stellar ledger")]
  R -->|"classic mode"| L
  L --> H[Horizon]
  H -->|"counted independently"| V["audit and verify"]
```

1. **Save, then send.** The payment, the signed transaction and its last valid ledger are stored before anything leaves the machine.
2. **Replies never decide.** Whatever the network answers, PayOnce looks the transaction up by its hash.
3. **Not there yet?** While it can still land, PayOnce sends the *same signed bytes* again. The network takes them at most once.
4. **Proven dead?** A new transaction is built only when the last valid ledger has passed and the old one is still missing a ledger later.
5. **Two servers?** In receipt mode the contract accepts one payment per key. Both servers then read the receipt and agree.

```mermaid
stateDiagram-v2
  [*] --> INTENT_SAVED: pay()
  INTENT_SAVED --> SIGNED: built, signed, saved
  SIGNED --> SENT: submitted, any reply
  SENT --> SENT: resend
  SENT --> CONFIRMED: on the ledger
  SENT --> PROVEN_DEAD: expired or failed
  PROVEN_DEAD --> SIGNED: new transaction
  PROVEN_DEAD --> CONFIRMED: receipt found
  INTENT_SAVED --> CONFIRMED: receipt found
  SENT --> NEEDS_ATTENTION: permanent error
  CONFIRMED --> [*]
  NEEDS_ATTENTION --> [*]
```

Simplified. "Resend" is always the same signed bytes, while they can still land. "Expired" means missing twice, a ledger apart, after the last valid ledger. Any open state ends in `NEEDS_ATTENTION` if the payment cannot be made, or if the server's history is too short to tell. The full table is in
[transitions.ts](packages/payonce/src/transitions.ts), the rules in [docs/PLAN.md](docs/PLAN.md).

```ts
import { RpcClient, SqliteStore, createPayOnce } from "payonce";

const payonce = createPayOnce({
  rpc: new RpcClient({ rpcUrl, networkPassphrase, receiptContract }),
  networkPassphrase,
  store: new SqliteStore("payments.sqlite"),
  signer: { publicKey: keypair.publicKey(), sign: (tx) => (tx.sign(keypair), tx) }, // the key stays in your app
  mode: "receipt", // or "classic"
  receiptContract,
});

await payonce.resume(); // at startup: finish whatever a crash left open
const result = await payonce.pay({ key: "payroll-2026-12:emp-23", to, asset: "native", amount: "25.00" });
// result.state is "CONFIRMED" or "NEEDS_ATTENTION"
```

**Stellar features used:** a [Soroban contract](contracts/receipt/src/lib.rs) that refuses a second payment, the Stellar Asset Contract for the transfer in the same call,
ledger bounds to prove that a transaction can no longer land, RPC simulation and `getTransaction`, and Horizon for the independent count.

## Security Lab

Each attack is a test with a name. One command runs exactly these, on a fake ledger, without a network or a key:

```powershell
npm install
npm run test:attack
```

It ends with one line for each attack and `SECURITY LAB OK`.

<!-- attacks:start -->
| Attack | Expected result | Test |
| --- | --- | --- |
| Same key twice | The stored result comes back. Nothing is sent | [engine.test.ts](packages/payonce/test/engine.test.ts): `R1: one intent per key: paying again returns the stored result and never sends` |
| Same key, different amount, recipient or asset | `KeyConflict`. Nothing is sent | [engine.test.ts](packages/payonce/test/engine.test.ts): `F14: same key, different recipient, amount or asset: KeyConflict, nothing sent` |
| Crash between sign and send | `resume()` sends the saved bytes. Paid once | [engine.test.ts](packages/payonce/test/engine.test.ts): `F08: a crash after saving, before sending, resumes and pays once` |
| Crash after send, before the result is saved | `resume()` finds the payment. Sent once, paid once | [engine.test.ts](packages/payonce/test/engine.test.ts): `F09: a crash after sending, before the result is saved, does not pay again` |
| Two workers retry at once, one store | One pays, the other waits. Same result | [engine.test.ts](packages/payonce/test/engine.test.ts): `F10: two workers on one store: one pays, the other waits and gets the same result` |
| Four processes race for one lock | Exactly one gets it | [store.test.ts](packages/payonce/test/store.test.ts): `four processes racing for one lock: one gets it (F10)` |
| Two servers retry at once, separate stores, receipt mode | One transaction pays. Both end `CONFIRMED` | [engine.test.ts](packages/payonce/test/engine.test.ts): `F11: two servers with separate stores: one transaction pays, both end CONFIRMED` |
| The transaction expired and never landed | A new one is built only after the first is proven dead. Paid once | [engine.test.ts](packages/payonce/test/engine.test.ts): `F06: expired and never landed builds a new attempt that pays once` |
| Not found, but not proven dead yet | No second transaction until it is missing twice, a ledger apart, after expiry | [engine.test.ts](packages/payonce/test/engine.test.ts): `R4: no second attempt until the first is seen missing twice, a ledger apart, after expiry` |
| `TRY_AGAIN_LATER` after the payment landed | The reply is only a hint. Paid once | [engine.test.ts](packages/payonce/test/engine.test.ts): `F02: TRY_AGAIN_LATER is only a hint, even after the payment landed` |
| `DUPLICATE` for a payment that never arrived | It keeps looking the hash up. Paid once | [engine.test.ts](packages/payonce/test/engine.test.ts): `F03: DUPLICATE is only a hint: it keeps looking the hash up` |
| The ledger says only "trapped" and hides `AlreadyPaid` | The receipt decides: found means paid, missing means try again. Paid once | [engine.test.ts](packages/payonce/test/engine.test.ts): `F-10: a trapped pay reads the receipt: found confirms, missing tries again` |
| Random faults, crashes, stalls and racing workers | Every key lands at most once, in every seeded run | [fuzz.test.ts](packages/payonce/test/fuzz.test.ts): `classic: every key lands at most once and every intent is final`, `receipt: every key lands at most once and every intent is final` |
<!-- attacks:end -->

The contract has its own test for a second payment with the same key: `second_pay_returns_already_paid_and_moves_no_money` in
[test.rs](contracts/receipt/src/test.rs), run by `npm run test:contract`. Keys, trust and data: [SECURITY.md](SECURITY.md).

## What is real and what is not

| Part | Status | Detail |
| --- | --- | --- |
| Library, stores, contract, account check, MCP server | **Real** | Working code, tested offline and on testnet |
| Every result under [Receipts](#receipts) | **Testnet** | Real transactions on a public ledger, with test money. Recorded, and open to a new check |
| Live run in the hosted Lab | **Testnet** | New transactions each time. Limited per visitor and per day, then a recorded run is shown |
| Replay a crash | **Recorded** | A testnet run of 25 Dec. The hosted Lab cannot kill its own server |
| Faults: lost replies, false replies, slow servers | **Simulated** | Our [fault proxy](chaos/proxy/proxy.mjs) causes them on purpose, in front of the real testnet |
| Process kills | **Real** | The operating system ends a real process |
| `npm test`, `npm run test:attack`, every `--dry-run` | **Simulated** | A fake ledger on your machine. It tests the logic and proves nothing about testnet |
| Naive sender | **Simplified** | Our own example, with one deliberate mistake |
| Payout console | **Simplified** | An example app: one user, no login |

## Claims ledger

| Claim | Status | Proof |
| --- | --- | --- |
| One key lands at most once through lost replies, false replies and crashes | SUPPORTED | [Full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), [crash recovery](evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json) |
| Two servers with separate stores pay once in receipt mode | SUPPORTED | [Full run, S5b](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), [race](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json) |
| A second server never pays twice, in every setup | PARTIAL | Yes with receipt mode or one shared store. Classic mode with separate stores can pay twice: [S5c](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| Every payment also arrives | PARTIAL | None was missing in our runs. If PayOnce cannot be sure, it stops with `NEEDS_ATTENTION` and does not guess: [engine tests](packages/payonce/test/engine.test.ts) |
| An agent's repeated tool call pays once | SUPPORTED | Tested with an MCP client, one run: [record](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json) |
| Works with Claude Desktop | UNMEASURED | Not tried there. Tested with an MCP client: [record](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json) |
| The account check finds repeats | SUPPORTED | On our naive sender's accounts: [record](evidence/live/check-account-2026-12-26T14-48-08-886Z.json). It cannot tell what was intended |
| A receipt stops a retry after its storage time of about 31 days | UNMEASURED | The time is set in the [contract](contracts/receipt/src/lib.rs). We have not tested what happens later |
| How often this happens to real projects | UNMEASURED | [Market evidence](docs/market-evidence.md) lists reports, not a rate |
| Live crash in the hosted Lab | NOT_CLAIMED | A [recorded replay](https://payonce-lemon.vercel.app/app/replay/) instead: [record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| Runs on mainnet | NOT_CLAIMED | Nothing here has paid on mainnet. The library refuses it unless you allow it and set a cap, tested offline only |
| Independent security audit, npm package | NOT_CLAIMED | Neither exists yet |

## Tests by type

<!-- tests:start -->
| Type | Passed | Command |
| --- | --- | --- |
| Unit: one part at a time, with a fake network, or none | 501 | `npm test` |
| Contract: Rust tests of the receipt contract | 9 | `npm run test:contract` |
| Integration: whole programs, local servers and real process kills, on a fake ledger | 227 | `npm test` |
| Attack and fuzz: the named attacks and the seeded fuzz | 31 | `npm test` |
| Live-script tests: the testnet scripts, run offline on a fake ledger | 26 | `npm test` |
| **All** | **794** |  |

From the recorded outputs of [`npm test`](evidence/runs/2026-12-28T22-44-37-191Z-test.txt) and [`npm run test:contract`](evidence/runs/2026-12-28T22-46-39-970Z-test-contract.txt), commit `67b4ae1`. Every test counts once.
<!-- tests:end -->

## How to run

Needs Node 24. The demo needs no account, no key and no environment variable; it makes throwaway testnet accounts.

```powershell
npm install
npm run demo    # the one command: naive sender and PayOnce under the same faults, on testnet, about 7 minutes
```

Without a network: `npm run demo -- --dry-run`. That uses a fake ledger and is not proof.

| Command | What it does |
| --- | --- |
| `npm test` | All TypeScript tests, on a fake ledger |
| `npm run test:contract` | Contract tests. Needs Rust |
| `npm run typecheck`, `npm run lint` | Static checks |
| `npm run console:dry-run` | The example payout app on a fake ledger. Kill it while it pays |
| `npm run site:build`, then `npm start -w payonce-site` | The site on `localhost:3000`. Without keys its Lab shows recorded runs |
| `npm run build`, then `node packages/payonce/dist/cli.js` | The command line tool: `init`, `status`, `resume`, `deploy-receipt`, `audit`, `check-account`, `chaos` |
| `npm run build:mcp` | The [MCP server](packages/payonce-mcp/README.md) |

`resume` and `deploy-receipt` read a testnet key from `PAYONCE_SECRET` only, and never write it.

## Limits and safety

- **Classic mode protects one machine.** Several workers are safe if they share one SQLite file. Separate stores need receipt mode.
- **Let one worker create the SQLite file first.** If two processes open a *new* file at the same moment, one can stop with `database is locked`
  before it sends anything. Start it again. A file that already exists has no such problem (F-65 in [DECISIONS](docs/DECISIONS.md)).
- **Receipt mode costs more and is slower.** The fee is in the table above; the times are in the [full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), under "Seconds".
- **Receipts do not live for ever.** The contract keeps one for about 31 days of ledgers, and PayOnce does not extend it.
- **A blocked duplicate still costs a fee.** It moves no money.
- **RPC servers forget old transactions.** An older unfinished payment is settled from its receipt, or ends as `NEEDS_ATTENTION`.
- **One payment in flight per payer.** Large lists from one account are slow.
- **A new key is a new payment.** If a person or a model asks again under another name, PayOnce pays again. The agent tools have a cap and an approval for that.
- **A dependency warning for apps that install the library.** `@stellar/stellar-sdk` 17.4.0 pins an `axios` version with
  [two](https://github.com/advisories/GHSA-6746-99mh-37fc) [advisories](https://github.com/advisories/GHSA-26pv-57r2-4g6r). PayOnce does not load it, and this
  repo overrides it. Add the same `overrides` entry as in [package.json](package.json) to clear the warning.

**Next milestone:** fix the SQLite start-up limit above, publish the npm package, then a small capped run on mainnet, then a way to keep receipts alive for longer. Status: [docs/ROADMAP.md](docs/ROADMAP.md).

## Where it fits

These tools solve related problems, and each may suit you better. Checked on 28 Dec 2026.

| Tool | Choose it when | Choose PayOnce when |
| --- | --- | --- |
| [Stellar Disbursement Platform](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform) | You want a full platform for bulk payments that you deploy and operate | You send money from your own code and want a library |
| [OpenZeppelin Relayer and Channels](https://docs.openzeppelin.com/relayer/stellar) | You want a service that submits transactions in parallel and handles fees | You want to follow one payment across every transaction built for it |
| [Portal idempotency keys](https://docs.portalhq.io/resources/idempotency-keys) | You already use Portal's wallet API | You sign with your own key |
| [RetryProof](https://github.com/RafalW3bCraft/RetryProof) | You want to resume a bounty batch with on-chain receipts. A project of this same hackathon, with a similar receipt idea | You want a library for any payment in your app, also without a contract |

## Licence, AI usage, credits

- **Licence:** [MIT](LICENSE). **Author:** Samuel Oti.
- **AI usage:** Claude Code wrote code, tests and documents under Samuel's direction. What it did, and how the output was checked: [AI_USAGE.md](AI_USAGE.md).
- **Reused:** `@stellar/stellar-sdk`, `soroban-sdk`, Stellar's asset contract, `node:sqlite`, Next.js, the MCP SDK, vitest, tsup, eslint. Everything else in the repo was built for it.
- **Photo and fonts:** [docs/CREDITS.md](docs/CREDITS.md).
- **Built 23 to 28 Dec 2026,** within the submission window. What went wrong on the way: [docs/HOW-WE-BUILT.md](docs/HOW-WE-BUILT.md). Every decision: [docs/DECISIONS.md](docs/DECISIONS.md).

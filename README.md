# PayOnce

[![CI: workflow in the repo](https://img.shields.io/badge/CI-workflow%20in%20the%20repo-blue)](.github/workflows/ci.yml)
[![Tests: vitest and cargo](https://img.shields.io/badge/tests-vitest%20%2B%20cargo-blue)](JUDGES.md#2-run-the-tests)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue)](LICENSE)

<!-- TODO(M5): live CI badge once the repo has a remote -->

**Retry anything. Pay once.** PayOnce is a TypeScript library with a small Soroban contract. It makes each payment
your Stellar app sends land once, through timeouts, crashes and restarts, and with two servers retrying at the same
time.

## The failure it fixes

**23 Dec 2026, Stellar testnet.** We sent a payment and it landed. We then sent the same signed transaction again,
as an app does when it never got an answer. The last two replies were `TRY_AGAIN_LATER`, which reads like "not sent
yet". If an app believes that reply, it builds a new transaction and pays the person twice.
[Record](evidence/spike-2026-12-23.md) ·
[transaction `87869726…`](https://stellar.expert/explorer/testnet/tx/87869726bffa90553620814977e5701f36035bfdcf22c046df039ec3f38f6ae8)

We are not the only ones to meet this. On the same day we searched public issues and pull requests and listed 10
projects that deal with unsafe retries, unclear replies or double counting. One is
[an issue about the payment example in Stellar's own docs](https://github.com/stellar/stellar-docs/issues/2963).
The list, with links and its limits: [docs/market-evidence.md](docs/market-evidence.md).

## What it means for you

- **You give each payment a name,** such as `payroll-2026-12:emp-23`. That name is paid once, however often your code asks.
- **You can retry without thinking.** After a timeout or a crash, call `resume()`. PayOnce checks the ledger before it
  does anything else.
- **You get a clear end.** Each payment ends as `CONFIRMED`, with its transaction hash, or as `NEEDS_ATTENTION`, with
  the reason in plain words.
- **You can prove it.** In receipt mode, a receipt on the ledger shows who was paid, how much and when.

**Video:** `TODO(M5)` · **Live site:** [payonce-lemon.vercel.app](https://payonce-lemon.vercel.app) ([Lab](https://payonce-lemon.vercel.app/lab/)) · **Try it:** [`npm run demo`](#run-it-yourself) ·
**Verify it:** [`npm run verify`](JUDGES.md#4-verify-the-recorded-evidence)

## Judges: start here (about 2 minutes of reading, then the demo run)

The demo takes about 7 minutes from start to finish (7 min 6 s measured), plus build
([demo report](evidence/demo/chaos-2026-12-24T18-25-08-448Z.md), "Started" and "Finished"). It runs in its own window while you read.

1. **Start the demo.** Run `npm install`, then `npm run demo`. No account or key is needed. It pays the same
   people with a naive sender and with PayOnce, on testnet, while replies are being lost.
2. **Check the evidence.** In a second window, run `npm run verify`. It compares our recorded results with the
   public ledger. The last line should be `VERIFY OK`.
3. **Read the receipts table** below and open any file in it. Then go back to the demo and look for `!!`: those are
   people whom the naive sender paid more than once.

The full walkthrough, with what you should see at each step: [JUDGES.md](JUDGES.md).

## Receipts

The latest chaos run. `npm run stats` copies this block from its report; nobody types it:

<!-- stats:start -->
**PayOnce: 1000 payments, 0 double payments, 0 missing**, through 6 process kills (scenarios S1, S2, S3, S4, S5a, S5b).

Over the whole run, a deliberately naive example (not any named project's code) made 700 payments and paid 234 of them more than once (244 extra payments; 1 missing).

Documented limit, S5c: two workers with separate stores in classic mode are not protected; 5 of 100 payments landed more than once. Use receipt mode or a shared store there.

Counted from Horizon alone, seed 20261225, 2026-12-24, testnet.



Result: PASS. Report: [chaos-2026-12-24T15-57-28-877Z.md](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md).
<!-- stats:end -->

**The naive counts change from run to run,** because they depend on timing. People whom the naive sender paid more than
once in S5b, where two servers do not know of each other:

| Run | Naive: paid more than once | PayOnce receipt: paid more than once | PayOnce receipt: missing |
| --- | --- | --- | --- |
| [Quick run](evidence/reports/chaos-2026-12-24T15-40-50-044Z.md) | 6 of 20 | 0 of 20 | 0 |
| [Full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) | 68 of 100 | 0 of 100 | 0 |
| [Demo](evidence/demo/chaos-2026-12-24T18-25-08-448Z.md) | 1 of 20 | 0 of 20 | 0 |

What did not change in any of these runs: in every setup PayOnce supports, 0 people were paid twice and 0 were missing.
The setup it does not support is S5c, under [limits](#limits-and-safety).

How far this goes: the full run used one seed and 100 payments per sender in each scenario. The quick run and the demo
used the same seed. The naive sender is our own construction ([source](chaos/naive/naive-sender.mjs)), not a
measurement of any real project.

Other results, each from one file:

| Number | What it means | Receipt |
| --- | --- | --- |
| 2 of 6 | Sends of one signed payment that were answered `TRY_AGAIN_LATER`, although it was paid once | [spike, 23 Dec](evidence/spike-2026-12-23.md) |
| 9 of 40 | Payments that the naive sender made more than once in the first, small chaos run | [chaos run, 24 Dec](evidence/reports/chaos-2026-12-24T15-40-50-044Z.md) |
| 0 of 60 | Payments that PayOnce made more than once in that same run. None was missing | [chaos run, 24 Dec](evidence/reports/chaos-2026-12-24T15-40-50-044Z.md) |
| 10 of 10 | Payments made exactly once although the process was killed in the middle | [crash recovery](evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json) |
| 20 of 20 | Payments made exactly once although the [payout console](apps/console/README.md) was killed and started again (classic mode). The kill landed between payments: 5 were `CONFIRMED`, 15 `INTENT_SAVED` and none `SENT`. Kills with a payment in flight are covered by crash recovery, one row up, and by S4 in the chaos run | [console kill](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| 10 of 10 | Payments made exactly once through lost replies, 503 errors and false replies | [proxy faults](evidence/live/proxy-faults-2026-12-24T12-56-12-060Z.json) |
| 9,296 stroops | What a duplicate cost when the contract blocked it. It moved no money | [race](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json) |
| 5 of 5 | People whom PayOnce paid exactly once in a recorded run of the [hosted Lab](https://payonce-lemon.vercel.app/lab/), with about half of the replies thrown away. The naive sender paid 1 of 5 more than once | [hosted Lab](evidence/live/lab-hosted-2026-12-26T14-49-46-575Z.json) |
| 1 payment | What a payment tool call from an MCP client made on testnet, although it was sent three times, once after a restart of the server | [MCP server](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json) |
| 234 of 234 | Repeats of the naive sender that the account check found from public history alone. It lists them as *possible duplicates* | [account check](evidence/live/check-account-2026-12-26T14-48-08-886Z.json) |
| 45,269 and 100 stroops | Network fee of one payment in receipt mode and in classic mode | [costs](evidence/COSTS.md) |

All files, with the command that made each: [evidence/README.md](evidence/README.md). The pass rules were written
[before the live runs](evidence/PROTOCOL-chaos.txt).

## What only PayOnce does

As far as we found, no other tool below does all three: work as a library inside your own code, follow the
*business payment* across several transactions, and let the ledger refuse a second payment when two servers race.

| Alternative | What it is | The difference |
| --- | --- | --- |
| [SDF Disbursement Platform](https://developers.stellar.org/docs/platforms/stellar-disbursement-platform) | A full platform that you deploy. It retries payments marked as failed | PayOnce is a library for apps that send money from their own code, and it handles the unclear cases: timeout, `DUPLICATE`, `PENDING` |
| [OpenZeppelin Relayer / Channels](https://www.openzeppelin.com/news/expanding-stellar-support-with-relayer-service) | A service that submits transactions and tracks them | It follows a transaction once it is submitted. PayOnce follows the payment behind it, across every transaction built for it |
| Portal idempotency keys | Part of a commercial wallet API | They work inside that API only. PayOnce works with your own signer |
| [RetryProof](https://github.com/RafalW3bCraft/RetryProof) | An app for bounty batches with a similar receipt. Related work, and worth a look | PayOnce is a reusable library, tested under injected faults next to a naive sender |
| Fixes written by hand in each app | See [market evidence](docs/market-evidence.md) | Each project solves it again, for its own code. PayOnce puts the rules in one place, with tests |

These descriptions come from our research of 23 Dec 2026 ([plan](docs/PLAN.md)). `TODO(M5)`: check them again.

## Stellar features used

| Feature | What PayOnce uses it for |
| --- | --- |
| Soroban contract | [`pay` and `receipt`](contracts/receipt/src/lib.rs): refuses a second payment with the same key and stores the receipt |
| Stellar Asset Contract (SAC) transfer | The contract moves XLM or an issued asset in the same call that writes the receipt |
| RPC `getTransaction` | The only way a payment's outcome is learned |
| Ledger bounds | Each transaction has a last ledger. After it, a transaction that has not landed never can, and it may be replaced |
| Simulation | Finds a payment that would be refused, before anything is sent |
| Horizon | The audit counts payments from public history and never asks the library |

## How it works

1. **Save, then send.** The payment, the signed transaction and its last valid ledger are stored before anything leaves
   the machine.
2. **Replies never decide.** Whatever the network answers, PayOnce looks the transaction up by its hash.
3. **Not there yet?** While it can still land, PayOnce sends the *same signed bytes* again. The network takes them at
   most once.
4. **Really gone?** Only when its last ledger has passed, and it is still not found one ledger later, is a new
   transaction built.
5. **Two servers?** In receipt mode the contract accepts one payment per key and refuses the other. Both servers then read
   the receipt and agree.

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

The exact rules (R1 to R8) and failure cases (F01 to F14) are in [docs/PLAN.md](docs/PLAN.md).

## Run it yourself

Needs Node 24. The contract also needs Rust with the `wasm32v1-none` target and Stellar CLI ≥ 30.0.1.

```powershell
npm install
npm run demo                # testnet, no account or key needed
npm run demo -- --dry-run   # a fake ledger on this machine: no network, no proof
npm run verify              # check the recorded evidence against the public ledger
npm test                    # library tests (vitest)
npm run typecheck
npm run lint
npm run build
npm run test:contract       # contract tests (cargo)
npm run console:dry-run     # the example payout app on a pretend ledger
npm run site:build          # the site; then npm start -w payonce-site
stellar contract build
```

### Example app and site

[apps/console](apps/console/README.md) is a small payout app built only on the public API: load a CSV file, press
**Pay all**, kill the process in the middle, and nobody is paid twice. [apps/site](apps/site/README.md) is the landing
page, the docs, an Explorer for every recorded payment, and a Lab that pays on testnet live when its server has keys, and
otherwise shows a recorded run. All other results come from `evidence/` when the site is built.
The site is live at [payonce-lemon.vercel.app](https://payonce-lemon.vercel.app). In the [Lab](https://payonce-lemon.vercel.app/lab/)
the naive sender may pay nobody twice on some runs, because that depends on timing. PayOnce must show 0 every time.

### Add-ons

Added on 26 Dec ([scope change](docs/PLAN.md#addendum-26-dec-2026-scope-change)). They change nothing in the engine, the
stores or the contract. Both are **tested live on testnet**; each row links the recorded run and the pass rules that were
written before it. `npm run verify` counts both runs again.

| Add-on | What it does | Evidence |
| --- | --- | --- |
| **Check your account:** `payonce check-account <G...>`, [`payonce/check-account`](packages/payonce/src/check-account.ts), and a [page in the Explorer](https://payonce-lemon.vercel.app/explorer/check/) | Lists *possible duplicates* among an account's past payments, strong or weak, with the reason and every hash. Reads Horizon only, on testnet or mainnet; needs no key. It cannot know what was intended: a monthly salary looks the same | **Tested live on testnet:** [PASS, 26 Dec](evidence/live/check-account-2026-12-26T14-48-08-886Z.json). [Pass rules](evidence/PROTOCOL-audit-account.txt) |
| **MCP server for AI agents:** [packages/payonce-mcp](packages/payonce-mcp/README.md) on [`payonce/agent`](packages/payonce/src/agent.ts) | A repeated tool call pays once, with a cap for each run and an approval. Testnet only. A model that decides to pay again under a new ID makes a new payment; the cap and the approval are for that | **Tested live on testnet:** [PASS, 26 Dec](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json), one payment. [Pass rules](evidence/PROTOCOL-mcp.txt) |

### Command line

Not on npm yet. After `npm run build`, run it as `node packages/payonce/dist/cli.js`:

```text
payonce init                               check the RPC server, write payonce.config.json
payonce status <key>                       show one payment; needs no secret key
payonce resume                             finish every open payment
payonce deploy-receipt --network testnet   put the receipt contract on testnet
payonce audit --manifest <file>            count on Horizon how often each payment landed
payonce check-account <G...>               list possible duplicates among an account's payments
payonce chaos --quick                      the chaos run, on throwaway testnet accounts
```

`resume` and `deploy-receipt` read the secret key from `PAYONCE_SECRET` only. It is never written.
`chaos` uses it too if it is set, and otherwise asks Friendbot for a new account.
Mainnet is refused, except by `check-account --network mainnet`, which only reads.

## Limits and safety

- **Classic mode protects one machine.** Several workers are safe if they share one SQLite file. Servers with
  **separate stores** can pay twice in classic mode; they need receipt mode. The full chaos run includes this unsafe
  setup (S5c): classic mode paid 5 of 100 people twice ([report](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md)). S5c does not count towards PASS.
- **Receipt mode is slower.** In the full run it took longer than the naive sender in every scenario both ran, most of
  all in S1 (485 s against 153 s) and S3 (529 s against 166 s). That is wall time on testnet with injected faults, for
  100 payments ([report](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), "Seconds").
- **Receipts do not live for ever.** The contract keeps a receipt for about 31 days of ledgers
  ([source](contracts/receipt/src/lib.rs)). PayOnce does not extend it, and we have not tested what happens later. Do
  not count on a receipt to stop a retry that comes after that.
- **A blocked duplicate still costs a fee.** The measured one is in the table above.
- **RPC servers forget.** They keep transactions for about 7 days. An older unfinished payment is settled from its
  receipt, or ends as `NEEDS_ATTENTION` instead of being sent again.
- **Testnet only.** Nothing here has run on mainnet. The library refuses mainnet unless you allow it and set a spending
  cap, and that guard has been tested offline only.
- **One payment in flight per payer.** Stellar takes the transactions of an account in order, so a batch from one account
  goes one by one. More speed needs more sending accounts.
- **Your keys stay with you.** PayOnce asks your signer to sign and stores no secret key. More: [SECURITY.md](SECURITY.md).

### Known advisories

None open in this repo: `npm audit` and `npm audit --omit=dev` report 0. That depends on an
`overrides` entry in the root `package.json` that lifts `axios` to 1.23.0. `@stellar/stellar-sdk`
17.4.0 pins 1.20.0, which has two high-severity advisories
([GHSA-6746-99mh-37fc](https://github.com/advisories/GHSA-6746-99mh-37fc),
[GHSA-26pv-57r2-4g6r](https://github.com/advisories/GHSA-26pv-57r2-4g6r)).

npm ignores a dependency's overrides, so an app that installs `payonce` still gets axios 1.20.0 and
the audit warning. The library does not load it: only the SDK's `/axios` entry points do, and
PayOnce imports the default entry, which uses `feaxios` (F-08, F-30). To clear the warning, add the
same override to your own `package.json`.

## What we reused and what we built

| Reused | Built here |
| --- | --- |
| `@stellar/stellar-sdk` | The payment state machine, its rules and the public API |
| `soroban-sdk` and Stellar's own asset contract | The receipt contract |
| Node's built-in `node:sqlite` | The store, with locks for several workers |
| Stellar RPC, Horizon and Friendbot (public services) | The fault proxy, the naive sender, the chaos run, the ledger audit and `verify` |
| vitest, tsup, eslint, cargo | The command line tool, the demo and the tests |

## Built during the hackathon

The submission window is 14 to 29 Dec 2026, and all of the work falls inside it. The first work was the feasibility
spike on 23 Dec, dated by its [record](evidence/spike-2026-12-23.md) and its transactions on testnet. The first commit
is from 24 Dec, and the dates from then on come from the git log.

| Date | What was built |
| --- | --- |
| 23 Dec | Feasibility spike on testnet, with the first version of the contract ([record](evidence/spike-2026-12-23.md)) |
| 24 Dec, morning | The repo, the contract with tests, then the core library: stores, state machine, API, fuzz |
| 24 Dec, midday | New contract that records the token; first live payments; fault proxy; crash, race and expiry scripts; command line tool |
| 24 Dec, afternoon | Naive sender, chaos run, ledger audit, demo, evidence index, first chaos run on testnet |
| 25 Dec | Stricter `verify`, the site (landing, docs, evidence Explorer), the payout console and its kill run on testnet, the Lab, `payonce/agent` |
| 26 Dec | The site and the Lab deployed; account check and MCP server for agents, both with a live run on testnet; one recorded run of the hosted Lab |

Not done yet: the npm package. Testnet is where our proof is. Nothing has run on mainnet; a small run there is optional. See
[docs/ROADMAP.md](docs/ROADMAP.md).

## Engineering decisions and hard problems

[docs/HOW-WE-BUILT.md](docs/HOW-WE-BUILT.md) tells what went wrong and which guard each mistake left behind. Every
decision and finding is in [docs/DECISIONS.md](docs/DECISIONS.md). How AI was used: [AI_USAGE.md](AI_USAGE.md).

## Costs

The network fee of every transaction in our reports, as Horizon gives it, and the measured cost of deploying the contract: [evidence/COSTS.md](evidence/COSTS.md).

## Licence

[MIT](LICENSE).

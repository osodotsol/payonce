# PayOnce

**Retry anything. Pay once.**

![PayOnce landing page: 0 paid twice in 1,000 testnet payments](docs/images/landing.webp)
*What this shows: the landing page (local build, 28 Dec 2026), with the result of our largest run and the one setup it does not count.*

PayOnce stops a Stellar app from paying the same person twice. You can use it in three ways:

1. **A library you add to your payout app.**
2. **An MCP server, so AI agents can pay safely.**
3. **A free check that finds possible double payments on any Stellar account.**

You give each payment a name, such as `payroll-2026-12:emp-23`. You can then ask for it as often as you like.

> **One payment key lands at most once on the ledger. A retry, crash or second server never pays twice, and the ledger decides, not the reply.**
>
> One exception: [classic mode](#how-it-works) with two separate stores.

<!-- badges:start -->
[![CI](https://github.com/osodotsol/payonce/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/osodotsol/payonce/actions/workflows/ci.yml)
[![Tests: 796 passed](https://img.shields.io/badge/tests-796%20passed-brightgreen)](evidence/runs/2026-12-28T23-06-30-765Z-test.txt)
[![MIT License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Network: Stellar testnet](https://img.shields.io/badge/network-Stellar%20testnet-lightgrey)](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU)
<!-- badges:end -->

[Live app](https://payonce-lemon.vercel.app) · [Watch it live](https://payonce-lemon.vercel.app/app/live/) · [Every run](https://payonce-lemon.vercel.app/app/runs/) · [Check it yourself](https://payonce-lemon.vercel.app/app/verify/) · [Check any account](https://payonce-lemon.vercel.app/app/check/) · [Contract on stellar.expert](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU)

## What it has done so far

<!-- sofar:start -->
| What | Result | Proof |
| --- | --- | --- |
| Payments PayOnce made while we broke things on purpose | **1,000: 0 paid twice, 0 missing** | [full run, 24 Dec](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| The same faults, with a deliberately naive sender we wrote | 234 of 700 paid more than once | [same run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| Programs killed on purpose, PayOnce side | 6 in the full run, 10 inside a single payment, 1 in a payout app. Everybody was paid once | [full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), [inside a payment](evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json), [payout app](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| The one setup PayOnce does not protect: classic mode, two separate stores | 5 of 100 paid more than once | [same run, S5c](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) |
| Tests that pass | 796 | [recorded output](evidence/runs/2026-12-28T23-06-30-765Z-test.txt) |
| Payments on mainnet | None. Everything here is testnet | [limits](#limits-and-safety) |
<!-- sofar:end -->

## 4 clicks for judges

No wallet, no keys, nothing to install.

1. [Watch it live](https://payonce-lemon.vercel.app/app/live/): press **Start a live run** and see a naive sender and PayOnce pay the same five people while replies get lost.
2. [Replay a crash](https://payonce-lemon.vercel.app/app/replay/): follow a payout app that was killed in the middle of its list, payment by payment.
3. [Verify](https://payonce-lemon.vercel.app/app/verify/): press **Re-check the full run now**, and your own browser compares our largest run with Stellar's public server.
4. [Check an account](https://payonce-lemon.vercel.app/app/check/): press **Try an example** and see the possible double payments of our naive sender.

What you should see at each step: [JUDGES.md](JUDGES.md). Each judging criterion, mapped to files: [hackathon.md](hackathon.md).

## The moment it goes wrong

*An illustration, not a real case.*

You run payouts. Ada is owed 50 XLM. Your app sends it, the network goes quiet, and your app tries again. Now Ada has 100 XLM, or nothing.

You cannot tell which, because your app never got an answer.

## Why it happens

A lost reply looks just like a failed payment. The money may have moved, and only the answer went missing.

- **We recorded it.** On 23 Dec 2026 we sent a payment on testnet again after it had landed. The answers ended in `TRY_AGAIN_LATER`, which reads like "not sent yet" ([record](evidence/spike-2026-12-23.md), [transaction](https://stellar.expert/explorer/testnet/tx/87869726bffa90553620814977e5701f36035bfdcf22c046df039ec3f38f6ae8)).
- **Real teams meet it.** We found 11 public issues and pull requests in 10 Stellar projects about retries and repeated payments, one of them [in Stellar's own payment example](https://github.com/stellar/stellar-docs/issues/2963), since fixed. They do not show that anybody lost money. [The list, and what it does not show](docs/market-evidence.md).

So the reply cannot be what decides.

## The fix, in one sentence

PayOnce writes each payment down before it sends it, asks the public ledger what really happened, and makes a new transaction only when the old one can no longer land.

That is easy to say, so watch it happen.

## Watch it: a live run

In the [live Lab](https://payonce-lemon.vercel.app/app/live/), two senders pay the same five people on testnet. About half of the replies to a send are thrown away on purpose. One sender is [a naive example we wrote](chaos/naive/naive-sender.mjs). The other is PayOnce.

![Live run: the naive sender paid 3 of 5 people more than once, PayOnce paid 5 of 5 exactly once](docs/images/live-run.png)
*What this shows: 3 of 5 people paid more than once by the naive sender, and 5 of 5 paid exactly once by PayOnce. Live demo, 28 Dec 2026, 23:30 UTC. Not part of our evidence.*

Further down that page, outside this picture, the naive sender said "not paid" about one of the five. The ledger shows 3 payments to that person: [first](https://stellar.expert/explorer/testnet/tx/0dab59cfc4a1a36ee28ef195c88dbebf55aaf1e6232b15d6f24fec57f77c2037), [second](https://stellar.expert/explorer/testnet/tx/96d4d875883d02a690e428627270b968e2b703b15a39fc4ef129583873725a95), [third](https://stellar.expert/explorer/testnet/tx/a9eee834ef2807f9224433912568b83779d6cb26bead39dbe85af3afdfad1627).

Lost replies are one kind of trouble. The next is worse: the whole app dies.

## Proof: a payout killed mid-way, finished once

<!-- kill:start -->
On 25 Dec 2026, from 13:06 to 13:10 UTC, our example payout app had 20 people to pay on testnet. We killed it after 5. We started it again. It finished the list, and 20 of 20 people were paid once ([record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json)).

| Step | Ledger, and time (UTC) where recorded | Proof |
| --- | --- | --- |
| The accounts of the recipients are created | 6436072, 13:06:59 | [8270392c…](https://stellar.expert/explorer/testnet/tx/8270392ce4fd1bd22b075ce82adb77d68a0927c2720f8aa08d0727d5927206dc) |
| The app saves all 20 payments, then pays the first 5 | 6436076 to 6436080, 13:07:39 | [1](https://stellar.expert/explorer/testnet/tx/82327aa4c73eb1e791aa284a561ccc1f87264d33dfc520aa3d7399bdefefe191) · [2](https://stellar.expert/explorer/testnet/tx/0710829eaeabd8b64b24d1e1ae887d8d146ec0f90eaaa8eade463a826b23fa68) · [3](https://stellar.expert/explorer/testnet/tx/addaa2034cb8f0c1433b440cdf3b356f0715be9cc41e1175c90f0d6b0abd6af3) · [4](https://stellar.expert/explorer/testnet/tx/ad5daadd722e5442d5096469454d3201f5910453a008f9c058f54c0f78b0813c) · [5](https://stellar.expert/explorer/testnet/tx/01f7baddbcdc3c77f43c22151d118a318419d65874450ca441ca5d7e60361673) |
| **The app is killed** (`SIGKILL`). Its own file says 5 paid, 15 only saved | before 6436082 | [record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| The public ledger is counted: 5 of 20 paid | 6436082 | [record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| The app is started again. It goes on by itself and pays the other 15 | 6436087 to 6436113, 13:10:24 | [6](https://stellar.expert/explorer/testnet/tx/03eaf5ff97e4a743c38e762a60aff18b3b45b6489b95c8d101025823dee2598c) · [7](https://stellar.expert/explorer/testnet/tx/6d6a59e0224f60bd73ad5e69065370969a2e8b50db069d334eb954144aac722e) · [8](https://stellar.expert/explorer/testnet/tx/e6bfa44e2d8d3ce3f7a1ab0c14892377ac8571ea5280190e8584ec4a6b1a5ceb) · [9](https://stellar.expert/explorer/testnet/tx/485812841dbee43d4ed5eb8a8f7b011cc9d3aff25c3a1ca17a939e4f69e0102a) · [10](https://stellar.expert/explorer/testnet/tx/b6bf2c51f0f3c81402a73d36277ea0c93885436e510aeb5da34434b8530dfa48) · [11](https://stellar.expert/explorer/testnet/tx/6e418d96242326145ab5df0ab05a874a7495c64e816edeae268496c417bbacc9) · [12](https://stellar.expert/explorer/testnet/tx/e40d62311e1a55a8151f3786e1854e4946a16d539b0d2a2f8726b6d3a5c353bb) · [13](https://stellar.expert/explorer/testnet/tx/22a15cd17228918250456498d3e7455977127d5a9d0d0f3ea2b5db29311165c8) · [14](https://stellar.expert/explorer/testnet/tx/1975d5212ae7c92afe484bae3d3b265b6aa282019bda99893dd35b775c63646c) · [15](https://stellar.expert/explorer/testnet/tx/dc926391e06f44491d33cd6dbeda69df7f6bc5b6cbfca46e0373e1b9c575a759) · [16](https://stellar.expert/explorer/testnet/tx/84940b95b8b8482b77472e5feda8e667cf626a5e67925b38e31303424b6741c7) · [17](https://stellar.expert/explorer/testnet/tx/03880db9667ca610b801e7dc24ba46bb140aeaa5cd27656c2ca24dcc40bb2430) · [18](https://stellar.expert/explorer/testnet/tx/11ff57a7832eeb952fe942940dc3751d83080229a3970ea54a1a60bfea4b2b1b) · [19](https://stellar.expert/explorer/testnet/tx/77a980410973d0a48c43d91fab7e4f23c8cc1e44e4765c1d3c49985d6d4629fd) · [20](https://stellar.expert/explorer/testnet/tx/94a68b7df11f05afc56c0b83dbe4e3b88a317fe9c0b7630663f3161bd1829c91) |
| **Counted again: 20 of 20 paid once, 0 twice, 0 missing** | 6436115 | [record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| The whole list is sent a second time. Still 20 of 20 paid once | 6436118 | [record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
<!-- kill:end -->

![Replay of the killed payout: 20 saved, 5 paid at the kill, 15 after the restart, 20 counted](docs/images/replay-crash.webp)
*What this shows: the same run on the [replay page](https://payonce-lemon.vercel.app/app/replay/). It is a recording, because the hosted site cannot kill its own server.*

This kill fell between two payments. Kills in the middle of a payment are in [another record](evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json).

You do not have to take our word for any of it.

## Check it yourself, no money, no keys

**In the browser:** open [Verify](https://payonce-lemon.vercel.app/app/verify/) and press **Re-check the full run now**. It can take up to a minute.

![The browser check ends in VERIFY OK](docs/images/verify-ok.webp)
*What this shows: a browser counted our largest run again and compared every transaction with Horizon, Stellar's public server. Local build of the site, 28 Dec 2026.*

**From a clone** (Node 24 and git):

```bash
git clone https://github.com/osodotsol/payonce.git
cd payonce
npm ci
npm test
npm run verify
```

`npm test` takes a few minutes and uses a pretend ledger. `npm run verify` reads the real one, and its last line should be `VERIFY OK`.

<!-- verify:start -->
<details>
<summary><b>Expected output, every line</b> (from a recorded run)</summary>

```text
ok    checksums: 112 files in evidence/SHA256SUMS
      reports/chaos-2026-12-24T15-57-28-877Z.json, result PASS
ok    counts chaos S1 naive: 100 payments, 82 once, 18 more than once, 0 missing
ok    counts chaos S1 classic: 100 payments, 100 once, 0 more than once, 0 missing
ok    counts chaos S1 receipt: 100 payments, 100 once, 0 more than once, 0 missing
ok    counts chaos S2 naive: 100 payments, 82 once, 17 more than once, 1 missing
ok    counts chaos S2 classic: 100 payments, 100 once, 0 more than once, 0 missing
ok    counts chaos S2 receipt: 100 payments, 100 once, 0 more than once, 0 missing
ok    counts chaos S3 naive: 100 payments, 84 once, 16 more than once, 0 missing
ok    counts chaos S3 classic: 100 payments, 100 once, 0 more than once, 0 missing
ok    counts chaos S3 receipt: 100 payments, 100 once, 0 more than once, 0 missing
ok    counts chaos S4 naive: 100 payments, 75 once, 25 more than once, 0 missing
ok    counts chaos S4 classic: 100 payments, 100 once, 0 more than once, 0 missing
ok    counts chaos S4 receipt: 100 payments, 100 once, 0 more than once, 0 missing
ok    counts chaos S5a naive: 100 payments, 93 once, 7 more than once, 0 missing
ok    counts chaos S5a classic: 100 payments, 100 once, 0 more than once, 0 missing
ok    counts chaos S5b naive: 100 payments, 32 once, 68 more than once, 0 missing
ok    counts chaos S5b receipt: 100 payments, 100 once, 0 more than once, 0 missing
ok    counts chaos S5c naive: 100 payments, 17 once, 83 more than once, 0 missing
ok    counts chaos S5c classic: 100 payments, 95 once, 5 more than once, 0 missing
ok    the chaos report's manifest is complete and fits it
ok    the chaos report's verdict fits its counts
      demo/chaos-2026-12-24T18-25-08-448Z.json, result PASS
ok    counts demo S1 naive: 20 payments, 17 once, 3 more than once, 0 missing
ok    counts demo S1 classic: 20 payments, 20 once, 0 more than once, 0 missing
ok    counts demo S1 receipt: 20 payments, 20 once, 0 more than once, 0 missing
ok    counts demo S5b naive: 20 payments, 19 once, 1 more than once, 0 missing
ok    counts demo S5b receipt: 20 payments, 20 once, 0 more than once, 0 missing
ok    the demo report's manifest is complete and fits it
ok    the demo report's verdict fits its counts
ok    counts live/check-account-2026-12-26T14-48-08-886Z.json: 234 possible duplicates, 244 extra payments, the same 478 transactions as in the chaos report
ok    counts live/console-kill-2026-12-25T13-06-56-544Z.json: 20 payments, 20 once, 0 more than once, 0 missing; 5 landed before the restart
ok    counts live/lab-hosted-2026-12-26T14-49-46-575Z.json: naive 5 payments, 4 once, 1 more than once, 0 missing; PayOnce 5 payments, 5 once, 0 more than once, 0 missing
ok    counts live/mcp-agent-2026-12-26T14-48-52-735Z.json: the same call answered 3 times, 1 payment
ok    ledger, reports/chaos-2026-12-24T15-57-28-877Z.json: 2056 transactions, same result and ledger on Horizon
ok    ledger, reports/chaos-2026-12-24T15-57-28-877Z.json: no payment by its 30 payers was left out
ok    ledger, demo/chaos-2026-12-24T18-25-08-448Z.json: 109 transactions, same result and ledger on Horizon
ok    ledger, demo/chaos-2026-12-24T18-25-08-448Z.json: no payment by its 60 payers was left out
ok    ledger, live/check-account-2026-12-26T14-48-08-886Z.json: 478 transactions
ok    ledger, live/console-kill-2026-12-25T13-06-56-544Z.json: 21 transactions
ok    ledger, live/crash-recovery-2026-12-24T12-45-03-530Z.json: 10 transactions
ok    ledger, live/expiry-2026-12-24T12-42-24-339Z.json: 2 transactions, and 2 expired ones that never landed
ok    ledger, live/lab-hosted-2026-12-26T14-49-46-575Z.json: 12 transactions
ok    ledger, live/mcp-agent-2026-12-26T14-48-52-735Z.json: 1 transactions
ok    ledger, live/proxy-faults-2026-12-24T12-56-12-060Z.json: 10 transactions
ok    ledger, live/race-receipt-2026-12-24T12-44-17-807Z.json: 3 transactions
ok    ledger, live/smoke-classic-2026-12-24T11-17-44-716Z.json: 1 transactions
ok    ledger, live/smoke-failed-2026-12-24T11-25-30-736Z.json: 1 transactions
ok    ledger, live/smoke-receipt-2026-12-24T11-25-09-126Z.json: 1 transactions
ok    recount, live/console-kill-2026-12-25T13-06-56-544Z.json: Horizon lists the same payments for each of the 20 recipients, and no other transaction by the payer
ok    recount, live/lab-hosted-2026-12-26T14-49-46-575Z.json: Horizon lists the same payments of both senders for each of the 5 recipients
ok    recount, live/mcp-agent-2026-12-26T14-48-52-735Z.json: Horizon shows that one payment, and nothing else by the payer during the run
VERIFY OK
```

Copied from [this recorded run](evidence/runs/2026-12-28T23-04-43-546Z-verify.txt).

</details>
<!-- verify:end -->

The number of files in the first line grows as we add recorded runs. To see the check fail, change one character in a file in `evidence/` and run `npm run verify -- --offline`. Testnet is reset from time to time; after a reset the old transactions are gone and this check fails for that reason.

Once you trust it, there are three ways to use it.

## Use it your way

### 1. A library you add to your payout app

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

It is not on npm yet; build it from this repo. A small app that uses it: the [payout console](apps/console/README.md).

### 2. An MCP server, so AI agents can pay safely

MCP is the common way to give an AI agent tools. If the agent repeats a tool call, the payment still lands once. Each run has a spending cap, and new payments can wait for your approval. [Set it up](packages/payonce-mcp/README.md).

![Connect an agent: the settings for the MCP server](docs/images/connect-agent.webp)
*What this shows: the [settings page](https://payonce-lemon.vercel.app/app/agent/), with a link to the testnet run that passed on 26 Dec. It was tested with an MCP client, not with a chat app.*

### 3. A free check that finds possible double payments on any Stellar account

Paste an address. It needs no key and cannot send anything. The [web page](https://payonce-lemon.vercel.app/app/check/) reads testnet. The command line reads mainnet too: `npm run build`, then `node packages/payonce/dist/cli.js check-account <address> --network mainnet`.

![Check an account: 21 possible duplicates found on an account of our naive sender](docs/images/check-account.webp)
*What this shows: 21 possible duplicates on one testnet account of our naive sender, each with its transactions. The check cannot know what was intended: a monthly salary looks the same.*

### Who it is for

- **A team or app that pays many people from code,** in XLM or in an issued asset such as USDC: payroll, rewards, refunds.
- **An AI agent that pays,** and may repeat itself.

How many such teams are there? We have not measured it. What we can show is demand: the [11 public issues and pull requests in 10 Stellar projects](docs/market-evidence.md).

If one of these is you, here is what happens under the hood.

## How it works

**Classic mode** sends an ordinary Stellar payment, and your own store of saved payments prevents the second one. **Receipt mode** pays through a small contract on Stellar that keeps a receipt for each payment name and refuses a second one.

1. **You name the payment.** The name (the *key*) stands for one recipient, one asset and one amount.
2. **PayOnce saves it, then sends it.** A crash can never lose track of money that is on its way.
3. **It asks the ledger.** Every transaction has a fingerprint (its *hash*), which can be looked up.
4. **It resends or replaces.** While the transaction can still land, PayOnce resends the same one. It makes a new one only when the old one is proven dead.
5. **It stops with an answer:** paid, with proof, or "a person must look at this", with the reason.

The exact sequence around one payment ([engine.ts](packages/payonce/src/engine.ts)):

```text
save the intent               key, recipient, asset, amount
receipt mode: read receipt    already there? CONFIRMED, nothing is sent
build and sign                valid only up to one ledger number, maxLedger
save bytes, hash, maxLedger   before anything leaves the machine
send                          the reply is ignored
look up by hash
  found, success              receipt mode: read the receipt. CONFIRMED
  found, failed               receipt mode: read the receipt first. Then retry or stop
  not found, can still land   send the same bytes again
  not found after maxLedger   look again one ledger later. Still missing: proven dead
proven dead                   receipt mode: read the receipt. Then build a new transaction
```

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

## The rules that stop a second payment

- **One name, one payment.** The same key with another recipient, asset or amount is refused with `KeyConflict`.
- **One payment in flight per payer.** Two transactions from one account never compete.
- **A lock, checked again.** Only one worker acts on a payment, and it checks its lock again before every change of state.
- **The contract refuses.** In receipt mode a second payment with the same key fails with `AlreadyPaid` and moves no money.
- **Never rebuild too early.** While the old transaction can still land, no new one is built.
- **Only the ledger ends a payment.** A reply never marks it as paid or as failed.

All rules and failure cases: [docs/PLAN.md](docs/PLAN.md). Every allowed change of state: [transitions.ts](packages/payonce/src/transitions.ts).

## How Stellar is used

| Feature | What PayOnce does with it | File |
| --- | --- | --- |
| Soroban contract, `require_auth` | Keeps one receipt for each payer and key, refuses a second payment, and pays only if the payer signed | [lib.rs](contracts/receipt/src/lib.rs) |
| Stellar Asset Contract (SAC) `transfer` | Moves the money in the same call that writes the receipt | [lib.rs](contracts/receipt/src/lib.rs) |
| Ledger bounds, `txTooLate` | Gives each transaction a last valid ledger, so it can be proven dead | [tx.ts](packages/payonce/src/tx.ts), [spike](evidence/spike-ledgerbounds.md) |
| RPC `sendTransaction`, `getTransaction` | Sends the saved bytes, then looks them up by hash | [client.ts](packages/payonce/src/client.ts) |
| RPC simulation | Prepares the contract call, and finds a refusal before a fee is paid | [tx.ts](packages/payonce/src/tx.ts) |
| Horizon | Counts who was paid, apart from the library | [audit.mjs](chaos/audit/audit.mjs) |
| Friendbot | Funds the throwaway accounts of the demo | [accounts.mjs](chaos/accounts.mjs) |
| stellar.expert | Lets you open every transaction we name | [every run](https://payonce-lemon.vercel.app/app/runs/) |

## What only PayOnce does

This is the combination it brings. We do not say that nobody else has any one part: [tools near PayOnce, and when to choose them](docs/CLAIMS.md#where-it-fits).

- **It follows the payment, not the transaction.** One name covers every transaction that was ever built for it ([transitions.ts](packages/payonce/src/transitions.ts)).
- **It proves a transaction dead before replacing it,** by ledger number and not by a clock ([expiry run](evidence/live/expiry-2026-12-24T12-42-24-339Z.json)).
- **Two servers that share nothing still pay once,** because the contract holds the receipt ([race on testnet](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json)).
- **An AI agent gets the same protection,** with a cap and an approval ([agent run](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json)).
- **It shows where it fails.** We ran the setup it does not protect and published the double payments ([S5c](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md)).

## What the evidence shows

Each finding links to its data, and names the line of `npm run verify` that checks it again.

<!-- findings:start -->
1. **Bad replies do not cause a second payment.** With lost, false and slow replies, PayOnce paid 0 of 600 people more than once. The naive sender: 51 of 300. ([data](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md); check: `counts chaos S1`, `S2`, `S3`)
2. **Neither does a crash.** With 6 kills in the middle of its lists, PayOnce paid 0 of 200 more than once. The naive sender, killed 3 times: 25 of 100. ([data](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md); check: `counts chaos S4`)
3. **Nor does a crash inside a payment.** We killed the program at 10 named points, for example after sending and before saving the result: 10 of 10 paid once. ([data](evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json); check: `ledger, live/crash-recovery`)
4. **Two servers that do not know each other pay once, in receipt mode.** PayOnce: 0 of 100 paid more than once. The naive sender: 68 of 100. ([data](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md); check: `counts chaos S5b`)
5. **In classic mode they do not.** 5 of 100 were paid more than once. This is our documented limit. ([data](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md); check: `counts chaos S5c`)
6. **The contract stops the second payment, and that is not free.** The blocked duplicate moved no money and cost 9,296 stroops in fees (1 XLM is 10,000,000 stroops). ([data](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json); check: `ledger, live/race-receipt`)
7. **A new transaction is safe once the old one is proven dead.** After the first one expired, 2 of 2 paid once. ([data](evidence/live/expiry-2026-12-24T12-42-24-339Z.json); check: `ledger, live/expiry`)
8. **A reply can say "try later" after the money has moved.** We sent one signed payment 6 times. It landed once, and 2 of the 6 replies were `TRY_AGAIN_LATER`. ([data](evidence/spike-2026-12-23.md); check: [the transaction](https://stellar.expert/explorer/testnet/tx/87869726bffa90553620814977e5701f36035bfdcf22c046df039ec3f38f6ae8), by hand)
9. **An AI agent that repeats itself pays once.** The same tool call, sent 3 times, made 1 payment. ([data](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json); check: `counts live/mcp-agent`)
10. **Past double payments can be found from public history alone.** The account check found 234 of the 234 repeats that the naive sender made. ([data](evidence/live/check-account-2026-12-26T14-48-08-886Z.json); check: `counts live/check-account`)
<!-- findings:end -->

The pass rules were [written before the runs](evidence/PROTOCOL-chaos.txt). The naive sender's counts change from run to run, because they depend on timing.

## What PayOnce does on its own

It moves each payment through these states without help, also after a restart with `resume()`.

| Code | In plain words |
| --- | --- |
| `INTENT_SAVED` | The payment is written down. Nothing has been sent |
| `SIGNED` | A transaction is signed and saved, ready to send |
| `SENT` | It was sent. PayOnce is asking the ledger what became of it |
| `PROVEN_DEAD` | That transaction can never pay. A new one may be built |
| `CONFIRMED` | Paid. The proof is stored with it |
| `NEEDS_ATTENTION` | PayOnce stopped and tells you why, for example a missing trustline |
| `KeyConflict` | You used an old name for a different payment. Nothing was sent |
| `SpendCapExceeded` | The payment would pass your spending cap. Nothing was sent |
| `StoreBusy` | Other programs kept the store busy. Nothing was written, and it is safe to try again |
| `AlreadyPaid` | The contract's answer to a second payment. PayOnce reads the receipt and reports what it says |

**What it can never do:**

- Store your secret key. Your app signs.
- Take a payment back. Stellar payments are final.
- Pay on mainnet, unless you allow it and set a cap.
- Know that two different names mean the same payment.

## Security Lab

Each attack is a test with a name. `npm run test:attack` runs exactly these, on a pretend ledger, and ends with `SECURITY LAB OK`.

<!-- attacks:start -->
| Attack | Expected | Test |
| --- | --- | --- |
| Same key twice | The stored result comes back. Nothing is sent | [`R1`](packages/payonce/test/engine.test.ts) |
| Same key, different amount, recipient or asset | `KeyConflict`. Nothing is sent | [`F14`](packages/payonce/test/engine.test.ts) |
| Crash between sign and send | `resume()` sends the saved bytes. Paid once | [`F08`](packages/payonce/test/engine.test.ts) |
| Crash after send, before the result is saved | `resume()` finds the payment. Sent once, paid once | [`F09`](packages/payonce/test/engine.test.ts) |
| Two workers retry at once, one store | One pays, the other waits. Same result | [`F10`](packages/payonce/test/engine.test.ts) |
| Four processes race for one lock | Exactly one gets it | [`four processes racing for one lock: one gets it (F10)`](packages/payonce/test/store.test.ts) |
| Two servers retry at once, separate stores, receipt mode | One transaction pays. Both end `CONFIRMED` | [`F11`](packages/payonce/test/engine.test.ts) |
| The transaction expired and never landed | A new one is built only after the first is proven dead. Paid once | [`F06`](packages/payonce/test/engine.test.ts) |
| Not found, but not proven dead yet | No second transaction until it is missing twice, a ledger apart, after expiry | [`R4`](packages/payonce/test/engine.test.ts) |
| `TRY_AGAIN_LATER` after the payment landed | The reply is only a hint. Paid once | [`F02`](packages/payonce/test/engine.test.ts) |
| `DUPLICATE` for a payment that never arrived | It keeps looking the hash up. Paid once | [`F03`](packages/payonce/test/engine.test.ts) |
| The ledger says only "trapped" and hides `AlreadyPaid` | The receipt decides: found means paid, missing means try again. Paid once | [`F-10`](packages/payonce/test/engine.test.ts) |
| Random faults, crashes, stalls and racing workers | Every key lands at most once, in every seeded run | [`classic: every key lands at most once and every intent is final`, `receipt: every key lands at most once and every intent is final`](packages/payonce/test/fuzz.test.ts) |
<!-- attacks:end -->

Full test names, and the contract's own test: [docs/SECURITY-LAB.md](docs/SECURITY-LAB.md). Keys, trust and data: [SECURITY.md](SECURITY.md).

## Record so far

<!-- stats:start -->
**PayOnce: 1000 payments, 0 double payments, 0 missing**, through 6 process kills (scenarios S1, S2, S3, S4, S5a, S5b).

Over the whole run, a deliberately naive example (not any named project's code) made 700 payments and paid 234 of them more than once (244 extra payments; 1 missing).

Documented limit, S5c: two workers with separate stores in classic mode are not protected; 5 of 100 payments landed more than once. Use receipt mode or a shared store there.

Counted from Horizon alone, seed 20261225, 2026-12-24, testnet.

Result: PASS. Report: [chaos-2026-12-24T15-57-28-877Z.md](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md).
<!-- stats:end -->

![The runs page, with the full run, the quick run and the demo](docs/images/runs.webp)
*What this shows: every recorded run on the [live site](https://payonce-lemon.vercel.app/app/runs/), with the column for the setup we do not protect.*

<!-- tests:start -->
| Type | Passed | Command |
| --- | --- | --- |
| Unit: one part at a time, with a fake network, or none | 503 | `npm test` |
| Contract: Rust tests of the receipt contract | 9 | `npm run test:contract` |
| Integration: whole programs, local servers and real process kills, on a fake ledger | 227 | `npm test` |
| Attack and fuzz: the named attacks and the seeded fuzz | 31 | `npm test` |
| Live-script tests: the testnet scripts, run offline on a fake ledger | 26 | `npm test` |
| **All** | **796** |  |

From the recorded outputs of [`npm test`](evidence/runs/2026-12-28T23-06-30-765Z-test.txt) and [`npm run test:contract`](evidence/runs/2026-12-28T23-08-14-360Z-test-contract.txt), commit `b0d419b`. Every test counts once.
<!-- tests:end -->

These blocks are written by `npm run stats`. Every record, row by row: [docs/CLAIMS.md](docs/CLAIMS.md#receipts). All files: [evidence/README.md](evidence/README.md). All fees: [evidence/COSTS.md](evidence/COSTS.md).

## Also in the record, as they happened

- **Three recorded test runs failed, and we kept them.** [26 Dec, 14:32 UTC](evidence/runs/2026-12-26T14-32-50-182Z-test.txt): too many programs started at once (F-59). [26 Dec, 15:18](evidence/runs/2026-12-26T15-18-24-124Z-test.txt): our pretend server closed a connection too early (F-62). [26 Dec, 17:59](evidence/runs/2026-12-26T17-59-23-550Z-test.txt): a test transaction expired on a busy machine (F-64). All three were faults in the tests.
- **A real bug in the library, found on 28 Dec (F-65).** Two programs that opened a new store at the same moment could fail. No payment was lost or doubled. It is fixed, with a test. Our first fix failed the [type check](evidence/runs/2026-12-28T23-00-30-215Z-typecheck.txt), and we kept that too.
- **The unprotected setup did pay people twice.** Classic mode with two separate stores is [S5c in the full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md). Use receipt mode or one shared store.

Each F number is explained in [docs/DECISIONS.md](docs/DECISIONS.md). The longer story: [docs/HOW-WE-BUILT.md](docs/HOW-WE-BUILT.md).

## What is real, and what we do not claim

| Part | Status |
| --- | --- |
| Library, contract, account check, MCP server | **Real** code, run on testnet |
| Results above | **Testnet**, recorded, open to a new check |
| Lost, false and slow replies | **Simulated** on purpose, in front of the real testnet |
| Process kills | **Real** |
| `npm test`, `npm run test:attack`, every `--dry-run` | **Simulated** ledger. They test the logic only |
| Naive sender, payout console | **Simplified** examples of our own |

| Claim | Status |
| --- | --- |
| One key lands at most once through lost replies, false replies and crashes | SUPPORTED |
| Two servers with separate stores pay once in receipt mode | SUPPORTED |
| A second server never pays twice, in every setup | PARTIAL: not in classic mode with separate stores |
| Every payment also arrives | PARTIAL: none was missing in our runs; when unsure, PayOnce stops and says so |
| USDC and other issued assets on a real network | UNMEASURED: tested offline only |
| How often this happens to real projects | UNMEASURED |
| Mainnet, independent audit, npm package | NOT_CLAIMED |

Every claim with its proof: [docs/CLAIMS.md](docs/CLAIMS.md).

## Run it yourself

Needs Node 24. The contract tests also need Rust.

```bash
npm ci
npm run demo                 # both senders under the same faults, on testnet, about 7 minutes
npm run demo -- --dry-run    # the same on a pretend ledger, no network
npm run test:attack          # the Security Lab
npm run test:contract        # the contract's tests
npm run console:dry-run      # the payout app on a pretend ledger. Kill it while it pays
npm run site:build           # the site; then: npm start -w payonce-site
```

What can send, and what cannot:

- **Testnet is the default.** Mainnet is refused unless you set `allowMainnet: true` and a `spendCap`.
- **Without a key, only the demo and the command line's `chaos` send anything.** Both use throwaway testnet accounts.
- **The scripts in `scripts/live/` that pay** need `PAYER_SECRET`, which you set yourself.
- **The command line's `resume` and `deploy-receipt`** need a testnet key in `PAYONCE_SECRET`, and never write it.

## Limits and safety

- **Testnet only so far.** Nothing here has paid on mainnet, and every recorded payment was in XLM.
- **Classic mode needs one shared store.** Several workers on one SQLite file are safe. Separate stores need receipt mode.
- **Receipt mode costs more and is slower.** Compare the fees in [COSTS.md](evidence/COSTS.md) and the "Seconds" column of the [full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md).
- **Receipts do not live for ever.** The contract keeps one for [about 31 days](contracts/receipt/src/lib.rs), and PayOnce does not extend it.
- **A blocked duplicate still costs a fee.** It moves no money.
- **Servers forget old transactions.** An old unfinished payment is settled from its receipt, or ends as `NEEDS_ATTENTION`.
- **Large lists from one account are slow,** because one payment is in flight at a time.
- **A new name is a new payment.** If a person or an AI model asks again under another name, PayOnce pays again. The cap and the approval are for that.
- **A dependency warning.** `@stellar/stellar-sdk` 17.4.0 pins an `axios` version with [two](https://github.com/advisories/GHSA-6746-99mh-37fc) [advisories](https://github.com/advisories/GHSA-26pv-57r2-4g6r). PayOnce does not load it. To clear the warning in your app, copy the `overrides` entry from [package.json](package.json).

## Tech stack and layout

TypeScript on Node 24 with its built-in SQLite, Rust with soroban-sdk 30, `@stellar/stellar-sdk` 17.4.0, Next.js for the site.

| Folder | What is in it |
| --- | --- |
| [packages/payonce](packages/payonce) | The library, the command line and the tests |
| [packages/payonce-mcp](packages/payonce-mcp) | The MCP server for AI agents |
| [contracts/receipt](contracts/receipt) | The receipt contract |
| [chaos](chaos) | Faults, kills, the naive sender and the ledger count |
| [apps/site](apps/site), [apps/console](apps/console) | The site with the Lab, and the example payout app |
| [evidence](evidence/README.md) | Pass rules, reports and recorded output |

**Licence:** [MIT](LICENSE). **Author:** Samuel Oti. Built during Stellar Hacks: Full Orbit (14–29 Dec 2026).

**AI usage:** what AI did here, and how it was checked, is in [AI_USAGE.md](AI_USAGE.md). **Credits:** photo and fonts in [docs/CREDITS.md](docs/CREDITS.md). What comes next: [docs/ROADMAP.md](docs/ROADMAP.md).

# PayOnce

**Retry anything. Pay once.**

<!-- badges:start -->
[![CI](https://github.com/osodotsol/payonce/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/osodotsol/payonce/actions/workflows/ci.yml)
[![Tests: 940 passed](https://img.shields.io/badge/tests-940%20passed-brightgreen)](evidence/runs/2027-01-01T11-45-20-564Z-test.txt)
[![MIT License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
[![Network: Stellar testnet](https://img.shields.io/badge/network-Stellar%20testnet-lightgrey)](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU)
<!-- badges:end -->

**PayOnce makes sure nobody on Stellar gets paid twice by mistake.**

When an app sends money and the network goes quiet, the app can't tell whether the payment went through. Most apps just try again. Sometimes the first payment did land, so the same person is paid twice. Stellar payments can't be called back.

PayOnce gives every payment a name and checks Stellar's public record before sending anything again. If the payment already landed, it sends nothing. If it didn't, it sends it. If it can't tell, it stops and tells you instead of guessing.

**For developers:** a TypeScript library plus a small Soroban smart contract that keeps a receipt for each payment.

**Three ways to use it:**
1. **In your payout app:** salaries, freelancer payments, rewards, refunds.
2. **With an AI agent:** the agent can retry as often as it likes, and each payment still lands once.
3. **To check any Stellar account:** free, no key needed. See payments that look repeated.

## What that looks like

Say you're paying 10 people and your app crashes after paying 3. When you start it again, how does it know who was already paid? Guess wrong, and someone is paid twice or not at all. With PayOnce, it picks up where it stopped and pays only the other 7.

<!-- look:start -->
We did exactly that on Stellar testnet on 31 Dec 2026, 18:39 UTC. We killed our payout console when 3 of 10 people were paid, then started it again. Horizon, Stellar's public history, shows **10 of 10 paid exactly once**. Pressing **Pay all** again showed "10 already paid. 0 sent. 0 XLM moved." ([record](evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json), [one of the payments](https://stellar.expert/explorer/testnet/tx/c84f5b12c0e5594d172451265a1b43fb8b4b6ba66321cce36b854c0252a6cc82))
<!-- look:end -->

[Demo video (3:00)](https://youtu.be/Z8pEdWd1bHo) · [Live app](https://payonce-lemon.vercel.app) · [Watch it live](https://payonce-lemon.vercel.app/app/live/) · [Try it in 5 minutes](docs/WALKTHROUGH.md) · [Verify](https://payonce-lemon.vercel.app/app/verify/) · [Check any account](https://payonce-lemon.vercel.app/app/check/) · [Contract on stellar.expert](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU) · [For judges](JUDGES.md)

## What it has done so far

<!-- sofar:start -->
| What | Result | Proof |
| --- | --- | --- |
| The payout console, killed in the middle of a list and started again | **10 of 10 people paid exactly once.** Paying the list again sent 0 | [record](evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json), 31 Dec 2026, Stellar testnet |
| The same kill, paying in TUSD, a USDC-style test token we issued | **20 of 20 people paid exactly once,** with 20 on-chain receipts | [record](evidence/live/token-kill-2026-12-31T15-26-21-246Z.json), 31 Dec 2026, Stellar testnet |
| The demo on the final code | **PayOnce: 0 of 60 paid twice, 0 missing.** Our naive sender paid twice: 3 of 20 with 30% of replies lost, 7 of 20 with two servers and separate lists | [report](evidence/demo/chaos-2026-12-30T06-22-09-815Z.md), 30 Dec 2026, Stellar testnet |
| 1,000 payments under faults we caused on purpose, in the setups PayOnce protects | **0 paid twice, 0 missing.** This run is older than a change to the payment memo ([Limits](#limits-and-safety)) | [report](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), 24 Dec 2026, Stellar testnet |
| An AI agent sends the same tool call 3 times | **1 payment** | [record](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json), 26 Dec 2026, Stellar testnet |
| The account check reads the public history of our naive sender | **It found all 234 of 234 repeated payments** | [record](evidence/live/check-account-2026-12-26T14-48-08-886Z.json), 26 Dec 2026, Stellar testnet |
| Tests | **931 tests and 9 contract tests pass. 13 of 13 attacks are held off** | [tests](evidence/runs/2027-01-01T11-45-20-564Z-test.txt), [contract](evidence/runs/2027-01-01T11-45-20-618Z-test-contract.txt), [attacks](evidence/runs/2027-01-01T07-37-05-053Z-test-attack.txt), 1 Jan 2027, pretend ledger |
| CI builds the contract again from this source | **Same wasm hash as the deployed contract:** `90f71f4c…e92dd3` | [CI run 53105524364](https://github.com/osodotsol/payonce/actions/runs/53105524364), [record](evidence/reproducible-build.md), 1 Jan 2027. The contract is on Stellar testnet |
<!-- sofar:end -->

"Paid twice" means paid more than once. The [naive sender](chaos/naive/naive-sender.mjs) is ours, built to fail the way real retry code fails. Two servers with separate lists need [receipt mode](#how-it-works).

![PayOnce landing page: Retries happen. Double payments shouldn't.](docs/images/landing.webp)
*The [landing page](https://payonce-lemon.vercel.app), 1 Jan 2027.*

## Everything in the box

No row needs a key or a wallet of yours. Commands run in a clone, after `npm ci`. The contract build also needs Rust and the Stellar CLI.

<!-- box:start -->
| Feature | Who it's for | Try it | Proof | Network |
| --- | --- | --- | --- | --- |
| Library, classic mode | An app whose servers share one list of payments | `npm run demo`, or the [Quickstart](https://payonce-lemon.vercel.app/docs/#quickstart) | [demo](evidence/demo/chaos-2026-12-30T06-22-09-815Z.md), 30 Dec | Stellar testnet |
| Library, receipt mode | Servers that share nothing. The receipt contract refuses a second payment | `npm run demo`, or open the [receipt contract](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU) | [two servers race](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json), 24 Dec | Stellar testnet |
| Payout console | A developer who wants to see a payout app with PayOnce in it | `npm run console:testnet`. Without a network: `npm run console:dry-run` | [record](evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json), 31 Dec | Stellar testnet, or pretend ledger |
| MCP server | An AI agent that pays, and the person who approves it | [Set it up](docs/WALKTHROUGH.md#4-let-an-ai-agent-pay) with `scripts/mcp-settings.mjs`. Untested in Claude Desktop | [record](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json), 26 Dec | Stellar testnet |
| Account check on the site | Anybody who wonders whether an account paid twice | [Check an account](https://payonce-lemon.vercel.app/app/check/), press **Try an example** | [record](evidence/live/check-account-2026-12-26T14-48-08-886Z.json), 26 Dec | Stellar testnet |
| Account check from the command line | The same, for a real account | `npm run build`, then `node packages/payonce/dist/cli.js check-account <address> --network mainnet` | [the same rules on a sample](evidence/live/mainnet-scan-2026-12-31T15-34-38-097Z.json), 31 Dec | Mainnet, read-only |
| Live Lab | Anybody who wants to see it happen now | [Watch it live](https://payonce-lemon.vercel.app/app/live/), press **Start a live run** | [record](evidence/live/lab-hosted-2026-12-26T14-49-46-575Z.json), 26 Dec | Stellar testnet |
| Issued-token payouts | Payouts in a token such as USDC. Real USDC has not been paid | `npm run build`, then `node scripts/live/token-kill.mjs --dry-run` | [20 payments in our test token](evidence/live/token-kill-2026-12-31T15-26-21-246Z.json), 31 Dec | Stellar testnet. Dry run: pretend ledger |
| Mainnet scan | Anybody who asks how common repeated payments are | `npm run build`, then `node scripts/live/mainnet-scan.mjs`. No key. Ours took 12 minutes | [totals](evidence/live/mainnet-scan-2026-12-31T15-34-38-097Z.json), 31 Dec, [what they mean](docs/market-evidence.md#repeated-payments-on-mainnet-counted) | Mainnet, read-only |
| Security review | A developer who must trust the code | [Read the findings](docs/CLAIMS.md#findings-of-our-security-review) | [A critical bug, found and fixed](docs/DECISIONS.md#security-review-29-dec), [its tests](packages/payonce/test/engine.test.ts) | Pretend ledger |
| Security Lab | A developer who wants to attack it | `npm run test:attack` | [13 of 13 attacks held off](evidence/runs/2027-01-01T07-37-05-053Z-test-attack.txt) | Pretend ledger |
| Reproducible contract build | Anybody who asks what code is on the ledger | `stellar contract build --locked`, and compare the hash | [CI run 53105524364](https://github.com/osodotsol/payonce/actions/runs/53105524364), [record](evidence/reproducible-build.md) | Stellar testnet |
| `npm run verify`, and the Verify page | Anybody who does not want to believe us | `npm run verify`, or [Verify](https://payonce-lemon.vercel.app/app/verify/) in the browser | [recorded output](evidence/runs/2027-01-01T07-35-03-549Z-verify.txt) | Stellar testnet |
<!-- box:end -->

## For judges

Four clicks. No wallet, no keys, nothing to install.

1. [Watch it live](https://payonce-lemon.vercel.app/app/live/): press **Start a live run**. Two senders pay the same five people while replies get lost.
2. [Replay a crash](https://payonce-lemon.vercel.app/app/replay/): follow a payout that was killed in the middle of its list, payment by payment.
3. [Verify](https://payonce-lemon.vercel.app/app/verify/): press **Re-check the full run now**. Your own browser compares our largest run with Stellar's public server.
4. [Check an account](https://payonce-lemon.vercel.app/app/check/): press **Try an example**. You see the possible double payments of our naive sender.

What you should see at each step: [JUDGES.md](JUDGES.md). The rules of the hackathon, and where we meet them: [hackathon.md](hackathon.md).

<!-- criteria:start -->
| Criterion | What to look at | Proof |
| --- | --- | --- |
| **Working product** (30) | The [live site](https://payonce-lemon.vercel.app/) and its [live Lab](https://payonce-lemon.vercel.app/app/live/), `npm run console:testnet`, `npm run demo`, the [Verify page](https://payonce-lemon.vercel.app/app/verify/), and the [receipt contract](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU) on testnet. 1,000 payments under faults, in the setups it protects: 0 paid twice, 0 missing | [fault run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) · [console killed, 10 of 10 paid once](evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json) · [demo](evidence/demo/chaos-2026-12-30T06-22-09-815Z.md) |
| **Innovation** (25) | The receipt contract refuses a second payment on the ledger itself. A new transaction is built only when the old one is proven dead. AI agents get the same protection, with a cap and an approval. [What only PayOnce does](#what-only-payonce-does) | [two servers race, one pays](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json) · [proven dead, then paid once](evidence/live/expiry-2026-12-24T12-42-24-339Z.json) · [an agent repeats itself](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json) |
| **Market fit** (25) | Teams and apps that pay many people from code, and AI agents that pay. 11 public issues and pull requests in 10 Stellar projects. In a fixed sample of 73 busy mainnet accounts, read only, 63 had payments that look repeated. This is not a rate of double payments. Three ways to use it: library, MCP server, account check | [the issues](docs/market-evidence.md) · [mainnet sample, totals](evidence/live/mainnet-scan-2026-12-31T15-34-38-097Z.json) · [who it is for](#who-it-is-for) |
| **Code quality** (20) | 940 tests, TypeScript and Rust. 13 of 13 named attacks held off. CI builds the deployed contract again and compares the hash. Our security review found a critical bug; it is fixed, with tests. `npm run verify` counts all results again | [tests](evidence/runs/2027-01-01T11-45-20-564Z-test.txt) · [CI run 53105524364](https://github.com/osodotsol/payonce/actions/runs/53105524364) · [security review](docs/CLAIMS.md#findings-of-our-security-review) |
<!-- criteria:end -->

## The problem

Say you pay 40 people. After payment 23 your app hears nothing back. Did number 23 get the money?

Pay again, and if the first payment did land, number 23 is paid twice. Stellar payments cannot be called back. Skip number 23, and if it did not land, that person gets nothing.

A lost reply looks just like a failed payment. The money may have moved, and only the answer went missing.

This happens. We caught it on Stellar testnet on 23 Dec 2026: a payment had landed, we sent it again, and the network ended up answering `TRY_AGAIN_LATER`, which reads like "not sent yet" ([record](evidence/spike-2026-12-23.md), [transaction](https://stellar.expert/explorer/testnet/tx/87869726bffa90553620814977e5701f36035bfdcf22c046df039ec3f38f6ae8)).

[Other Stellar projects](docs/market-evidence.md) meet it too. One report was about [Stellar's own payment example](https://github.com/stellar/stellar-docs/issues/2963), since fixed.

So the reply cannot be what decides.

## The fix, in one sentence

PayOnce writes each payment down before it sends it, asks the public ledger what really happened, and makes a new transaction only when the old one can no longer land.

> **One payment key lands at most once on the ledger. A retry, crash or second server never pays twice, and the ledger decides, not the reply.**
>
> Two servers with separate stores need [receipt mode](#how-it-works). A *payment key* is the name you give a payment, such as `payroll-2026-12:emp-23`. You can ask for it as often as you like.

That is easy to say, so watch it happen.

## Watch it: a live run

In the [live Lab](https://payonce-lemon.vercel.app/app/live/), two senders pay the same five people on testnet. About half of the replies to a send are thrown away on purpose. One is [our deliberately naive sender](chaos/naive/naive-sender.mjs), built to fail the way real retry code fails. The other is PayOnce.

![Live run: the naive sender paid 3 of 5 people more than once, PayOnce paid 5 of 5 exactly once](docs/images/live-run.png)
*Live demo, 28 Dec 2026, 23:30 UTC, Stellar testnet: the naive sender paid 3 of 5 people more than once, PayOnce paid 5 of 5 exactly once. The site has a new look since.*

How often the naive sender pays twice changes from run to run. Lost replies are one kind of trouble. The next is worse: the whole app dies.

## The payout console

The [payout console](apps/console/README.md) is a small web app on your own computer: you load a list of people, press **Pay all**, and watch each payment. It is an example for developers, built on PayOnce's public API only.

![The payout console in the middle of a list, with a live feed of what happens to each payment](docs/images/console-paying.webp)
*Paying a list of 10, with 2 paid so far. Dry run on a pretend ledger, 1 Jan 2027.*

![The payout console after its process was killed and started again: "Found 7 unfinished payments from before"](docs/images/console-restart.webp)
*After a kill and a restart, it goes on with the 7 unfinished payments. Dry run on a pretend ledger, 1 Jan 2027.*

![The payout console after Pay all was pressed again: 10 already paid, 0 sent, 0 XLM moved](docs/images/console-again.webp)
*The same list paid again: 0 sent. Dry run on a pretend ledger, 1 Jan 2027.*

**Try it on Stellar testnet, with no key:** `npm run console:testnet`. It makes a throwaway payer and 10 people to pay. Stop it in the middle with Ctrl+C, then start it again with the command it printed: [every step](docs/WALKTHROUGH.md#2-pay-a-list-stop-it-in-the-middle-go-on).

### Killed after 5 of 20, step by step

<!-- kill:start -->
On 25 Dec 2026, from 13:06 to 13:10 UTC, our payout console had 20 people to pay on Stellar testnet. We killed it after 5. We started it again. It finished the list, and 20 of 20 people were paid once ([record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json)).

| Step | Ledger, and time (UTC) where recorded | Proof |
| --- | --- | --- |
| The accounts of the recipients are created | 6436072, 13:06:59 | [8270392c…](https://stellar.expert/explorer/testnet/tx/8270392ce4fd1bd22b075ce82adb77d68a0927c2720f8aa08d0727d5927206dc) |
| The console saves all 20 payments, then pays the first 5 | 6436076 to 6436080, 13:07:39 | [1](https://stellar.expert/explorer/testnet/tx/82327aa4c73eb1e791aa284a561ccc1f87264d33dfc520aa3d7399bdefefe191) · [2](https://stellar.expert/explorer/testnet/tx/0710829eaeabd8b64b24d1e1ae887d8d146ec0f90eaaa8eade463a826b23fa68) · [3](https://stellar.expert/explorer/testnet/tx/addaa2034cb8f0c1433b440cdf3b356f0715be9cc41e1175c90f0d6b0abd6af3) · [4](https://stellar.expert/explorer/testnet/tx/ad5daadd722e5442d5096469454d3201f5910453a008f9c058f54c0f78b0813c) · [5](https://stellar.expert/explorer/testnet/tx/01f7baddbcdc3c77f43c22151d118a318419d65874450ca441ca5d7e60361673) |
| **The console is killed** (`SIGKILL`). Its own file says 5 paid, 15 only saved | before 6436082 | [record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| The public ledger is counted: 5 of 20 paid | 6436082 | [record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| The console is started again. It goes on by itself and pays the other 15 | 6436087 to 6436113, 13:10:24 | [6](https://stellar.expert/explorer/testnet/tx/03eaf5ff97e4a743c38e762a60aff18b3b45b6489b95c8d101025823dee2598c) · [7](https://stellar.expert/explorer/testnet/tx/6d6a59e0224f60bd73ad5e69065370969a2e8b50db069d334eb954144aac722e) · [8](https://stellar.expert/explorer/testnet/tx/e6bfa44e2d8d3ce3f7a1ab0c14892377ac8571ea5280190e8584ec4a6b1a5ceb) · [9](https://stellar.expert/explorer/testnet/tx/485812841dbee43d4ed5eb8a8f7b011cc9d3aff25c3a1ca17a939e4f69e0102a) · [10](https://stellar.expert/explorer/testnet/tx/b6bf2c51f0f3c81402a73d36277ea0c93885436e510aeb5da34434b8530dfa48) · [11](https://stellar.expert/explorer/testnet/tx/6e418d96242326145ab5df0ab05a874a7495c64e816edeae268496c417bbacc9) · [12](https://stellar.expert/explorer/testnet/tx/e40d62311e1a55a8151f3786e1854e4946a16d539b0d2a2f8726b6d3a5c353bb) · [13](https://stellar.expert/explorer/testnet/tx/22a15cd17228918250456498d3e7455977127d5a9d0d0f3ea2b5db29311165c8) · [14](https://stellar.expert/explorer/testnet/tx/1975d5212ae7c92afe484bae3d3b265b6aa282019bda99893dd35b775c63646c) · [15](https://stellar.expert/explorer/testnet/tx/dc926391e06f44491d33cd6dbeda69df7f6bc5b6cbfca46e0373e1b9c575a759) · [16](https://stellar.expert/explorer/testnet/tx/84940b95b8b8482b77472e5feda8e667cf626a5e67925b38e31303424b6741c7) · [17](https://stellar.expert/explorer/testnet/tx/03880db9667ca610b801e7dc24ba46bb140aeaa5cd27656c2ca24dcc40bb2430) · [18](https://stellar.expert/explorer/testnet/tx/11ff57a7832eeb952fe942940dc3751d83080229a3970ea54a1a60bfea4b2b1b) · [19](https://stellar.expert/explorer/testnet/tx/77a980410973d0a48c43d91fab7e4f23c8cc1e44e4765c1d3c49985d6d4629fd) · [20](https://stellar.expert/explorer/testnet/tx/94a68b7df11f05afc56c0b83dbe4e3b88a317fe9c0b7630663f3161bd1829c91) |
| **Counted again: 20 of 20 paid once, 0 twice, 0 missing** | 6436115 | [record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
| The whole list is sent a second time. Still 20 of 20 paid once | 6436118 | [record](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) |
<!-- kill:end -->

![Replay of the killed payout: 20 saved, 5 paid at the kill, 15 after the restart, 20 counted](docs/images/replay-crash.webp)
*Recorded run, 25 Dec 2026, Stellar testnet. [Replay it](https://payonce-lemon.vercel.app/app/replay/).*

### The same kill, in a token

<!-- token:start -->
**The same kill, paid in an issued token.** On 31 Dec 2026, 15:26 UTC, the payout console paid 20 people on Stellar testnet in TUSD, a USDC-style test token we issued ([its contract](https://stellar.expert/explorer/testnet/contract/CBKMFELTPFW3DBSQJNTP7FBNDVT54SJOPROZ5ZJNSR7QVVEC5W6KFWQ3)). We killed it when 5 of 20 were paid, and started it again. Horizon shows 20 of 20 paid once, 0 twice, 0 missing. Sending the whole list again changed nothing, and the receipt contract holds 20 receipts ([record](evidence/live/token-kill-2026-12-31T15-26-21-246Z.json), check: `counts live/token-kill`).
<!-- token:end -->

All our kills of the console came between two payments. We also killed the program at named points inside a payment, and everybody was paid once ([record](evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json)).

Every one of these payments is public, so you can count them yourself.

## Check it yourself, no money, no keys

**In the browser:** open [Verify](https://payonce-lemon.vercel.app/app/verify/) and press **Re-check the full run now**. It can take up to a minute.

![The browser check ends in VERIFY OK](docs/images/verify-ok.webp)
*Live check, 1 Jan 2027: a browser counted our largest run again and compared every transaction with Horizon, Stellar's public server.*

**From a clone** (Node 24 and git):

```bash
git clone https://github.com/osodotsol/payonce.git
cd payonce
npm ci
npm test
npm run verify
```

`npm test` takes a few minutes and uses a pretend ledger. `npm run verify` reads Stellar testnet. A check that passes starts with `ok`, a `note` says what cannot be looked up, and the last line should be `VERIFY OK`. [Every line it prints](#what-the-evidence-shows).

To see the check fail, change one character in a file in `evidence/` and run `npm run verify -- --offline`.

Now put it to work, in one of three ways.

## Use it your way

### 1. A library in your payout app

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

**Run it now, with no key.** `npm run example:pay-twice` makes two new testnet accounts, asks for the same payment twice, and counts on Horizon. The code is short enough to copy: [examples/pay-twice.mjs](examples/pay-twice.mjs). Our run on Stellar testnet, 1 Jan 2027 ([record](evidence/runs/2027-01-01T11-43-57-886Z-example-pay-twice.txt), [the payment](https://stellar.expert/explorer/testnet/tx/c3d66bcdabb161c7be9eae9694aac32bcd3221db1d2a7d660efada951904a6da)):

```text
3. Pay 1 XLM: CONFIRMED
4. Same payment again: already paid. Nothing sent.
5. Horizon: 1 payment to the recipient
```

Build it from this repo with `npm run build`. It is not on npm. The [Quickstart](https://payonce-lemon.vercel.app/docs/#quickstart) has every step, and the [payout console](#the-payout-console) is an app built on it.

![The Quickstart in the docs: clone, build, and the first payment](docs/images/docs-quickstart.webp)
*The [Quickstart](https://payonce-lemon.vercel.app/docs/#quickstart), 1 Jan 2027.*

### 2. An MCP server, so AI agents pay safely

MCP is the common way to give an AI agent tools. If the agent repeats a tool call, the payment still lands once. Each run has a spending cap, and new payments can wait for your approval. [Set it up](docs/WALKTHROUGH.md#4-let-an-ai-agent-pay), or read [its README](packages/payonce-mcp/README.md).

![Connect an agent: the settings for the MCP server](docs/images/connect-agent.webp)
*The [settings page](https://payonce-lemon.vercel.app/app/agent/), 1 Jan 2027. The server passed on Stellar testnet with an MCP client on 26 Dec 2026 ([record](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json)).*

### 3. A free check for possible double payments on any account

This is the account check. Paste an address: it needs no key and cannot send anything. The [web page](https://payonce-lemon.vercel.app/app/check/) reads testnet. The command line reads mainnet too: `npm run build`, then `node packages/payonce/dist/cli.js check-account <address> --network mainnet`.

![Check an account: 21 possible duplicates found on an account of our naive sender](docs/images/check-account.webp)
*Live from Horizon, 1 Jan 2027, Stellar testnet: 21 possible duplicates on one account of our naive sender, each with its transactions.*

Whichever way you choose, the promise is the same. Here is who needs it.

## Who it is for

- **A team or app that pays many people from code,** in XLM or in an issued asset such as USDC: payroll, rewards, refunds.
- **An AI agent that pays,** and may repeat itself.
- **Anybody who sent payments from Stellar already,** and wonders whether one went out twice.

<!-- market:start -->
The demand is public: [11 public issues and pull requests in 10 Stellar projects](docs/market-evidence.md) are about retries and repeated payments.

In a fixed sample of 73 busy mainnet accounts, read only on 31 Dec 2026, 63 had payments that look repeated ([totals](evidence/live/mainnet-scan-2026-12-31T15-34-38-097Z.json), [method](docs/market-evidence.md#repeated-payments-on-mainnet-counted)). This is not a rate of double payments: the sample is busy accounts only, and bots, exchanges, airdrops and recurring pay look the same.
<!-- market:end -->

If one of these is you, here is what happens inside.

## Under the hood

### How it works

**Classic mode** sends an ordinary Stellar payment, and your own store of saved payments prevents the second one. **Receipt mode** pays through a small contract on Stellar that keeps a receipt for each payment name and refuses a second one.

1. **You name the payment.** The name (the *key*) stands for one recipient, one asset and one amount.
2. **PayOnce saves it, then sends it.** A crash can never lose track of money that is on its way.
3. **It asks the ledger.** Every transaction has a fingerprint (its *hash*), which can be looked up.
4. **It resends the same transaction,** or replaces one that is proven dead.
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

### The rules that stop a second payment

- **One name, one payment.** The same key with another recipient, asset or amount is refused with `KeyConflict`.
- **One payment in flight per payer.** Two transactions from one account never compete.
- **A lock, checked again.** Only one worker acts on a payment, and it checks its lock again before every change of state.
- **The contract refuses.** In receipt mode a second payment with the same key fails with `AlreadyPaid` and moves no money.
- **Never rebuild too early.** While the old transaction can still land, no new one is built.
- **Only the ledger ends a payment.** A reply never marks it as paid or as failed.

All rules and failure cases: [docs/PLAN.md](docs/PLAN.md). Every allowed change of state: [transitions.ts](packages/payonce/src/transitions.ts).

### How Stellar is used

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

### What only PayOnce does

It is the combination that sets PayOnce apart. [Tools near it, and when to choose them](docs/CLAIMS.md#where-it-fits).

- **It follows the payment, not the transaction.** One name covers every transaction that was ever built for it ([transitions.ts](packages/payonce/src/transitions.ts)).
- **It proves a transaction dead before replacing it,** by ledger number and not by a clock ([expiry run](evidence/live/expiry-2026-12-24T12-42-24-339Z.json)).
- **Two servers that share nothing still pay once** in receipt mode, because the contract holds the receipt ([race on testnet](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json)).
- **An AI agent gets the same protection,** with a cap and an approval ([agent run](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json)).
- **It measures its own limit** and publishes the result ([S5c](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md)).

### What the evidence shows

Each finding links to its data, and names the line of `npm run verify` that checks it again.

<!-- findings:start -->
1. **Bad replies do not cause a second payment.** With lost, false and slow replies, PayOnce paid 0 of 600 people more than once. The naive sender: 51 of 300. ([data](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md); check: `counts chaos S1`, `S2`, `S3`)
2. **Neither does a crash.** With 6 kills in the middle of its lists, PayOnce paid 0 of 200 more than once. The naive sender, killed 3 times: 25 of 100. ([data](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md); check: `counts chaos S4`)
3. **Nor does a crash inside a payment.** We killed the program at 10 named points, for example after sending and before saving the result: 10 of 10 paid once. ([data](evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json); check: `ledger, live/crash-recovery`)
4. **Two servers that do not know each other pay once, in receipt mode.** PayOnce: 0 of 100 paid more than once. The naive sender: 68 of 100. ([data](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md); check: `counts chaos S5b`)
5. **The contract stops the second payment.** The blocked duplicate moved no money and cost 9,296 stroops in fees (1 XLM is 10,000,000 stroops). ([data](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json); check: `ledger, live/race-receipt`)
6. **A new transaction is safe once the old one is proven dead.** After the first one expired, 2 of 2 paid once. ([data](evidence/live/expiry-2026-12-24T12-42-24-339Z.json); check: `ledger, live/expiry`)
7. **A reply can say "try later" after the money has moved.** We sent one signed payment 6 times. It landed once, and 2 of the 6 replies were `TRY_AGAIN_LATER`. ([data](evidence/spike-2026-12-23.md); check: [the transaction](https://stellar.expert/explorer/testnet/tx/87869726bffa90553620814977e5701f36035bfdcf22c046df039ec3f38f6ae8), by hand)
8. **An AI agent that repeats itself pays once.** The same tool call, sent 3 times, made 1 payment. ([data](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json); check: `counts live/mcp-agent`)
9. **Past double payments can be found from public history alone.** The account check found 234 of the 234 repeats that the naive sender made. ([data](evidence/live/check-account-2026-12-26T14-48-08-886Z.json); check: `counts live/check-account`)
<!-- findings:end -->

The pass rules were [written before the runs](evidence/PROTOCOL-chaos.txt).

And this is what the check prints. The number of files in the first line grows as we add recorded runs.

<!-- verify:start -->
<details>
<summary><b>What <code>npm run verify</code> prints, every line</b> (from a recorded run)</summary>

```text
ok    checksums: 250 files in evidence/SHA256SUMS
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
      demo/chaos-2026-12-30T06-22-09-815Z.json, result PASS
ok    counts demo S1 naive: 20 payments, 17 once, 3 more than once, 0 missing
ok    counts demo S1 classic: 20 payments, 20 once, 0 more than once, 0 missing
ok    counts demo S1 receipt: 20 payments, 20 once, 0 more than once, 0 missing
ok    counts demo S5b naive: 20 payments, 13 once, 7 more than once, 0 missing
ok    counts demo S5b receipt: 20 payments, 20 once, 0 more than once, 0 missing
ok    the demo report's manifest is complete and fits it
ok    the demo report's verdict fits its counts
      demo/chaos-2026-12-29T07-51-59-950Z.json, result PASS
ok    counts demo S1 naive: 20 payments, 17 once, 3 more than once, 0 missing
ok    counts demo S1 classic: 20 payments, 20 once, 0 more than once, 0 missing
ok    counts demo S1 receipt: 20 payments, 20 once, 0 more than once, 0 missing
ok    counts demo S5b naive: 20 payments, 3 once, 17 more than once, 0 missing
ok    counts demo S5b receipt: 20 payments, 20 once, 0 more than once, 0 missing
ok    the demo report's manifest is complete and fits it
ok    the demo report's verdict fits its counts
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
ok    counts live/console-testnet-2026-12-31T17-50-30-051Z.json: the run ended before its counts
ok    counts live/console-testnet-2026-12-31T18-04-02-578Z.json: the run ended before its counts
ok    counts live/console-testnet-2026-12-31T18-13-50-185Z.json: the run ended before its counts
ok    counts live/console-testnet-2026-12-31T18-36-42-967Z.json: the run ended before its counts
ok    counts live/console-testnet-2026-12-31T18-39-12-752Z.json: 10 payments, 10 once, 0 more than once, 0 missing; 3 landed before the restart; our own run of console:testnet
ok    counts live/lab-hosted-2026-12-26T14-49-46-575Z.json: naive 5 payments, 4 once, 1 more than once, 0 missing; PayOnce 5 payments, 5 once, 0 more than once, 0 missing
ok    counts live/mainnet-scan-2026-12-31T15-34-38-097Z.json: mainnet, 73 accounts scanned: 63 with a strong possible duplicate, 1 with only weak ones, 9 with none
ok    counts live/mcp-agent-2026-12-26T14-48-52-735Z.json: the same call answered 3 times, 1 payment
ok    counts live/token-kill-2026-12-30T06-31-26-875Z.json: the run ended before its counts
ok    counts live/token-kill-2026-12-31T15-26-21-246Z.json: 20 payments, 20 once, 0 more than once, 0 missing; 5 landed before the restart; all in TUSD, our test token
ok    ledger, reports/chaos-2026-12-24T15-57-28-877Z.json: 2056 transactions, same result and ledger on Horizon
ok    ledger, reports/chaos-2026-12-24T15-57-28-877Z.json: no payment by its 30 payers was left out
ok    ledger, demo/chaos-2026-12-30T06-22-09-815Z.json: 115 transactions, same result and ledger on Horizon
ok    ledger, demo/chaos-2026-12-30T06-22-09-815Z.json: no payment by its 60 payers was left out
ok    ledger, demo/chaos-2026-12-29T07-51-59-950Z.json: 125 transactions, same result and ledger on Horizon
ok    ledger, demo/chaos-2026-12-29T07-51-59-950Z.json: no payment by its 60 payers was left out
ok    ledger, demo/chaos-2026-12-24T18-25-08-448Z.json: 109 transactions, same result and ledger on Horizon
ok    ledger, demo/chaos-2026-12-24T18-25-08-448Z.json: no payment by its 60 payers was left out
ok    ledger, live/check-account-2026-12-26T14-48-08-886Z.json: 478 transactions
ok    ledger, live/console-kill-2026-12-25T13-06-56-544Z.json: 21 transactions
ok    ledger, live/console-testnet-2026-12-31T17-50-30-051Z.json: the run failed before its first payment, and Horizon shows only the transaction that made its accounts
ok    ledger, live/console-testnet-2026-12-31T18-04-02-578Z.json: the run failed before its first payment, and Horizon shows only the transaction that made its accounts
ok    ledger, live/console-testnet-2026-12-31T18-13-50-185Z.json: 1 transactions
note  live/console-testnet-2026-12-31T18-36-42-967Z.json ended before Friendbot made its payer, so there is no account to look up here
ok    ledger, live/console-testnet-2026-12-31T18-39-12-752Z.json: 11 transactions
ok    ledger, live/crash-recovery-2026-12-24T12-45-03-530Z.json: 10 transactions
ok    ledger, live/expiry-2026-12-24T12-42-24-339Z.json: 2 transactions, and 2 expired ones that never landed
ok    ledger, live/lab-hosted-2026-12-26T14-49-46-575Z.json: 12 transactions
note  live/mainnet-scan-2026-12-31T15-34-38-097Z.json publishes totals without accounts, so there is nothing to look up here; node scripts/live/mainnet-scan.mjs counts again
ok    ledger, live/mcp-agent-2026-12-26T14-48-52-735Z.json: 1 transactions
ok    ledger, live/proxy-faults-2026-12-24T12-56-12-060Z.json: 10 transactions
ok    ledger, live/race-receipt-2026-12-24T12-44-17-807Z.json: 3 transactions
ok    ledger, live/smoke-classic-2026-12-24T11-17-44-716Z.json: 1 transactions
ok    ledger, live/smoke-failed-2026-12-24T11-25-30-736Z.json: 1 transactions
ok    ledger, live/smoke-receipt-2026-12-24T11-25-09-126Z.json: 1 transactions
ok    ledger, live/token-kill-2026-12-30T06-31-26-875Z.json: the run failed before it sent anything, and Horizon shows no transaction by the payer during it
ok    ledger, live/token-kill-2026-12-31T15-26-21-246Z.json: 27 transactions
ok    recount, live/console-kill-2026-12-25T13-06-56-544Z.json: Horizon lists the same payments for each of the 20 recipients, and no other transaction by the payer
ok    recount, live/console-testnet-2026-12-31T18-39-12-752Z.json: Horizon lists the same payments for each of the 10 recipients, and no other transaction by the payer
ok    recount, live/lab-hosted-2026-12-26T14-49-46-575Z.json: Horizon lists the same payments of both senders for each of the 5 recipients
ok    recount, live/mcp-agent-2026-12-26T14-48-52-735Z.json: Horizon shows that one payment, and nothing else by the payer during the run
ok    recount, live/token-kill-2026-12-31T15-26-21-246Z.json: Horizon lists the same payments for each of the 20 recipients, and no other transaction by the payer
VERIFY OK
```

Copied from [this recorded run](evidence/runs/2027-01-01T07-35-03-549Z-verify.txt).

</details>
<!-- verify:end -->

### What PayOnce does on its own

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

### Security Lab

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

## The honest part

### Record so far

The [first table](#what-it-has-done-so-far) has PayOnce's own results. This is the rest.

<!-- stats:start -->
Over the whole run, our deliberately naive sender made 700 payments and paid 234 of them more than once (244 extra payments; 1 missing).

Counted from Horizon alone, seed 20261225, 2026-12-24, testnet.

Result: PASS. Report: [chaos-2026-12-24T15-57-28-877Z.md](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md).
<!-- stats:end -->

<!-- kills:start -->
**Programs killed on purpose, PayOnce side:** 6 in the [full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), 10 [inside a single payment](evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json), and 3 times the payout console ([payout console](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json), [paying in a token](evidence/live/token-kill-2026-12-31T15-26-21-246Z.json), [our run of console:testnet](evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json)). Everybody was paid once.

The 1,000 payments of the first table are the full run's scenarios S1, S2, S3, S4, S5a, S5b.
<!-- kills:end -->

![The runs page, with the full run, the quick run and the three demos](docs/images/runs.webp)
*The Runs page, 1 Jan 2027, with recorded runs of 24 to 30 Dec 2026 on Stellar testnet. [Open every payment](https://payonce-lemon.vercel.app/app/runs/).*

<!-- tests:start -->
| Type | Passed | Command |
| --- | --- | --- |
| Unit: one part at a time, with a fake network, or none | 612 | `npm test` |
| Contract: Rust tests of the receipt contract | 9 | `npm run test:contract` |
| Integration: whole programs, local servers and real process kills, on a fake ledger | 246 | `npm test` |
| Attack and fuzz: the named attacks and the seeded fuzz | 31 | `npm test` |
| Live-script tests: the testnet scripts, run offline on a fake ledger | 42 | `npm test` |
| **All** | **940** |  |

From the recorded outputs of [`npm test`](evidence/runs/2027-01-01T11-45-20-564Z-test.txt) and [`npm run test:contract`](evidence/runs/2027-01-01T11-45-20-618Z-test-contract.txt), commit `6e397ce`. Every test counts once.
<!-- tests:end -->

These blocks are written by `npm run stats`. Every record, row by row: [docs/CLAIMS.md](docs/CLAIMS.md#receipts). All files: [evidence/README.md](evidence/README.md). All fees: [evidence/COSTS.md](evidence/COSTS.md).

### Also in the record, as they happened

- **Three recorded test runs failed on 26 Dec, and they are in the record.** [26 Dec, 14:32 UTC](evidence/runs/2026-12-26T14-32-50-182Z-test.txt): too many programs started at once (F-59). [26 Dec, 15:18](evidence/runs/2026-12-26T15-18-24-124Z-test.txt): our pretend server closed a connection too early (F-62). [26 Dec, 17:59](evidence/runs/2026-12-26T17-59-23-550Z-test.txt): a test transaction expired on a busy machine (F-64). All three were faults in the tests.
- **A real bug in the library, found on 28 Dec (F-65).** Two programs that opened a new store at the same moment could fail. No payment was lost or doubled. It is fixed, with a test. The first fix failed the [type check](evidence/runs/2026-12-28T23-00-30-215Z-typecheck.txt); the second passed.
- **The first live token payout stopped before it began.** [30 Dec, 06:31 UTC](evidence/live/token-kill-2026-12-30T06-31-26-875Z.json): FAIL. Its first network call ended in `fetch failed`. No transaction was sent, so it shows nothing about the payout itself. The next run, on 31 Dec, [passed](#the-same-kill-in-a-token). Our own checks were not ready for a report without a transaction, so one [`npm test`](evidence/runs/2026-12-31T15-16-26-308Z-test.txt) and one [`verify`](evidence/runs/2026-12-31T15-16-26-351Z-verify.txt) failed on it on 31 Dec. Both are fixed: `verify` now asks Horizon whether the payer sent anything during such a run.
- **Our run of `npm run console:testnet` passed at the fifth try.** All on 31 Dec. [17:50 UTC](evidence/live/console-testnet-2026-12-31T17-50-30-051Z.json): we chose a port that browsers block, so nothing reached the console. [18:04](evidence/live/console-testnet-2026-12-31T18-04-02-578Z.json): its first network call failed, and it gave up at once; now it asks five times. [18:13](evidence/live/console-testnet-2026-12-31T18-13-50-185Z.json): on a slow network our own time limit stopped the run after the kill, with 3 of 10 paid and nobody twice. [18:36](evidence/live/console-testnet-2026-12-31T18-36-42-967Z.json): Friendbot could not be reached, so there was no account to pay from. [18:39](evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json): PASS, 10 of 10 paid once.
- **`npm run example:pay-twice` passed at the third try, on 1 Jan.** In the [first](evidence/runs/2027-01-01T11-36-04-955Z-example-pay-twice.txt) and the [second](evidence/runs/2027-01-01T11-40-57-507Z-example-pay-twice.txt), Friendbot could not be reached, so there was no account to pay from. Node gives each address 0.25 seconds to connect, which was too short on our slow network. The example now allows 5 seconds. The [third](evidence/runs/2027-01-01T11-43-57-886Z-example-pay-twice.txt) passed.

Each F number is explained in [docs/DECISIONS.md](docs/DECISIONS.md). The longer story: [docs/HOW-WE-BUILT.md](docs/HOW-WE-BUILT.md).

### What is real, and what we do not claim

| Part | Status |
| --- | --- |
| Library, contract, account check, MCP server | **Real** code, run on testnet |
| Results above | **Testnet**, recorded, open to a new check |
| Lost, false and slow replies | **Simulated** on purpose, in front of the real testnet |
| Process kills | **Real** |
| `npm test`, `npm run test:attack`, every `--dry-run` | **Simulated** ledger, to test the logic |
| Naive sender, payout console | **Simplified** examples |

| Claim | Status |
| --- | --- |
| One key lands at most once through lost replies, false replies and crashes | SUPPORTED |
| Two servers with separate stores pay once in receipt mode | SUPPORTED |
| A second server never pays twice, in every setup | PARTIAL: not in classic mode with separate stores |
| Every payment also arrives | PARTIAL: none was missing in our runs; when unsure, PayOnce stops and says so |
| `CONFIRMED` means that this very payment was made | SUPPORTED: every transaction carries the key of its payment |
| A payout in an issued asset, on testnet | SUPPORTED: one run, in TUSD, a USDC-style test token we issued |
| Real USDC | UNMEASURED |
| How often this happens to real projects | UNMEASURED |
| Mainnet, independent audit, npm package | NOT_CLAIMED |

Every claim with its proof: [docs/CLAIMS.md](docs/CLAIMS.md).

## How to run

- **Start the demo without a key:** `npm run console:testnet`, after `npm ci`. It makes a list of 10 people to pay on Stellar testnet.
- **No environment variables needed.** `PAYER_SECRET` is only for the scripts in `scripts/live/`.
- **What to press and what you should see:** [the walkthrough](docs/WALKTHROUGH.md).

Needs Node 24. The contract tests also need Rust. The walkthrough has five journeys of 1 to 5 minutes, with no key and no wallet.

```bash
npm ci
npm run demo                 # both senders under the same faults, on testnet, 7 to 10 minutes
npm run demo -- --dry-run    # the same on a pretend ledger, no network
npm run example:pay-twice    # the library in one file: one payment, asked for twice, on testnet. No key needed
npm run test:attack          # the Security Lab
npm run test:contract        # the contract's tests
npm run console:dry-run      # the payout app on a pretend ledger. Kill it while it pays
npm run console:testnet      # the same on testnet, with a new payer and 10 people. No key needed
npm run site:build           # the site; then: npm start -w payonce-site
```

What can send, and what cannot:

- **Testnet is the default.** Mainnet is refused unless you set `allowMainnet: true` and a `spendCap`.
- **Without a key, only the demo, `console:testnet`, `example:pay-twice` and the command line's `chaos` send anything.** All use throwaway testnet accounts.
- **The scripts in `scripts/live/` that pay** need `PAYER_SECRET`, which you set yourself.
- **The command line's `resume` and `deploy-receipt`** need a testnet key in `PAYONCE_SECRET`, and never write it.

## Limits and safety

- **Every payment here ran on Stellar testnet.** Nothing has paid on mainnet; the count there only read. There is no npm package and no independent audit yet.
- **Classic mode needs one shared store.** Several workers on one SQLite file are safe. Separate stores need receipt mode.
<!-- limit:start -->
- **Classic mode with two separate stores can pay twice.** Measured: 5 of 100 paid more than once ([S5c](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), check: `counts chaos S5c`).
- **The full run is older than the newest change.** Since 30 Dec a classic payment carries its key as a memo ([F-66](docs/DECISIONS.md#security-review-29-dec)). On testnet, the [demo of 30 Dec 2026](evidence/demo/chaos-2026-12-30T06-22-09-815Z.md) covers it with 20 of 20 classic payments paid once; the [full run of 24 Dec](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) came before it.
- **Real USDC has not been paid.** One recorded run used TUSD, a USDC-style test token we issued ([record](evidence/live/token-kill-2026-12-31T15-26-21-246Z.json)). Every other recorded payment was in XLM.
<!-- limit:end -->
- **PayOnce cannot add a memo of yours.** Do not pay an exchange address that needs one: in classic mode the memo holds the payment's key.
- **The key of a classic payment is public, as a hash.** Somebody who guesses a payment's name and your namespace can check the guess on the ledger. The name itself is not shown.
- **The account check finds possible duplicates.** It cannot know what was intended: a monthly salary looks the same.
- **The MCP server is tested with an MCP client.** Chat apps such as Claude Desktop are untested.
- **The naive sender's counts depend on timing,** so they change from run to run.
- **The number of teams with this problem is unmeasured.** The [public reports](docs/market-evidence.md) do not say that anybody lost money, and the count on mainnet does not say that any repeat was a mistake.
- **Testnet is reset from time to time.** After a reset the old transactions are gone, and `npm run verify` can only check files and counts (`--offline`).
- **Receipt mode costs more and is slower.** Compare the fees in [COSTS.md](evidence/COSTS.md) and the "Seconds" column of the [full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md).
- **Receipts do not live for ever.** On testnet the contract's storage keeps one for [about 7 days](evidence/receipt-lifetime.md), and PayOnce does not extend it. The contract itself has a lifetime too, and whoever runs it has to extend it. Ours is [extended](evidence/receipt-lifetime.md) until about 30 Jan 2027.
- **A blocked duplicate still costs a fee.** It moves no money.
- **Servers forget old transactions.** An old unfinished payment is settled from its receipt, or ends as `NEEDS_ATTENTION`.
- **Large lists from one account are slow,** because one payment is in flight at a time. More speed needs more paying accounts.
- **A new name is a new payment.** If a person or an AI model asks again under another name, PayOnce pays again. The cap and the approval are for that.
- **A dependency warning.** `@stellar/stellar-sdk` 17.4.0 pins an `axios` version with [two](https://github.com/advisories/GHSA-6746-99mh-37fc) [advisories](https://github.com/advisories/GHSA-26pv-57r2-4g6r). PayOnce does not load it. To clear the warning in your app, copy the `overrides` entry from [package.json](package.json).

## Tech stack and layout

TypeScript on Node 24 with its built-in SQLite, Rust with soroban-sdk 30, `@stellar/stellar-sdk` 17.4.0, Next.js for the site, Vitest for the tests, GitHub Actions for CI.

| Folder | What is in it |
| --- | --- |
| [packages/payonce](packages/payonce) | The library, the command line and the tests |
| [packages/payonce-mcp](packages/payonce-mcp) | The MCP server for AI agents |
| [contracts/receipt](contracts/receipt) | The receipt contract |
| [examples](examples) | The library in one short file, to copy |
| [chaos](chaos) | Faults, kills, the naive sender and the ledger count |
| [apps/site](apps/site), [apps/console](apps/console) | The site with the Lab, and the example payout app |
| [evidence](evidence/README.md) | Pass rules, reports and recorded output |

**Licence:** [MIT](LICENSE). **Author:** Samuel Oti. Built during Stellar Hacks: Full Orbit (14 Dec 2026 to 1 Jan 2027).

**Credits:** photo and fonts in [docs/CREDITS.md](docs/CREDITS.md). What comes next: [docs/ROADMAP.md](docs/ROADMAP.md).

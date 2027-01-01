# For judges: check it yourself

**[Demo video (3:00)](https://youtu.be/Z8pEdWd1bHo)**

> **One payment key lands at most once on the ledger. A retry, crash or second server never pays twice, and the ledger decides, not the reply.**

Two servers with separate stores need receipt mode ([limits](#limits)). A *payment key* is the name you give a payment.

PayOnce is a TypeScript library plus a Soroban receipt contract for apps and AI agents that pay on Stellar. Three ways to use it:

1. **A library in your payout app.** See it work: [Watch it live](https://payonce-lemon.vercel.app/app/live/).
2. **An MCP server, so AI agents pay safely.** See the settings: [Connect an agent](https://payonce-lemon.vercel.app/app/agent/).
3. **A free check for possible double payments on any account.** Try it: [Check an account](https://payonce-lemon.vercel.app/app/check/).

Say you pay 10 people from your app, and it dies after 3. Start the list again, and a wrong guess pays somebody twice, or not at all. PayOnce pays only the other 7.

<!-- look:start -->
We did exactly that on Stellar testnet on 31 Dec 2026, 18:39 UTC. We killed our payout console when 3 of 10 people were paid, then started it again. Horizon, Stellar's public history, shows **10 of 10 paid exactly once**. Pressing **Pay all** again showed "10 already paid. 0 sent. 0 XLM moved." ([record](evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json), [one of the payments](https://stellar.expert/explorer/testnet/tx/c84f5b12c0e5594d172451265a1b43fb8b4b6ba66321cce36b854c0252a6cc82))
<!-- look:end -->

## The 3-minute path

You need a browser. No wallet, no key, no real money.

1. **Open [Watch it live](https://payonce-lemon.vercel.app/app/live/) and press Start a live run.** It makes new payments on Stellar testnet;
   [our recorded run of it](evidence/live/lab-hosted-2026-12-26T14-49-46-575Z.json) took less than a minute. **You should see** "With PayOnce" with 5 of 5 paid
   exactly once, and 0 paid twice. "Without PayOnce" is our deliberately naive sender, and it often pays somebody again. The page marks every run
   Live or Recorded.
2. **Open [Replay a crash](https://payonce-lemon.vercel.app/app/replay/).** **You should see** a payout console that was killed and started again, and the
   whole list paid once. Recorded run, 25 Dec 2026, Stellar testnet.
3. **Open [Verify](https://payonce-lemon.vercel.app/app/verify/) and press Re-check the full run now.** **You should see** `VERIFY OK` after up to a
   minute. Your browser asks Stellar's public server directly.
   Every recorded payment, with its transaction: [Runs](https://payonce-lemon.vercel.app/app/runs/). Both pages are for judges: the site's menu does not list them.
4. **Open [Check an account](https://payonce-lemon.vercel.app/app/check/) and press Try an example.** **You should see** a list of *possible duplicates* on an account of
   our naive sender, with every transaction.
   The page reads testnet. The command line reads mainnet too ([how](README.md#use-it-your-way)).

## Everything in the box

No row needs a key or a wallet of yours. Commands run in a clone, after `npm ci`. Who each part is for: [README](README.md#everything-in-the-box).

<!-- box:start -->
| Feature | Try it | Proof | Network |
| --- | --- | --- | --- |
| Library, classic mode | `npm run demo`, or the [Quickstart](https://payonce-lemon.vercel.app/docs/#quickstart) | [demo](evidence/demo/chaos-2026-12-30T06-22-09-815Z.md), 30 Dec | Stellar testnet |
| Library, receipt mode | `npm run demo`, or open the [receipt contract](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU) | [two servers race](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json), 24 Dec | Stellar testnet |
| Payout console | `npm run console:testnet`. Without a network: `npm run console:dry-run` | [record](evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json), 31 Dec | Stellar testnet, or pretend ledger |
| MCP server | [Set it up](docs/WALKTHROUGH.md#4-let-an-ai-agent-pay) with `scripts/mcp-settings.mjs`. Untested in Claude Desktop | [record](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json), 26 Dec | Stellar testnet |
| Account check on the site | [Check an account](https://payonce-lemon.vercel.app/app/check/), press **Try an example** | [record](evidence/live/check-account-2026-12-26T14-48-08-886Z.json), 26 Dec | Stellar testnet |
| Account check from the command line | `npm run build`, then `node packages/payonce/dist/cli.js check-account <address> --network mainnet` | [the same rules on a sample](evidence/live/mainnet-scan-2026-12-31T15-34-38-097Z.json), 31 Dec | Mainnet, read-only |
| Live Lab | [Watch it live](https://payonce-lemon.vercel.app/app/live/), press **Start a live run** | [record](evidence/live/lab-hosted-2026-12-26T14-49-46-575Z.json), 26 Dec | Stellar testnet |
| Issued-token payouts | `npm run build`, then `node scripts/live/token-kill.mjs --dry-run` | [20 payments in our test token](evidence/live/token-kill-2026-12-31T15-26-21-246Z.json), 31 Dec | Stellar testnet. Dry run: pretend ledger |
| Mainnet scan | `npm run build`, then `node scripts/live/mainnet-scan.mjs`. No key. Ours took 12 minutes | [totals](evidence/live/mainnet-scan-2026-12-31T15-34-38-097Z.json), 31 Dec, [what they mean](docs/market-evidence.md#repeated-payments-on-mainnet-counted) | Mainnet, read-only |
| Security review | [Read the findings](docs/CLAIMS.md#findings-of-our-security-review) | [A critical bug, found and fixed](docs/DECISIONS.md#security-review-29-dec), [its tests](packages/payonce/test/engine.test.ts) | Pretend ledger |
| Security Lab | `npm run test:attack` | [13 of 13 attacks held off](evidence/runs/2027-01-01T07-37-05-053Z-test-attack.txt) | Pretend ledger |
| Reproducible contract build | `stellar contract build --locked`, and compare the hash | [CI run 53105524364](https://github.com/osodotsol/payonce/actions/runs/53105524364), [record](evidence/reproducible-build.md) | Stellar testnet |
| `npm run verify`, and the Verify page | `npm run verify`, or [Verify](https://payonce-lemon.vercel.app/app/verify/) in the browser | [recorded output](evidence/runs/2027-01-01T07-35-03-549Z-verify.txt) | Stellar testnet |
<!-- box:end -->

## The four criteria

<!-- criteria:start -->
| Criterion | What to look at | Proof |
| --- | --- | --- |
| **Working product** (30) | The [live site](https://payonce-lemon.vercel.app/) and its [live Lab](https://payonce-lemon.vercel.app/app/live/), `npm run console:testnet`, `npm run demo`, the [Verify page](https://payonce-lemon.vercel.app/app/verify/), and the [receipt contract](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU) on testnet. 1,000 payments under faults, in the setups it protects: 0 paid twice, 0 missing | [fault run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) · [console killed, 10 of 10 paid once](evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json) · [demo](evidence/demo/chaos-2026-12-30T06-22-09-815Z.md) |
| **Innovation** (25) | The receipt contract refuses a second payment on the ledger itself. A new transaction is built only when the old one is proven dead. AI agents get the same protection, with a cap and an approval. [What only PayOnce does](README.md#what-only-payonce-does) | [two servers race, one pays](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json) · [proven dead, then paid once](evidence/live/expiry-2026-12-24T12-42-24-339Z.json) · [an agent repeats itself](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json) |
| **Market fit** (25) | Teams and apps that pay many people from code, and AI agents that pay. 11 public issues and pull requests in 10 Stellar projects. In a fixed sample of 73 busy mainnet accounts, read only, 63 had payments that look repeated. This is not a rate of double payments. Three ways to use it: library, MCP server, account check | [the issues](docs/market-evidence.md) · [mainnet sample, totals](evidence/live/mainnet-scan-2026-12-31T15-34-38-097Z.json) · [who it is for](README.md#who-it-is-for) |
| **Code quality** (20) | 940 tests, TypeScript and Rust. 13 of 13 named attacks held off. CI builds the deployed contract again and compares the hash. Our security review found a critical bug; it is fixed, with tests. `npm run verify` counts all results again | [tests](evidence/runs/2027-01-01T11-45-20-564Z-test.txt) · [CI run 53105524364](https://github.com/osodotsol/payonce/actions/runs/53105524364) · [security review](docs/CLAIMS.md#findings-of-our-security-review) |
<!-- criteria:end -->

The rules of the hackathon, and where we meet them: [hackathon.md](hackathon.md).

## With more time

| You have | Do this |
| --- | --- |
| Node 24 and git | `npm run verify` ([step 1](#1-verify-the-recorded-evidence)). It works without installing anything |
| 10 minutes more | `npm ci`, `npm run test:attack`, `npm run demo` ([steps 2](#2-run-the-attack-tests) and [3](#3-run-the-demo)) |
| 5 minutes, and a wish to break it | `npm run console:testnet`: pay a list, stop it in the middle, go on ([every step](docs/WALKTHROUGH.md#2-pay-a-list-stop-it-in-the-middle-go-on)) |

Run every command from the root of the repo.

## 1. Verify the recorded evidence

```powershell
npm run verify
```

It checks five things and prints a line for each check:

1. **Files.** Every file in `evidence/` still has the checksum in [evidence/SHA256SUMS](evidence/SHA256SUMS).
2. **Counts.** The totals in the newest full chaos report and in all three demo reports are counted again from the transactions they list.
3. **Ledger.** Every transaction in those reports and in the live reports is read from Horizon, Stellar's public server, and compared: same
   result, same ledger number.
4. **The killed payout console,** paying in XLM and in an issued test token. Its payments are counted again from Horizon, for each recipient and for the payer.
5. **Hosted Lab, account check and MCP runs.** They are counted again in the same way.

**You should see** lines that start with `ok`, and at the end `VERIFY OK`.

If anything differs, that line starts with `FAIL`, and the last line is `VERIFY FAILED`. To see it fail, change one character in any file in
`evidence/` and run `npm run verify -- --offline`. Undo it with `git restore` and the name of that file.

The ledger check is the strong one: it reads a public server that we do not control.

## 2. Run the attack tests

```powershell
npm ci
npm run test:attack
```

**You should see** one line for each attack, then `SECURITY LAB OK`. The attacks, the expected results and the names of the tests are in the
[Security Lab](docs/SECURITY-LAB.md). They prove the logic on a fake ledger; steps 1 and 3 prove it on testnet.

All tests: `npm test`. It takes a few minutes, because some tests start and kill real processes. **You should see** a summary with no failed test, and
then the count for each type. The contract's own tests need Rust: `npm run test:contract`.

## 3. Run the demo

```powershell
npm run demo
```

It takes 7 to 10 minutes, plus the build.

<!-- demo:start -->
**The demo on the final code, 30 Dec 2026: PASS.** PayOnce: 0 of 60 paid more than once, 0 missing. The naive sender paid more than once: 3 of 20 with 30% of replies lost, 7 of 20 with two servers and separate lists. [Report](evidence/demo/chaos-2026-12-30T06-22-09-815Z.md).
<!-- demo:end -->

It makes throwaway testnet accounts and pays people twice over: first with our **deliberately naive** sender, built to
fail the way real retry code fails, then with PayOnce. There are two situations, and the demo prints a short name for each:

- **S1:** 30% of all replies from the network are lost.
- **S5b:** two servers that do not know of each other pay the same list.

**You should see,** as each situation finishes, a table with one line per recipient:

```text
times paid, per recipient                          naive   PayOnce classic   PayOnce receipt
G...                                                   1                 1                 1
G...                                                2 !!                 1                 1
```

then the hash of every payment, the totals, and `PASS demo`.

PayOnce's `twice+` and `missing` must be 0; otherwise the run ends in `FAIL`. The pass rules were written before any live run:
[evidence/PROTOCOL-demo.txt](evidence/PROTOCOL-demo.txt).

If Friendbot, testnet's free faucet, is busy, the demo says so and stops. Try again later, or run `npm run demo -- --dry-run`. That is simulated, on a fake
ledger on your machine. Your report is written to `demo-reports/`, a folder that git ignores.

### The payout in an issued token

This one is recorded. `npm run verify` counts it again from Horizon.

<!-- token:start -->
**The same kill, paid in an issued token.** On 31 Dec 2026, 15:26 UTC, the payout console paid 20 people on Stellar testnet in TUSD, a USDC-style test token we issued ([its contract](https://stellar.expert/explorer/testnet/contract/CBKMFELTPFW3DBSQJNTP7FBNDVT54SJOPROZ5ZJNSR7QVVEC5W6KFWQ3)). We killed it when 5 of 20 were paid, and started it again. Horizon shows 20 of 20 paid once, 0 twice, 0 missing. Sending the whole list again changed nothing, and the receipt contract holds 20 receipts ([record](evidence/live/token-kill-2026-12-31T15-26-21-246Z.json), check: `counts live/token-kill`).
<!-- token:end -->

## 4. Read a report and follow a link

1. Open the [full chaos run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md). **You should see** the result, the settings with the seed, and a table
   named "What the ledger shows".
2. In the appendix, find a naive payment marked "paid, 1 of 2" and open its links. **You should see,** on stellar.expert, separate successful
   transactions that pay the same recipient the same amount. That is the bug.
3. Open a link under "receipt". **You should see** a call to `pay` on our contract and one transfer.

All other files, with the command that made each: [evidence/README.md](evidence/README.md).

The contract on testnet:
[`CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU`](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU).
Its deployment is recorded in [evidence/receipt-contract-token.md](evidence/receipt-contract-token.md), and its source is one short file,
[contracts/receipt/src/lib.rs](contracts/receipt/src/lib.rs).

### How to read the naive and PayOnce table

| Column | Meaning |
| --- | --- |
| Payments | How many people should have been paid |
| Paid once | Correct |
| Paid more than once | People who were paid twice or more. This is the damage |
| Extra payments | How many payments too many were made in all |
| Missing | People who were not paid at all |
| Failed transactions | Transactions that reached the ledger, moved nothing and still cost a fee |

- **All senders meet the same fault schedule.** The seed decides which calls are hit. The totals differ, because the senders make different numbers of calls.
- **The counts come from Horizon,** not from what a sender says about itself.
- **The naive sender has one mistake.** It takes an unclear reply to mean "not sent" and builds a new transaction. Everything else in it is done
  with care ([source](chaos/naive/naive-sender.mjs)).

## Limits

- Classic mode with two separate stores can pay twice. The full run measures it as S5c, which is reported and does not count towards PASS. Receipt mode or one shared store prevents it.
- PayOnce cannot add a memo of yours, so do not pay an exchange address that needs one. In classic mode the memo holds a hash of the payment's name
  (F-66 and F-72 in [DECISIONS](docs/DECISIONS.md#security-review-29-dec)).
- Every payment ran on testnet. On mainnet we only [read and counted](docs/market-evidence.md#repeated-payments-on-mainnet-counted). There is no npm package and no independent audit yet.
- Issued assets were paid in one recorded run, in a test token of ours. Real USDC has not been paid.
- Receipt mode is slower. Compare the column "Seconds" in the full run.
- The naive sender's counts depend on timing. They change from run to run and can be zero.
- The hosted Lab has limits per visitor and per day. After that it shows a recorded run.
- The account check finds *possible* duplicates. The ledger does not show intent: a salary paid every month looks the same.
- Checksums only show that a file is unchanged since they were made; the ledger check does not depend on us.
- Testnet is reset from time to time. After a reset the old transactions are gone, and the ledger check in step 1 fails. It also fails if Horizon does not answer.
- The full run used one seed and 100 payments per sender in each scenario.
- The [killed payout console](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json) was hit between two payments, with none in flight
  ([pass rules](evidence/PROTOCOL-console.txt)). Kills with a payment in flight are in the
  [crash recovery run](evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json) and in S4 of the full run.
- The [MCP server](packages/payonce-mcp/README.md) was tested with an MCP client, in one run with one payment
  ([record](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json), [pass rules](evidence/PROTOCOL-mcp.txt)). It cannot stop a model that decides to pay again
  under a new ID; the spending cap and the approval are for that.
- The [account check](evidence/live/check-account-2026-12-26T14-48-08-886Z.json) was tested on accounts of our own naive sender
  ([pass rules](evidence/PROTOCOL-audit-account.txt)).

Every claim with its status: [Claims ledger](docs/CLAIMS.md#claims-ledger). All limits: [Limits and safety](README.md#limits-and-safety).

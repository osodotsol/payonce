# For judges: check it yourself

Every step says what you should see. Nothing here needs an account, a key or real money. Everything runs
on Stellar testnet or on your own machine.

**You need:** Node 24 and git. Rust is only needed for the contract's own tests. Run every command from the
root of the repo.

| Step | Command | Network | What it shows |
| --- | --- | --- | --- |
| 1 | `npm install` | npm | The dependencies |
| 2 | `npm test` | none | The rules hold on a fake ledger, under faults and crashes |
| 3 | `npm run demo` | testnet | A naive sender and PayOnce under the same faults, live |
| 4 | `npm run verify` | testnet, read only | The recorded evidence is unchanged and matches the public ledger |
| 5 | open `evidence/reports/` | browser | Every transaction, with a link |

**Time:** about 2 minutes of reading, then the demo run. The demo takes about 7 minutes from start to finish
(7 min 6 s measured), plus build ([demo report](evidence/demo/chaos-2026-12-24T18-25-08-448Z.md), "Started" and "Finished").

Short of time? Do step 4, then step 5. Step 4 works even without `npm install`.

## 1. Install

```powershell
npm install
```

**You should see:** npm finishing without an error.

## 2. Run the tests

```powershell
npm test
```

**You should see:** a list of test files, each marked as passed, and a summary with no failed tests. It
takes a few minutes, because some tests start and kill real processes. These tests use a fake ledger, so
they prove the logic and say nothing about testnet. Steps 3 to 5 do that.

## 3. Run the demo

```powershell
npm run demo
```

It makes throwaway testnet accounts and pays people twice over: first with a **deliberately naive** sender
(an example we wrote, not any named project's code), then with PayOnce. There are two situations:

- **S1:** 30% of all replies from the network are lost.
- **S5b:** two servers that do not know of each other pay the same list.

**You should see,** as each situation finishes, a table for each situation with one line per recipient:

```text
times paid, per recipient                          naive   PayOnce classic   PayOnce receipt
G...                                                   1                 1                 1
G...                                                2 !!                 1                 1
```

then the hash of every payment, and then the totals:

```text
                              payments      once    twice+   missing
S1  naive                            …         …         …         …
S1  PayOnce classic                  …         …         0         0
S1  PayOnce receipt                  …         …         0         0
S5b  naive                           …         …         …         …
S5b  PayOnce receipt                 …         …         0         0
...
PASS demo
```

The naive numbers change from run to run, because they depend on timing. They can even be zero. In S5b the naive
sender paid 6 of 20 people more than once in our [quick run](evidence/reports/chaos-2026-12-24T15-40-50-044Z.md), 68 of 100 in the
[full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) and 1 of 20 in the [demo](evidence/demo/chaos-2026-12-24T18-25-08-448Z.md).

The claim that does not change is PayOnce's: `twice+` and `missing` must be 0; otherwise the run ends in `FAIL`.
Both were 0 in all three runs. The pass rules were written before any live run:
[evidence/PROTOCOL-demo.txt](evidence/PROTOCOL-demo.txt).

If Friendbot, testnet's free faucet, is busy, the demo says so and stops. Try again later, or run
`npm run demo -- --dry-run`. That uses a fake ledger on your machine and is not proof.

Your report is written to `demo-reports/`, a folder that git ignores. Our own recorded demo run is in
[evidence/demo/](evidence/demo/).

## 4. Verify the recorded evidence

```powershell
npm run verify
```

It checks five things and prints a line for each check:

1. **Files.** Every file in `evidence/` still has the checksum in
   [evidence/SHA256SUMS](evidence/SHA256SUMS).
2. **Counts.** The totals in the newest finished chaos report and in the demo report are counted again from the
   transactions they list.
3. **Ledger.** Every transaction in those reports and in the live reports is read from Horizon, Stellar's
   public server, and compared: same result, same ledger number.
4. **Console kill run.** Its counts are made again from its transactions, and then once more from what Horizon lists
   for each of the 20 recipients and for the payer.
5. **Hosted Lab, account check and MCP runs.** The Lab's counts are made again from its transactions and from Horizon. The
   account check must list the same repeats as the chaos report. The MCP run must have one payment for its three equal
   calls, on Horizon too.

**You should see** lines that start with `ok`, and at the end:

```text
VERIFY OK
```

If anything differs, that line starts with `FAIL`, says what differs, and the last line is
`VERIFY FAILED`. To see it fail, change one character in any file in `evidence/` and run
`npm run verify -- --offline`. Undo it with `git restore` and the name of that file.

Checksums alone prove little, since whoever changes a file can also change its checksum. The ledger check is
the stronger one, because it reads a public server that we do not control. Two limits: testnet is reset from time to time, and after a reset the old
transactions are gone and this step fails for that reason. And if Horizon does not answer, the step fails and says so.

### The console kill run

On 25 Dec our [payout console](apps/console/README.md) paid a list of 20 people on testnet in classic mode. Its process
was killed after the fifth payment, and a new process finished the list by itself. Horizon shows each of the 20 paid
exactly once, also after the same list was paid again ([report](evidence/live/console-kill-2026-12-25T13-06-56-544Z.json),
[pass rules, written before the run](evidence/PROTOCOL-console.txt)).

What it does not show: the kill landed between payments. At that moment 5 were `CONFIRMED`, 15 were `INTENT_SAVED` and
none was `SENT`. Kills with a payment in flight are covered by the
[crash recovery run](evidence/live/crash-recovery-2026-12-24T12-45-03-530Z.json), which kills a process at five named
points, and by S4 in the [full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md).

**You should see,** in the output of `npm run verify`:

```text
ok    counts live/console-kill-….json: 20 payments, 20 once, 0 more than once, 0 missing; 5 landed before the restart
ok    recount, live/console-kill-….json: Horizon lists the same payments for each of the 20 recipients, …
```

## The live site

[payonce-lemon.vercel.app](https://payonce-lemon.vercel.app) shows the same evidence, and its
[Lab](https://payonce-lemon.vercel.app/lab/) pays on testnet when you press the button. **You should see** PayOnce with 5 of 5
paid exactly once. The naive sender may show 0 paid twice on some runs, because that depends on timing; PayOnce must
always show 0. If a limit is reached you see a recorded run, and the page says so.

One run of it is recorded ([report](evidence/live/lab-hosted-2026-12-26T14-49-46-575Z.json)): on 26 Dec PayOnce paid 5 of 5
people exactly once, and the naive sender paid 1 of 5 more than once. Your own run is not recorded, and none of our other
figures comes from the Lab.

## 5. Read a report and follow a link

1. Open [evidence/README.md](evidence/README.md). It lists every evidence file, what it shows and the command
   that made it.
2. Open the newest `chaos-….md` in [evidence/reports/](evidence/reports/). **You should see** the result, the
   settings with the seed, and a table named "What the ledger shows".
3. In the appendix, find a naive payment marked "paid, 1 of 2" or "paid, 1 of 3" and open its links.
   **You should see,** on stellar.expert, separate successful transactions that pay the same recipient the same
   amount. That is the bug.
4. Open a link under "receipt". **You should see** a call to `pay` on our contract and one transfer.

The contract on testnet:
[`CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU`](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU).
Its deployment is recorded in [evidence/receipt-contract-token.md](evidence/receipt-contract-token.md), and
its source is one short file, [contracts/receipt/src/lib.rs](contracts/receipt/src/lib.rs).

## Two add-ons, both tested live on testnet

They were added on 26 Dec. Their pass rules were written first, then each was run once on testnet, and both runs ended in
PASS. `npm test` covers them offline, and `npm run verify` counts both runs again.

**Check an account** ([live run](evidence/live/check-account-2026-12-26T14-48-08-886Z.json), [pass rules](evidence/PROTOCOL-audit-account.txt)).
In the live run it read the naive payers of our full chaos run and found the same 234 repeats that the report counts. It needs no key and only reads. Take any testnet
account, or the page [Check any testnet account](https://payonce-lemon.vercel.app/explorer/check/):

```powershell
npm run build
node packages/payonce/dist/cli.js check-account G...
```

**You should see** the number of payments read, and then a list of *possible duplicates*, each marked strong or weak with
the reason and every transaction hash. The tool does not call them mistakes, because the ledger does not show intent: a
salary paid every month looks the same.

**MCP server for AI agents** ([README](packages/payonce-mcp/README.md), [live run](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json),
[pass rules](evidence/PROTOCOL-mcp.txt)). A repeated tool call pays once: in the live run the same call was sent three
times, and the ledger shows one payment. It cannot stop a model that decides to pay again under a new ID; the spending cap and the approval
are for that.

## How to read the naive and PayOnce table

| Column | Meaning |
| --- | --- |
| Payments | How many people should have been paid |
| Paid once | Correct |
| Paid more than once | People who were paid twice or more. This is the damage |
| Extra payments | How many payments too many were made in all |
| Missing | People who were not paid at all |
| Failed transactions | Transactions that reached the ledger, moved nothing and still cost a fee |

- **All senders meet the same fault schedule.** The seed decides which calls are hit. The totals differ,
  because the senders make different numbers of calls.
- **The counts come from Horizon,** not from what a sender says about itself.
- **The naive sender has one mistake.** It takes an unclear reply to mean "not sent" and builds a new
  transaction. Everything else in it is done with care
  ([source](chaos/naive/naive-sender.mjs)). It is not a measurement of any real project.
- **S5c is a documented limit.** Two servers with separate stores in classic mode are not protected. A report
  that includes S5c shows what happened, and S5c does not count towards PASS. In the
  [full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), classic mode paid 5 of 100 people twice there.
- **How far the full run goes.** It used one seed and 100 payments per sender in each scenario.
- **Receipt mode is slower.** In the full run it took longer than the naive sender in every scenario both ran, most of
  all in S1 (485 s against 153 s) and S3 (529 s against 166 s): wall time on testnet with injected faults
  ([full run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md), "Seconds").

## What we do not claim

Everything here ran on testnet only. The limits are listed in the [README](README.md#limits-and-safety).

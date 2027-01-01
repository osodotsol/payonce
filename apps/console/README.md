# Payout console

An example of an ordinary app that pays a list of people through PayOnce. Testnet only.
It uses the public PayOnce API and nothing else from this repo. It is an example, not a product: it has no
login, so it answers on this machine only (`127.0.0.1`).

## Look at it without a network

```powershell
npm install
npm run console:dry-run
```

This starts the console on a pretend ledger and prints three things: its address, a payout list with 20
made-up people, and the number of the console's process. Load the list and press **Pay all**. Then stop the
process in the middle (`Stop-Process -Id <number> -Force`). It is started again, goes on by itself, and every
row is paid once. A dry run proves nothing about testnet.

## Use it on testnet, with nothing to set up

```powershell
npm run console:testnet
```

This makes a new payer with Friendbot and 10 people to pay, writes their list to your Desktop as
`payonce-payouts-<time>.csv`, and starts the console on Stellar testnet. It needs no key. It uses receipt mode with
our [receipt contract](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU):
the contract takes any payer, who only has to sign for its own payments. Load the list, press **Pay all**, and kill the
console's process in the middle if you like; it is started again. After Ctrl+C, the command it printed goes on with the
same payer, list and store: `npm run console:testnet <name of the run>`. The run is kept in `console-data/testnet-<name>/`,
which git ignores, with the throwaway payer's key in `.env.local`. Delete the folder when you are done. Step by step:
[the walkthrough](../../docs/WALKTHROUGH.md#2-pay-a-list-stop-it-in-the-middle-go-on).

## Use it on testnet with your own payer

```powershell
$env:PAYER_SECRET = "S..."   # a testnet key only, for this window only
npm run console              # http://127.0.0.1:4180
```

| Variable | Meaning |
| --- | --- |
| `PAYER_SECRET` | The payer's testnet secret key. Never saved, logged or sent to the browser |
| `RECEIPT_CONTRACT` | Use receipt mode with this contract. Without it, classic mode |
| `PORT` | Default 4180 |
| `CONSOLE_DATA` | Folder for the payment store and the current list. Default `console-data`, which git ignores |
| `RPC_URL` | Default is Stellar's public testnet server |
| `HORIZON_URL` | Default is Stellar's public testnet history. Asked when a list is done, whether anybody was paid twice |

It refuses to start if `NETWORK_PASSPHRASE` or the RPC server is not testnet. PayOnce's own mainnet guard is
left as it is.

## The payout list

A CSV file, one row for each payment, with the names of the columns on the first line:

```text
id,name,address,amount,asset
payroll-2026-12:emp-1,Ada,G...,12.50,
payroll-2026-12:emp-2,"Okafor, Ben",G...,8,USDC:G...
```

- **`id` is what makes a payment happen once.** The same id is never paid twice, also not from another file.
  The same id with another amount, address or asset is refused.
- `asset` may be left out; then it is XLM.
- A file with any mistake is refused as a whole, with the lines that are wrong.
- The addresses must be accounts that exist. The console does not create them.

## What you see

![The console after a second press of Pay all: 10 paid once, 0 paid twice, "10 already paid. 0 sent. 0 XLM moved."](../../docs/images/console-again.webp)

*Our own testnet run of 31 Dec 2026, 18:39 UTC, after the console was killed with 3 of 10 paid and the list was paid again
([record](../../evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json)). The same run [while it pays](../../docs/images/console-paying.webp),
[after the restart](../../docs/images/console-restart.webp) and [finished](../../docs/images/console-finished.webp).*

The pictures of that run show the fonts of that day. [The console today](../../docs/images/console-dry-run.webp), on the pretend ledger.

- **The summary** stays in sight: paid once, paid twice, missing, and what moved out of the list's total. "Paid twice" is
  counted on the public ledger when the list is done; the line under the bar says where the figure comes from.
- **Activity** tells what happens to each payment as it happens: sent, no reply and the same signed payment sent again,
  confirmed, already paid.
- **Pay all** can be pressed again at any time. It then says how many were already paid, how many were sent and what
  moved, and each row counts its blocked retries.
- **After a restart** a banner says how many payments were left. The console goes on with them by itself.
- **Transactions** link to stellar.expert. In a dry run they do not, because the ledger is a pretend one.

The state of each row comes from PayOnce, in words: `INTENT_SAVED` is "Saved", `CONFIRMED` is "Paid once",
`PROVEN_DEAD` is "Expired", `NEEDS_ATTENTION` is "Needs you". The console adds three for rows that PayOnce does not
hold: `NOT_STARTED` ("Waiting"), `CHECKING` (this id was used before and is being compared) and `REFUSED`.

**Download proof file** gives a JSON file with the state, transaction hash, ledger and, in receipt mode, the
receipt of every row. You can look up each hash on Horizon or stellar.expert.

## Limits

- **Keep the data folder.** What was paid is in `console-data/payments.sqlite`. In classic mode, a console
  without that file, or a second one with a folder of its own, can pay the same list again. If several
  machines pay, use receipt mode.
- After a hard kill the next process may wait up to 20 seconds, until the lock of the old one runs out.
- One payer sends one payment at a time.

## Files

`server.mjs` is the server and the only place that connects PayOnce. `lib/csv.mjs` reads the list,
`lib/batch.mjs` keeps the current list and drives it, `lib/activity.mjs` keeps what happened, `lib/count.mjs` asks the
public history, `public/` is the page. The fonts are the site's (`apps/site/fonts`). The tests are in
`packages/payonce/test/console.test.ts` and `console-parts.test.ts`; one of them kills the real process in the middle of a list.
`scripts/live/console-kill.mjs` does the same on testnet with 20 new accounts and counts the payments on Horizon. Its
pass rules are in `evidence/PROTOCOL-console.txt`. `scripts/live/console-testnet.mjs` records a run of
`npm run console:testnet` with a kill, under the rules in `evidence/PROTOCOL-console-testnet.txt`.

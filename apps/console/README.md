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

## Use it on testnet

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

The state of each row comes from PayOnce: `INTENT_SAVED`, `SIGNED`, `SENT`, `PROVEN_DEAD`, `CONFIRMED`,
`NEEDS_ATTENTION`. The console adds three for rows that PayOnce does not hold: `NOT_STARTED`, `CHECKING` (this
id was used before and is being compared) and `REFUSED`.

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
`lib/batch.mjs` keeps the current list and drives it, `public/` is the page. The tests are in
`packages/payonce/test/console.test.ts`; one of them kills the real process in the middle of a list.
`scripts/live/console-kill.mjs` does the same on testnet with 20 new accounts and counts the payments on Horizon. Its
pass rules are in `evidence/PROTOCOL-console.txt`.

# Try it yourself

Five short journeys on Stellar testnet, with test money. You bring no key and no wallet. Start with the first: it needs only a browser.

| Journey | You need | Time |
| --- | --- | --- |
| [1. Watch two senders on the website](#1-watch-two-senders-on-the-website) | A browser | 1 minute |
| [2. Pay a list, stop it in the middle, go on](#2-pay-a-list-stop-it-in-the-middle-go-on) | Node 24 and git | 5 minutes |
| [3. Check an account for double payments](#3-check-an-account-for-double-payments) | A browser, or Node 24 | 1 minute |
| [4. Let an AI agent pay](#4-let-an-ai-agent-pay) | Node 24 and an MCP client | 5 minutes |
| [5. Ask for the same payment twice, from code](#5-ask-for-the-same-payment-twice-from-code) | Node 24 and git | 1 minute |

The expected results below come from runs recorded in [evidence/](../evidence/README.md). Your addresses, hashes and times will differ.

For journeys 2, 4 and 5, and for the command in 3, get the code first (PowerShell; the commands are the same in other shells unless a step says otherwise):

```powershell
git clone https://github.com/osodotsol/payonce.git
cd payonce
npm ci
```

## 1. Watch two senders on the website

1. Open the [live page](https://payonce-lemon.vercel.app/app/live/).
2. Press **Start a live run**. It is Stellar testnet: no real money. Two senders pay the same five people, and about half of the replies to a send are thrown away on purpose.
3. Wait for the count at the end. It comes from Stellar's public ledger.

**You should see** "With PayOnce" with 5 of 5 paid exactly once. "Without PayOnce" often pays somebody again; how often changes from run to run.

![The live page before a run, with the button "Start a live run"](images/live-idle.webp)
*The live page before a run, 1 Jan 2027, Stellar testnet.*

From [our recorded run](../evidence/live/lab-hosted-2026-12-26T14-49-46-575Z.json), 26 Dec 2026:

| | Paid exactly once | Paid more than once | Not paid |
| --- | --- | --- | --- |
| With PayOnce | 5 of 5 | 0 | 0 |
| Without PayOnce | 4 of 5 | 1 | 0 |

Live runs have a limit per visitor and per day. When it is reached, the page shows a recorded run and says so.

## 2. Pay a list, stop it in the middle, go on

**Start it.** In the folder of the repo:

```powershell
npm run console:testnet
```

It makes a new payer and 10 people to pay, which takes about half a minute. **You should see** lines like these:

```text
payer made: GDSZ…AAP3
accounts of 10 people created: bd23…32c5
payout list to load: C:\Users\you\Desktop\payonce-payouts-2026-12-31-18-39-15.csv
to go on with this run after Ctrl+C: npm run console:testnet 2026-12-31-18-39-15
payout console: http://127.0.0.1:4180  (testnet, receipt mode)
```

**The CSV file is on your Desktop,** under the name in the line "payout list to load". Without a Desktop it is in your home folder.

**Pay.**

1. Open the address from the line "payout console". The port is another one if 4180 is in use.
2. Press **Choose a CSV file** and pick that file.
3. Press **Pay all**.

**Stop it in the middle.** When the page shows about 3 people paid, press **Ctrl+C** in the window of the command. If Windows asks "Terminate batch job (Y/N)?", answer `Y`. The page says that the console does not answer.

**Go on.** Run the command that was printed at the start, and again when it stopped. It looks like this, with the name of your run:

```powershell
npm run console:testnet 2026-12-31-18-39-15
```

It uses the same payer, the same list and the same store. Open the address it prints. Load nothing and press nothing. **You should see** a banner:

```text
Found 7 unfinished payments from before. Going on finishes them; nobody is paid twice.
```

It may wait up to 20 seconds first, until the lock of the stopped process runs out. At the end the bar shows **10 paid once, 0 paid twice, 0 missing** and "57.5 XLM of 57.5 XLM".

**Pay the whole list again.** Press **Pay all** once more. **You should see**

```text
10 already paid. 0 sent. 0 XLM moved.
```

and "retries blocked" goes up in every row.

![The console after Pay all was pressed again: 10 already paid, 0 sent, 0 XLM moved](images/console-again.webp)
*The same steps in a dry run on a pretend ledger, 1 Jan 2027. On testnet the header says so, and each transaction is a link.*

**Check it without us.** Click the transaction in a row: it opens on stellar.expert, which we do not run. It is a successful call of `pay` in the receipt
contract, with that person's address and amount. Like [this one for Ada](https://stellar.expert/explorer/testnet/tx/c84f5b12c0e5594d172451265a1b43fb8b4b6ba66321cce36b854c0252a6cc82), 1.25 XLM. To
count all of them, open `https://stellar.expert/explorer/testnet/account/` followed by the address from the line "payer made".

These figures are from [our recorded run](../evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json) of 31 Dec 2026. There the console's process was killed with 3 of 10 paid and
was started again by the command; Horizon shows 10 of 10 paid once. Stopping with Ctrl+C and going on with the printed command was added after that run. It is
[tested on a pretend ledger](../packages/payonce/test/console-testnet.test.ts), and has no recorded testnet run.

**Clean up.** The run is in `console-data/testnet-<name>/`, which git ignores. It holds the store and the key of the throwaway payer. Delete the folder and the CSV file when you are done. Do not delete the
folder while a payment is open: the command needs it to go on.

No network? `npm run console:dry-run` shows the same page on a pretend ledger. It cannot go on after Ctrl+C, because its ledger ends with it.

## 3. Check an account for double payments

It reads public history only. It cannot send anything.

**In the browser.** Open [Check an account](https://payonce-lemon.vercel.app/app/check/) and press **Try an example**. That is an account of our deliberately naive sender, which paid people twice. **You should see** "Possible duplicates: 21 strong, 0 weak." and the transactions of each.
To check another testnet account, paste its address and press **Check**.

![Check an account: 21 possible duplicates on the example account](images/check-account.webp)
*The example, read from Stellar testnet on 1 Jan 2027.*

**On the command line,** which also reads mainnet:

```powershell
npm run build
node packages/payonce/dist/cli.js check-account GDOBXL2ZC6BLMCTDLCZ5KRZLBUNRKFM7U5ZHKQVCHNNAABA6DYQECYFU --from 2026-12-01
```

**You should see** this, and then each pair with its two transactions:

```text
91 payments sent, read from Horizon (92 operations)
possible duplicates: 21 strong, 0 weak
```

The same 21 are in [our record](../evidence/live/check-account-2026-12-26T14-48-08-886Z.json). For a mainnet account, add `--network mainnet`. "Strong" means the same amount to the same address within 10 minutes. It can still be meant: the ledger does not show why somebody paid.

## 4. Let an AI agent pay

> **Claude Desktop is untested.** The server was tested live with an MCP client of our own ([record](../evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json)). The steps for Claude Desktop below have not been tried by us.

1. Build the server:

   ```powershell
   npm run build:mcp
   ```

2. Make a throwaway testnet payer and its settings. This puts them on your clipboard and shows only the payer's address. The key is for test money, but treat it like any key:

   ```powershell
   node scripts/mcp-settings.mjs | Set-Clipboard
   ```

   On macOS, use `| pbcopy` instead.

3. In Claude Desktop, open **Settings**, then **Developer**, then **Edit Config**. Paste the settings into `claude_desktop_config.json`. If the file has an `mcpServers` part already, add only the `payonce` entry to it.
4. Quit Claude Desktop completely and start it again. `payonce` should be in its list of tools, with `payonce_pay`, `payonce_status` and `payonce_check_account`.
5. Ask it, with an address from the CSV file of journey 2:

   ```text
   Use payonce_pay to send 1 XLM to G... with callId "call-1".
   ```

   The server asks for your approval before it pays. If Claude Desktop cannot show that question, nothing is paid. You can then set `PAYONCE_APPROVAL` to `within-cap`, which pays without a question up to the cap of 5 XLM.

6. Ask for the same again, with the same `callId`. **You should see** the same transaction both times, and only one payment on stellar.expert.

In our recorded run the client sent `call-1` three times, once after a restart of the server. Each answer was the same, and Horizon shows one payment:

```json
{ "callId": "call-1", "state": "CONFIRMED", "transaction": "b78ab505e3b694f6eef73783d7ca76909b048423d0fe6cc9cb40d264c8d55e9c", "ledger": 6454576, "reason": null }
```

A new `callId` is a new payment. The cap and the approval are for that.

To remove it, delete the `payonce` entry from the settings. More about the server: [its README](../packages/payonce-mcp/README.md).

## 5. Ask for the same payment twice, from code

For developers. In the folder of the repo:

```powershell
npm run example:pay-twice
```

It makes a new payer and a new recipient with Friendbot, pays 1 XLM, and asks for the same payment again with the same key. Then it counts on Horizon, Stellar's public history. It prints only public addresses.

**You should see** this, from [our recorded run](../evidence/runs/2027-01-01T11-43-57-886Z-example-pay-twice.txt) on Stellar testnet, 1 Jan 2027. It took 53 seconds:

```text
PayOnce on Stellar testnet: one payment, asked for twice

1. New payer:     GD5YIQPLQ6U44E5DMVHCAXDTY7DFBS74NBVTLWLPE5EVQINWM65SLB7U

2. New recipient: GDLHJ6VUIL322ZAJQ5EHIG5Z4FBV4R5YZH633I35YNTZMUBLERPYM7L5

3. Pay 1 XLM: CONFIRMED
   https://stellar.expert/explorer/testnet/tx/c3d66bcdabb161c7be9eae9694aac32bcd3221db1d2a7d660efada951904a6da

4. Same payment again: already paid. Nothing sent.

5. Horizon: 1 payment to the recipient
```

It uses receipt mode with our receipt contract, which takes any payer. The code to copy is `payTwice()` in [examples/pay-twice.mjs](../examples/pay-twice.mjs). It keeps its store in `pay-twice.sqlite`, which git ignores. Delete that file when you are done.

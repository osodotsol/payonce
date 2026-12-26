# Deploy guide

How to put `apps/site` on Vercel's free plan (Hobby) and switch on the Lab. Samuel does every step here. The project
settings do not let the coding agent push, and it does not deploy or create accounts.

Written 25 Dec 2026. Vercel's and Upstash's limits are from their own pages on that day, linked where they are used.

## Checklist

- [ ] 1. The secret checks are clean
- [ ] 2. First push to GitHub; CI is green
- [ ] 3. Two testnet accounts for the Lab, created and funded
- [ ] 4. Upstash Redis database created
- [ ] 5. Vercel project set up, Node.js version set to 24.x
- [ ] 6. Environment variables set, for Production only
- [ ] 7. Deployed; the pages open in a private window
- [ ] 8. One recorded run of the Lab (`node scripts/live/lab-hosted.mjs`)
- [ ] 9. Live URL (done, 26 Dec) and repo URL put into the README and the landing page

## 1. Secret check before the first push

Once it is pushed, treat anything in git as public for good. Run these from the root of the repo:

```powershell
git status --short
npm run check-repo
node scripts/check-repo.mjs --history
git log --all --oneline -G '(TOKEN|SECRET)\W{1,4}[A-Za-z0-9_-]{24,}'
git ls-files | Select-String '(^|/)\.env'
git log --all --format='%an <%ae>' | Sort-Object -Unique
```

| Command | Looks at | Expected output |
| --- | --- | --- |
| `git status --short` | Uncommitted files | Nothing |
| `npm run check-repo` | Every tracked file: secret keys, `.env` files | `check-repo: OK (… files)` |
| `check-repo --history` | Every version of every file ever committed, and the commit messages | `check-repo --history: OK (… file versions)` |
| `git log … -G` | Commits that add a long value next to TOKEN or SECRET, such as an Upstash token | Nothing |
| `git ls-files` | Tracked `.env` files | `.env.example` only |
| `git log --format` | Names and email addresses that become public | Only ones you want to be public |

The first two scans check the checksum inside each Stellar key, so an address or a random string does not set them off.
They say where a key is and never print it. They do not know other kinds of secrets; that is what the `-G` line is for.

**If a key is found, do not push.** Treat the key as leaked: stop using it, make a new one, and only then clean the
history.

After the push, open the repo's settings on GitHub and turn on secret scanning with push protection.

## 2. Accounts for the Lab

The Lab needs two testnet accounts, used for nothing else. The audit tells the two senders apart by account, and one
account can send only one transaction at a time.

| Account | What it does | Variable |
| --- | --- | --- |
| `lab-naive` | Pays as the naive sender | `LAB_NAIVE_SECRET` |
| `lab-payonce` | Pays as PayOnce, and creates the five recipient accounts on the first run | `LAB_PAYONCE_SECRET` |

```powershell
stellar keys generate lab-naive   --network testnet --fund
stellar keys generate lab-payonce --network testnet --fund
```

`--fund` asks Friendbot, testnet's free faucet. If it is busy, run `stellar keys fund lab-naive --network testnet` later.
Check both balances:

```powershell
foreach ($name in 'lab-naive', 'lab-payonce') {
  $id = stellar keys public-key $name
  (Invoke-RestMethod "https://horizon-testnet.stellar.org/accounts/$id").balances |
    Where-Object asset_type -eq 'native' | ForEach-Object { "$name  $id  $($_.balance) XLM" }
}
```

**How much XLM.** What Friendbot gives is enough; do not send more. The limits come from
[config.ts](../apps/site/lib/lab/config.ts) and [handle.ts](../apps/site/lib/lab/handle.ts):

| Amount | What it is |
| --- | --- |
| 8.22 XLM | What **each** account must hold before every run. With less, the Lab shows a recorded run |
| 2.22 XLM | The most that one run is counted as, for both senders together: 20 payments of about 0.1 XLM, and fees |
| 5 XLM | Once, from `lab-payonce`: 1 XLM for each new recipient account |
| 15 runs a day | The default limit: 300 payments a day, and each run counts as 20 |

**Copy a key without showing it.** This puts it on the clipboard and prints nothing:

```powershell
stellar keys secret lab-naive | Set-Clipboard
# paste it into Vercel as LAB_NAIVE_SECRET, then:
stellar keys secret lab-payonce | Set-Clipboard
# paste it into Vercel as LAB_PAYONCE_SECRET, then:
Set-Clipboard -Value ' '
```

If Windows clipboard history is on, clear it too (Win+V, Clear all). The CLI keeps both keys in a plain file in
`~\.config\stellar`. Never use these accounts on mainnet.

## 3. Upstash Redis

The Lab keeps its limits and its lock there. The free plan has one database and
[500,000 commands a month](https://upstash.com/docs/redis/overall/pricing); a run uses 13 commands.

1. Create a Redis database at Upstash.
2. In its REST section, copy the URL and the token. Take the standard token, not the read-only one.

Create it at Upstash itself. If you add it through Vercel's marketplace instead, check that the variables have exactly the
names in section 5.

## 4. Vercel project settings

| Setting | Value |
| --- | --- |
| Framework Preset | Next.js |
| Root Directory | `apps/site` |
| Include files outside the root directory in the Build Step | On (the default). The build reads `evidence/`, `chaos/`, `contracts/` and `packages/` |
| Install Command (Override) | `cd ../.. && npm ci` |
| Build Command (Override) | `cd ../.. && npm run site:build` |
| Output Directory | Leave the default |
| Node.js Version | **24.x**. New projects get [26.x](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), which we have not tested |

The commands run in the root directory, `apps/site`, so both go up to the root of the repo first. `npm run site:build`
builds the `payonce` package and then the site. The order matters: without `packages/payonce/dist` the site cannot
import the library.

**Tried on 25 Dec 2026** on a new clone without `node_modules` or `dist`, with both commands started in `apps/site`:
exit code 0, 60 pages. The built site then answered on the main pages, and the Lab, without keys, showed that live runs
are off. That was Windows with Node 24; the first build on Linux will be CI or Vercel.

The build needs no environment variable. It stops if a file in `evidence/` does not fit its checksum.

## 5. Environment variables

Set them for **Production** only, so that preview deployments cannot spend from the same accounts. In Vercel, choose the
type [Secret](https://vercel.com/docs/environment-variables/sensitive-environment-variables) for the secret ones: their
value cannot be read again after saving. A change only applies to a new deployment, so redeploy after it.

| Name | Needed | Secret | Format | Purpose |
| --- | --- | --- | --- | --- |
| `LAB_NAIVE_SECRET` | yes | **yes** | `S…`, 56 characters | Key of `lab-naive` |
| `LAB_PAYONCE_SECRET` | yes | **yes** | `S…`, 56 characters, another account | Key of `lab-payonce`. The recipients and the hashes of visitor addresses are made from it |
| `LAB_RECEIPT_CONTRACT` | yes | no | `C…`, 56 characters | The receipt contract, from [receipt-contract-token.md](../evidence/receipt-contract-token.md) |
| `UPSTASH_REDIS_REST_URL` | yes | no | Starts with `https://` | The counter store |
| `UPSTASH_REDIS_REST_TOKEN` | yes | **yes** | Text, as Upstash gives it | Access to the counter store |
| `LAB_RUNS_PER_IP_HOUR` | no | no | Whole number, default 3, at most 10 | Runs for each visitor in an hour |
| `LAB_PAYMENTS_PER_DAY` | no | no | Whole number, default 300, at most 1000 | Payments a day; a run counts as 20 |
| `LAB_XLM_PER_DAY` | no | no | Whole number, default 100, at most 500 | XLM a day |

"Needed" means for live runs. If one is missing or wrong, the site still works and the Lab shows recorded runs.

Do not set these:

- `NETWORK_PASSPHRASE` and `LAB_NETWORK_PASSPHRASE`. The network is fixed to testnet in the code. Any other value here
  turns live runs off.
- `PAYONCE_ROOT`. Only tests use it.
- `VERCEL`. Vercel sets it. The Lab reads a visitor's address only when it is there, so keep "Automatically expose
  System Environment Variables" on. Without it, all visitors share one limit.

## 6. The Lab's time limit

There is nothing to set. [The route](../apps/site/app/api/lab/run/route.ts) has `maxDuration = 300`, in seconds, and 300
is both the default and [the most the Hobby plan allows](https://vercel.com/docs/functions/configuring-functions/duration)
(with Fluid compute, which is on by default).

| Part of a run | Limit |
| --- | --- |
| Creating the recipients, first run only | Not counted in the next line |
| Sending, both senders at once | 200 s |
| Waiting for Horizon to catch up | 45 s |
| The whole request | 300 s |
| The lock on the two accounts | 330 s, longer than any request |

If Vercel cuts a run off, the page has no count, and the next run is refused as "busy" until the lock runs out. To check
the limit of a deployment: `vercel inspect <url> --json`, field `timeout`.

## 7. Test the deployed site

First without a run. Open the site in a private window, so that you see what a judge sees, and look at `/`, `/docs/`,
`/explorer/` and `/lab/`. Then:

```powershell
$site = 'https://YOUR-PROJECT.vercel.app'
curl.exe -s "$site/api/lab/"
```

**You should see** `"live":true`. With `"live":false`, a variable is missing or wrong. To find out which one, start one run
as below and look in Vercel under Logs for a line that starts with `lab: no live runs`; it names the variable, never its value.

### One recorded run

These rules were written before the first live run of the Lab. The run is good if:

- the last line is `"type":"end"`, and there is a line with `"type":"count"` and `"outOfTime":false`;
- PayOnce has `paidOnce` 5, `paidMoreThanOnce` 0 and `missing` 0.

There is no rule for the naive sender. Its number changes from run to run and may be 0.

**The short way, step 8 of the checklist.** From the root of the repo:

```powershell
node scripts/live/lab-hosted.mjs https://payonce-lemon.vercel.app
npm run evidence:sums
npm run verify
```

The first command starts one live run, applies the rules above, looks each payment up on Horizon, and writes the whole
answer to `evidence/live/lab-hosted-<time>.json`, whatever the result. It needs no key: the server pays. If no live run
could be made (busy, a limit, switched off) it says so and records nothing. The last line should be `PASS lab-hosted`,
and after that `VERIFY OK`.

**The long way**, to look at the lines yourself:

```powershell
New-Item -ItemType Directory -Force demo-reports | Out-Null
$file = "demo-reports/lab-$(Get-Date -Format yyyyMMdd-HHmmss).ndjson"
curl.exe -sN -X POST -H "x-payonce-lab: 1" -o $file -w "seconds: %{time_total}`n" "$site/api/lab/run/"

$events = Get-Content $file -Encoding UTF8 | ForEach-Object { $_ | ConvertFrom-Json }
$events | Where-Object type -in 'replay', 'stopped', 'end' | Format-List
$start = $events | Where-Object type -eq 'start'
$count = $events | Where-Object type -eq 'count'
$start | Format-List runId, startedAt, amount, receiptContract
$count | Format-List ledger, outOfTime
$count.senders.naive; $count.senders.payonce
$count.recipients | Format-List recipient, naive, payonce
```

Keep the whole file, whatever the result. `demo-reports/` is ignored by git. Write down:

- [ ] the date and time in UTC (`startedAt`), and the URL of the deployment
- [ ] the run time: `seconds` above, and the duration in Vercel's log. The first run also creates the recipients
- [ ] `runId`, the counts of both senders, and `outOfTime`
- [ ] the hashes under `naive` and `payonce`. Open one of each on
      `https://stellar.expert/explorer/testnet/tx/<hash>`

| What you may see instead | What it means |
| --- | --- |
| `"why":"off"` | A variable is missing or wrong |
| `"why":"busy"` | Another run holds the lock. Wait six minutes |
| `"why":"unavailable"` | An account has less than 8.22 XLM, or testnet or Upstash did not answer |
| `"type":"stopped"` | Testnet was too slow. It proves nothing either way |
| The file ends without `end` | Vercel cut the request off, or the connection broke |

A failed run is recorded too, and a second run does not replace it. After that, press the button on `/lab/` once to see
the page itself work. That is a second run, and three an hour are allowed for each visitor.

Until such a run is in `evidence/`, the README must go on saying that no hosted run is recorded there.

## Going back

- **Switch live runs off:** remove `LAB_NAIVE_SECRET` in Vercel and redeploy. The page then shows recorded runs.
- **A bad deployment:** in Vercel, promote the previous one.
- **A leaked key:** create two new accounts as in section 2, replace both variables and redeploy.

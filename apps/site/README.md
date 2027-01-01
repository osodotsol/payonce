# PayOnce site

Landing page and docs (`app/(site)/`), and the app (`app/app/`): Overview, Watch it live (the Lab), Check an account,
Replay a crash, Connect an agent. These are written for users, in plain words. Runs (`/app/runs/`) and Verify (`/app/verify/`) hold the evidence
and are for judges: the README and `JUDGES.md` link to them, and the site's menus do not. Every page is made at build time. Only the Lab's two routes in
`app/api/lab/` need a server. The old addresses `/lab/` and `/explorer/…` lead to the new ones (`lib/redirects.ts`).

```powershell
npm run site:build         # from the repo root
npm start -w payonce-site  # http://localhost:3000
npm run site:dev           # while working on it
```

- **No result is typed.** `lib/evidence.ts` reads `evidence/` at build time and counts the payments again from
  the recorded transactions. The build stops if a file on the checksum list is missing or has changed, if there
  is no finished chaos or demo report, or if a report's counts do not follow from its transactions.
- **The code samples are files the tests run:** `snippets/after.mjs`, `short.mjs` and `before.mjs`, run by
  `packages/payonce/test/snippets.test.ts`.
- **The table of states** comes from the library's own transition table.
- `/raw/` holds the evidence files byte for byte, so their checksums can be compared with `SHA256SUMS`.
- **"Re-check the full run now"** (`lib/verify.ts`) loads the newest full chaos report from `/raw/`, checks its checksum,
  counts it again and compares every transaction with Horizon, all in the visitor's browser. `npm run verify` checks more.
- **"See a real one"** on the landing page (`components/real-payment.tsx`, `readTries` in `lib/lookup.ts`) reads one payment that two servers sent
  from Stellar's testnet servers, in the visitor's browser. A row fills in when its own answer is there. Nothing recorded is shown as read.
- **Motion** is CSS in `app/globals.css`, inside `prefers-reduced-motion: no-preference`. `components/seen.tsx` starts what waits until it
  is seen. Without motion or without JavaScript every page is whole. "Pause motion" stops the loops in the hero and the logos.
- **Logos** are files in `public/logos/`; owners and licences are in `docs/CREDITS.md`.
- **The receipt panel on Verify** (`components/live-receipt.tsx`) asks the contract and Horizon. It says "Recorded" until both have
  answered, and also when they do not answer.
- The projects under "Stellar teams dealing with this problem" are read from `docs/market-evidence.md`.
- The search box on Runs looks through the recorded runs. The live lookup there asks Stellar's public testnet
  servers from the visitor's browser (`lib/lookup.ts`). It only reads.
- Fonts: Urbanist for headings and Jost for text, through `next/font/google`. The build needs Google Fonts once; the site then serves the files itself,
  and a visitor's browser asks Google for nothing. `fonts/` holds the payout console's copies and the licences.
- **In the pages for users, the naive sender is called "Without PayOnce".** The chart in "The difference" is S1 of the newest full run. A test compares it with
  what `npm run stats` puts in the README, and another keeps internal terms off these pages.
- Tests: `site.test.ts`, `site-app.test.ts`, `lab.test.ts` and `lookup.test.ts` in `packages/payonce/test/`.

## The Lab

One press of the button is one request and one run on testnet: a deliberately naive sender and PayOnce (receipt
mode) pay the same five accounts, each through the chaos run's fault proxy, which throws away half of the replies
to a send. Then the chaos audit counts the payments on Horizon. The code is in `lib/lab/`.

**When a run may not start, the page shows a recorded run from `evidence/` and says so.** That happens when a
limit is reached, another run is going, a setting is missing, or testnet or the counter store does not answer.

| Variable | Meaning |
| --- | --- |
| `LAB_NAIVE_SECRET`, `LAB_PAYONCE_SECRET` | Secret keys of two funded **testnet** accounts, used for nothing else |
| `LAB_RECEIPT_CONTRACT` | The receipt contract (C...), see `evidence/receipt-contract-token.md` |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | An Upstash Redis database, for the limits and the lock |
| `LAB_RUNS_PER_IP_HOUR` | Default 3, at most 10 |
| `LAB_PAYMENTS_PER_DAY` | Default 300, at most 1000. A run counts as 20, its worst case |
| `LAB_XLM_PER_DAY` | Default 100, at most 500 |

Without these the Lab shows recorded runs only. To try it on this machine, put them in `apps/site/.env.local`
(ignored by git) and start the site.

- **Testnet only.** The network and the server addresses are fixed in the code. If `NETWORK_PASSPHRASE` names
  another network, or a server says it is on one, nothing is signed.
- The first run creates the five recipient accounts, for 1 XLM each.
- A visitor's address is kept for an hour, as a keyed hash. Only Vercel's own header is believed; on any other
  host all visitors count as one.

What a live run cannot show: a crash and a restart. The store lives only as long as the request. The page links to
Replay a crash instead, which shows recorded runs (the console kill, and S4).

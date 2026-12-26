# PayOnce site

Landing page, docs, the Lab and the evidence Explorer. Every page is made at build time. Only the Lab's two
routes in `app/api/lab/` need a server.

```powershell
npm run site:build         # from the repo root
npm start -w payonce-site  # http://localhost:3000
npm run site:dev           # while working on it
```

- **No result is typed.** `lib/evidence.ts` reads `evidence/` at build time and counts the payments again from
  the recorded transactions. The build stops if a file on the checksum list is missing or has changed, if there
  is no finished chaos or demo report, or if a report's counts do not follow from its transactions.
- **The code samples are files the tests run:** `snippets/before.mjs` and `snippets/after.mjs`, run by
  `packages/payonce/test/snippets.test.ts`.
- **The table of states** comes from the library's own transition table.
- `/raw/` holds the evidence files byte for byte, so their checksums can be compared with `SHA256SUMS`.
- The Explorer's search box looks through the recorded runs. Its live lookup asks Stellar's public testnet
  servers from the visitor's browser (`lib/lookup.ts`). It only reads.
- Fonts: Besley and Public Sans, in `fonts/` with their licences. Nothing is loaded from a font server.
- Tests: `site.test.ts`, `lab.test.ts` and `lookup.test.ts` in `packages/payonce/test/`.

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

What a live run cannot show: a crash and a restart. The store lives only as long as the request. The page says so
and shows the recorded run (S4).

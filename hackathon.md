# Stellar Hacks: Full Orbit

How PayOnce meets the rules, and where to check each judging criterion.

## Rules in short

| Rule | PayOnce |
| --- | --- |
| Submissions run from 14 Dec 2026 to 1 Jan 2027, 18:00 UTC+1 ([official Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules), section 2, updated). Only work done in that time counts | First work on 23 Dec ([spike](evidence/spike-2026-12-23.md)), first commit on 24 Dec (`git log --reverse`) |
| "The repo as it stood at the deadline is what gets judged" ([official Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules), section 4) | Everything needed is in this repo |
| Public, open-source repo with a clear README | [README.md](README.md), [MIT licence](LICENSE) |
| Runs on Stellar, testnet or mainnet, with contract IDs or transaction hashes | **Testnet only.** Contract [`CCK7RB24…DLCJU`](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU); every hash is in [evidence/](evidence/README.md) |
| Clear run instructions, with one command for the demo | [Run it yourself](README.md#run-it-yourself): `npm ci`, then `npm run demo`. Or the [live site](https://payonce-lemon.vercel.app) |
| Say what is unfinished or mocked | [What is real, and what we do not claim](README.md#what-is-real-and-what-we-do-not-claim), [Claims ledger](docs/CLAIMS.md#claims-ledger) |
| A demo video is optional | Not included |

Source: the [hackathon page on DoraHacks](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) and its
[official rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules). They are the authority; this is a summary.

## Criteria, and where to look

"Demo moment" is what to do on the [live site](https://payonce-lemon.vercel.app) or in a terminal.

### Working product (30 points)

*Does it build, run and do what the README says?*

| Look at | Demo moment |
| --- | --- |
| [Receipts](docs/CLAIMS.md#receipts): every count, linked to its file | [Watch it live](https://payonce-lemon.vercel.app/app/live/), press **Start a live run** |
| [Full chaos run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) and the [rules fixed before it](evidence/PROTOCOL-chaos.txt) | [Verify](https://payonce-lemon.vercel.app/app/verify/), press **Re-check the full run now** |
| [engine.ts](packages/payonce/src/engine.ts), [lib.rs](contracts/receipt/src/lib.rs), [CI](.github/workflows/ci.yml) | `npm run demo`, `npm run verify` |

### Innovation (25 points)

*Is it new for Stellar, or a real twist on a known idea?*

| Look at | Demo moment |
| --- | --- |
| It follows the *payment*, not the transaction, and builds a second transaction only when the first is proven dead: [transitions.ts](packages/payonce/src/transitions.ts), test `R4: no second attempt until the first is seen missing twice` in [engine.test.ts](packages/payonce/test/engine.test.ts) | The sequence under [How it works](README.md#how-it-works) |
| The ledger itself refuses the second payment and keeps a receipt: [lib.rs](contracts/receipt/src/lib.rs), [race on testnet](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json) | [Verify](https://payonce-lemon.vercel.app/app/verify/), "One payment that two servers sent" |
| The same idea for AI agents: [agent.ts](packages/payonce/src/agent.ts), [mcp.test.ts](packages/payonce/test/mcp.test.ts) | [Connect an agent](https://payonce-lemon.vercel.app/app/agent/) |

Related work is named under [Where it fits](docs/CLAIMS.md#where-it-fits).

### Market fit (25 points)

*Who is it for, and would they use it?*

| Look at | Demo moment |
| --- | --- |
| [Who it is for](README.md#who-it-is-for) | The three cards on the [landing page](https://payonce-lemon.vercel.app) |
| [Stellar projects that met this problem](docs/market-evidence.md), with links and what the list does not show | [Issue #2963](https://github.com/stellar/stellar-docs/issues/2963) in Stellar's own docs |
| [Payout console](apps/console/README.md): what an app looks like with PayOnce in it | [Check an account](https://payonce-lemon.vercel.app/app/check/), press **Try an example** |

We have no users to report yet, and claim none.

### Code quality (20 points)

*Would another developer trust it and build on it?*

| Look at | Demo moment |
| --- | --- |
| [Tests by type](README.md#record-so-far) | `npm test` |
| [Security Lab](README.md#security-lab): each attack has a named test | `npm run test:attack` |
| Random faults and crashes: [fuzz.test.ts](packages/payonce/test/fuzz.test.ts). Rust: [test.rs](contracts/receipt/src/test.rs) | `npm run test:contract` |
| [Decisions and findings](docs/DECISIONS.md), [what went wrong](docs/HOW-WE-BUILT.md), [security](SECURITY.md), [AI usage](AI_USAGE.md) | `git log` |

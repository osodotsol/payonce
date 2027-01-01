# Stellar Hacks: Full Orbit

How PayOnce meets the rules, and where to check each judging criterion.

## Rules in short

| Rule | PayOnce |
| --- | --- |
| Submissions run from 14 Dec 2026 to 1 Jan 2027, 18:00 UTC+1 ([official Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules), section 2, updated). Only work done in that time counts | First work on 23 Dec ([spike](evidence/spike-2026-12-23.md)), first commit on 24 Dec (`git log --reverse`) |
| "The repo as it stood at the deadline is what gets judged" ([official Rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules), section 4) | Everything needed is in this repo |
| Public, open-source repo with a clear README | [README.md](README.md), [MIT licence](LICENSE) |
| Runs on Stellar, testnet or mainnet, with contract IDs or transaction hashes | **Testnet only.** Contract [`CCK7RB24…DLCJU`](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU); every hash is in [evidence/](evidence/README.md) |
| Clear run instructions, with one command for the demo | [How to run](README.md#how-to-run): `npm ci`, then `npm run console:testnet`. No key needed. Or the [live site](https://payonce-lemon.vercel.app) |
| Say what is unfinished or mocked | [What is real, and what we do not claim](README.md#what-is-real-and-what-we-do-not-claim), [Claims ledger](docs/CLAIMS.md#claims-ledger) |
| A demo video is optional | [Demo video (3:00)](https://youtu.be/Z8pEdWd1bHo) |

Source: the [hackathon page on DoraHacks](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail) and its
[official rules](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/rules). They are the authority; this is a summary.

## Criteria, and where to look

The same table, with the same proofs, is in the [README](README.md#for-judges) and in [JUDGES.md](JUDGES.md#the-four-criteria).

<!-- criteria:start -->
| Criterion | What to look at | Proof |
| --- | --- | --- |
| **Working product** (30) | The [live site](https://payonce-lemon.vercel.app/) and its [live Lab](https://payonce-lemon.vercel.app/app/live/), `npm run console:testnet`, `npm run demo`, the [Verify page](https://payonce-lemon.vercel.app/app/verify/), and the [receipt contract](https://stellar.expert/explorer/testnet/contract/CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU) on testnet. 1,000 payments under faults, in the setups it protects: 0 paid twice, 0 missing | [fault run](evidence/reports/chaos-2026-12-24T15-57-28-877Z.md) · [console killed, 10 of 10 paid once](evidence/live/console-testnet-2026-12-31T18-39-12-752Z.json) · [demo](evidence/demo/chaos-2026-12-30T06-22-09-815Z.md) |
| **Innovation** (25) | The receipt contract refuses a second payment on the ledger itself. A new transaction is built only when the old one is proven dead. AI agents get the same protection, with a cap and an approval. [What only PayOnce does](README.md#what-only-payonce-does) | [two servers race, one pays](evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json) · [proven dead, then paid once](evidence/live/expiry-2026-12-24T12-42-24-339Z.json) · [an agent repeats itself](evidence/live/mcp-agent-2026-12-26T14-48-52-735Z.json) |
| **Market fit** (25) | Teams and apps that pay many people from code, and AI agents that pay. 11 public issues and pull requests in 10 Stellar projects. In a fixed sample of 73 busy mainnet accounts, read only, 63 had payments that look repeated. This is not a rate of double payments. Three ways to use it: library, MCP server, account check | [the issues](docs/market-evidence.md) · [mainnet sample, totals](evidence/live/mainnet-scan-2026-12-31T15-34-38-097Z.json) · [who it is for](README.md#who-it-is-for) |
| **Code quality** (20) | 940 tests, TypeScript and Rust. 13 of 13 named attacks held off. CI builds the deployed contract again and compares the hash. Our security review found a critical bug; it is fixed, with tests. `npm run verify` counts all results again | [tests](evidence/runs/2027-01-01T11-45-20-564Z-test.txt) · [CI run 53105524364](https://github.com/osodotsol/payonce/actions/runs/53105524364) · [security review](docs/CLAIMS.md#findings-of-our-security-review) |
<!-- criteria:end -->

Below is more for each criterion. "Demo moment" is what to do on the [live site](https://payonce-lemon.vercel.app) or in a terminal.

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
| [Payout console](README.md#the-payout-console): what an app looks like with PayOnce in it | [Check an account](https://payonce-lemon.vercel.app/app/check/), press **Try an example** |

We have no users to report yet, and claim none.

### Code quality (20 points)

*Would another developer trust it and build on it?*

| Look at | Demo moment |
| --- | --- |
| [Tests by type](README.md#record-so-far) | `npm test` |
| [Security Lab](README.md#security-lab): each attack has a named test | `npm run test:attack` |
| Random faults and crashes: [fuzz.test.ts](packages/payonce/test/fuzz.test.ts). Rust: [test.rs](contracts/receipt/src/test.rs) | `npm run test:contract` |
| [Decisions and findings](docs/DECISIONS.md), [what went wrong](docs/HOW-WE-BUILT.md), [security](SECURITY.md) | `git log` |

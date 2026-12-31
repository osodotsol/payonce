# Market evidence: other projects with this problem

Found by search on 23 Dec 2026. **All links were opened again on 28 Dec 2026** through GitHub's API. The summaries
say what the text of each issue or pull request describes, in our words. They do not say whether an issue
is open, fixed or confirmed by its maintainers, and nobody listed here has endorsed PayOnce.

| Project | What it describes | Link | Checked |
| --- | --- | --- | --- |
| stellar/stellar-docs | The JavaScript payment example says in a comment that `DUPLICATE` and `TRY_AGAIN_LATER` need handling, then throws on both | [issue #2963](https://github.com/stellar/stellar-docs/issues/2963) | 28 Dec: closed |
| stellar/stellar-docs | A change to that example: resend the same signed transaction on `TRY_AGAIN_LATER`, and look the hash up before giving up | [PR #2978](https://github.com/stellar/stellar-docs/pull/2978) | 28 Dec: merged |
| Neurowealth/Backend | After a confirmation timeout the transaction hash is cleared and the payment is submitted again, which risks a second payment | [issue #657](https://github.com/Neurowealth/Backend/issues/657) | 28 Dec: closed |
| Ethereal-Future/FuTuRe | A client that retries before it gets a response can submit the same payment twice, because no idempotency key or hash is checked | [issue #1682](https://github.com/Ethereal-Future/FuTuRe/issues/1682) | 28 Dec: closed |
| StellarState/SS-backend | A payout is sent inside a database transaction; if that rolls back after the payout landed, a retry pays again | [issue #616](https://github.com/StellarState/SS-backend/issues/616) | 28 Dec: closed |
| Parashield-Protocol/parashield-backend | `DUPLICATE` is returned as success, although the transaction may still be pending | [issue #1043](https://github.com/Parashield-Protocol/parashield-backend/issues/1043) | 28 Dec: closed |
| dupdab/dupdap-backend | The same transaction can be processed twice, so one payment may be confirmed twice in the app's own records | [issue #1228](https://github.com/dupdab/dupdap-backend/issues/1228) | 28 Dec: closed |
| ecotask-network/EcoTask-backend | Reward payments carry no idempotency key; if the process dies after sending and before saving, the reward is sent again | [issue #53](https://github.com/ecotask-network/EcoTask-backend/issues/53) | 28 Dec: closed |
| Neziahtech/streampay | A request for an SDK retry policy in which a retry cannot submit the same thing twice | [issue #497](https://github.com/Neziahtech/streampay/issues/497) | 28 Dec: closed |
| stellar-star | A hand-written fix: submissions are deduplicated by signed transaction, because a retry or a double tap could charge the payer twice | [PR #300](https://github.com/Soumen1080/stellar-star/pull/300) | 28 Dec: merged |
| stellar-goal-vault | A proposed fix, written by hand: a retry resumes the same signed transaction instead of signing a new one | [PR #1320](https://github.com/ritik4ever/stellar-goal-vault/pull/1320) | 28 Dec: open |
| Fortexa | Not summarised, and not counted | PR #261 | link not publicly reachable (PRs disabled) |

The repository owners of `stellar-star` and `stellar-goal-vault` were matched by name and pull request
number. "Closed" says only that GitHub shows the issue as closed, not how it was solved.

That makes 10 projects: every project above except Fortexa, whose link cannot be opened. `stellar-docs` has
two rows and counts once.

## What the list shows, and what it does not

- Several projects, working separately, describe the same failure: a payment is sent, the answer is
  unclear, and the retry builds a new payment.
- Two entries differ. `dupdap-backend` is about counting one payment twice in an app's records, which
  PayOnce does not address. `streampay` asks for a feature and does not report a loss.
- The list does not show that anybody lost money, or how common the problem is.

## Repeated payments on mainnet, counted

We counted how many accounts of a fixed sample have payments that look repeated, with the same rules as our account check. **This is not a rate of double
payments.** The sample holds only busy accounts, and repeats can be legitimate: trading bots, exchanges that pay the same address, airdrops and
recurring pay look exactly the same. The ledger does not show intent, so nobody can tell from this count whether any repeat was a mistake.

<!-- scan:start -->
Run on 31 Dec 2026, read-only ([report](../evidence/live/mainnet-scan-2026-12-31T15-34-38-097Z.json), totals only). The sample was fixed before the run: ledgers 66233543 to 66234262, about one hour, and every account in them that sent at least 20 payments, 100 accounts at most.

| What was counted | Accounts |
| --- | --- |
| Sent a payment in the range | 2,536 |
| Sent at least 20, and so were in the sample | 73 |
| Have at least one strong possible duplicate in up to 24 hours | 63 |
| Have only weak ones | 1 |
| Have none | 9 |
| History cut off at the limit of 2,000 operations, so not all of it was read | 31 of 73 |

"Strong" means the same recipient, asset and amount, with the same memo or PayOnce receipt key, or within 10 minutes.
<!-- scan:end -->

What it shows: in this sample, payments that look repeated are common, and the ledger alone does not separate a mistake from a payment that was meant. The method, fixed before the run:
[PROTOCOL-mainnet-scan.txt](../evidence/PROTOCOL-mainnet-scan.txt). No account is named in the report or anywhere in this repo.

## The same trap, reproduced by us

We resent one signed payment on testnet after it had landed. The replies ended in `TRY_AGAIN_LATER`, which
reads like "not sent yet". An app that believes it builds a new transaction and pays twice. Record:
[spike of 23 Dec 2026](../evidence/spike-2026-12-23.md), transaction
[`87869726…`](https://stellar.expert/explorer/testnet/tx/87869726bffa90553620814977e5701f36035bfdcf22c046df039ec3f38f6ae8).

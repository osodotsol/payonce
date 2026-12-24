# Spike: ledger-bounds expiry — 24 Dec 2026 (testnet)

Script: `bench/spike-ledgerbounds.mjs` · Raw output: `docs/proof/spike-ledgerbounds-output.txt`

Result: **PASS**. D4 is confirmed on testnet for a classic payment.

| Item | Observed |
| --- | --- |
| Transaction | `217137ba2ad45738bc4a266622fc196c139535f034a0c5becba94956780398a3` |
| Latest ledger at build | 6412913 |
| `maxLedger` | 6412915 |
| Latest ledger at submission | 6412916 |
| `sendTransaction` status | `ERROR` |
| Result code | `tx_too_late` in the raw JSON, `txTooLate` as the SDK's `type` |
| `getTransaction(hash)` | `NOT_FOUND` |
| Payee balance | 10006.0000000 before and after (unchanged) |

## Limits of this evidence

- Classic payment only. A receipt-mode (Soroban) transaction was not tested this way.
- The raw result shows `fee_charged: 100`. The payer balance was not checked, so this run
  does not show whether a rejected submission costs a fee.
- One `NOT_FOUND` lookup was made. The library requires two (R4, F06).

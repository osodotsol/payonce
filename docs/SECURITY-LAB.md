# Security Lab

Each attack is a test with a name. One command runs exactly these, on a pretend ledger, without a network or a key:

```bash
npm ci
npm run test:attack
```

It ends with one line for each attack and `SECURITY LAB OK`. It proves the logic and says nothing about testnet; the
[records](CLAIMS.md#receipts) do that.

<!-- attacks:start -->
| Attack | Expected result | Test |
| --- | --- | --- |
| Same key twice | The stored result comes back. Nothing is sent | [engine.test.ts](../packages/payonce/test/engine.test.ts): `R1: one intent per key: paying again returns the stored result and never sends` |
| Same key, different amount, recipient or asset | `KeyConflict`. Nothing is sent | [engine.test.ts](../packages/payonce/test/engine.test.ts): `F14: same key, different recipient, amount or asset: KeyConflict, nothing sent` |
| Crash between sign and send | `resume()` sends the saved bytes. Paid once | [engine.test.ts](../packages/payonce/test/engine.test.ts): `F08: a crash after saving, before sending, resumes and pays once` |
| Crash after send, before the result is saved | `resume()` finds the payment. Sent once, paid once | [engine.test.ts](../packages/payonce/test/engine.test.ts): `F09: a crash after sending, before the result is saved, does not pay again` |
| Two workers retry at once, one store | One pays, the other waits. Same result | [engine.test.ts](../packages/payonce/test/engine.test.ts): `F10: two workers on one store: one pays, the other waits and gets the same result` |
| Four processes race for one lock | Exactly one gets it | [store.test.ts](../packages/payonce/test/store.test.ts): `four processes racing for one lock: one gets it (F10)` |
| Two servers retry at once, separate stores, receipt mode | One transaction pays. Both end `CONFIRMED` | [engine.test.ts](../packages/payonce/test/engine.test.ts): `F11: two servers with separate stores: one transaction pays, both end CONFIRMED` |
| The transaction expired and never landed | A new one is built only after the first is proven dead. Paid once | [engine.test.ts](../packages/payonce/test/engine.test.ts): `F06: expired and never landed builds a new attempt that pays once` |
| Not found, but not proven dead yet | No second transaction until it is missing twice, a ledger apart, after expiry | [engine.test.ts](../packages/payonce/test/engine.test.ts): `R4: no second attempt until the first is seen missing twice, a ledger apart, after expiry` |
| `TRY_AGAIN_LATER` after the payment landed | The reply is only a hint. Paid once | [engine.test.ts](../packages/payonce/test/engine.test.ts): `F02: TRY_AGAIN_LATER is only a hint, even after the payment landed` |
| `DUPLICATE` for a payment that never arrived | It keeps looking the hash up. Paid once | [engine.test.ts](../packages/payonce/test/engine.test.ts): `F03: DUPLICATE is only a hint: it keeps looking the hash up` |
| The ledger says only "trapped" and hides `AlreadyPaid` | The receipt decides: found means paid, missing means try again. Paid once | [engine.test.ts](../packages/payonce/test/engine.test.ts): `F-10: a trapped pay reads the receipt: found confirms, missing tries again` |
| Random faults, crashes, stalls and racing workers | Every key lands at most once, in every seeded run | [fuzz.test.ts](../packages/payonce/test/fuzz.test.ts): `classic: every key lands at most once and every intent is final`, `receipt: every key lands at most once and every intent is final` |
<!-- attacks:end -->

The contract has its own test for a second payment with the same key: `second_pay_returns_already_paid_and_moves_no_money` in
[test.rs](../contracts/receipt/src/test.rs), run by `npm run test:contract`. Keys, trust and data: [SECURITY.md](../SECURITY.md).

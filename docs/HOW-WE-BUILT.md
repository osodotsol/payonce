# How we built it

This is the short version of [DECISIONS.md](DECISIONS.md), where every finding has a number (F-01, F-02 and so
on). Dates come from the git log. It includes what went wrong.

## The milestones as they happened

**Before the build, 23 Dec.** A spike on testnet answered one question: can this work at all? It could, and it
showed the trap that the project is about. After a payment had landed, sending it again was answered with
`TRY_AGAIN_LATER` ([record](../evidence/spike-2026-12-23.md)).

**M0, setup, 24 Dec.** The repo, the receipt contract with its tests, and the first parts of the library. Two
more spikes: only one of several processes can claim a key in SQLite, and an expired transaction is refused by
ledger number ([sqlite](../evidence/spike-sqlite.md), [ledger bounds](../evidence/spike-ledgerbounds.md)).
We skipped the milestone gate here and made up for it together with M1.

**M1, core library, 24 Dec.** The state machine, both stores and the public API, all against a fake network. A
seeded fuzz and two reviews then found mistakes in it (F-23, F-26, F-27).

**M2, live on testnet, 24 Dec.** First single payments, then lost replies, real process kills, expiry and a race
between two processes. The contract was replaced once, because its receipt did not record the token (F-24, F-31).
All the live scripts passed when Samuel ran them ([index](../evidence/README.md)).

**M3, chaos and audit, from 24 Dec.** The naive sender, seven fault scenarios, the ledger audit and the one-command
demo. A dry run found one more library bug (F-47), and repeating the test suite found flaky tests (F-48, F-49). The
results so far are in the [evidence index](../evidence/README.md).

## Hard problems

### 1. The reply that looks like "not sent" (spike, rule R3)

A payment that has landed can be answered with `TRY_AGAIN_LATER`. Code that trusts the reply pays twice.
**Guard:** no reply ever changes the state of a payment. Only a lookup by transaction hash and the ledger number do.

### 2. A blocked payment does not say why (F-10)

When the contract refuses a second payment, the ledger only shows `invokeHostFunctionTrapped`. The contract's own
error, `AlreadyPaid`, is visible in simulation and not in the result. We had planned to read it from the result.
**Guard:** after any failed receipt-mode payment, the library reads the receipt. If that read fails, the answer is
"unknown", never "no receipt".

### 3. "Not found" is not always proof (F-12)

RPC servers forget old transactions. For a payment older than their history, `NOT_FOUND` says nothing.
**Guard:** each attempt stores the ledger it was built at. If the server's history starts later than that, the library
reads the receipt, or stops with NEEDS_ATTENTION in classic mode.

### 4. Two servers, one stopped too early (F-23)

The fuzz found it with receipt seeds 104 and 142. Server B gave up on a payment, and server A, with a store of its
own, paid it later. Nothing was paid twice, but a person who read B's status could have paid by hand.
**Guard:** the library looks at the receipt once more before it stops, and the reason tells the reader to check the
receipt first. The final state of one store is still only that store's view, and we say so.

### 5. We broke our own first rule (F-27)

The engine used the last submission error to decide when to stop. That is exactly what rule R3 forbids. The plan
review caught it. **Guard:** replies are now ignored completely. This has a cost: a payer without money for fees is
retried until the attempts run out, and holds up that payer's other payments meanwhile.

### 6. The receipt did not say which token (F-24, F-31)

Two servers that used one key for the same person and amount, but in different assets, would have looked like one
payment. **Guard:** a new contract whose receipt records the token. The library confirms only if token, recipient and
amount all match. It also stores which contract a payment uses, because a new contract knows nothing of the old one's
receipts (F-26).

### 7. A busy database could end a payment call (F-47)

Two processes shared one SQLite file on a loaded machine. One waited its full turn, got "database is locked", and
`pay()` threw. No payment was lost or doubled, but one server should not be able to stop another. The M1 tests had
missed it, since none of them waited long. **Guard:** the store reports that it is busy, and the engine waits and tries
again, as it does when the network is down.

### 8. The race that proved nothing (F-36, F-40)

In our first live race both servers read the same sequence number and built the same transaction. The network itself
kept it to one payment, and our contract was never needed. A setup without protection can look safe by luck.
**Guard:** a second race in which both transactions are valid. There the contract blocked the duplicate, which still
cost a fee ([record](../evidence/live/race-receipt-2026-12-24T12-44-17-807Z.json)).

### 9. The receipt was visible before the transaction (F-49)

In the race script, one server could settle from the receipt before its own blocked transaction could be looked up.
The script looked once, found nothing and failed. The live run had passed only because the timing was kind.
**Guard:** the script waits for the transaction, with a limit, so one that never landed still fails.

### 10. Tests that passed or failed depending on the folder (F-29, F-48)

On Windows, VS Code opens the repo as `c:\…` with a small letter. vitest's default way of running tests then failed in
every file, while the same command passed from `C:\…`. We had called the upgrade fine after testing only one of them
(F-28). **Guard:** the test runner is set to a mode that passes from both. Later, repeated full runs also failed now and
then, because tests that start processes ran out of time on a busy machine. They now have longer limits. After the
last change (F-50) the suite passed three times in a row.

## What is still weak

- Every payment ran on testnet. On mainnet we only read and counted.
- In classic mode, two servers with separate stores can pay twice. We document it and test for it (scenario S5c), but do
  not prevent it.
- One payer sends one payment at a time (F-19). Large batches from one account are slow.
- The naive sender is our own example. It shows that the bug is real, not how often it happens to others.

# How long testnet keeps a receipt: 29 Dec 2026

The contract asks for 535,680 ledgers, about 31 days (`TTL_EXTEND` in `contracts/receipt/src/lib.rs`). The ledger gives 120,960, about
7 days at 5 seconds a ledger. Read at 08:48 UTC; nothing was signed or sent.

## The network's setting

```powershell
stellar network settings --network testnet --output json
```

`state_archival`: `"min_persistent_ttl":120960`, `"max_entry_ttl":3110400`.

## Two real receipts

From the run `live/race-receipt-2026-12-24T12-44-17-807Z.json`, contract
`CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU`, read with the RPC method `getLedgerEntries`:

| Receipt key | Written in ledger | Lives until ledger | Difference |
| --- | --- | --- | --- |
| `643e5ecbf4354d8c9f0b6061f8fd02b5418b07b650cea4e78ec40dbc4a078a93` | 6418522 | 6539481 | 120,959 |
| `6baf73328ab0a4ffabca9271574f6e608f1cca93d60ba2767345c30f07136297` | 6418524 | 6539483 | 120,959 |

## Why

`extend_ttl(key, 17280, 535680)` does something only when fewer than 17,280 ledgers are left. A new entry starts with the network's minimum, which is more, so the
call changes nothing.

After that time the ledger archives an entry; it does not simply delete it. What a second payment with the same key does then was not measured.

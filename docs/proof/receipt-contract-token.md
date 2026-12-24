# Receipt contract with the token in the receipt: 24 Dec 2026 (testnet)

Replaces the M0 contract for all new work (F-24). `receipt()` now returns
`{ token, to, amount, ledger }`. `pay` and the error numbers are unchanged. The older contracts and
their records (`spike-2026-12-23.md`, `testnet-costs.md`) are left as they were.

- Contract ID: `CCK7RB24JOGQBAPK6UHJOZ7I7YZWXAORWHSSWI3O3HZITCRMN5CDLCJU`
- Wasm hash: `90f71f4c76a7a80a3f3a1544300674d44253fe0863220808b3fb257c99e92dd3` (2540 bytes)
- Upload transaction: `25705376aac6903a6ba877d929699ed6fe235059027f15d458ab0c9936c0a908`
- Deploy transaction: `8e2cc794e7417fa404935065803d65f828cc687775db544a16b0e0a7a8ed807f`

Command, with `stellar 30.1.0`:

```powershell
stellar contract build
stellar contract deploy --wasm target/wasm32v1-none/release/receipt.wasm --source-account payer --network testnet --cost
```

## Cost, in stroops (1 XLM = 10,000,000), copied from the CLI output

| Step | Proposed | Charged | Non-refundable | Refundable charged | Refunded |
| --- | --- | --- | --- | --- | --- |
| Upload the wasm (once per wasm) | 2,935,819 | **2,549,994** | 9,987 | 2,539,907 | 385,825 |
| Deploy the instance | 21,376 | **14,815** | 3,234 | 11,481 | 6,561 |
| Total | 2,957,195 | **2,564,809** | | | |

Each charged figure includes the inclusion fee of 100. The total is about 0.256 XLM. The upload fee
was missing from `testnet-costs.md`, because that wasm was already installed (F-03).

The first `pay` on this contract was made by `scripts/live/smoke-receipt.mjs` on 24 Dec
(`live/smoke-receipt-2026-12-24T11-25-09-126Z.json`).

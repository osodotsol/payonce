# Testnet costs — 24 Dec 2026

Measured with `stellar 30.1.0` and `--cost` on Stellar testnet. Fees are in stroops
(1 XLM = 10,000,000 stroops). Figures are copied from the CLI output; nothing is estimated.

## Deploy the receipt contract

Command:

```powershell
stellar contract deploy --wasm .\target\wasm32v1-none\release\receipt.wasm `
  --source-account payer --network testnet --cost
```

- New contract: `CAHVLJBC5ENN7UAONOHPG6UEVLVEN7YACWWIYSZLDHEUFUIOY4KZP4RY`
- Transaction: `18edf013cfe42b1d5ad75729c45b7bc92e74fb54c6fd9187232798d8d656e2e7`
- Wasm hash: `1a147619bb3ead5efc6dcb501667340df0069388ca5cbadf6aeb8197ac5ef92c` (2467 bytes)
- Fee proposed: **21,376** (inclusion 100 + resource 21,276; non-refundable 3,234, refundable 18,042)
- Fee charged: **14,815** (inclusion 100 + resource 14,715; non-refundable 3,234, refundable 11,481); refunded 6,561

Caveat: the CLI printed “Skipping install because wasm already installed” — the same wasm
hash was installed on testnet by the 23 Dec spike deploy. This figure is the cost of
deploying a contract *instance* for an already-installed wasm; it excludes the one-time
WASM upload fee, which was not measured here.

## One receipt `pay`

Command:

```powershell
stellar contract invoke --id CAHVLJBC5ENN7UAONOHPG6UEVLVEN7YACWWIYSZLDHEUFUIOY4KZP4RY `
  --source-account payer --network testnet --cost -- pay `
  --payer <payer> --token CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC `
  --to <payee> --amount 10000000 --key 0102...1f20
```

- Transaction: `800bc5f5a0d4ff542edc85c80e22cc7deb8718d7c3e31e45a2ea5f3aad9dcf60`
- Result: Success; token transfer event of 10,000,000 (1 XLM) to the payee
- Fee proposed: **49,105** (inclusion 100 + resource 49,005; non-refundable 9,059, refundable 39,946)
- Fee charged: **39,687** (inclusion 100 + resource 39,587; non-refundable 9,059, refundable 30,528); refunded 9,418

## Use in the mainnet budget (D3)

At the charged testnet rates, one receipt `pay` costs 39,687 stroops ≈ 0.00397 XLM on top
of the 1 XLM transferred (the amount is returned in the same transaction). A deploy of an
already-installed wasm costs 14,815 stroops ≈ 0.00148 XLM. Mainnet fees may differ; these
are testnet measurements.

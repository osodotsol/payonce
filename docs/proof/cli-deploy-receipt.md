# `payonce deploy-receipt` on testnet: 24 Dec 2026

The built CLI (`packages/payonce/dist/cli.js`), run with a new throwaway account funded by Friendbot
(`GBRT3YXBTAESYDJITQHCLJHFFYGWLJXWDF7FLDVI32L4A3R7HLTC5IPG`; its key was never written anywhere).

| Run | Output |
| --- | --- |
| `payonce init --force` | `RPC server answers: testnet, ledger 6418168` |
| `payonce deploy-receipt --network testnet` | contract `CAQFTSBPK3NMPCA3YLL2TVM6OKFSDQ6TJWAHMYVZVT5LELXRMTAQ4OKB`, transaction `ad0c71e26957ccd794a076056999cde6232ade724f6f8f2eeacad2f3e33ef71f` |
| the same command again | `already deployed by this account; nothing was sent`, same contract ID |

- The wasm read back from the new contract has hash
  `90f71f4c76a7a80a3f3a1544300674d44253fe0863220808b3fb257c99e92dd3`, the same as
  `receipt-contract-token.md`.
- The transaction landed in ledger 6418171 and was charged 14,937 stroops. Horizon's record
  of it: `cli-deploy-receipt.json`.
- **Not shown here:** the upload step. That wasm was already on testnet, so the CLI skipped it. The
  step is tested only against a stub.

This contract is a test of the command. The project's contract is still the one in
`receipt-contract-token.md`.

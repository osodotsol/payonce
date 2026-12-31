# Security

PayOnce never holds funds or secret keys. The app signs; PayOnce stores only public data
about payments.

## Keys

- The signer is passed in by the app. No secret key is written to the store, logs, reports,
  tests or the browser bundle.
- Demo apps and spikes use throwaway testnet keys from `.env.local` (gitignored) or shell
  env vars only, server-side only.
- Never print a secret. To hand the payer key to a script, set `$env:PAYER_SECRET` from
  `stellar keys show payer` in the same shell without echoing it.
- `.claude/settings.json` denies reading `.env` and `.env.*`; `.gitignore` excludes them
  except `.env.example` (variable names only).

- The CLI reads the key from `PAYONCE_SECRET` only. It refuses arguments and config files that contain
  a secret key, refuses mainnet, and asks the RPC server for its network before it signs.
- `chaos/crash-worker.mjs` gets the key through its environment, like the live scripts that start it.
- The chaos run and the demo pay from throwaway testnet accounts. Their keys exist only in memory and
  reach the worker processes as a message, never by command line, environment or file. If the demo has
  to deploy a contract, it hands its own throwaway key to our CLI in that process's environment. All
  printed lines and reports are checked for secret keys first.

- The MCP server (`packages/payonce-mcp`) reads the key from `PAYONCE_SECRET` only and deletes the variable after reading
  it. It takes no arguments, refuses mainnet, removes anything that is a valid secret key from every answer and log line,
  and logs only the kind of an unexpected error. An approval counts only for the exact payment that was asked about. The
  host and the person's client are trusted; the model is not.
- `payonce check-account` and its page in the Explorer have no key and cannot sign. They read Horizon.

## Data

- The store holds public payment data: addresses, amounts, transaction hashes and signed
  transaction XDR. Signed XDR can be resubmitted by anyone holding it, but it can land at
  most once, so the store is treated as sensitive, not secret.
- Reports of the live scripts in `evidence/live/` include the signed testnet transactions they
  sent. A landed transaction is public on the ledger anyway, and an expired one can never land. The
  scripts never record a key, and check every report for one before writing it.
- Amounts are integer strings in the smallest unit. Keys, amounts and addresses are
  validated before signing.
- The ledger audit reads Horizon directly and never trusts the PayOnce store.

## Contract

- `pay(payer, token, to, amount, key)` requires the payer’s auth, refuses non-positive
  amounts (`BadAmount`), refuses a second payment for the same (payer, key) (`AlreadyPaid`)
  before transferring anything, then transfers via the token’s SAC and stores the receipt
  for [about 7 days on testnet](evidence/receipt-lifetime.md). The receipt records the token, recipient, amount and ledger.
- The receipt key is scoped per payer, so one payer cannot block another’s keys.
- No admin, no upgrade function, no funds held by the contract.
- The deployed contract has a lifetime on the ledger (F-75). It was extended on 30 Dec 2026: the instance until ledger 7053248
  ([transaction](https://stellar.expert/explorer/testnet/tx/0bccf8913e691df9f1586d366caf04cede6c5858204b62e16564cf05c985f877)) and
  the code until ledger 7053250 ([transaction](https://stellar.expert/explorer/testnet/tx/f44d903291bbf8ec9f4ef8518f1fec711581730b6b65b87a3330e6acef1193d9)),
  about 30 Jan 2027 ([record](evidence/receipt-lifetime.md)). Whoever runs it has to extend it again before then.

## Reporting

Report a vulnerability privately to the maintainer (Samuel Oti) before opening a public
issue. Include the affected file, a reproduction, and the impact. Do not test against
mainnet or with real funds.

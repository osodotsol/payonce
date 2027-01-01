# PayOnce — agent guide

**Product:** “Retry anything. Pay once.” A TypeScript library plus a small Soroban receipt
contract that makes every Stellar payment land exactly once through timeouts, crashes,
restarts and two servers retrying at the same time. Every payment gets an on-chain receipt.
Spec: `docs/PLAN.md` (canonical; never edit it — propose changes in `docs/DECISIONS.md`).

**Stack:** TypeScript (ESM, strict, tsup, vitest), Node 24 with built-in `node:sqlite`,
Rust + soroban-sdk 30, Stellar CLI 30.1, `@stellar/stellar-sdk@17.4.0` (pinned).

## Folder map

| Path | What it is |
| --- | --- |
| `packages/payonce/` | The library: model, transitions, key, store, stellar helpers ; state machine and API; CLI in `src/cli/` |
| `packages/payonce-mcp/` | MCP server for AI agents, on the public API only (D12). Private; tests in `packages/payonce/test/mcp.test.ts` |
| `contracts/receipt/` | Soroban receipt contract `pay` / `receipt` + Rust tests |
| `bench/` | Feasibility spike scripts (sqlite, ledgerbounds) |
| `scripts/live/` | Live testnet scripts. **Samuel runs these, not the agent** (agent: `--dry-run` only); reports go to `evidence/live/` and `evidence/reports/` |
| `examples/` | `npm run example:pay-twice`: the library in one short file, keyless, on testnet. It pays for real there, so run it only when asked |
| `scripts/demo.mjs` | `npm run demo`, the judges' one command. Same rule: the agent uses `npm run demo -- --dry-run` |
| `chaos/` | Fault proxy, crash points, naive baseline, chaos run and report, ledger audit (see its README) |
| `apps/site/` | Next.js site: landing, docs, and the app under `/app/` (Lab, account check, crash replay, runs, verify). Pages read `evidence/` at build time; only `app/api/lab/` needs a server (`lib/lab/`, testnet only) |
| `apps/console/` | Payout console: example app on the public API only. Agent: `npm run console:dry-run` only |
| `evidence/` | Proof: pass rules (`PROTOCOL-*.txt`), full output of our checks (`runs/`), live, chaos and demo (`evidence/demo/`) reports, generated `README.md` and `COSTS.md`, `SHA256SUMS` |
| `docs/` | `PLAN.md`, `DECISIONS.md`, `ROADMAP.md` (PLAN is canonical and never edited) |
| `.claude/` | Settings, skills (`payment-rules`, `stellar-rpc`, `testing`, `milestone-gate`), agents |

## Rules

- **Testnet only in M0–M4.** The library takes the network explicitly. Mainnet needs
  `allowMainnet: true` plus a spending cap (M1 design, used only in the M5 proof run with
  Samuel’s approval). The site and console demos refuse the mainnet passphrase.
- **Never print, log or commit secrets.** Keys live only in `.env.local` (gitignored) or
  the shell env for one command. Pass `PAYER_SECRET` only via `$env:PAYER_SECRET` in the
  same shell; never `stellar keys show` into output.
- No git push, no remote, no npm publish, no deploys except testnet contracts, no new
  accounts except Friendbot testnet keys.
- Don’t edit `docs/PLAN.md`; propose changes in `docs/DECISIONS.md`.
- Every module gets tests in the same task. **No invented numbers** in docs or UI — every
  figure comes from a file in `evidence/`.
- Commit locally after each task.
- Only the ledger decides (R3): never move an intent on a `sendTransaction` reply alone.

## Commands (run from the repo root, PowerShell)

```powershell
npm test              # vitest (packages/payonce)
npm run typecheck     # tsc --noEmit, strict
npm run lint          # eslint
npm run build         # tsup → packages/payonce/dist
npm run test:contract # cargo test (Rust contract tests)
npm run evidence:sums # refresh evidence/README.md, COSTS.md and SHA256SUMS
npm run site:build    # library, then the site in apps/site/.next
npm run console:dry-run # payout console on a pretend ledger
npm run console:testnet # the same on testnet with a new Friendbot payer; Samuel runs it, not the agent
npm run build:mcp     # library, then packages/payonce-mcp/dist
npm run record -- test typecheck verify check-repo  # keep full outputs in evidence/runs/
npm run stats         # fill the generated blocks of README, JUDGES, docs/CLAIMS.md and docs/SECURITY-LAB.md from evidence/; again after `record`
npm run test:attack   # the Security Lab's named attack tests only; not next to npm test
npm run check-links   # links in the public documents
stellar contract build  # builds target\wasm32v1-none\release\receipt.wasm
```

Spikes: `node bench/spike-sqlite.mjs`; `node bench/spike-ledgerbounds.mjs` (needs
`$env:PAYER_SECRET`, `$env:PAYEE`).

## Working agreements

- Skills carry the detail: `payment-rules` (R1–R8, F01–F14, transitions),
  `stellar-rpc` (send/get statuses, spike learnings), `testing` (suites, audit, honesty).
- Before finishing a task that changes behaviour, run the tests for that module.
- **Run `/milestone-gate` at the end of each milestone.** It runs every check, ticks
  `docs/ROADMAP.md`, runs the `plan-reviewer` agent and writes the check-in report.

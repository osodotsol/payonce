# AGENTS.md

All agents working in this repo follow `CLAUDE.md`. Read it first.

- Spec: `docs/PLAN.md` (never edit; propose changes in `docs/DECISIONS.md`).
- Testnet only. A mainnet run is optional (D3) and needs Samuel's approval first. Never print, log or commit secrets.
- Every module gets tests in the same task. No invented numbers; figures come from `evidence/` (index: `evidence/README.md`).
- How to run (README, "How to run"): `npm ci`, then `npm run console:testnet` starts the demo without a key, on testnet. It pays there, so an agent runs it only when asked; otherwise use `npm run console:dry-run`.
- No environment variables needed. `PAYER_SECRET` is only for the scripts in `scripts/live/`.
- What to press and what you should see: [docs/WALKTHROUGH.md](docs/WALKTHROUGH.md).
- Commit locally after each task. No git push, no npm publish, no remote.
- Run `/milestone-gate` at the end of each milestone.

---
name: milestone-gate
description: Close a PayOnce milestone. Runs every check, ticks docs/ROADMAP.md, runs the plan-reviewer agent, and writes the check-in report for Samuel. Invoke only by the user at the end of a milestone.
disable-model-invocation: true
---

# Milestone gate

Run this at the end of each milestone (M0–M5). It is the last task of the milestone and
nothing in the milestone is “done” until it passes.

## 1. Run every check

From the repo root (PowerShell), run each and record pass/fail with the real counts:

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm run test:contract
stellar contract build
git status --short
git log --oneline -n 20
```

Run `npm test` exactly as written, with no pool flag: the pool is set in
`packages/payonce/vitest.config.ts` (F-29). If it needs a flag to pass, the gate is red.

If any check fails: stop, report the failure in the check-in report, and do not tick the
milestone. Fix the code (never the test expectation to hide a bug) and rerun.

## 2. Verify the milestone’s “Done when” (docs/PLAN.md → “Milestones and schedule”)

Read the row for this milestone in PLAN and check each clause against evidence:

- M0: monorepo, CLAUDE.md, skills and permissions; contract with Rust tests; library
  foundations; SQLite and ledger-bounds spikes; CI file.
- M1: state machine, R1–R8; unit tests for F01–F14 against a mocked RPC.
- M2: classic and receipt modes on testnet; crash recovery; fault proxy; CLI.
- M3: chaos scenarios + naive baseline; ledger audit; first proof report; D10 decision.
- M4: site (landing, docs, Lab, Explorer) and payout console; one command.
- M5: npm publish and Vercel deploy (approved); README, AGENTS.md, contract IDs and hashes;
  DoraHacks submission. Testnet is the primary proof. A small mainnet run is optional: only if
  everything else is done by 28 Dec, 12:00, capped, with Samuel’s approval (D3). Without it M5 can
  still pass, and no text may suggest that anything ran on mainnet.

Every proof claim must point to a file in `evidence/` with hashes. No invented numbers.

## 3. Tick the roadmap

Edit `docs/ROADMAP.md`: mark the milestone `[x]`, set the next milestone as current, and
add the completion date and the evidence links (reports, commits, test counts).

## 4. Run the plan-reviewer agent

Launch the `plan-reviewer` subagent (`.claude/agents/plan-reviewer.md`) with:

- the milestone name,
- the list of commits made since the last gate (`git log`),
- the changed files (`git diff --stat <last-gate>..HEAD`).

Paste its findings into the check-in report. For each deviation it raises, either fix it
or log it in `docs/DECISIONS.md` with the reason. If the work is security-sensitive
(contract, signing, mainnet cap), also run the `security-reviewer` agent.

## 5. Update DECISIONS if needed

Any deviation from PLAN, new finding or open question goes in `docs/DECISIONS.md`. Never
edit `docs/PLAN.md`.

## 6. Commit locally

Commit the ROADMAP, DECISIONS and report changes locally (`git commit`, never push).

## 7. Write the check-in report

Reply with exactly this structure:

1. Tasks done / not done.
2. Test counts (TS, Rust) and pass/fail.
3. Spike results and measured testnet costs (only real numbers from `evidence/`).
4. Deviations from PLAN and why (also logged in DECISIONS).
5. New risks.
6. Line counts: CLAUDE.md and each SKILL.md.
7. Commands run that changed anything outside the repo.
8. Open questions for Samuel.
9. What the next milestone needs first.
10. Commit list.

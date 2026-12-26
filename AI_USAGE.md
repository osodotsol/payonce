# How AI was used

The hackathon rules (9 Dec 2026) do not ask for this. We disclose it voluntarily.

## In the build

- **Claude Code wrote code, tests and documents,** working from one written prompt per
  milestone. Samuel Oti approved each prompt before it ran.
- **A separate Claude chat** planned the milestones, wrote those prompts and reviewed the results.
- **Two read-only review agents** in [.claude/agents/](.claude/agents/) compared the changes with the plan and
  looked for security problems. What they found is recorded in [docs/DECISIONS.md](docs/DECISIONS.md), for
  example F-27, F-39 and F-46.
- Commits made with Claude up to 26 Dec 2026 carry a `Co-Authored-By` line, and we keep those lines. From then on Samuel
  is named as the only author ([D12](docs/DECISIONS.md)). Claude Code goes on writing code, tests and documents, so a
  commit without the line does not mean that it was written without AI.

## In the product

Nothing. PayOnce makes no call to an AI model, at build time or at runtime. What happens to a payment is
decided by fixed rules and by what the Stellar ledger says.

## What AI never decides alone

Each of these needs a person's approval first:

- spending money, and anything on mainnet;
- publishing the package, and deploying the site;
- pushing code to a remote;
- running the live testnet scripts whose results count as evidence. Samuel runs those.

Some of this is also enforced. The [project settings](.claude/settings.json) deny `git push`, `npm publish` and
reading `.env` files. The library refuses mainnet unless it is switched on together with a spending cap.

## How the output is checked

| Check | What it catches |
| --- | --- |
| Unit and contract tests | A rule or failure case that does not behave as the plan says |
| Seeded fuzz | Orders of faults, crashes and racing workers that nobody thought of |
| Independent ledger audit | A mistake in the library's own records: the audit reads Horizon and imports nothing from the library |
| Live runs on testnet | Wrong assumptions about the real network |
| Pass rules written before the runs | Changing the goal after seeing the result |
| `npm run verify` | Evidence that was changed, or that does not match the public ledger |
| Secret scans | A key in a printed line, a report or a commit |
| Human review of every report | Everything the checks above do not cover |

These checks found real mistakes in code that AI had written. [docs/HOW-WE-BUILT.md](docs/HOW-WE-BUILT.md)
lists some of them.

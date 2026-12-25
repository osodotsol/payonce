# PayOnce site

Landing page, docs and the evidence Explorer. A static Next.js export: no server and no keys. The Lab, which
needs both, is not built yet (M4b).

```powershell
npm run site:build   # from the repo root; the pages are in apps/site/out
npm run site:dev     # while working on it
```

- **No result is typed.** `lib/evidence.ts` reads `evidence/` at build time and counts the payments again from
  the recorded transactions. The build stops if a file on the checksum list is missing or has changed, if there
  is no finished chaos or demo report, or if a report's counts do not follow from its transactions.
- **The code samples are files the tests run:** `snippets/before.mjs` and `snippets/after.mjs`, run by
  `packages/payonce/test/snippets.test.ts`.
- **The table of states** comes from the library's own transition table.
- `/raw/` holds the evidence files byte for byte, so their checksums can be compared with `SHA256SUMS`.
- The search box looks through the recorded runs only. Looking up any payment live belongs to M4b.
- The mapping is tested in `packages/payonce/test/site.test.ts`.

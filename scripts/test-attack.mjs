// Runs the named attack tests of the Security Lab and the fuzz, and nothing else. No network, no key.
// Command: npm run test:attack
// Proves: each attack listed in packages/payonce/test/support/test-types.mjs has a test, and it passes on a fake ledger.
//
// Do not run it next to `npm test` in the same folder: both build the library into .test-build/.

import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ATTACKS } from "../packages/payonce/test/support/test-types.mjs";

const cwd = fileURLToPath(new URL("../packages/payonce/", import.meta.url));
const vitest = join(dirname(createRequire(join(cwd, "package.json")).resolve("vitest/package.json")), "vitest.mjs");
const files = [...new Set(ATTACKS.map((a) => `test/${a.file}.test.ts`))];
const names = ATTACKS.flatMap((a) => a.test).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
// The same full run every time, whatever is set in this shell.
const { FUZZ_SEED: _seed, FUZZ_RUNS: _runs, FUZZ_FROM: _from, ...env } = process.env;
const { status } = spawnSync(process.execPath, [vitest, "run", ...files, "-t", `(${names.join("|")})`], { cwd, stdio: "inherit", env: { ...env, PAYONCE_ATTACKS: "1" } });
process.exitCode = status ?? 1;

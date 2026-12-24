// A pretend testnet on this machine, for --dry-run: the test suite's fake ledger behind the real RPC and
// Horizon formats. Built on the spot from the repo's test support, so it works in this repo only.

import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const DRY_RUN = "LOCAL DRY RUN on a fake ledger, no network used.";

/** Fast enough to watch, slow enough for real processes. */
export const DRY_TIMING = { timeoutMs: 400, pollMs: 25, lockTtlMs: 600, retryWaitMs: 60, txSeconds: 1, callsPerSecond: 1000, maxRunMs: 10 * 60_000 };

const PACKAGE = fileURLToPath(new URL("../packages/payonce/", import.meta.url));

/** @returns {Promise<{ url: string, stop: () => Promise<void> }>} One address for RPC, Horizon and Friendbot. */
export async function startDryRun(ledgerMs = 100) {
  // The same depth as test/support, whose files find the recorded replies by a relative path.
  const outDir = `.dry-run/${process.pid}`;
  const tsup = fileURLToPath(new URL("cli-default.js", import.meta.resolve("tsup")));
  try {
    // A process of its own, because esbuild finds no files if the shell's drive letter is lowercase (F-29).
    execFileSync(process.execPath, [tsup, "test/support/local-testnet.ts", "--no-config", "--format", "esm", "--target", "node20", "--out-dir", outDir], { cwd: PACKAGE, stdio: ["ignore", "ignore", "pipe"] });
    const { startLocalTestnet } = await import(pathToFileURL(join(PACKAGE, outDir, "local-testnet.js")).href);
    const world = await startLocalTestnet(ledgerMs);
    return { url: world.url, stop: async () => void (await world.stop()) };
  } finally {
    rmSync(join(PACKAGE, outDir), { recursive: true, force: true });
  }
}

// What scripts/live/chaos.mjs and scripts/demo.mjs share: the built library, the choice between testnet
// and a dry run, and the last lines on the screen.

import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Networks, rpc } from "@stellar/stellar-sdk";
import { FRIENDBOT_URL } from "./accounts.mjs";
import { HORIZON_URL } from "./audit/audit.mjs";
import { DRY_RUN, DRY_TIMING, startDryRun } from "./dry-run.mjs";
import { resultLines } from "./report.mjs";
import { RPC_URL, runChaos } from "./run.mjs";

/** The tests use a build of their own. */
const LIBRARY = new URL(`../packages/payonce/${process.env.PAYONCE_BUILD === "test" ? ".test-build" : "dist"}/index.js`, import.meta.url);
const WORKER = fileURLToPath(new URL("./batch-worker.mjs", import.meta.url));

/** Throws before anything is read or signed. */
export function checkSetup() {
  if ((process.env.NETWORK_PASSPHRASE ?? Networks.TESTNET) !== Networks.TESTNET) throw new Error("refusing to run: NETWORK_PASSPHRASE is not the testnet passphrase");
  if (!existsSync(LIBRARY)) throw new Error("the library is not built: run npm run build first");
}

/** Testnet, or a pretend one on this machine. `outDir` is where a real run's reports go. */
export async function openWorld({ dry, outDir }) {
  const lib = await import(LIBRARY.href);
  const local = dry ? await startDryRun() : null;
  const world = {
    lib, dry,
    rpcUrl: local?.url ?? RPC_URL, horizonUrl: local?.url ?? HORIZON_URL, friendbotUrl: local?.url ?? FRIENDBOT_URL,
    client: (receiptContract) => new lib.RpcClient({
      rpcUrl: local?.url ?? RPC_URL, networkPassphrase: Networks.TESTNET, receiptContract,
      server: new rpc.Server(local?.url ?? RPC_URL, { timeout: 30_000, allowHttp: dry }),
    }),
    /** Run the scenarios and print the verdict. Returns the result of runChaos(). */
    async run({ name, say = console.log, more = () => [], timing, ...o }) {
      const result = await runChaos({
        lib, libraryUrl: LIBRARY.href, workerPath: WORKER, rpcUrl: world.rpcUrl, horizonUrl: world.horizonUrl,
        // Never next to real proof.
        outDir: dry ? join(tmpdir(), "payonce-dry-run") : outDir,
        timing: dry ? DRY_TIMING : timing, ...(dry && { dryRun: DRY_RUN }), say, ...o,
      });
      const { data, files, passed } = result;
      const lines = data.scenarios.length ? [...more(data), "", ...resultLines(data), ""] : [];
      if (dry) lines.push(DRY_RUN);
      lines.push(...data.failures.map((f) => `FAIL ${f}`), `report: ${files.markdown}`, `data:   ${files.json}`, `${passed ? "PASS" : "FAIL"} ${name}`);
      lines.forEach((l) => say(l));
      return result;
    },
    close: async () => void (await local?.stop()),
  };
  return world;
}

// Builds the library for tests that start real processes, which cannot load the TypeScript source.
// Always built fresh, so those tests never run against an old dist/.

import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "tsup";

const outDir = fileURLToPath(new URL("../../.test-build/", import.meta.url));

export default async function setup() {
  await build({ config: false, entry: { index: "src/index.ts", agent: "src/agent.ts", "check-account": "src/check-account.ts", cli: "src/cli.ts", "chaos-worker": "../../chaos/batch-worker.mjs", mcp: "../payonce-mcp/src/main.ts" }, external: [/^payonce($|\/)/, /^@modelcontextprotocol\//, /^zod/], format: ["esm"], target: "node20", outDir, clean: true, silent: true });
  return () => rmSync(outDir, { recursive: true, force: true });
}

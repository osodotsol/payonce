// Builds the library for tests that start real processes, which cannot load the TypeScript source.
// Always built fresh, so those tests never run against an old dist/.

import { rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "tsup";

const outDir = fileURLToPath(new URL("../../.test-build/", import.meta.url));

export default async function setup() {
  await build({ config: false, entry: ["src/index.ts", "src/cli.ts"], format: ["esm"], target: "node20", outDir, clean: true, silent: true });
  return () => rmSync(outDir, { recursive: true, force: true });
}

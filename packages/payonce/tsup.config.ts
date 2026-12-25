import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", agent: "src/agent.ts", cli: "src/cli.ts", "chaos-worker": "../../chaos/batch-worker.mjs" },
  format: ["esm"],
  dts: { entry: { index: "src/index.ts", agent: "src/agent.ts" } },
  clean: true,
  sourcemap: true,
  target: "node20",
});

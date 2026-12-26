import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", agent: "src/agent.ts", "check-account": "src/check-account.ts", cli: "src/cli.ts", "chaos-worker": "../../chaos/batch-worker.mjs" },
  format: ["esm"],
  dts: { entry: { index: "src/index.ts", agent: "src/agent.ts", "check-account": "src/check-account.ts" } },
  clean: true,
  sourcemap: true,
  target: "node20",
});

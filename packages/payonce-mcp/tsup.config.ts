import { defineConfig } from "tsup";

export default defineConfig({
  entry: { server: "src/server.ts", main: "src/main.ts" },
  format: ["esm"],
  dts: { entry: { server: "src/server.ts" } },
  clean: true,
  sourcemap: true,
  target: "node20",
});

import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The apps and the site's snippets import the package by its name. Tests run them on the source.
  resolve: {
    alias: [
      { find: /^payonce$/, replacement: fileURLToPath(new URL("./src/index.ts", import.meta.url)) },
      { find: /^payonce\/(agent|check-account)$/, replacement: `${fileURLToPath(new URL("./src/", import.meta.url))}$1.ts` },
    ],
  },
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // The second one adds the counts by type, for the README.
    reporters: ["default", "./test/support/by-type.mjs"],
    // Several tests start processes or local servers, which can take seconds on a busy machine.
    testTimeout: 20_000,
    // Setup steps copy evidence/ or stop processes, and are slowed in the same way (F-56).
    hookTimeout: 120_000,
    globalSetup: "test/support/build.ts",
    // On Windows, vitest 5's "forks" and "threads" pools find no tests when the shell's folder
    // starts with a lowercase drive letter, as VS Code's does ("c:\..."). See F-29.
    pool: "vmThreads",
  },
});

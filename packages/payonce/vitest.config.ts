import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    globalSetup: "test/support/build.ts",
    // On Windows, vitest 5's "forks" and "threads" pools find no tests when the shell's folder
    // starts with a lowercase drive letter, as VS Code's does ("c:\..."). See F-29.
    pool: "vmThreads",
  },
});

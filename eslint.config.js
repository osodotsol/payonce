import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["**/dist/**", "**/.test-build/**", "**/.dry-run/**", "**/node_modules/**", "**/target/**", "**/.next/**", "apps/site/out/**", "**/next-env.d.ts", "evidence/spike.mjs"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  { files: ["apps/console/public/**"], languageOptions: { globals: { ...globals.browser } } },
);

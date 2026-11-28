import js from "@eslint/js";
import tseslint from "typescript-eslint";

const forbid = (patterns, message) => ({
  "no-restricted-imports": ["error", { patterns: [{ group: patterns, message }] }],
});

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "**/.next/**", "**/coverage/**", "**/migrations/**", "scripts/functions/**", "infra/cloudflare/**", "apps/web/src/components/ui/**", "apps/web/src/hooks/**"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": "error",
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
    },
  },
  {
    files: ["packages/domain/src/**/*.ts"],
    rules: forbid(["@planner/application*", "@planner/infrastructure*"], "domain must not depend on outer layers"),
  },
  {
    files: ["packages/application/src/**/*.ts"],
    rules: forbid(["@planner/infrastructure*"], "application must not depend on infrastructure"),
  },
  {
    files: ["**/*.mjs", "**/*.config.ts"],
    ...tseslint.configs.disableTypeChecked,
  },
);

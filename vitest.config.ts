import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      { test: { name: "domain", root: "packages/domain", include: ["src/**/*.test.ts"] } },
      { test: { name: "application", root: "packages/application", include: ["src/**/*.test.ts"] } },
      {
        test: {
          name: "infrastructure",
          root: "packages/infrastructure",
          include: ["src/**/*.test.ts"],
          testTimeout: 60_000,
          hookTimeout: 120_000,
        },
      },
      { test: { name: "web", root: "apps/web", include: ["src/**/*.test.ts"] } },
      { test: { name: "worker", root: "apps/worker", include: ["src/**/*.test.ts"] } },
      { test: { name: "cloudflare", root: "infra/cloudflare", include: ["*.test.mjs"] } },
    ],
  },
});

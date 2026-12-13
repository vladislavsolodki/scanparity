import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    testTimeout: 45000,
    hookTimeout: 60000,
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      reporter: ["text", "json-summary", "lcov"],
      reportsDirectory: "coverage",
    },
  },
});

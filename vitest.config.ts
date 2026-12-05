import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "json-summary", "json"],
      reportsDirectory: "./coverage",
      exclude: [
        "src/**/*.{test,spec}.{ts,tsx}",
        "src/test/**",
        "src/**/*.d.ts",
        // Non-executable: stylesheets, type-only modules and the pure
        // re-export barrel for the flow package (its modules are measured on
        // their own).
        "src/**/*.css",
        "src/lib/flow/types.ts",
        "src/lib/flow/index.ts",
      ],
      // Project target is 95% for statements/lines/functions. Branches are
      // tracked separately and lag behind because generated-code output has
      // many equivalent one-off branches.
      thresholds: {
        statements: 95,
        lines: 95,
        functions: 95,
        branches: 85,
      },
    },
  },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
});

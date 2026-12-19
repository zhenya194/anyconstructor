import { describe, expect, it } from "vitest";
import viteConfig from "../../vite.config";

// Vite watches the whole project root by default, so generated artifacts such
// as coverage HTML reports would trigger dev-server page reloads. Pin the
// ignore list so "junk" pages generated under coverage/ never cause reloads.

describe("Vite dev watcher ignores", () => {
  it("ignores coverage reports and other generated artifacts", async () => {
    const config = await viteConfig({
      command: "serve",
      mode: "development",
      isSsrBuild: false,
      isPreview: false,
    });
    const ignored = config.server?.watch?.ignored;

    expect(Array.isArray(ignored)).toBe(true);
    for (const pattern of [
      "**/coverage/**",
      "**/data/**",
      "**/.output/**",
      "**/.wrangler/**",
      "**/.playwright-cli/**",
      "**/__pycache__/**",
      "**/*.log",
    ]) {
      expect(ignored).toContain(pattern);
    }
  });
});

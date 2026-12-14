import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Pins the CI coverage gate: Vitest enforces global thresholds on every
// metric, every source file is counted (even untested ones), and CI runs the
// coverage command that enforces those thresholds.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const read = (relative: string) => readFileSync(path.join(repoRoot, relative), "utf8");

const vitestConfig = read("vitest.config.ts");
const ciWorkflow = read(".github/workflows/ci.yml");
const codecovConfig = read("codecov.yml");

function threshold(metric: "statements" | "lines" | "functions" | "branches"): number {
  const match = vitestConfig.match(new RegExp(`${metric}:\\s*(\\d+)`));
  expect(match, `vitest.config.ts must set a ${metric} coverage threshold`).not.toBeNull();
  return Number(match![1]);
}

describe("CI coverage gate", () => {
  it("enforces the agreed global coverage thresholds", () => {
    expect(vitestConfig).not.toContain("perFile: true");
    expect(threshold("statements")).toBe(90);
    expect(threshold("lines")).toBe(90);
    expect(threshold("functions")).toBe(95);
    // Branch coverage lags behind the other metrics, so it uses a lower gate.
    expect(threshold("branches")).toBe(85);
  });

  it("counts source files that no test imports yet", () => {
    expect(vitestConfig).toContain('include: ["src/**/*.{ts,tsx}"]');
  });

  it("only excludes generated, test and non-executable files from coverage", () => {
    expect(vitestConfig).toContain('"src/routeTree.gen.ts"');
    expect(vitestConfig).toContain('"src/test/**"');
    expect(vitestConfig).toContain('"src/lib/flow/index.ts"');
  });

  it("runs the coverage gate in CI instead of a plain test run", () => {
    expect(ciWorkflow).toContain("npm run test:coverage");
    expect(ciWorkflow).not.toMatch(/^\s*- run: npm test\s*$/m);
  });

  it("targets 90% project coverage in Codecov", () => {
    expect(codecovConfig).toContain("target: 90%");
    expect(codecovConfig).toContain("threshold: 0%");
  });
});

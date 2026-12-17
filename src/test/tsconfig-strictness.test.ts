import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const tsconfig = readFileSync(path.join(repoRoot, "tsconfig.json"), "utf8");

describe("tsconfig strictness", () => {
  it("flags unused locals and parameters", () => {
    expect(tsconfig).toMatch(/"noUnusedLocals":\s*true/);
    expect(tsconfig).toMatch(/"noUnusedParameters":\s*true/);
  });
});

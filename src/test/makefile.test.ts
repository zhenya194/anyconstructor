import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The Makefile is a thin wrapper over the npm scripts, so these tests
// pin the contract between the two: every quality/dev target exists, the
// default goal is `help`, and dry runs expand to the expected npm commands.
// They never execute real recipes (dev server, build, docker, ...).

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const makefilePath = path.join(repoRoot, "Makefile");
const makefile = readFileSync(makefilePath, "utf8");

interface MakeResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

function runMake(args: string[]): MakeResult {
  const result = spawnSync("make", args, { cwd: repoRoot, encoding: "utf8" });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

describe("Makefile", () => {
  it("exists at the repo root", () => {
    expect(existsSync(makefilePath)).toBe(true);
  });

  it("defaults to the help target", () => {
    expect(makefile).toMatch(/^\.DEFAULT_GOAL\s*:=\s*help\s*$/m);
  });

  it("declares every user-facing target as .PHONY", () => {
    const phonyBlock = makefile.match(/^\.PHONY:.*$/gm)?.join("\n") ?? "";
    for (const target of [
      "help",
      "install",
      "dev",
      "run",
      "build",
      "typecheck",
      "lint",
      "format",
      "format-check",
      "test",
      "check",
      "db-backup",
      "docker-up",
      "clean",
    ]) {
      expect(phonyBlock, `${target} must be declared .PHONY`).toContain(target);
    }
  });

  it("keeps the original `run` target as an alias for dev", () => {
    const dryRun = runMake(["-n", "run"]);
    expect(dryRun.status).toBe(0);
    expect(dryRun.stdout).toContain("npm run dev");
  });

  it("maps quality targets to the package.json scripts", () => {
    for (const [target, command] of [
      ["typecheck", "npm run typecheck"],
      ["lint", "npm run lint"],
      ["format", "npm run format"],
      ["format-check", "prettier --check"],
      ["test", "npm test"],
      ["test-coverage", "npm run test:coverage"],
      ["db-backup", "npm run db:backup"],
    ] as const) {
      const dryRun = runMake(["-n", target]);
      expect(dryRun.status, `${target} dry run failed: ${dryRun.stderr}`).toBe(0);
      expect(dryRun.stdout, `${target} should run ${command}`).toContain(command);
    }
  });

  it("passes ARGS through to npm for filtered runs", () => {
    const filteredTest = runMake(["-n", "test", "ARGS=src/test/secure-fs.test.ts"]);
    expect(filteredTest.status).toBe(0);
    expect(filteredTest.stdout).toContain("npm test -- src/test/secure-fs.test.ts");

    const lintFix = runMake(["-n", "lint", "ARGS=--fix"]);
    expect(lintFix.status).toBe(0);
    expect(lintFix.stdout).toContain("npm run lint -- --fix");
  });

  it("runs typecheck, lint and tests for `make check`", () => {
    const dryRun = runMake(["-n", "check"]);
    expect(dryRun.status).toBe(0);
    expect(dryRun.stdout).toContain("npm run typecheck");
    expect(dryRun.stdout).toContain("npm run lint");
    expect(dryRun.stdout).toContain("npm test");
  });

  it("prints a grouped help listing the main targets", () => {
    const help = runMake(["help"]);
    expect(help.status).toBe(0);
    for (const target of ["typecheck", "lint", "test", "check", "db-backup", "clean"]) {
      expect(help.stdout, `help should list ${target}`).toContain(target);
    }
  });
});

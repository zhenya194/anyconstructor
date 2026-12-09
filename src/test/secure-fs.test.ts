import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { writeFileSecure } from "@/lib/secure-fs.server";

const dirs: string[] = [];

function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "anyconstructor-secure-fs-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("writeFileSecure", () => {
  it("writes the content verbatim", () => {
    const file = path.join(tempDir(), ".env");
    writeFileSecure(file, "BOT_TOKEN=123\n");
    expect(readFileSync(file, "utf8")).toBe("BOT_TOKEN=123\n");
  });

  it("keeps the file readable only by the owner", () => {
    const file = path.join(tempDir(), ".env");
    writeFileSecure(file, "BOT_TOKEN=secret\n");
    // Windows does not implement POSIX permission bits for chmod/writeFileSync.
    if (process.platform !== "win32") {
      expect(statSync(file).mode & 0o777).toBe(0o600);
    }
  });

  it("tightens an already existing world-readable file", () => {
    const file = path.join(tempDir(), ".env");
    // A file created by an older version (or by hand) may be 0644.
    writeFileSync(file, "old", { mode: 0o644 });
    if (process.platform !== "win32") {
      expect(statSync(file).mode & 0o077).not.toBe(0);
    }

    writeFileSecure(file, "BOT_TOKEN=new\n");

    expect(readFileSync(file, "utf8")).toBe("BOT_TOKEN=new\n");
    if (process.platform !== "win32") {
      expect(statSync(file).mode & 0o777).toBe(0o600);
    }
  });
});

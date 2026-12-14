import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A plain Error from the error factory (no "appError:" prefix) exercises the
// last-resort branch that maps unknown failures to a structured-output error.
vi.mock("@/lib/errors", () => ({
  appError: (code: string) => new Error(`plain:${code}`),
}));

const { generateAiResponse } = await import("@/lib/openrouter.server");

const originalCwd = process.cwd();

describe("openrouter client with plain errors", () => {
  beforeEach(() => {
    const dir = mkdtempSync(path.join(tmpdir(), "openrouter-plain-"));
    process.chdir(dir);
    process.env["OPENROUTER_API_KEY"] = "key-123";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
  });

  afterEach(() => {
    process.chdir(originalCwd);
    vi.unstubAllGlobals();
    delete process.env["OPENROUTER_API_KEY"];
  });

  it("maps two network failures to a structured-output error", async () => {
    await expect(generateAiResponse([{ role: "user", content: "hi" }])).rejects.toThrow(
      "plain:aiStructuredOutput",
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

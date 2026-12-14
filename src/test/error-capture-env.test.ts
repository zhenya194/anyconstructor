import { afterAll, describe, expect, it, vi } from "vitest";

const originalAddEventListener = globalThis.addEventListener;

describe("error capture without global event listeners", () => {
  afterAll(() => {
    globalThis.addEventListener = originalAddEventListener;
  });

  it("still loads and describes errors when addEventListener is missing", async () => {
    vi.resetModules();
    // Simulate a runtime (e.g. some workers) that has no global event target.
    delete (globalThis as { addEventListener?: unknown }).addEventListener;

    const module = await import("@/lib/error-capture");
    expect(module.describeError(new Error("no listeners"))).toContain("no listeners");
    expect(module.consumeCapturedError()).toBeUndefined();
  });
});

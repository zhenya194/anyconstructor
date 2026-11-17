import { describe, expect, it } from "vitest";
import { parseBotName } from "../lib/bots";

describe("parseBotName validator", () => {
  it("trims surrounding whitespace", () => {
    expect(parseBotName("  My Bot  ")).toBe("My Bot");
  });

  it("accepts a name of exactly 80 characters", () => {
    expect(parseBotName("a".repeat(80))).toBe("a".repeat(80));
  });

  it("rejects empty or whitespace-only names", () => {
    expect(() => parseBotName("")).toThrow();
    expect(() => parseBotName("   ")).toThrow();
    expect(() => parseBotName(undefined)).toThrow();
    expect(() => parseBotName(null)).toThrow();
    expect(() => parseBotName(42)).toThrow();
  });

  it("rejects names longer than 80 characters", () => {
    expect(() => parseBotName("a".repeat(81))).toThrow();
  });
});

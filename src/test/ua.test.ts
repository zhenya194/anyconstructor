import { describe, expect, it } from "vitest";

import { parseUserAgent } from "@/lib/ua";

describe("parseUserAgent", () => {
  it("returns nulls for empty input", () => {
    expect(parseUserAgent(null)).toEqual({ browser: null, os: null });
    expect(parseUserAgent(undefined)).toEqual({ browser: null, os: null });
    expect(parseUserAgent("")).toEqual({ browser: null, os: null });
  });

  it("parses a Windows Chrome UA", () => {
    const ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
    expect(parseUserAgent(ua)).toEqual({ browser: "Chrome", os: "Windows" });
  });

  it("parses iPhone Safari, not Chrome (CriOS wins over Safari)", () => {
    const ua =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.0.0 Mobile/15E148 Safari/604.1";
    expect(parseUserAgent(ua)).toEqual({ browser: "Chrome", os: "iOS" });
  });

  it("prefers Edge over Chrome (Edg/ token)", () => {
    const ua =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0";
    expect(parseUserAgent(ua)).toEqual({ browser: "Edge", os: "Windows" });
  });

  it("parses Android Firefox", () => {
    const ua = "Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0";
    expect(parseUserAgent(ua)).toEqual({ browser: "Firefox", os: "Android" });
  });
});

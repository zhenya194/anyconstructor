import { describe, expect, it } from "vitest";

import { cn, hashString } from "@/lib/utils";
import { parseUserAgent } from "@/lib/ua";
import { polishPlural, slavicPlural } from "@/lib/i18n/plural";

describe("cn", () => {
  it("merges conflicting tailwind classes", () => {
    expect(cn("px-2", "px-4", undefined)).toBe("px-4");
  });
});

describe("hashString", () => {
  it("is stable and differs for different inputs", () => {
    expect(hashString("flow")).toBe(hashString("flow"));
    expect(hashString("flow")).not.toBe(hashString("flow "));
    expect(hashString("")).toBe("811c9dc5");
  });
});

describe("parseUserAgent", () => {
  it("recognises browsers and operating systems", () => {
    expect(parseUserAgent("Mozilla/5.0 (Windows NT 10.0) Firefox/120.0")).toEqual({
      browser: "Firefox",
      os: "Windows",
    });
    expect(parseUserAgent("Mozilla/5.0 (iPhone) Version/17.0 Safari/604.1")).toMatchObject({
      os: "iOS",
    });
    expect(parseUserAgent("SomethingElse")).toEqual({ browser: null, os: null });
    expect(parseUserAgent(null)).toEqual({ browser: null, os: null });
  });
});

describe("plural helpers", () => {
  it("picks slavic forms", () => {
    expect(slavicPlural(1, "команда", "команды", "команд")).toBe("1 команда");
    expect(slavicPlural(3, "команда", "команды", "команд")).toBe("3 команды");
    expect(slavicPlural(11, "команда", "команды", "команд")).toBe("11 команд");
    expect(slavicPlural(12, "команда", "команды", "команд")).toBe("12 команд");
    expect(slavicPlural(13, "команда", "команды", "команд")).toBe("13 команд");
    expect(slavicPlural(14, "команда", "команды", "команд")).toBe("14 команд");
    expect(slavicPlural(112, "команда", "команды", "команд")).toBe("112 команд");
    expect(slavicPlural(21, "команда", "команды", "команд")).toBe("21 команда");
  });

  it("picks polish forms", () => {
    expect(polishPlural(1, "komenda", "komendy", "komend")).toBe("1 komenda");
    expect(polishPlural(22, "komenda", "komendy", "komend")).toBe("22 komendy");
    expect(polishPlural(12, "komenda", "komendy", "komend")).toBe("12 komend");
    expect(polishPlural(13, "komenda", "komendy", "komend")).toBe("13 komend");
    expect(polishPlural(14, "komenda", "komendy", "komend")).toBe("14 komend");
  });
});

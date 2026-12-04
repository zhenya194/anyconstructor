import { beforeEach, describe, expect, it, vi } from "vitest";

import { callServerFn, errorCodeOf } from "./helpers/server-fn";

vi.mock("@tanstack/react-start", () => {
  class MockServerFn {
    private validatorFn: (input: unknown) => unknown = (input: unknown) => input;
    private handlerFn: (ctx: { data: unknown }) => Promise<unknown> = async () => undefined;
    validator(fn: (input: unknown) => unknown) {
      this.validatorFn = fn;
      return this;
    }
    handler(fn: (ctx: { data: unknown }) => Promise<unknown>) {
      this.handlerFn = fn;
      return this;
    }
    async call(input?: unknown) {
      return this.handlerFn({ data: this.validatorFn(input) });
    }
  }
  return { createServerFn: () => new MockServerFn() };
});

const lookup = vi.hoisted(() => vi.fn());

vi.mock("node:dns/promises", () => ({ lookup }));

vi.mock("@/lib/db.server", () => ({
  currentSessionUser: vi.fn(),
  requireBotAccess: vi.fn(),
  requireBotCapability: vi.fn(),
  enforceRateLimit: vi.fn(),
  getBotSecretValues: vi.fn(() => ({})),
  listBotSecrets: vi.fn(() => []),
  countBotSecrets: vi.fn(() => 0),
  upsertBotSecret: vi.fn(() => ({ created: true })),
  deleteBotSecret: vi.fn(),
}));

import * as db from "@/lib/db.server";
import { isBlockedIp } from "@/lib/secrets";
import { listBotSecrets, saveBotSecret, deleteBotSecret, testBotHttpRequest } from "@/lib/secrets";

beforeEach(() => {
  vi.clearAllMocks();
  lookup.mockReset();
  lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
  vi.mocked(db.currentSessionUser).mockReturnValue({ id: "u1", email: "u@example.com" } as never);
  vi.mocked(db.listBotSecrets).mockReturnValue([]);
  vi.mocked(db.countBotSecrets).mockReturnValue(0);
  vi.mocked(db.upsertBotSecret).mockReturnValue({ created: true });
});

describe("isBlockedIp", () => {
  it.each([
    ["127.0.0.1", true],
    ["10.0.0.1", true],
    ["192.168.1.1", true],
    ["100.64.0.1", true],
    ["169.254.169.254", true],
    ["224.0.0.1", true],
    ["8.8.8.8", false],
    ["93.184.216.34", false],
    ["::1", true],
    ["::", true],
    ["fe80::1", true],
    ["fc00::1", true],
    ["ff02::1", true],
    ["2606:4700:4700::1111", false],
    ["::ffff:127.0.0.1", true],
    ["::ffff:8.8.8.8", false],
    ["127.1", true],
    ["2130706433", true],
    ["0177.0.0.1", true],
    ["999.1.1.1", true],
    ["1.2.3", true],
  ])("classifies %s as blocked=%s", (ip, blocked) => {
    expect(isBlockedIp(ip)).toBe(blocked);
  });
});

describe("secret server-fn validation", () => {
  it("rejects odd input shapes", async () => {
    expect(await errorCodeOf(listBotSecrets, null)).toBe("invalidBotId");
    expect(await errorCodeOf(listBotSecrets, { botId: 5 })).toBe("invalidBotId");
    expect(await errorCodeOf(saveBotSecret, { botId: "b1", name: 42, value: "x" })).toBe(
      "invalidSecretName",
    );
    expect(await errorCodeOf(saveBotSecret, null)).toBe("invalidBotId");
    expect(await errorCodeOf(deleteBotSecret, null)).toBe("invalidBotId");
  });

  it("rejects an empty numeric-looking value", async () => {
    expect(await errorCodeOf(saveBotSecret, { botId: "b1", name: "OK", value: null })).toBe(
      "invalidSecretValue",
    );
  });

  it("trims names and accepts string values", async () => {
    const result = await callServerFn<{ ok: true; created: boolean }>(saveBotSecret, {
      botId: "b1",
      name: "  TOKEN  ",
      value: "v",
    });
    expect(result).toEqual({ ok: true, created: true });
    expect(db.upsertBotSecret).toHaveBeenCalledWith("b1", "TOKEN", "v");
  });

  it("deletes a secret after the capability check", async () => {
    await callServerFn(deleteBotSecret, { botId: "b1", name: "TOKEN" });
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "secrets");
    expect(db.deleteBotSecret).toHaveBeenCalledWith("b1", "TOKEN");
  });
});

describe("testBotHttpRequest SSRF guard", () => {
  const call = (url: string) =>
    callServerFn<{ status: number; ok: boolean; body: string; error?: string }>(
      testBotHttpRequest,
      {
        botId: "b1",
        method: "GET",
        url,
      },
    );

  it("rejects malformed, non-http, empty and internal hosts", async () => {
    const blocked = [
      "not a url",
      "ftp://example.com/x",
      "http://",
      "http://0x7f000001/x",
      "http://x.internal/x",
      "http://localhost/x",
      "http://[::1]/x",
      "http://127.1/x",
    ];
    for (const url of blocked) {
      const result = await call(url);
      expect(result, url).toMatchObject({ status: 0, ok: false, error: "httpBlockedHost" });
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("rejects DNS failures and private resolutions", async () => {
    lookup.mockRejectedValueOnce(new Error("ENOTFOUND"));
    expect(await call("https://nope.example")).toMatchObject({ error: "httpBlockedHost" });

    lookup.mockResolvedValueOnce([]);
    expect(await call("https://empty.example")).toMatchObject({ error: "httpBlockedHost" });

    lookup.mockResolvedValueOnce([{ address: "10.0.0.5", family: 4 }]);
    expect(await call("https://internal.example")).toMatchObject({ error: "httpBlockedHost" });
  });

  it("requires the secrets capability for secret-bearing requests", async () => {
    vi.mocked(db.getBotSecretValues).mockImplementationOnce(() => {
      throw new Error("appError:permissionDenied:secrets");
    });
    expect(
      await errorCodeOf(testBotHttpRequest, {
        botId: "b1",
        url: "http://127.0.0.1/x?k={secret:TOKEN}",
      }),
    ).toBe("permissionDenied");
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "secrets");
  });
});

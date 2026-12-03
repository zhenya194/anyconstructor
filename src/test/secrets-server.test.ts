import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

// The proxy resolves hosts before connecting; stubbing lookup keeps the guard
// tests offline.
const lookup = vi.hoisted(() => vi.fn());

vi.mock("node:dns/promises", () => ({ lookup }));

vi.mock("@/lib/db.server", () => ({
  currentSessionUser: vi.fn(),
  requireBotAccess: vi.fn(),
  requireBotCapability: vi.fn(),
  enforceRateLimit: vi.fn(),
  listBotSecrets: vi.fn(() => []),
  countBotSecrets: vi.fn(() => 0),
  upsertBotSecret: vi.fn(() => ({ created: true })),
  deleteBotSecret: vi.fn(),
  getBotSecretValues: vi.fn(() => ({})),
}));

import * as db from "@/lib/db.server";
import {
  deleteBotSecret,
  listBotSecrets,
  saveBotSecret,
  testBotHttpRequest,
  type BotSecretMeta,
  type HttpProxyResult,
} from "@/lib/secrets";

const user = { id: "u1", email: "u@example.com" };

beforeEach(() => {
  lookup.mockReset();
  vi.mocked(db.currentSessionUser).mockReturnValue(user as never);
  vi.mocked(db.listBotSecrets).mockReturnValue([]);
  vi.mocked(db.countBotSecrets).mockReturnValue(0);
  vi.mocked(db.upsertBotSecret).mockReturnValue({ created: true });
  vi.mocked(db.getBotSecretValues).mockReturnValue({});
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("listBotSecrets", () => {
  it("rejects a missing bot id and unauthenticated callers", async () => {
    expect(await errorCodeOf(listBotSecrets, {})).toBe("invalidBotId");
    expect(await errorCodeOf(listBotSecrets, { botId: "" })).toBe("invalidBotId");

    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listBotSecrets, { botId: "b1" })).toBe("unauthorized");
  });

  it("checks access and returns the secret metadata", async () => {
    const meta: BotSecretMeta[] = [
      { id: "s1", name: "TOKEN", created_at: "2026-01-01", updated_at: "2026-01-01" },
    ];
    vi.mocked(db.listBotSecrets).mockReturnValue(meta);

    const result = await callServerFn<BotSecretMeta[]>(listBotSecrets, { botId: "b1" });

    expect(db.requireBotAccess).toHaveBeenCalledWith("u1", "b1");
    expect(result).toEqual(meta);
  });

  it("propagates an access denial", async () => {
    vi.mocked(db.requireBotAccess).mockImplementationOnce(() => {
      throw new Error("appError:forbidden:no access");
    });
    expect(await errorCodeOf(listBotSecrets, { botId: "b1" })).toBe("forbidden");
  });
});

describe("saveBotSecret", () => {
  it("validates the name and value", async () => {
    expect(await errorCodeOf(saveBotSecret, { botId: "b1", name: "1BAD", value: "x" })).toBe(
      "invalidSecretName",
    );
    expect(await errorCodeOf(saveBotSecret, { botId: "b1", name: "OK", value: "" })).toBe(
      "invalidSecretValue",
    );
    expect(
      await errorCodeOf(saveBotSecret, { botId: "b1", name: "OK", value: "x".repeat(4097) }),
    ).toBe("invalidSecretValue");
  });

  it("rejects unauthenticated callers", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(saveBotSecret, { botId: "b1", name: "OK", value: "v" })).toBe(
      "unauthorized",
    );
  });

  it("creates a new secret when it does not exist yet", async () => {
    const result = await callServerFn<{ ok: true; created: boolean }>(saveBotSecret, {
      botId: "b1",
      name: " TOKEN ",
      value: "secret",
    });

    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "secrets");
    expect(db.countBotSecrets).toHaveBeenCalledWith("b1");
    expect(db.upsertBotSecret).toHaveBeenCalledWith("b1", "TOKEN", "secret");
    expect(result).toEqual({ ok: true, created: true });
  });

  it("replaces an existing secret without hitting the cap", async () => {
    vi.mocked(db.listBotSecrets).mockReturnValue([
      { id: "s1", name: "TOKEN", created_at: "", updated_at: "" },
    ]);
    vi.mocked(db.countBotSecrets).mockReturnValue(999);
    vi.mocked(db.upsertBotSecret).mockReturnValue({ created: false });

    await callServerFn(saveBotSecret, { botId: "b1", name: "TOKEN", value: "v2" });

    expect(db.countBotSecrets).not.toHaveBeenCalled();
    expect(db.upsertBotSecret).toHaveBeenCalledWith("b1", "TOKEN", "v2");
  });

  it("refuses to exceed the per-bot secret cap", async () => {
    const { MAX_SECRETS_PER_BOT } = await import("@/lib/flow");
    vi.mocked(db.countBotSecrets).mockReturnValue(MAX_SECRETS_PER_BOT);

    expect(await errorCodeOf(saveBotSecret, { botId: "b1", name: "NEW", value: "v" })).toBe(
      "tooManySecrets",
    );
  });
});

describe("deleteBotSecret", () => {
  it("validates input", async () => {
    expect(await errorCodeOf(deleteBotSecret, { botId: "b1", name: "bad-name" })).toBe(
      "invalidSecretName",
    );
  });

  it("deletes after the capability check", async () => {
    const result = await callServerFn<{ ok: true }>(deleteBotSecret, {
      botId: "b1",
      name: "TOKEN",
    });
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "secrets");
    expect(db.deleteBotSecret).toHaveBeenCalledWith("b1", "TOKEN");
    expect(result).toEqual({ ok: true });
  });

  it("rejects unauthenticated callers", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(deleteBotSecret, { botId: "b1", name: "TOKEN" })).toBe("unauthorized");
  });
});

describe("testBotHttpRequest", () => {
  async function run(input: Record<string, unknown>) {
    return callServerFn<HttpProxyResult>(testBotHttpRequest, { botId: "b1", ...input });
  }

  it("validates the URL and body length", async () => {
    expect(await errorCodeOf(testBotHttpRequest, { botId: "b1", url: "x".repeat(4097) })).toBe(
      "httpUrlTooLong",
    );
    expect(
      await errorCodeOf(testBotHttpRequest, {
        botId: "b1",
        method: "POST",
        url: "https://example.com",
        body: "x".repeat(100_001),
      }),
    ).toBe("httpBodyTooLong");
  });

  it("requires a session and enforces the user rate limit", async () => {
    vi.mocked(db.enforceRateLimit).mockImplementationOnce(() => {
      throw new Error("appError:rateLimited:60");
    });
    expect(await errorCodeOf(testBotHttpRequest, { botId: "b1", url: "https://example.com" })).toBe(
      "rateLimited",
    );

    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(testBotHttpRequest, { botId: "b1", url: "https://example.com" })).toBe(
      "unauthorized",
    );
  });

  it("blocks non-http protocols, local hostnames and private literals", async () => {
    const blocked = [
      "not a url",
      "ftp://example.com/file",
      "http://localhost/x",
      "http://api.localhost/x",
      "http://db.internal/x",
      "http://0x7f000001/x",
      "http://127.0.0.1/x",
      "http://[::1]/x",
    ];
    for (const url of blocked) {
      const result = await run({ url });
      expect(result, url).toMatchObject({ status: 0, ok: false, error: "httpBlockedHost" });
    }
    expect(lookup).not.toHaveBeenCalled();
  });

  it("fails when DNS resolution fails or resolves to a private address", async () => {
    lookup.mockRejectedValueOnce(new Error("ENOTFOUND"));
    expect(await run({ url: "https://nope.example" })).toMatchObject({
      status: 0,
      error: "httpBlockedHost",
    });

    lookup.mockResolvedValueOnce([]);
    expect(await run({ url: "https://empty.example" })).toMatchObject({
      status: 0,
      error: "httpBlockedHost",
    });

    lookup.mockResolvedValueOnce([{ address: "10.0.0.5", family: 4 }]);
    expect(await run({ url: "https://internal.example" })).toMatchObject({
      status: 0,
      error: "httpBlockedHost",
    });
  });

  it("requires the secrets capability when the request references a secret", async () => {
    vi.mocked(db.getBotSecretValues).mockImplementationOnce(() => {
      throw new Error("appError:permissionDenied:secrets");
    });

    expect(
      await errorCodeOf(testBotHttpRequest, {
        botId: "b1",
        url: "https://api.example/x?key={secret:TOKEN}",
      }),
    ).toBe("permissionDenied");
    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "secrets");
  });
});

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

// Minimal stand-in for node:http(s) so the pinned request path runs without a
// socket: `net.responses` is a queue the test fills with what each request sees.
type ResponseSpec = {
  status?: number;
  headers?: Record<string, string>;
  chunks?: string[];
  body?: string;
  error?: Error;
};
const net = vi.hoisted(() => ({
  responses: [] as unknown[],
  calls: [] as { options: Record<string, unknown>; body: string }[],
}));

vi.mock("@/lib/http-request.server", () => ({
  requestForProtocol:
    () => (options: Record<string, unknown>, onResponse: (res: unknown) => void) =>
      makeRequest(options, onResponse),
}));

function makeRequest(options: Record<string, unknown>, onResponse: (res: unknown) => void) {
  const call = { options, body: "" };
  net.calls.push(call);
  const reqListeners: Record<string, ((...args: unknown[]) => void)[]> = {};
  const req = {
    setTimeout: () => req,
    on(type: string, fn: (...args: unknown[]) => void) {
      (reqListeners[type] ??= []).push(fn);
      return req;
    },
    write(chunk: string) {
      call.body += chunk;
    },
    end() {
      const spec = net.responses.shift() as ResponseSpec | undefined;
      if (!spec) return;
      if (spec.error) {
        for (const fn of reqListeners["error"] ?? []) fn(spec.error);
        return;
      }
      const resListeners: Record<string, ((...args: unknown[]) => void)[]> = {};
      const res = {
        statusCode: spec.status,
        headers: spec.headers ?? {},
        setEncoding: () => res,
        on(type: string, fn: (...args: unknown[]) => void) {
          (resListeners[type] ??= []).push(fn);
          return res;
        },
      };
      onResponse(res);
      for (const chunk of spec.chunks ?? [spec.body ?? ""]) {
        for (const fn of resListeners["data"] ?? []) fn(chunk);
      }
      for (const fn of resListeners["end"] ?? []) fn();
    },
    destroy(err: Error) {
      for (const fn of reqListeners["error"] ?? []) fn(err);
    },
  };
  return req;
}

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
  isBlockedIp,
  listBotSecrets,
  saveBotSecret,
  testBotHttpRequest,
  type BotSecretMeta,
  type HttpProxyResult,
} from "@/lib/secrets";

const user = { id: "u1", email: "u@example.com" };

beforeEach(() => {
  lookup.mockReset();
  net.responses.length = 0;
  net.calls.length = 0;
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

describe("testBotHttpRequest: pinned transport", () => {
  function runProxy(input: Record<string, unknown>) {
    return callServerFn<HttpProxyResult>(testBotHttpRequest, { botId: "b1", ...input });
  }

  it("performs a GET over the resolved address and returns the body", async () => {
    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    net.responses.push({ status: 200, body: "pong" });

    await expect(runProxy({ url: "https://api.example.com/ping?x=1" })).resolves.toEqual({
      status: 200,
      ok: true,
      body: "pong",
    });

    const call = net.calls[0]!;
    expect(call.options["hostname"]).toBe("api.example.com");
    expect(call.options["port"]).toBe(443);
    expect(call.options["path"]).toBe("/ping?x=1");
    expect(call.options["method"]).toBe("GET");
    expect(call.options["headers"]).toEqual({});

    // The pinned lookup callback hands out the validated address only.
    const lookupFn = call.options["lookup"] as (
      host: string,
      options: { all?: boolean },
      cb: (err: null, address: unknown, family?: number) => void,
    ) => void;
    const all = vi.fn();
    lookupFn("api.example.com", { all: true }, all);
    expect(all).toHaveBeenCalledWith(null, [{ address: "8.8.8.8", family: 4 }]);
    const one = vi.fn();
    lookupFn("api.example.com", {}, one);
    expect(one).toHaveBeenCalledWith(null, "8.8.8.8", 4);
  });

  it("uses the default port for plain http and accepts public IP literals without DNS", async () => {
    net.responses.push({ status: 204, body: "" });

    await expect(runProxy({ url: "http://8.8.8.8/health" })).resolves.toEqual({
      status: 204,
      ok: true,
      body: "",
    });
    expect(lookup).not.toHaveBeenCalled();
    expect(net.calls[0]!.options["port"]).toBe(80);
  });

  it("sends a POST body with JSON headers and content length", async () => {
    lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    net.responses.push({ status: 200, body: "created" });

    await expect(
      runProxy({ method: "POST", url: "https://api.example.com/items", body: '{"a":1}' }),
    ).resolves.toEqual({ status: 200, ok: true, body: "created" });

    const call = net.calls[0]!;
    expect(call.body).toBe('{"a":1}');
    expect(call.options["headers"]).toEqual({
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength('{"a":1}'),
    });
  });

  it("substitutes secrets inside custom headers and drops protected names", async () => {
    lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    vi.mocked(db.getBotSecretValues).mockReturnValue({ TOKEN: "s3cr3t" });
    net.responses.push({ status: 200, body: "ok" });

    await runProxy({
      method: "POST",
      url: "https://api.example.com/items",
      body: "{}",
      headers: [
        { name: "Authorization", value: "Bearer {secret:TOKEN}" },
        { name: "X-Keep", value: "yes" },
        { name: "Host", value: "evil.example" },
        { name: "Content-Length", value: "999" },
        { name: "Connection", value: "close" },
        { name: "Bad", value: "a\nb" },
      ],
    });

    expect(db.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "secrets");
    expect(net.calls[0]!.options["headers"]).toEqual({
      Authorization: "Bearer s3cr3t",
      "X-Keep": "yes",
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength("{}"),
    });
  });

  it("requires the secrets capability when only a header references a secret", async () => {
    lookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
    vi.mocked(db.getBotSecretValues).mockImplementationOnce(() => {
      throw new Error("appError:permissionDenied:secrets");
    });

    expect(
      await errorCodeOf(testBotHttpRequest, {
        botId: "b1",
        url: "https://api.example.com/x",
        headers: [{ name: "Authorization", value: "Bearer {secret:TOKEN}" }],
      }),
    ).toBe("permissionDenied");
  });

  it("follows a 302 as a GET without a body", async () => {
    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    net.responses.push({ status: 302, headers: { location: "/next" } });
    net.responses.push({ status: 200, body: "done" });

    await expect(
      runProxy({ method: "POST", url: "https://api.example.com/start", body: "payload" }),
    ).resolves.toEqual({ status: 200, ok: true, body: "done" });

    expect(net.calls).toHaveLength(2);
    expect(net.calls[1]!.options["path"]).toBe("/next");
    expect(net.calls[1]!.options["method"]).toBe("GET");
    expect(net.calls[1]!.body).toBe("");
  });

  it("keeps the method and body across a 307 redirect", async () => {
    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    net.responses.push({ status: 307, headers: { location: "https://api.example.com/next" } });
    net.responses.push({ status: 201, body: "ok" });

    await runProxy({ method: "POST", url: "https://api.example.com/start", body: "payload" });

    expect(net.calls[1]!.options["method"]).toBe("POST");
    expect(net.calls[1]!.body).toBe("payload");
  });

  it("stops after three redirects", async () => {
    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    for (let i = 0; i < 4; i++) {
      net.responses.push({ status: 301, headers: { location: `/hop${i}` } });
    }

    await expect(runProxy({ url: "https://api.example.com/start" })).resolves.toEqual({
      status: 0,
      ok: false,
      body: "",
      error: "too many redirects",
    });
  });

  it("rejects a redirect that points at a private host", async () => {
    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    net.responses.push({ status: 302, headers: { location: "http://127.0.0.1/secret" } });

    await expect(runProxy({ url: "https://api.example.com/start" })).resolves.toMatchObject({
      status: 0,
      error: "httpBlockedHost",
    });
    expect(net.calls).toHaveLength(1);
  });

  it("reports a transport error verbatim", async () => {
    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    net.responses.push({ error: new Error("ECONNREFUSED") });

    await expect(runProxy({ url: "https://api.example.com/x" })).resolves.toEqual({
      status: 0,
      ok: false,
      body: "",
      error: "ECONNREFUSED",
    });
  });

  it("caps the buffered response body", async () => {
    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    net.responses.push({ status: 200, chunks: ["a".repeat(150_000), "b".repeat(150_000)] });

    const result = await runProxy({ url: "https://api.example.com/big" });
    expect(result.body).toHaveLength(200_000);
    expect(result.body.startsWith("a")).toBe(true);
  });

  it("treats a missing status and location as a plain response", async () => {
    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    net.responses.push({ body: "odd" });

    await expect(runProxy({ url: "https://api.example.com/odd" })).resolves.toEqual({
      status: 0,
      ok: false,
      body: "odd",
    });
  });
});

describe("isBlockedIp: host names and zero groups", () => {
  it("treats a non-numeric host as public rather than crashing", () => {
    expect(isBlockedIp("example.com")).toBe(false);
  });

  it("blocks the all-zero IPv6 address written out in full", () => {
    expect(isBlockedIp("0:0:0:0:0:0:0:0")).toBe(true);
  });
});

describe("testBotHttpRequest: remaining transport branches", () => {
  function runProxy(input: Record<string, unknown>) {
    return callServerFn<HttpProxyResult>(testBotHttpRequest, { botId: "b1", ...input });
  }

  it("handles missing inputs, IPv6 literals, capped chunks and non-Error failures", async () => {
    expect(await errorCodeOf(testBotHttpRequest, null)).toBe("invalidBotId");
    await expect(callServerFn(testBotHttpRequest, { botId: "b1" })).resolves.toMatchObject({
      error: "httpBlockedHost",
    });

    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    net.responses.push({ status: 200, body: "post-empty" });
    await expect(
      runProxy({ method: "POST", url: "https://api.example.com/x" }),
    ).resolves.toMatchObject({
      status: 200,
      body: "post-empty",
    });
    lookup.mockResolvedValue([{ address: "2606:4700:4700::1111", family: 6 }]);
    net.responses.push({
      status: 200,
      chunks: ["a".repeat(150_000), "b".repeat(100_000), "c".repeat(1000)],
    });
    const ipv6 = await runProxy({ url: "http://[2606:4700:4700::1111]/x" });
    expect(ipv6.body).toHaveLength(200_000);

    net.responses.push({ error: "plain-failure" } as never);
    const failed = await runProxy({ method: "POST", url: "https://api.example.com/x", body: "x" });
    expect(failed.error).toBe("plain-failure");
  });

  it("classifies malformed mapped IPv6 and non-canonical numeric hosts", () => {
    expect(isBlockedIp("::ffff:999.1.1.1")).toBe(true);
    expect(isBlockedIp("::ffff:1.2.3")).toBe(true);
  });

  it("rejects a missing secret name and drops malformed header entries", async () => {
    expect(await errorCodeOf(deleteBotSecret, { botId: "b1" })).toBe("invalidSecretName");

    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    net.responses.push({ status: 200, body: "ok" });
    const result = await runProxy({
      url: "https://api.example.com/x",
      headers: [null, { value: "no-name" }, { name: "X-Empty" }],
    });
    expect(result).toMatchObject({ status: 200 });
    expect(net.calls[0]!.options["headers"]).toEqual({ "X-Empty": "" });
  });

  it("keeps a caller content type on POST", async () => {
    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    net.responses.push({ status: 200, body: "ok" });
    await runProxy({
      method: "POST",
      url: "https://api.example.com/x",
      body: "plain",
      headers: [{ name: "Content-Type", value: "text/plain" }],
    });
    expect(net.calls[0]!.options["headers"]).toEqual({
      "Content-Type": "text/plain",
      "Content-Length": Buffer.byteLength("plain"),
    });
  });

  it("handles missing headers", async () => {
    lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
    net.responses.push({ status: 200, body: "first" });
    await expect(runProxy({ url: "https://api.example.com/no-headers" })).resolves.toMatchObject({
      status: 200,
    });
  });

  it("classifies a mapped IPv6 address without a colon in the first group", () => {
    expect(isBlockedIp("::ffff:8.8.8.8")).toBe(false);
    expect(isBlockedIp("")).toBe(false);
  });
});

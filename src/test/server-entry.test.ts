import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  health: vi.fn(),
  sessionUserFromToken: vi.fn(),
  requireBotAccess: vi.fn(),
  requireBotCapability: vi.fn(),
  storeBotMedia: vi.fn(),
  getBotMedia: vi.fn(),
  readBotMediaBytes: vi.fn(),
  isInlineMediaMime: vi.fn(),
  deleteBotMedia: vi.fn(),
  openConnection: vi.fn(),
  closeConnection: vi.fn(),
  reconcileHosting: vi.fn(),
  handleHostingWebhook: vi.fn(),
  getAppSettings: vi.fn(),
  startBackupScheduler: vi.fn(),
  renderErrorPage: vi.fn(() => "<!doctype html><html>error</html>"),
  createLogger: vi.fn(() => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  })),
  serverFetch: vi.fn(),
}));

vi.mock("@/lib/health.server", () => ({ handleHealthRequest: hoisted.health }));
vi.mock("@/lib/db.server", () => ({
  sessionUserFromToken: hoisted.sessionUserFromToken,
  requireBotAccess: hoisted.requireBotAccess,
  requireBotCapability: hoisted.requireBotCapability,
}));
vi.mock("@/lib/media.server", () => ({
  storeBotMedia: hoisted.storeBotMedia,
  getBotMedia: hoisted.getBotMedia,
  readBotMediaBytes: hoisted.readBotMediaBytes,
  isInlineMediaMime: hoisted.isInlineMediaMime,
  deleteBotMedia: hoisted.deleteBotMedia,
}));
vi.mock("@/lib/realtime/bus.server", () => ({
  openConnection: hoisted.openConnection,
  closeConnection: hoisted.closeConnection,
}));
vi.mock("@/lib/hosting.server", () => ({
  reconcileHosting: hoisted.reconcileHosting,
  handleHostingWebhook: hoisted.handleHostingWebhook,
}));
vi.mock("@/lib/app-settings.server", () => ({ getAppSettings: hoisted.getAppSettings }));
vi.mock("@/lib/db-backup.server", () => ({ startBackupScheduler: hoisted.startBackupScheduler }));
vi.mock("@/lib/error-page", () => ({ renderErrorPage: hoisted.renderErrorPage }));
vi.mock("@/lib/logger", () => ({ createLogger: hoisted.createLogger }));
vi.mock("@tanstack/react-start/server-entry", () => ({ default: { fetch: hoisted.serverFetch } }));

const server = (await import("@/server")).default;
const USER = { id: "u1", email: "a@b.test", display_name: "Ann", locale: null, is_admin: false };

function req(path: string, init: RequestInit = {}): Request {
  const headers = new Headers(init.headers);
  if (!headers.has("cookie")) headers.set("cookie", "session=abc");
  return new Request(`http://localhost${path}`, { ...init, headers });
}

function uploadRequest(path: string, form: FormData): Request {
  const request = req(path, { method: "POST" });
  // jsdom's FormData/File cannot be parsed by the Node Request body reader;
  // stub body parsing and keep the real File instance for the `instanceof` check.
  vi.spyOn(request, "formData").mockResolvedValue(form);
  return request;
}

beforeEach(() => {
  vi.resetAllMocks();
  hoisted.health.mockResolvedValue(null);
  hoisted.sessionUserFromToken.mockImplementation((token: string | null) => (token ? USER : null));
  hoisted.isInlineMediaMime.mockReturnValue(false);
  hoisted.renderErrorPage.mockReturnValue("<!doctype html><html>error</html>");
  hoisted.serverFetch.mockResolvedValue(new Response("ssr", { status: 200 }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("server entry: security headers", () => {
  it("adds the baseline headers to every response", async () => {
    hoisted.health.mockResolvedValue(new Response("ok", { status: 200 }));
    const res = await server.fetch(req("/health"), {}, {});
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(res.headers.get("X-Frame-Options")).toBe("DENY");
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    expect(res.headers.get("Strict-Transport-Security")).toBeNull();
  });

  it("sends HSTS only for HTTPS requests", async () => {
    hoisted.health.mockResolvedValue(new Response("ok", { status: 200 }));
    const res = await server.fetch(new Request("https://app.test/health"), {}, {});
    expect(res.headers.get("Strict-Transport-Security")).toContain("max-age=");
  });

  it("allows customer sites to frame only the public widget", async () => {
    hoisted.serverFetch.mockResolvedValue(new Response("widget", { status: 200 }));
    const widget = await server.fetch(req("/embed/b1"), {}, {});
    expect(widget.headers.get("Content-Security-Policy")).toContain("frame-ancestors *");
    expect(widget.headers.get("Content-Security-Policy")).toContain(
      "connect-src 'self' https: http:",
    );
    expect(widget.headers.get("X-Frame-Options")).toBeNull();

    hoisted.serverFetch.mockResolvedValue(new Response("page", { status: 200 }));
    const page = await server.fetch(req("/dashboard"), {}, {});
    expect(page.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(page.headers.get("X-Frame-Options")).toBe("DENY");
  });

  it("keeps a stricter endpoint CSP instead of replacing it", async () => {
    hoisted.getBotMedia.mockReturnValue({ id: "m1", mime: "image/png", ext: ".png" });
    hoisted.readBotMediaBytes.mockReturnValue(new Uint8Array([1, 2, 3]));
    const res = await server.fetch(req("/api/bots/b1/media/m1"), {}, {});
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
  });
});

describe("server entry: realtime", () => {
  it("rejects a missing botId and a wrong method", async () => {
    expect((await server.fetch(req("/api/realtime"), {}, {})).status).toBe(400);
    expect(
      (await server.fetch(req("/api/realtime?botId=b1", { method: "POST" }), {}, {})).status,
    ).toBe(405);
  });

  it("rejects missing, invalid or unauthorized sessions", async () => {
    const noCookie = new Request("http://localhost/api/realtime?botId=b1");
    expect((await server.fetch(noCookie, {}, {})).status).toBe(401);
    hoisted.sessionUserFromToken.mockReturnValue(null);
    const withCookie = req("/api/realtime?botId=b1", {
      headers: { cookie: "theme=dark; session=abc" },
    });
    const res = await server.fetch(withCookie, {}, {});
    expect(res.status).toBe(401);
    expect(hoisted.sessionUserFromToken).toHaveBeenCalledWith("abc");
  });

  it("returns 403 when the user cannot access the bot", async () => {
    hoisted.requireBotAccess.mockImplementation(() => {
      throw new Error("appError:permissionDenied");
    });
    const res = await server.fetch(req("/api/realtime?botId=b1"), {}, {});
    expect(res.status).toBe(403);
  });

  it("opens an SSE stream and forwards bus events", async () => {
    let send: ((event: unknown) => void) | undefined;
    const conn = { id: "c1" };
    hoisted.openConnection.mockImplementation((opts: { send: typeof send }) => {
      send = opts.send;
      return conn;
    });
    const res = await server.fetch(req("/api/realtime?botId=b1"), {}, {});
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("x-accel-buffering")).toBe("no");

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    const first = await reader.read();
    expect(decoder.decode(first.value)).toContain("retry: 3000");
    send!({ type: "chat" });
    const second = await reader.read();
    expect(decoder.decode(second.value)).toContain('"type":"chat"');
    await reader.cancel();
    expect(hoisted.closeConnection).toHaveBeenCalledWith(conn);
    // A late bus event after the stream was closed must be ignored.
    send!({ type: "late" });
  });

  it("drops the abort listener when the stream is cancelled", async () => {
    const conn = { id: "c2" };
    hoisted.openConnection.mockReturnValue(conn);
    const controller = new AbortController();
    const abortable = new Request("http://localhost/api/realtime?botId=b1", {
      headers: { cookie: "session=abc" },
      signal: controller.signal,
    });
    const res = await server.fetch(abortable, {}, {});
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(hoisted.closeConnection).toHaveBeenCalledTimes(1);

    // A late abort event must not run the cleanup a second time.
    controller.abort();
    expect(hoisted.closeConnection).toHaveBeenCalledTimes(1);
  });

  it("ignores malformed cookie escapes", async () => {
    hoisted.sessionUserFromToken.mockReturnValue(null);
    const res = await server.fetch(
      req("/api/realtime?botId=b1", { headers: { cookie: "session=%E0%A4%A" } }),
      {},
      {},
    );
    expect(res.status).toBe(401);
    expect(hoisted.sessionUserFromToken).toHaveBeenCalledWith(null);

    hoisted.sessionUserFromToken.mockReturnValue(null);
    const noSession = await server.fetch(
      req("/api/realtime?botId=b1", { headers: { cookie: "theme=dark" } }),
      {},
      {},
    );
    expect(noSession.status).toBe(401);
    expect(hoisted.sessionUserFromToken).toHaveBeenLastCalledWith(null);
  });
});

describe("server entry: media", () => {
  it("requires a session", async () => {
    hoisted.sessionUserFromToken.mockReturnValue(null);
    const res = await server.fetch(req("/api/bots/b1/media"), {}, {});
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "appError:unauthorized" });
  });

  it("lets the public widget read uploaded media without a session", async () => {
    hoisted.sessionUserFromToken.mockReturnValue(null);
    hoisted.getBotMedia.mockReturnValue({ id: "m1", mime: "image/png", ext: ".png" });
    hoisted.readBotMediaBytes.mockReturnValue(new Uint8Array([1, 2, 3]));

    const widget = await server.fetch(
      new Request("http://localhost/api/bots/b1/media/m1?widget=1"),
      {},
      {},
    );
    expect(widget.status).toBe(200);
    expect(widget.headers.get("Content-Type")).toBe("image/png");
    expect(widget.headers.get("Content-Security-Policy")).toBe("default-src 'none'; sandbox");
    expect(hoisted.requireBotAccess).not.toHaveBeenCalled();

    const locked = await server.fetch(new Request("http://localhost/api/bots/b1/media/m1"), {}, {});
    expect(locked.status).toBe(401);
  });

  it("lets a signed-in non-collaborator read widget media", async () => {
    hoisted.getBotMedia.mockReturnValue({ id: "m1", mime: "image/png", ext: ".png" });
    hoisted.readBotMediaBytes.mockReturnValue(new Uint8Array([1, 2, 3]));
    const res = await server.fetch(
      new Request("http://localhost/api/bots/b1/media/m1?widget=1", {
        headers: { cookie: "session=abc" },
      }),
      {},
      {},
    );
    expect(res.status).toBe(200);
    expect(hoisted.requireBotAccess).not.toHaveBeenCalled();
  });

  it("refuses a declared upload that is too large before parsing it", async () => {
    const res = await server.fetch(
      req("/api/bots/b1/media", {
        method: "POST",
        headers: { "content-length": String(1024 * 1024 * 1024) },
      }),
      {},
      {},
    );
    expect(res.status).toBe(413);
  });

  it("refuses a chunked upload without content-length once it passes the cap", async () => {
    const chunk = new Uint8Array(1024 * 1024);
    let chunks = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunks += 1;
        controller.enqueue(chunk);
        // The handler must cancel the stream once the cap is crossed.
        if (chunks > 300) controller.close();
      },
    });
    const request = new Request("http://localhost/api/bots/b1/media", {
      method: "POST",
      headers: { cookie: "session=abc", "content-type": "multipart/form-data; boundary=x" },
      body: stream,
      duplex: "half",
    } as RequestInit);
    const res = await server.fetch(request, {}, {});
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "appError:mediaTooLarge" });
    expect(hoisted.storeBotMedia).not.toHaveBeenCalled();
    expect(chunks).toBeLessThanOrEqual(205);
  });

  it("rejects an upload without a file", async () => {
    const form = new FormData();
    form.set("kind", "image");
    const res = await server.fetch(
      req("/api/bots/b1/media", { method: "POST", body: form }),
      {},
      {},
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "appError:mediaEmpty" });
  });

  it("stores an uploaded file", async () => {
    hoisted.storeBotMedia.mockResolvedValue({
      id: "m1",
      name: "a.png",
      size: 3,
      mime: "image/png",
    });
    const form = new FormData();
    form.set("file", new File([new Uint8Array([1, 2, 3])], "a.png", { type: "image/png" }));
    form.set("kind", "image");
    const res = await server.fetch(uploadRequest("/api/bots/b1/media", form), {}, {});
    expect(res.status).toBe(201);
    expect(hoisted.requireBotCapability).toHaveBeenCalledWith("u1", "b1", "edit");
    expect(await res.json()).toEqual({ id: "m1", name: "a.png", size: 3, mime: "image/png" });
  });

  it("returns 404 for a missing asset", async () => {
    hoisted.getBotMedia.mockReturnValue(null);
    const res = await server.fetch(req("/api/bots/b1/media/m9"), {}, {});
    expect(res.status).toBe(404);
    expect(hoisted.requireBotAccess).toHaveBeenCalledWith("u1", "b1");
  });

  it("deletes an asset and reports a missing one", async () => {
    hoisted.deleteBotMedia.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const first = await server.fetch(req("/api/bots/b1/media/m1", { method: "DELETE" }), {}, {});
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ ok: true });
    const second = await server.fetch(req("/api/bots/b1/media/m1", { method: "DELETE" }), {}, {});
    expect(second.status).toBe(404);
  });

  it("rejects unsupported methods", async () => {
    const res = await server.fetch(req("/api/bots/b1/media", { method: "PUT" }), {}, {});
    expect(res.status).toBe(405);
  });

  it("maps app errors to HTTP statuses", async () => {
    hoisted.storeBotMedia.mockRejectedValue(new Error("appError:mediaTooLarge"));
    const form = new FormData();
    form.set("file", new File([new Uint8Array([1])], "a.png", { type: "image/png" }));
    const tooLarge = await server.fetch(uploadRequest("/api/bots/b1/media", form), {}, {});
    expect(tooLarge.status).toBe(413);

    hoisted.requireBotCapability.mockImplementation(() => {
      throw new Error("appError:permissionDenied");
    });
    const denied = await server.fetch(uploadRequest("/api/bots/b1/media", new FormData()), {}, {});
    expect(denied.status).toBe(403);

    hoisted.requireBotCapability.mockImplementation(() => {
      throw new Error("boom");
    });
    // Unexpected errors become the generic 500 error page, never a leak.
    const failed = await server.fetch(uploadRequest("/api/bots/b1/media", new FormData()), {}, {});
    expect(failed.status).toBe(500);
    expect(failed.headers.get("content-type")).toContain("text/html");
  });
});

describe("server entry: webhook proxy", () => {
  it("forwards Telegram webhook posts", async () => {
    hoisted.handleHostingWebhook.mockResolvedValue(new Response("ok", { status: 200 }));
    const res = await server.fetch(
      req("/api/hosting/webhook/bot_1/secret42", { method: "POST" }),
      {},
      {},
    );
    expect(res.status).toBe(200);
    expect(hoisted.handleHostingWebhook).toHaveBeenCalledWith(
      expect.any(Request),
      "bot_1",
      "secret42",
    );
  });

  it("leaves non-POST webhook requests to the router", async () => {
    const res = await server.fetch(req("/api/hosting/webhook/bot_1/secret42"), {}, {});
    expect(await res.text()).toBe("ssr");
    expect(hoisted.handleHostingWebhook).not.toHaveBeenCalled();
  });
});

describe("server entry: SSR responses", () => {
  it("returns the SSR response with security headers", async () => {
    hoisted.serverFetch.mockResolvedValue(new Response("page", { status: 200 }));
    const res = await server.fetch(req("/some-page"), {}, {});
    expect(await res.text()).toBe("page");
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });

  it("replaces an h3-swallowed 500 with the error page", async () => {
    hoisted.serverFetch.mockResolvedValue(
      new Response(JSON.stringify({ unhandled: true, message: "HTTPError" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );
    const res = await server.fetch(req("/boom"), {}, {});
    expect(res.status).toBe(500);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toContain("error");
  });

  it("leaves other 500 responses and non-JSON bodies untouched", async () => {
    hoisted.serverFetch.mockResolvedValue(
      new Response(JSON.stringify({ message: "other" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      }),
    );
    const json = await server.fetch(req("/boom"), {}, {});
    expect(await json.text()).toBe('{"message":"other"}');

    hoisted.serverFetch.mockResolvedValue(new Response("not json", { status: 500 }));
    const plain = await server.fetch(req("/boom"), {}, {});
    expect(await plain.text()).toBe("not json");

    hoisted.serverFetch.mockResolvedValue(
      new Response("{broken", { status: 500, headers: { "content-type": "application/json" } }),
    );
    const broken = await server.fetch(req("/boom"), {}, {});
    expect(await broken.text()).toBe("{broken");
  });

  it("renders the error page with a 500 when the handler throws", async () => {
    hoisted.serverFetch.mockRejectedValue(new Error("kaboom"));
    const res = await server.fetch(req("/boom"), {}, {});
    expect(res.status).toBe(500);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toContain("error");
  });
});

describe("server entry: extra media and cookie branches", () => {
  it("ignores cookie parts without an equals sign and maps all media errors", async () => {
    hoisted.sessionUserFromToken.mockReturnValue(null);
    await server.fetch(
      req("/api/realtime?botId=b1", { headers: { cookie: "flag; session=abc" } }),
      {},
      {},
    );
    expect(hoisted.sessionUserFromToken).toHaveBeenCalledWith("abc");
    hoisted.sessionUserFromToken.mockImplementation((token: string | null) =>
      token ? USER : null,
    );

    hoisted.getBotMedia.mockReturnValue({ id: "m1", mime: "", ext: ".bin" });
    hoisted.readBotMediaBytes.mockReturnValue(null);
    expect((await server.fetch(req("/api/bots/b1/media/m1"), {}, {})).status).toBe(404);

    hoisted.readBotMediaBytes.mockReturnValue(new Uint8Array([1]));
    hoisted.isInlineMediaMime.mockReturnValue(true);
    const inline = await server.fetch(req("/api/bots/b1/media/m1"), {}, {});
    expect(inline.headers.get("content-type")).toBe("application/octet-stream");
    expect(inline.headers.get("content-disposition")).toContain("inline;");

    const form = new FormData();
    form.set(
      "file",
      new File([new Uint8Array([1])], "a.bin", { type: "application/octet-stream" }),
    );
    form.set("kind", new File(["x"], "kind.bin"));
    hoisted.storeBotMedia.mockResolvedValue({
      id: "m2",
      name: "a.bin",
      size: 1,
      mime: "application/octet-stream",
    });
    expect((await server.fetch(uploadRequest("/api/bots/b1/media", form), {}, {})).status).toBe(
      201,
    );
    expect(hoisted.storeBotMedia).toHaveBeenLastCalledWith(
      "b1",
      "document",
      expect.any(Uint8Array),
      "application/octet-stream",
      "a.bin",
    );

    for (const [message, status] of [
      ["appError:mediaTypeMismatch", 400],
      ["appError:mediaEmpty", 400],
      ["appError:botNotFound", 404],
      ["appError:mediaNotFound", 404],
      ["appError:permissionDenied", 403],
      ["appError:other", 400],
    ] as const) {
      hoisted.getBotMedia.mockImplementation(() => {
        throw new Error(message);
      });
      expect((await server.fetch(req("/api/bots/b1/media/m1"), {}, {})).status).toBe(status);
    }
    hoisted.getBotMedia.mockImplementation(() => {
      throw "appError:mediaNotFound";
    });
    expect((await server.fetch(req("/api/bots/b1/media/m1"), {}, {})).status).toBe(404);
  });
});

import { consumeCapturedError, runWithErrorCapture } from "./lib/error-capture";
import { MAX_MEDIA_UPLOAD_BYTES } from "./lib/flow/constants";
import { renderErrorPage } from "./lib/error-page";
import { createLogger } from "./lib/logger";

const log = createLogger({ component: "server" });

// Resume hosted bots once the server process starts: kill children orphaned by
// the previous run and relaunch the bots whose desired state is "running".
// Fire-and-forget so a slow venv install never delays the first request.
void import("./lib/hosting.server")
  .then((m) => m.reconcileHosting())
  .catch((err) => log.error("Failed to start the hosting reconciler", { err }));

// Load admin-editable settings at startup so hosting defaults see persisted
// values instead of their built-in defaults.
void import("./lib/app-settings.server")
  .then((m) => m.getAppSettings())
  .catch((err) => log.error("Failed to load app settings", { err }));

// Tell every account when the Privacy Policy or Terms of Use change between
// releases (the first run only stores the baseline).
void import("./lib/legal-update.server")
  .then((m) => m.notifyLegalUpdate())
  .catch((err) => log.error("Failed to send legal update notices", { err }));

// Periodic online backups of data/app.db. DB_BACKUP_INTERVAL_HOURS tunes the
// schedule (0 disables it); the first backup runs after one interval.
void import("./lib/db-backup.server")
  .then((m) => m.startBackupScheduler())
  .catch((err) => log.error("Failed to start the database backup scheduler", { err }));

// Email links must not be derived from an attacker-controllable Host header in
// production, so fail fast when the public origin is missing instead of sending
// password-reset links built from whatever proxy/header the request carried.
if (process.env["NODE_ENV"] === "production" && !process.env["APP_BASE_URL"]?.trim()) {
  throw new Error("APP_BASE_URL must be set in production");
}

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

/**
 * Baseline security headers on every response (including error pages).
 * CSP keeps 'unsafe-inline' because TanStack Start's hydration injects inline
 * scripts/styles — tightening to nonces is a follow-up. HSTS is only sent on
 * HTTPS responses; it is meaningless (and ignored) on plain HTTP.
 */
function applySecurityHeaders(response: Response, request: Request): Response {
  const headers = new Headers(response.headers);
  // Public widget pages may be framed by customer sites; every other page keeps
  // the strict same-origin framing policy.
  const embeddable = /^\/embed\/[^/]+\/?$/.test(new URL(request.url).pathname);
  // Endpoints such as media downloads set a stricter, purpose-built policy
  // (sandboxed, default-src 'none'); never weaken it with the app-wide one.
  if (!headers.has("Content-Security-Policy")) {
    const connectSrc = embeddable ? "'self' https: http:" : "'self'";
    headers.set(
      "Content-Security-Policy",
      `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src ${connectSrc}; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors ${embeddable ? "*" : "'none'"}`,
    );
  }
  headers.set("X-Content-Type-Options", "nosniff");
  if (!embeddable) headers.set("X-Frame-Options", "DENY");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (request.url.startsWith("https:")) {
    headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  log.error("h3 swallowed an SSR error", {
    err: consumeCapturedError() ?? new Error("h3 swallowed an SSR error"),
    body,
  });
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Realtime stream (Server-Sent Events)
//
// One long-lived stream per bot room. Sent events: presence (who is in the
// editor), chat messages, saved flows and collaborator cursors. Everything the
// browser *sends* goes through a regular server function, so this endpoint is
// read-only and only needs the session cookie for authentication.
// ---------------------------------------------------------------------------

const REALTIME_RE = /^\/api\/realtime\/?$/;
const SSE_PING_MS = 20_000;

function cookieFromHeader(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

function plainResponse(status: number, message: string): Response {
  return new Response(message, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}

async function handleRealtimeRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  if (!REALTIME_RE.test(url.pathname)) return null;
  if (request.method !== "GET") return plainResponse(405, "Method not allowed");

  const botId = url.searchParams.get("botId");
  if (!botId) return plainResponse(400, "Missing botId");

  const db = await import("./lib/db.server");
  const user = db.sessionUserFromToken(cookieFromHeader(request.headers.get("cookie"), "session"));
  if (!user) return plainResponse(401, "Unauthorized");
  try {
    db.requireBotAccess(user.id, botId);
  } catch {
    return plainResponse(403, "Forbidden");
  }

  const bus = await import("./lib/realtime/bus.server");
  const encoder = new TextEncoder();
  const name = user.display_name || user.email;
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let conn: import("./lib/realtime/bus.server").RealtimeConnection | null = null;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      cleanup = () => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = null;
        if (conn) bus.closeConnection(conn);
        conn = null;
        // The request outlives the stream; drop the listener with it.
        request.signal.removeEventListener("abort", cleanup);
        try {
          controller.close();
        } catch {
          // already closed by the client
        }
      };
      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };

      // The browser reconnects on its own; 3s keeps recovery quick.
      write("retry: 3000\n\n");
      conn = bus.openConnection({
        botId,
        userId: user.id,
        name,
        send: (event) => write(`data: ${JSON.stringify(event)}\n\n`),
      });
      // Comments keep proxies from closing an idle stream.
      heartbeat = setInterval(() => write(": ping\n\n"), SSE_PING_MS);
      request.signal.addEventListener("abort", cleanup);
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      // nginx buffers proxied responses by default, which would delay events.
      "x-accel-buffering": "no",
    },
  });
}

// Telegram webhook endpoint: the public URL includes the bot id and a secret,
// and the request is proxied to that bot's local aiohttp server. Handled here
// (before the router) so updates never pass through the SSR pipeline.
const HOSTING_WEBHOOK_RE = /^\/api\/hosting\/webhook\/([A-Za-z0-9_-]+)\/([A-Za-z0-9]+)\/?$/;

// Uploaded media for the «Сообщение» block. The editor uploads a file here
// (multipart `file` + `kind`) and embeds/previews it via the GET endpoint.
// Uploads require the session cookie and the `edit` capability; reads are open
// to anyone with bot access, and the public widget reads with `?widget=1`.
// Errors carry the same `appError:<code>` wire format the server fns use, so
// the client can localize them.
const MEDIA_API_RE = /^\/api\/bots\/([A-Za-z0-9_-]+)\/media(?:\/([A-Za-z0-9_-]+))?\/?$/;

function mediaErrorResponse(status: number, body: string | null): Response {
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  };
  return new Response(body, { status, headers });
}

/**
 * Reads a request body without buffering past `max` bytes. A chunked upload has
 * no declared content-length, so `request.formData()` would buffer an unbounded
 * body in memory before the upload size check could run.
 */
async function readBoundedBody(request: Request, max: number): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function handleMediaRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const match = MEDIA_API_RE.exec(url.pathname);
  if (!match) return null;
  const botId = match[1]!;
  const assetId = match[2];

  const db = await import("./lib/db.server");
  const media = await import("./lib/media.server");
  const user = db.sessionUserFromToken(cookieFromHeader(request.headers.get("cookie"), "session"));
  // Asset ids come from the public flow, so the embeddable widget may read them
  // without a session. Uploads and deletes still require a signed-in user.
  const widgetRead =
    request.method === "GET" && !!assetId && url.searchParams.get("widget") === "1";
  if (!user && !widgetRead) {
    return mediaErrorResponse(401, JSON.stringify({ error: "appError:unauthorized" }));
  }

  try {
    if (request.method === "POST" && !assetId) {
      db.requireBotCapability(user!.id, botId, "edit");
      // `formData()` buffers the whole multipart body in memory, so an oversized
      // upload must be refused from its declared length before parsing. The
      // small allowance covers the multipart envelope around the file.
      const uploadLimit = MAX_MEDIA_UPLOAD_BYTES + 1024 * 1024;
      const declared = Number(request.headers.get("content-length") ?? "");
      if (Number.isFinite(declared) && declared > uploadLimit) {
        return mediaErrorResponse(413, JSON.stringify({ error: "appError:mediaTooLarge" }));
      }
      let form: FormData;
      if (request.body) {
        const body = await readBoundedBody(request, uploadLimit);
        if (!body) {
          return mediaErrorResponse(413, JSON.stringify({ error: "appError:mediaTooLarge" }));
        }
        const contentType = request.headers.get("content-type");
        const init: RequestInit = { method: "POST", body: body as BodyInit };
        if (contentType) init.headers = { "content-type": contentType };
        form = await new Request("http://localhost/", init).formData();
      } else {
        form = await request.formData();
      }
      const file = form.get("file");
      const kindRaw = form.get("kind");
      const kind = typeof kindRaw === "string" ? kindRaw : "document";
      if (!(file instanceof File)) {
        return mediaErrorResponse(400, JSON.stringify({ error: "appError:mediaEmpty" }));
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const record = await media.storeBotMedia(botId, kind as never, bytes, file.type, file.name);
      return mediaErrorResponse(
        201,
        JSON.stringify({
          id: record.id,
          name: record.name,
          size: record.size,
          mime: record.mime,
        }),
      );
    }
    if (request.method === "GET" && assetId) {
      // The public widget endpoint stays readable for signed-in visitors too:
      // a customer-site visitor who happens to have an AnyConstructor session
      // must not lose the bot's media because they are not a collaborator.
      if (user && !widgetRead) db.requireBotAccess(user.id, botId);
      const record = await media.getBotMedia(botId, assetId);
      const bytes = record ? media.readBotMediaBytes(record) : null;
      if (!record || !bytes) {
        return mediaErrorResponse(404, JSON.stringify({ error: "appError:mediaNotFound" }));
      }
      // The bytes and MIME type come from the uploader, so the response is
      // sandboxed: an uploaded SVG/HTML rendered inline must not run script in
      // the app origin. Only media kinds render inline; everything else is a
      // download. The global CSP is stricter than the app's, never looser.
      const inlineSafe = media.isInlineMediaMime(record.mime);
      return new Response(bytes as BodyInit, {
        status: 200,
        headers: {
          "content-type": record.mime || "application/octet-stream",
          "content-length": String(bytes.length),
          "cache-control": "private, max-age=3600",
          "content-security-policy": "default-src 'none'; sandbox",
          "x-content-type-options": "nosniff",
          "content-disposition": `${inlineSafe ? "inline" : "attachment"}; filename="${record.id}${record.ext}"`,
        },
      });
    }
    if (request.method === "DELETE" && assetId) {
      db.requireBotCapability(user!.id, botId, "edit");
      const removed = await media.deleteBotMedia(botId, assetId);
      return mediaErrorResponse(
        removed ? 200 : 404,
        removed
          ? JSON.stringify({ ok: true })
          : JSON.stringify({ error: "appError:mediaNotFound" }),
      );
    }
    return mediaErrorResponse(405, JSON.stringify({ error: "appError:unauthorized" }));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.startsWith("appError:")) {
      const status = message.includes("mediaTooLarge")
        ? 413
        : message.includes("mediaTypeMismatch") || message.includes("mediaEmpty")
          ? 400
          : message.includes("botNotFound") || message.includes("mediaNotFound")
            ? 404
            : message.includes("permissionDenied")
              ? 403
              : 400;
      return mediaErrorResponse(status, JSON.stringify({ error: message }));
    }
    throw err;
  }
}

async function handleWebhookRequest(request: Request): Promise<Response | null> {
  if (request.method !== "POST") return null;
  const match = HOSTING_WEBHOOK_RE.exec(new URL(request.url).pathname);
  if (!match) return null;
  const manager = await import("./lib/hosting.server");
  return manager.handleHostingWebhook(request, match[1]!, match[2]!);
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const healthResponse = await (
        await import("./lib/health.server")
      ).handleHealthRequest(request);
      if (healthResponse) return applySecurityHeaders(healthResponse, request);
      const seo = await import("./lib/sitemap.server");
      const sitemapResponse = await seo.handleSitemapRequest(request);
      if (sitemapResponse) return applySecurityHeaders(sitemapResponse, request);
      const robotsResponse = seo.handleRobotsRequest(request);
      if (robotsResponse) return applySecurityHeaders(robotsResponse, request);
      const realtimeResponse = await handleRealtimeRequest(request);
      if (realtimeResponse) return applySecurityHeaders(realtimeResponse, request);
      const mediaResponse = await handleMediaRequest(request);
      if (mediaResponse) return applySecurityHeaders(mediaResponse, request);
      const webhookResponse = await handleWebhookRequest(request);
      if (webhookResponse) return applySecurityHeaders(webhookResponse, request);
      const handler = await getServerEntry();
      const response = await runWithErrorCapture(() =>
        Promise.resolve(handler.fetch(request, env, ctx)),
      );
      return applySecurityHeaders(await normalizeCatastrophicSsrResponse(response), request);
    } catch (error) {
      log.error("Unhandled server request error", {
        err: error,
        method: request.method,
        path: new URL(request.url).pathname,
      });
      const errorPage = new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
      return applySecurityHeaders(errorPage, request);
    }
  },
};

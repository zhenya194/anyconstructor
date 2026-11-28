import "./lib/error-capture";

import { consumeCapturedError, runWithErrorCapture } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";

// Resume hosted bots once the server process starts: kill children orphaned by
// the previous run and relaunch the bots whose desired state is "running".
// Fire-and-forget so a slow venv install never delays the first request.
void import("./lib/hosting.server")
  .then((m) => m.reconcileHosting())
  .catch((err) => console.error("Failed to start the hosting reconciler", err));

// Load admin-editable settings before the first sign-in so plan/promo checks and
// hosting defaults see persisted values instead of their built-in defaults.
void import("./lib/app-settings.server")
  .then((m) => m.getAppSettings())
  .catch((err) => console.error("Failed to load app settings", err));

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
  headers.set(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  );
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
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

  console.error(consumeCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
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

// Telegram webhook endpoint: the public URL includes the bot id and a secret,
// and the request is proxied to that bot's local aiohttp server. Handled here
// (before the router) so updates never pass through the SSR pipeline.
const HOSTING_WEBHOOK_RE = /^\/api\/hosting\/webhook\/([A-Za-z0-9_-]+)\/([A-Za-z0-9]+)\/?$/;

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
      const webhookResponse = await handleWebhookRequest(request);
      if (webhookResponse) return applySecurityHeaders(webhookResponse, request);
      const handler = await getServerEntry();
      const response = await runWithErrorCapture(() =>
        Promise.resolve(handler.fetch(request, env, ctx)),
      );
      return applySecurityHeaders(await normalizeCatastrophicSsrResponse(response), request);
    } catch (error) {
      console.error(error);
      const errorPage = new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
      return applySecurityHeaders(errorPage, request);
    }
  },
};

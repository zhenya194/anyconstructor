/**
 * Server functions for bot secrets: CRUD (owner only) plus a guarded
 * server-side http_request proxy used by the sandbox when the request text
 * contains `{secret:NAME}` references — secret values never reach the client.
 */
import { createServerFn } from "@tanstack/react-start";
import type { LookupFunction } from "node:net";
import { appError } from "./errors";
import { MAX_SECRETS_PER_BOT, MAX_SECRET_VALUE_LENGTH, SECRET_NAME_RE } from "./flow";
import { HTTP_PROXY_USER_LIMIT } from "./auth-rate";

export type BotSecretMeta = {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
};

export type HttpProxyResult = {
  /** HTTP status of the final response; 0 when the request never completed. */
  status: number;
  ok: boolean;
  body: string;
  /** Set when the request could not be made (blocked host, network error…). */
  error?: string;
};

function parseBotId(input: unknown): { botId: string } {
  const botId = (input as { botId?: unknown } | null)?.botId;
  if (typeof botId !== "string" || !botId) throw appError("invalidBotId");
  return { botId };
}

function parseSecretName(input: unknown): { name: string } {
  const name = String((input as { name?: unknown } | null)?.name ?? "").trim();
  if (!SECRET_NAME_RE.test(name)) throw appError("invalidSecretName");
  return { name };
}

function parseSaveSecret(input: unknown): { botId: string; name: string; value: string } {
  const { botId } = parseBotId(input);
  const { name } = parseSecretName(input);
  const value = String((input as { value?: unknown } | null)?.value ?? "");
  if (value.length === 0 || value.length > MAX_SECRET_VALUE_LENGTH) {
    throw appError("invalidSecretValue");
  }
  return { botId, name, value };
}

export const listBotSecrets = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<BotSecretMeta[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    return db.listBotSecrets(data.botId);
  });

export const saveBotSecret = createServerFn({ method: "POST" })
  .validator(parseSaveSecret)
  .handler(async ({ data }): Promise<{ ok: true; created: boolean }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotCapability(user.id, data.botId, "secrets");
    // Cap the number of secrets per bot (unlimited secrets would grow the row set without bound).
    if (!db.listBotSecrets(data.botId).some((s) => s.name === data.name)) {
      if (db.countBotSecrets(data.botId) >= MAX_SECRETS_PER_BOT) {
        throw appError("tooManySecrets", MAX_SECRETS_PER_BOT);
      }
    }
    const { created } = db.upsertBotSecret(data.botId, data.name, data.value);
    return { ok: true, created };
  });

export const deleteBotSecret = createServerFn({ method: "POST" })
  .validator((input: unknown): { botId: string; name: string } => {
    const { botId } = parseBotId(input);
    const { name } = parseSecretName(input);
    return { botId, name };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotCapability(user.id, data.botId, "secrets");
    db.deleteBotSecret(data.botId, data.name);
    return { ok: true };
  });

const MAX_HTTP_URL_LENGTH = 4096;
const MAX_HTTP_BODY_LENGTH = 100_000;
const MAX_HTTP_RESPONSE_LENGTH = 200_000;
const HTTP_TIMEOUT_MS = 30_000;
const MAX_REDIRECTS = 3;

function parseHttpTest(input: unknown): {
  botId: string;
  method: "GET" | "POST";
  url: string;
  body: string;
  headers: { name: string; value: string }[];
} {
  const i = input as {
    botId?: unknown;
    method?: unknown;
    url?: unknown;
    body?: unknown;
    headers?: unknown;
  } | null;
  const { botId } = parseBotId(i);
  const method = i?.method === "POST" ? "POST" : "GET";
  const url = String(i?.url ?? "");
  const body = method === "POST" ? String(i?.body ?? "") : "";
  const headers: { name: string; value: string }[] = [];
  if (Array.isArray(i?.headers)) {
    for (const h of i.headers.slice(0, 20)) {
      const o = (h ?? {}) as { name?: unknown; value?: unknown };
      const name = String(o.name ?? "")
        .trim()
        .slice(0, 100);
      const value = String(o.value ?? "").slice(0, 2000);
      if (name.length === 0 || /[\r\n]/.test(name) || /[\r\n]/.test(value)) continue;
      const lower = name.toLowerCase();
      if (lower === "content-length" || lower === "host" || lower === "connection") continue;
      headers.push({ name, value });
    }
  }
  if (url.length > MAX_HTTP_URL_LENGTH) throw appError("httpUrlTooLong");
  if (body.length > MAX_HTTP_BODY_LENGTH) throw appError("httpBodyTooLong");
  return { botId, method, url, body, headers };
}

const PRIVATE_V4_RANGES: [number, number][] = [
  [0x00000000, 0x000000ff], // 0.0.0.0/8 "this network"
  [0x0a000000, 0x0affffff], // 10.0.0.0/8
  [0x64400000, 0x647fffff], // 100.64.0.0/10 CGNAT
  [0x7f000000, 0x7fffffff], // 127.0.0.0/8 loopback
  [0xa9fe0000, 0xa9feffff], // 169.254.0.0/16 link-local (incl. cloud metadata)
  [0xac100000, 0xac1fffff], // 172.16.0.0/12
  [0xc0000000, 0xc00000ff], // 192.0.0.0/24 IETF protocol assignments
  [0xc0a80000, 0xc0a8ffff], // 192.168.0.0/16
  [0xc6120000, 0xc613ffff], // 198.18.0.0/15 benchmarking
  [0xe0000000, 0xefffffff], // 224.0.0.0/4 multicast
  [0xf0000000, 0xffffffff], // 240.0.0.0/4 reserved + 255.255.255.255
];

function ipv4ToLong(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    // Reject leading zeros: resolvers read them as octal, so `0177.0.0.1`
    // is loopback even though it is not the canonical dotted quad.
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value >>> 0;
}

function isPrivateIpv4(ip: string): boolean {
  const value = ipv4ToLong(ip);
  if (value === null) return false;
  return PRIVATE_V4_RANGES.some(([start, end]) => value >= start && value <= end);
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::" || normalized === "::1") return true;
  // IPv4-mapped ::ffff:a.b.c.d — check the embedded v4 address.
  const mapped = normalized.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped?.[1]) return ipv4ToLong(mapped[1]) === null || isPrivateIpv4(mapped[1]);
  const firstGroup = normalized.split(":")[0] ?? "";
  if (/^fe[89ab]/i.test(firstGroup)) return true; // fe80::/10 link-local
  if (/^f[cd]/i.test(firstGroup)) return true; // fc00::/7 unique local
  if (/^ff/i.test(firstGroup)) return true; // ff00::/8 multicast
  if (firstGroup === "0" || firstGroup === "") return true; // ::/128-ish unspecified
  return false;
}

/**
 * True when an IP literal must not be contacted. The family check keys off the
 * colon, not a dot: `::ffff:127.0.0.1` contains dots but is an IPv6 literal, and
 * routing it to the IPv4 parser (which expects 4 numeric octets) let it through.
 */
export function isBlockedIp(ip: string): boolean {
  if (ip.includes(":")) return isPrivateIpv6(ip);
  // Resolvers also accept non-canonical IPv4 forms (127.1, 2130706433,
  // 0177.0.0.1) that the parser above rejects. They can still reach loopback,
  // so a numeric host that is not a canonical dotted quad is blocked too.
  if (/^[\d.]+$/.test(ip) && ipv4ToLong(ip) === null) return true;
  return isPrivateIpv4(ip);
}

type ResolvedTarget = {
  url: URL;
  /** Validated addresses to pin the connection to (DNS rebinding protection). */
  addresses: { address: string; family: number }[];
};

/**
 * Resolves `hostname` and throws appError("httpBlockedHost") unless every resolved
 * address is public. IP literals are checked directly. Only http/https URLs are allowed.
 * The returned addresses are the ones the caller must connect to: re-resolving later
 * would let an attacker rebind the name to a private IP after this check.
 */
async function assertPublicHttpUrl(rawUrl: string): Promise<ResolvedTarget> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw appError("httpBlockedHost");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw appError("httpBlockedHost");
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (hostname.length === 0) throw appError("httpBlockedHost");
  // Hex IPv4 literals (0x7f000001) are numeric hosts for the resolver as well.
  if (/^0x[0-9a-f]+$/i.test(hostname)) throw appError("httpBlockedHost");
  const isIpLiteral = /^[\d.]+$/.test(hostname) || hostname.includes(":");
  if (isIpLiteral) {
    if (isBlockedIp(hostname)) throw appError("httpBlockedHost");
    return { url, addresses: [{ address: hostname, family: hostname.includes(":") ? 6 : 4 }] };
  }
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".internal")
  ) {
    throw appError("httpBlockedHost");
  }
  let addresses: { address: string; family: number }[];
  try {
    const { lookup } = await import("node:dns/promises");
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw appError("httpBlockedHost");
  }
  if (addresses.length === 0 || addresses.some((a) => isBlockedIp(a.address))) {
    throw appError("httpBlockedHost");
  }
  return { url, addresses };
}

type RawResponse = { status: number; location: string | null; body: string };

/**
 * One request over node:http(s) with the already-validated address pinned via
 * `lookup`. Using fetch here would re-resolve the hostname and allow DNS
 * rebinding (public name at validation time, private IP at connect time).
 */
async function requestPinned(
  target: ResolvedTarget,
  method: "GET" | "POST",
  body: string,
  headers: { name: string; value: string }[] = [],
): Promise<RawResponse> {
  const pinned = target.addresses[0];
  if (!pinned) throw appError("httpBlockedHost");
  const isHttps = target.url.protocol === "https:";
  const { requestForProtocol } = await import("./http-request.server");
  const request = requestForProtocol(target.url.protocol);
  const hostname = target.url.hostname.replace(/^\[|\]$/g, "");
  const headerObj: Record<string, string | number> = {};
  for (const h of headers) headerObj[h.name] = h.value;
  if (body) {
    if (!Object.keys(headerObj).some((k) => k.toLowerCase() === "content-type"))
      headerObj["Content-Type"] = "application/json";
    headerObj["Content-Length"] = Buffer.byteLength(body);
  }
  return new Promise<RawResponse>((resolve, reject) => {
    const req = request(
      {
        protocol: target.url.protocol,
        hostname,
        port: target.url.port || (isHttps ? 443 : 80),
        path: `${target.url.pathname}${target.url.search}`,
        method,
        headers: headerObj,
        // Pin to the address validated above; never let the resolver be consulted again.
        lookup: ((_host, options, callback) => {
          if (options.all) {
            callback(null, [{ address: pinned.address, family: pinned.family }]);
          } else {
            callback(null, pinned.address, pinned.family);
          }
        }) as LookupFunction,
      },
      (res: import("node:http").IncomingMessage) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          // Keep reading to drain the socket, but stop growing the buffer past the cap.
          if (text.length < MAX_HTTP_RESPONSE_LENGTH) text += chunk;
        });
        res.on("end", () =>
          resolve({
            status: res.statusCode ?? 0,
            location: res.headers.location ?? null,
            body: text.slice(0, MAX_HTTP_RESPONSE_LENGTH),
          }),
        );
        res.on("error", reject);
      },
    );
    req.setTimeout(HTTP_TIMEOUT_MS, () => req.destroy(new Error("request timeout")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * Performs one http_request with `{secret:NAME}` references resolved against the
 * bot's stored secrets. Used by the sandbox for secret-bearing requests so that
 * values are substituted server-side. SSRF-guarded: only public http(s) hosts,
 * redirects re-validated hop by hop (max 3).
 */
export const testBotHttpRequest = createServerFn({ method: "POST" })
  .validator(parseHttpTest)
  .handler(async ({ data }): Promise<HttpProxyResult> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    db.enforceRateLimit(`http-proxy:${user.id}`, HTTP_PROXY_USER_LIMIT);

    const { secretRefs, substituteSecrets } = await import("./flow");
    const refs = [
      ...new Set([
        ...secretRefs(data.url),
        ...secretRefs(data.body),
        ...(data.headers ?? []).flatMap((h) => secretRefs(h.value)),
      ]),
    ];
    // Secret values are substituted server-side, so an unauthorised caller could
    // otherwise exfiltrate them by pointing the request at a host they control.
    if (refs.length > 0) db.requireBotCapability(user.id, data.botId, "secrets");
    const values = refs.length > 0 ? db.getBotSecretValues(data.botId, refs) : {};
    const url = substituteSecrets(data.url, values);
    const body = data.method === "POST" ? substituteSecrets(data.body, values) : "";
    const headers = (data.headers ?? []).map((h) => ({
      name: h.name,
      value: substituteSecrets(h.value, values),
    }));

    try {
      let currentMethod = data.method;
      let currentBody = body;
      let target = await assertPublicHttpUrl(url);
      for (let redirect = 0; ; redirect++) {
        const response = await requestPinned(target, currentMethod, currentBody, headers);
        if (REDIRECT_STATUSES.has(response.status) && response.location) {
          if (redirect >= MAX_REDIRECTS) {
            return { status: 0, ok: false, body: "", error: "too many redirects" };
          }
          // 301/302/303 convert to GET without a body (fetch/browser semantics).
          const downgrade = response.status !== 307 && response.status !== 308;
          const nextUrl = new URL(response.location, target.url).toString();
          // Each hop is resolved and pinned again, so a redirect cannot escape the guard.
          target = await assertPublicHttpUrl(nextUrl);
          if (downgrade) {
            currentMethod = "GET";
            currentBody = "";
          }
          continue;
        }
        return {
          status: response.status,
          ok: response.status >= 200 && response.status < 300,
          body: response.body,
        };
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith("appError:")) {
        const code = err.message.slice("appError:".length).split(":")[0] ?? "httpBlockedHost";
        return { status: 0, ok: false, body: "", error: code };
      }
      const message = err instanceof Error ? err.message : String(err);
      return { status: 0, ok: false, body: "", error: message.slice(0, 300) };
    }
  });

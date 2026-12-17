// /sitemap.xml: public pages and public marketplace templates for search
// engines. Handled before the SSR router, like /health, so the response is
// cheap and does not render a whole document.

const STATIC_PATHS = ["/", "/marketplace", "/privacy", "/terms"] as const;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Public origin for absolute URLs: APP_BASE_URL wins, request origin is the dev fallback. */
function sitemapOrigin(request: Request): string {
  const configured = process.env["APP_BASE_URL"]?.trim();
  const origin = configured || new URL(request.url).origin;
  return origin.replace(/\/+$/, "");
}

export function buildSitemapXml(origin: string, templateIds: string[]): string {
  const paths = [
    ...STATIC_PATHS,
    ...templateIds.map((id) => `/templates/${encodeURIComponent(id)}`),
  ];
  const urls = paths.map(
    (path) => `  <url>\n    <loc>${escapeXml(`${origin}${path}`)}</loc>\n  </url>`,
  );
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls,
    "</urlset>",
    "",
  ].join("\n");
}

async function publicTemplateIds(): Promise<string[]> {
  const templates = await import("./templates");
  const db = await import("./db.server");
  const builtin = templates.builtinMarketplaceTemplates().map((entry) => entry.id);
  const community = db.listPublicTemplates().map((template) => template.id);
  return [...builtin, ...community];
}

/**
 * Returns null when the request is not for /sitemap.xml, so callers can fall
 * through to the normal router.
 */
export async function handleSitemapRequest(request: Request): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  if (pathname !== "/sitemap.xml") return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { allow: "GET, HEAD", "cache-control": "no-store" },
    });
  }

  const xml = buildSitemapXml(sitemapOrigin(request), await publicTemplateIds());
  return new Response(request.method === "HEAD" ? null : xml, {
    status: 200,
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}

/** robots.txt with the Sitemap directive; needs an absolute origin, so it is built per request. */
export function handleRobotsRequest(request: Request): Response | null {
  const { pathname } = new URL(request.url);
  if (pathname !== "/robots.txt") return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { allow: "GET, HEAD", "cache-control": "no-store" },
    });
  }
  const origin = sitemapOrigin(request);
  const body = ["User-agent: *", "Allow: /", "", `Sitemap: ${origin}/sitemap.xml`, ""].join("\n");
  return new Response(request.method === "HEAD" ? null : body, {
    status: 200,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
}

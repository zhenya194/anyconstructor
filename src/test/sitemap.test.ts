import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { listPublicTemplates } = vi.hoisted(() => ({ listPublicTemplates: vi.fn() }));
vi.mock("@/lib/db.server", () => ({ listPublicTemplates }));

import { buildSitemapXml, handleRobotsRequest, handleSitemapRequest } from "@/lib/sitemap.server";

const originalEnv = { ...process.env };

function request(path: string, method = "GET"): Request {
  return new Request(`http://localhost:8080${path}`, { method });
}

describe("sitemap.xml", () => {
  beforeEach(() => {
    listPublicTemplates.mockClear();
    listPublicTemplates.mockReturnValue([{ id: "tpl-1" }, { id: "tpl two&more" }]);
    delete process.env["APP_BASE_URL"];
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("lists static pages and public templates as absolute URLs", async () => {
    process.env["APP_BASE_URL"] = "https://app.example.com/";
    const response = await handleSitemapRequest(request("/sitemap.xml"));
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    const body = await response?.text();
    expect(body).toContain("<loc>https://app.example.com/</loc>");
    expect(body).toContain("<loc>https://app.example.com/marketplace</loc>");
    expect(body).toContain("<loc>https://app.example.com/privacy</loc>");
    expect(body).toContain("<loc>https://app.example.com/terms</loc>");
    expect(body).toContain("<loc>https://app.example.com/templates/builtin%3Aquiz</loc>");
    expect(body).toContain("<loc>https://app.example.com/templates/tpl%20two%26more</loc>");
    expect(body).toContain('<?xml version="1.0" encoding="UTF-8"?>');
  });

  it("falls back to the request origin when APP_BASE_URL is unset", async () => {
    const response = await handleSitemapRequest(request("/sitemap.xml"));
    expect(await response?.text()).toContain("<loc>http://localhost:8080/</loc>");
  });

  it("answers HEAD without a body", async () => {
    const response = await handleSitemapRequest(request("/sitemap.xml", "HEAD"));
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe("");
  });

  it("rejects non-GET/HEAD methods with 405", async () => {
    const response = await handleSitemapRequest(request("/sitemap.xml", "POST"));
    expect(response?.status).toBe(405);
    expect(response?.headers.get("allow")).toBe("GET, HEAD");
    expect(listPublicTemplates).not.toHaveBeenCalled();
  });

  it("returns null for unrelated paths so the router can handle them", async () => {
    await expect(handleSitemapRequest(request("/"))).resolves.toBeNull();
    await expect(handleSitemapRequest(request("/sitemap.xml/extra"))).resolves.toBeNull();
  });

  it("escapes XML special characters in URLs", () => {
    const xml = buildSitemapXml("https://a&b.test", ["x'\"<>"]);
    expect(xml).toContain("<loc>https://a&amp;b.test/</loc>");
    expect(xml).toContain("templates/x&apos;%22%3C%3E");
    expect(xml).not.toContain("<loc>https://a&b.test</loc>");
  });
});

describe("robots.txt", () => {
  beforeEach(() => {
    delete process.env["APP_BASE_URL"];
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("points search engines to the absolute sitemap URL", () => {
    process.env["APP_BASE_URL"] = "https://app.example.com/";
    const response = handleRobotsRequest(request("/robots.txt"));
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    return expect(response?.text()).resolves.toBe(
      "User-agent: *\nAllow: /\n\nSitemap: https://app.example.com/sitemap.xml\n",
    );
  });

  it("uses the request origin when APP_BASE_URL is unset and answers HEAD without a body", async () => {
    const get = handleRobotsRequest(request("/robots.txt"));
    expect(await get?.text()).toContain("Sitemap: http://localhost:8080/sitemap.xml");
    const head = handleRobotsRequest(request("/robots.txt", "HEAD"));
    expect(head?.status).toBe(200);
    expect(await head?.text()).toBe("");
  });

  it("rejects non-GET/HEAD methods with 405", () => {
    const response = handleRobotsRequest(request("/robots.txt", "DELETE"));
    expect(response?.status).toBe(405);
    expect(response?.headers.get("allow")).toBe("GET, HEAD");
  });

  it("returns null for unrelated paths", () => {
    expect(handleRobotsRequest(request("/"))).toBeNull();
  });
});

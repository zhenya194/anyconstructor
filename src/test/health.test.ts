import { beforeEach, describe, expect, it, vi } from "vitest";

const { pingDatabase } = vi.hoisted(() => ({ pingDatabase: vi.fn() }));
vi.mock("@/lib/db.server", () => ({ pingDatabase }));

import { handleHealthRequest, healthReport } from "@/lib/health.server";

function request(path: string, method = "GET"): Request {
  return new Request(`http://localhost${path}`, { method });
}

describe("/health", () => {
  beforeEach(() => {
    pingDatabase.mockReset();
  });

  it("returns 200 with a JSON report when the database answers", async () => {
    pingDatabase.mockReturnValue(undefined);
    const response = await handleHealthRequest(request("/health"));
    expect(response?.status).toBe(200);
    expect(response?.headers.get("cache-control")).toBe("no-store");
    const body = (await response?.json()) as Record<string, unknown>;
    expect(body["status"]).toBe("ok");
    expect(body["db"]).toBe("ok");
    expect(typeof body["uptimeSeconds"]).toBe("number");
    expect(body["uptimeSeconds"]).toBeGreaterThanOrEqual(0);
  });

  it("returns 503 when the database is unavailable", async () => {
    const error = new Error("database is locked");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    pingDatabase.mockImplementation(() => {
      throw error;
    });

    const response = await handleHealthRequest(request("/health/"));
    expect(response?.status).toBe(503);
    expect(await response?.json()).toMatchObject({ status: "degraded", db: "error" });
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining("Health check failed to query the database"),
      expect.objectContaining({ err: expect.objectContaining({ message: "database is locked" }) }),
    );
    consoleError.mockRestore();
  });

  it("answers HEAD probes without a body", async () => {
    pingDatabase.mockReturnValue(undefined);
    const response = await handleHealthRequest(request("/health", "HEAD"));
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe("");
  });

  it("rejects non-GET/HEAD methods with 405", async () => {
    const response = await handleHealthRequest(request("/health", "POST"));
    expect(response?.status).toBe(405);
    expect(response?.headers.get("allow")).toBe("GET, HEAD");
    expect(pingDatabase).not.toHaveBeenCalled();
  });

  it("returns null for unrelated paths so the router can handle them", async () => {
    await expect(handleHealthRequest(request("/"))).resolves.toBeNull();
    await expect(handleHealthRequest(request("/healthz"))).resolves.toBeNull();
    expect(pingDatabase).not.toHaveBeenCalled();
  });

  it("reports uptime from process start", async () => {
    pingDatabase.mockReturnValue(undefined);
    const report = await healthReport();
    expect(report).toMatchObject({ status: "ok", db: "ok" });
    expect(Number.isInteger(report.uptimeSeconds)).toBe(true);
  });
});

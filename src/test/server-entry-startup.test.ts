import { afterEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
  error: vi.fn(),
  fetch: vi.fn(async () => new Response("ok")),
}));

vi.mock("@/lib/logger", () => ({
  createLogger: () => ({ debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: hoisted.error }),
}));
vi.mock("@/lib/hosting.server", () => ({
  reconcileHosting: vi.fn().mockRejectedValue(new Error("hosting failed")),
  handleHostingWebhook: vi.fn(),
}));
vi.mock("@/lib/app-settings.server", () => ({
  getAppSettings: vi.fn().mockRejectedValue(new Error("settings failed")),
}));
vi.mock("@/lib/db-backup.server", () => ({
  startBackupScheduler: vi.fn().mockRejectedValue(new Error("backup failed")),
}));
vi.mock("@/lib/legal-update.server", () => ({
  notifyLegalUpdate: vi.fn().mockRejectedValue(new Error("legal notice failed")),
}));
vi.mock("@/lib/error-page", () => ({ renderErrorPage: () => "error page" }));
vi.mock("@/lib/error-capture", () => ({
  consumeCapturedError: () => null,
  runWithErrorCapture: async (fn: () => Promise<Response>) => fn(),
}));
vi.mock("@/lib/health.server", () => ({ handleHealthRequest: vi.fn(async () => null) }));
vi.mock("@/lib/db.server", () => ({ sessionUserFromToken: vi.fn(() => null) }));
vi.mock("@/lib/media.server", () => ({}));
vi.mock("@/lib/realtime/bus.server", () => ({}));
vi.mock("@tanstack/react-start/server-entry", () => ({ default: { fetch: hoisted.fetch } }));

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  hoisted.error.mockClear();
  hoisted.fetch.mockClear();
  vi.resetModules();
});

describe("server entry startup", () => {
  it("logs background startup failures and accepts a default-less entry", async () => {
    vi.resetModules();
    const server = (await import("@/server")).default;
    await new Promise((resolve) => setTimeout(resolve, 30));
    const messages = hoisted.error.mock.calls.map((call) => String(call[0]));
    expect(messages).toEqual(
      expect.arrayContaining([
        "Failed to start the hosting reconciler",
        "Failed to load app settings",
        "Failed to send legal update notices",
        "Failed to start the database backup scheduler",
      ]),
    );
    const res = await server.fetch(new Request("http://localhost/page"), {}, {});
    expect(await res.text()).toBe("ok");
    expect(hoisted.fetch).toHaveBeenCalled();
  });

  it("requires APP_BASE_URL in production", async () => {
    vi.resetModules();
    process.env["NODE_ENV"] = "production";
    delete process.env["APP_BASE_URL"];
    await expect(import("@/server")).rejects.toThrow("APP_BASE_URL must be set in production");
  });
});

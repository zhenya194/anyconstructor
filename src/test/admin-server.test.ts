import { beforeEach, describe, expect, it, vi } from "vitest";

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

vi.mock("@/lib/db.server", () => ({
  currentSessionUser: vi.fn(),
  listTemplatesForReview: vi.fn(() => []),
  setTemplateStatus: vi.fn(() => true),
  listBotHostingOverview: vi.fn(() => []),
  listRecentHostingAlerts: vi.fn(() => []),
}));

vi.mock("@/lib/app-settings.server", () => ({
  getAppSettings: vi.fn(() => ({ hosting: {}, pythonPath: "" })),
  updateAppSettings: vi.fn((settings: unknown) => settings),
}));

import * as db from "@/lib/db.server";
import { getAppSettings } from "@/lib/app-settings.server";
import {
  getHostingAdminData,
  listTemplateReviews,
  reviewTemplate,
  saveHostingSettings,
  type HostingAdminData,
  type TemplateReview,
} from "@/lib/admin";

const admin = { id: "a1", email: "admin@example.com", is_admin: true };
const viewer = { id: "u1", email: "user@example.com", is_admin: false };

const review: TemplateReview = {
  id: "t1",
  name: "Flow",
  platform: "telegram",
  description: "",
  features: [],
  commandCount: 1,
  visibility: "public",
  status: "pending",
  created_at: "",
  authorEmail: "author@example.com",
  commands: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.currentSessionUser).mockReturnValue(admin as never);
  vi.mocked(db.listTemplatesForReview).mockReturnValue([review]);
  vi.mocked(db.setTemplateStatus).mockReturnValue(true);
});

describe("listTemplateReviews", () => {
  it("requires an administrator", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listTemplateReviews)).toBe("unauthorized");

    vi.mocked(db.currentSessionUser).mockReturnValue(viewer as never);
    expect(await errorCodeOf(listTemplateReviews)).toBe("adminOnly");
  });

  it("returns every submitted template", async () => {
    expect(await callServerFn(listTemplateReviews)).toEqual([review]);
  });
});

describe("reviewTemplate", () => {
  it("validates the id and decision", async () => {
    expect(await errorCodeOf(reviewTemplate, { id: "", decision: "approve" })).toBe(
      "invalidTemplateId",
    );
    expect(await errorCodeOf(reviewTemplate, { id: "t1", decision: "maybe" })).toBe(
      "invalidTemplateId",
    );
  });

  it("approves and rejects templates", async () => {
    expect(await callServerFn(reviewTemplate, { id: "t1", decision: "approve" })).toEqual({
      ok: true,
      status: "approved",
    });
    expect(await callServerFn(reviewTemplate, { id: "t1", decision: "reject" })).toEqual({
      ok: true,
      status: "rejected",
    });
    expect(db.setTemplateStatus).toHaveBeenCalledWith("t1", "rejected");

    vi.mocked(db.setTemplateStatus).mockReturnValueOnce(false);
    expect(await errorCodeOf(reviewTemplate, { id: "missing", decision: "approve" })).toBe(
      "templateNotFound",
    );
  });
});

describe("getHostingAdminData", () => {
  it("maps rows and alerts into the admin view model", async () => {
    vi.mocked(db.listBotHostingOverview).mockReturnValue([
      {
        bot_id: "b1",
        bot_name: "Alpha",
        user_email: "user@example.com",
        status: "running",
        pid: 42,
        mode: "process",
        restarts: 2,
        restart_attempts: 1,
        health_ok: 1,
        health_checked_at: "2026-01-01",
        health_error: null,
        last_error: null,
        started_at: "2026-01-01",
        log_rows: 12,
      },
      {
        bot_id: "b2",
        bot_name: null,
        user_email: null,
        status: "stopped",
        pid: null,
        mode: "service",
        restarts: null,
        restart_attempts: null,
        health_ok: null,
        health_checked_at: null,
        health_error: "boom",
        last_error: "err",
        started_at: null,
        log_rows: null,
      },
    ] as never);
    vi.mocked(db.listRecentHostingAlerts).mockReturnValue([
      {
        id: "a1",
        bot_id: "b1",
        bot_name: "Alpha",
        user_email: "user@example.com",
        kind: "crash",
        severity: "warning",
        message: "Restarted",
        created_at: "2026-01-01",
      },
      {
        id: "a2",
        bot_id: "b2",
        bot_name: null,
        user_email: null,
        kind: "crash",
        severity: "warning",
        message: "Down",
        created_at: "2026-01-01",
      },
    ] as never);

    const result = await callServerFn<HostingAdminData>(getHostingAdminData);

    expect(getAppSettings).toHaveBeenCalled();
    expect(result.hostings[0]).toMatchObject({
      botId: "b1",
      botName: "Alpha",
      healthOk: true,
      restarts: 2,
      logRows: 12,
    });
    expect(result.hostings[1]).toMatchObject({
      botId: "b2",
      botName: "b2",
      userEmail: "—",
      healthOk: null,
      restarts: 0,
      logRows: 0,
    });
    expect(result.alerts[1]).toMatchObject({ botName: "b2", userEmail: "—" });
  });
});

describe("saveHostingSettings", () => {
  it("persists the submitted settings", async () => {
    const settings = { hosting: { telegramMemoryMb: 256 }, pythonPath: "/usr/bin/python3" };
    const result = await callServerFn(saveHostingSettings, settings);
    expect(result).toEqual({ settings });
  });
});

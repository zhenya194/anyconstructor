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
  listTemplateReviewsForAdmin: vi.fn(() => []),
  deleteTemplateReviewById: vi.fn(() => true),
  listBotHostingOverview: vi.fn(() => []),
  listRecentHostingAlerts: vi.fn(() => []),
  countAdminUsers: vi.fn(() => 0),
  listAdminUsers: vi.fn(() => []),
  getAdminUser: vi.fn(() => null),
  listAdminUserBots: vi.fn(() => []),
  setUserBanned: vi.fn(() => true),
  setUserBotQuota: vi.fn(() => true),
  destroyAllSessions: vi.fn(() => 1),
  deleteUserAccount: vi.fn(),
  listBots: vi.fn(() => []),
}));

vi.mock("@/lib/app-settings.server", () => ({
  getAppSettings: vi.fn(() => ({ hosting: {}, pythonPath: "" })),
  updateAppSettings: vi.fn((settings: unknown) => settings),
}));

vi.mock("@/lib/hosting.server", () => ({
  removeHosting: vi.fn(async () => undefined),
}));

vi.mock("@/lib/media.server", () => ({
  removeBotMediaDir: vi.fn(),
}));

vi.mock("@/lib/email.server", () => ({
  sendEmail: vi.fn(async () => true),
}));

vi.mock("@/lib/server-locale.server", () => ({
  userContentLocale: vi.fn(() => "en"),
}));

import * as db from "@/lib/db.server";
import { getAppSettings } from "@/lib/app-settings.server";
import { removeHosting } from "@/lib/hosting.server";
import { removeBotMediaDir } from "@/lib/media.server";
import { sendEmail } from "@/lib/email.server";
import { mailStrings } from "@/lib/i18n/server-mail";
import {
  deleteReviewComment,
  getAdminUser,
  getHostingAdminData,
  listAdminUsers,
  listReviewComments,
  listTemplateReviews,
  reviewTemplate,
  saveHostingSettings,
  setUserBan,
  setUserBotQuota,
  type AdminTemplateReviewItem,
  type AdminUserDetail,
  type AdminUserList,
  type HostingAdminData,
  type TemplateReview,
} from "@/lib/admin";
import { MAX_BOT_QUOTA } from "@/lib/user-admin";

const admin = { id: "a1", email: "admin@example.com", is_admin: true };
const viewer = { id: "u1", email: "user@example.com", is_admin: false };

const targetRow = {
  id: "u1",
  email: "user@example.com",
  display_name: "User",
  locale: "en",
  created_at: "2026-01-01T00:00:00.000Z",
  is_admin: 0,
  is_banned: 1,
  ban_reason: "Spam",
  banned_at: "2026-01-02T00:00:00.000Z",
  bot_quota: 5,
  owned_bots: 2,
  shared_bots: 1,
  hosted_bots: 1,
  templates: 3,
};

const review: TemplateReview = {
  id: "t1",
  name: "Flow",
  platform: "telegram",
  description: "",
  features: [],
  commandCount: 1,
  visibility: "public",
  status: "pending",
  rating: 0,
  ratingCount: 0,
  created_at: "",
  authorEmail: "author@example.com",
  commands: [],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(db.currentSessionUser).mockReturnValue(admin as never);
  vi.mocked(db.listTemplatesForReview).mockReturnValue([review]);
  vi.mocked(db.setTemplateStatus).mockReturnValue(true);
  vi.mocked(db.countAdminUsers).mockReturnValue(1);
  vi.mocked(db.listAdminUsers).mockReturnValue([targetRow] as never);
  vi.mocked(db.getAdminUser).mockReturnValue(targetRow as never);
  vi.mocked(db.setUserBanned).mockReturnValue(true);
  vi.mocked(db.setUserBotQuota).mockReturnValue(true);
  vi.mocked(db.listBots).mockReturnValue([] as never);
  vi.mocked(sendEmail).mockResolvedValue(true as never);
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

const reviewComment: AdminTemplateReviewItem = {
  id: "r1",
  templateId: "builtin:quiz",
  templateName: null,
  authorEmail: "user@example.com",
  authorName: "User",
  rating: 5,
  comment: "Great",
  createdAt: "2026-01-01",
  updatedAt: "2026-01-02",
};

describe("listReviewComments", () => {
  it("requires an administrator", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listReviewComments)).toBe("unauthorized");

    vi.mocked(db.currentSessionUser).mockReturnValue(viewer as never);
    expect(await errorCodeOf(listReviewComments)).toBe("adminOnly");
  });

  it("returns every marketplace review", async () => {
    vi.mocked(db.listTemplateReviewsForAdmin).mockReturnValue([reviewComment]);
    expect(await callServerFn(listReviewComments)).toEqual([reviewComment]);
  });
});

describe("deleteReviewComment", () => {
  it("requires an administrator", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(viewer as never);
    expect(await errorCodeOf(deleteReviewComment, { id: "r1" })).toBe("adminOnly");
  });

  it("validates the id", async () => {
    expect(await errorCodeOf(deleteReviewComment, { id: "  " })).toBe("invalidTemplateId");
  });

  it("deletes any review and reports a missing one", async () => {
    vi.mocked(db.deleteTemplateReviewById).mockReturnValueOnce(true);
    expect(await callServerFn(deleteReviewComment, { id: " r1 " })).toEqual({ ok: true });
    expect(db.deleteTemplateReviewById).toHaveBeenCalledWith("r1");

    vi.mocked(db.deleteTemplateReviewById).mockReturnValueOnce(false);
    expect(await errorCodeOf(deleteReviewComment, { id: "missing" })).toBe("messageNotFound");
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

describe("listAdminUsers", () => {
  it("requires an administrator", async () => {
    vi.mocked(db.currentSessionUser).mockReturnValue(null);
    expect(await errorCodeOf(listAdminUsers)).toBe("unauthorized");

    vi.mocked(db.currentSessionUser).mockReturnValue(viewer as never);
    expect(await errorCodeOf(listAdminUsers)).toBe("adminOnly");
  });

  it("normalizes the search and page and maps the directory rows", async () => {
    const result = await callServerFn<AdminUserList>(listAdminUsers, {
      search: "  User  ",
      page: -2,
    });

    expect(db.listAdminUsers).toHaveBeenCalledWith("User", 25, 0);
    expect(result).toMatchObject({ total: 1, page: 0, pageSize: 25 });
    expect(result.users[0]).toMatchObject({
      id: "u1",
      email: "user@example.com",
      displayName: "User",
      isAdmin: false,
      isBanned: true,
      banReason: "Spam",
      botQuota: 5,
      ownedBots: 2,
      sharedBots: 1,
      hostedBots: 1,
      templates: 3,
    });
  });

  it("clamps an absurd page to the hard ceiling", async () => {
    await callServerFn(listAdminUsers, { search: "", page: 999_999 });
    expect(db.listAdminUsers).toHaveBeenCalledWith("", 25, 100_000 * 25);
  });
});

describe("getAdminUser", () => {
  it("rejects an invalid id", async () => {
    expect(await errorCodeOf(getAdminUser, { id: "  " })).toBe("invalidUserId");
  });

  it("returns the account with its owned bots", async () => {
    vi.mocked(db.listAdminUserBots).mockReturnValue([
      {
        id: "b1",
        name: "Alpha",
        platform: "telegram",
        is_active: 1,
        created_at: "2026-01-03T00:00:00.000Z",
        hosting_status: "running",
        desired_running: 1,
      },
    ] as never);

    const result = await callServerFn<AdminUserDetail>(getAdminUser, { id: "u1" });

    expect(result?.email).toBe("user@example.com");
    expect(result?.bots[0]).toEqual({
      id: "b1",
      name: "Alpha",
      platform: "telegram",
      isActive: true,
      createdAt: "2026-01-03T00:00:00.000Z",
      hostingStatus: "running",
      desiredRunning: true,
    });
  });

  it("returns null for a missing account", async () => {
    vi.mocked(db.getAdminUser).mockReturnValue(null);
    await expect(callServerFn(getAdminUser, { id: "u1" })).resolves.toBeNull();
  });
});

describe("setUserBan", () => {
  it("rejects an invalid id", async () => {
    expect(await errorCodeOf(setUserBan, { id: "", banned: true })).toBe("invalidUserId");
  });

  it("refuses to delete an administrator", async () => {
    vi.mocked(db.getAdminUser).mockReturnValue({ ...targetRow, is_admin: 1 } as never);
    expect(await errorCodeOf(setUserBan, { id: "u1", banned: true })).toBe("cannotBanAdmin");
    expect(db.setUserBanned).not.toHaveBeenCalled();
    expect(db.deleteUserAccount).not.toHaveBeenCalled();
  });

  it("deletes a banned account, stops its bots, removes media and emails the owner", async () => {
    vi.mocked(db.listBots).mockReturnValue([
      { id: "b1", user_id: "u1" },
      { id: "b2", user_id: "owner2" },
    ] as never);

    await expect(
      callServerFn(setUserBan, { id: "u1", banned: true, reason: "spam" }),
    ).resolves.toEqual({ ok: true });

    expect(db.setUserBanned).not.toHaveBeenCalled();
    expect(db.destroyAllSessions).toHaveBeenCalledWith("u1");
    expect(db.deleteUserAccount).toHaveBeenCalledWith("u1");
    expect(removeHosting).toHaveBeenCalledTimes(1);
    expect(removeHosting).toHaveBeenCalledWith("b1");
    expect(removeBotMediaDir).toHaveBeenCalledTimes(1);
    expect(removeBotMediaDir).toHaveBeenCalledWith("b1");
    const en = mailStrings("en");
    expect(sendEmail).toHaveBeenCalledWith({
      to: "user@example.com",
      subject: en.accountDeletedSubject,
      text: en.accountDeletedBody,
    });
  });

  it("deletes an account that owns no bots", async () => {
    await expect(callServerFn(setUserBan, { id: "u1", banned: true })).resolves.toEqual({
      ok: true,
    });
    expect(removeHosting).not.toHaveBeenCalled();
    expect(removeBotMediaDir).not.toHaveBeenCalled();
    expect(db.deleteUserAccount).toHaveBeenCalledWith("u1");
  });

  it("keeps deleting when a hosted bot cannot be stopped or the email fails", async () => {
    vi.mocked(db.listBots).mockReturnValue([{ id: "b1", user_id: "u1" }] as never);
    vi.mocked(removeHosting).mockRejectedValueOnce(new Error("stop failed"));
    vi.mocked(sendEmail).mockRejectedValueOnce(new Error("smtp down"));

    await expect(callServerFn(setUserBan, { id: "u1", banned: true })).resolves.toEqual({
      ok: true,
    });
    expect(removeHosting).toHaveBeenCalledWith("b1");
    expect(db.deleteUserAccount).toHaveBeenCalledWith("u1");
  });

  it("unblocks a legacy blocked account without deleting it", async () => {
    await expect(callServerFn(setUserBan, { id: "u1", banned: false })).resolves.toEqual({
      ok: true,
    });
    expect(db.setUserBanned).toHaveBeenCalledWith("u1", false, null);
    expect(db.destroyAllSessions).not.toHaveBeenCalled();
    expect(db.deleteUserAccount).not.toHaveBeenCalled();
  });

  it("reports a missing account", async () => {
    vi.mocked(db.getAdminUser).mockReturnValue(null);
    expect(await errorCodeOf(setUserBan, { id: "u1", banned: true })).toBe("accountNotFound");

    vi.mocked(db.getAdminUser).mockReturnValue(targetRow as never);
    vi.mocked(db.setUserBanned).mockReturnValue(false);
    expect(await errorCodeOf(setUserBan, { id: "u1", banned: false })).toBe("accountNotFound");
  });
});

describe("setUserBotQuota", () => {
  it("rejects invalid quotas", async () => {
    for (const quota of [-1, 1.5, MAX_BOT_QUOTA + 1, "many"]) {
      expect(await errorCodeOf(setUserBotQuota, { id: "u1", quota })).toBe("invalidBotQuota");
    }
  });

  it("saves an explicit quota and null restores the default", async () => {
    await expect(callServerFn(setUserBotQuota, { id: "u1", quota: 25 })).resolves.toEqual({
      ok: true,
      quota: 25,
    });
    await expect(callServerFn(setUserBotQuota, { id: "u1", quota: null })).resolves.toEqual({
      ok: true,
      quota: null,
    });
    expect(db.setUserBotQuota).toHaveBeenNthCalledWith(1, "u1", 25);
    expect(db.setUserBotQuota).toHaveBeenNthCalledWith(2, "u1", null);
  });

  it("reports a missing account", async () => {
    vi.mocked(db.setUserBotQuota).mockReturnValue(false);
    expect(await errorCodeOf(setUserBotQuota, { id: "u1", quota: 1 })).toBe("accountNotFound");
  });
});

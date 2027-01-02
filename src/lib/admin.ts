import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";
import { createLogger } from "./logger";
import type { AppSettings } from "./app-settings";
import type {
  AdminTemplateReviewItem,
  AdminUserBotRow,
  AdminUserRow,
  TemplateReview,
} from "./db.server";
import type { TemplateStatus } from "./templates";
import {
  ADMIN_USERS_PAGE_SIZE,
  MAX_BOT_QUOTA,
  normalizeAdminUsersPage,
  normalizeUserSearch,
  type AdminUser,
  type AdminUserDetail,
  type AdminUserList,
} from "./user-admin";

const log = createLogger({ component: "admin" });

export type { AdminTemplateReviewItem, TemplateReview };
export type { AdminUser, AdminUserBot, AdminUserDetail, AdminUserList } from "./user-admin";

export type HostingMonitorRow = {
  botId: string;
  botName: string;
  userEmail: string;
  status: string;
  pid: number | null;
  mode: string;
  restarts: number;
  restartAttempts: number;
  healthOk: boolean | null;
  healthCheckedAt: string | null;
  healthError: string | null;
  lastError: string | null;
  startedAt: string | null;
  logRows: number;
};

export type HostingMonitorAlert = {
  id: string;
  botName: string;
  userEmail: string;
  kind: string;
  severity: string;
  message: string;
  createdAt: string;
};

export type HostingAdminData = {
  settings: AppSettings;
  hostings: HostingMonitorRow[];
  alerts: HostingMonitorAlert[];
};

/** Resolves the signed-in administrator or throws a localized error code. */
async function requireAdmin() {
  const db = await import("./db.server");
  const user = db.currentSessionUser();
  if (!user) throw appError("unauthorized");
  if (!user.is_admin) throw appError("adminOnly");
  return { db, user };
}

/** Every submitted public template, pending ones first. */
export const listTemplateReviews = createServerFn({ method: "POST" }).handler(
  async (): Promise<TemplateReview[]> => {
    const { db } = await requireAdmin();
    return db.listTemplatesForReview();
  },
);

/** Approves or rejects one submitted template. */
export const reviewTemplate = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string; decision: "approve" | "reject" } => {
    const i = input as { id?: unknown; decision?: unknown } | null;
    const id = typeof i?.id === "string" ? i.id.trim() : "";
    if (!id) throw appError("invalidTemplateId");
    if (i?.decision !== "approve" && i?.decision !== "reject") {
      throw appError("invalidTemplateId");
    }
    return { id, decision: i.decision };
  })
  .handler(async ({ data }): Promise<{ ok: true; status: TemplateStatus }> => {
    const { db } = await requireAdmin();
    const status: TemplateStatus = data.decision === "approve" ? "approved" : "rejected";
    if (!db.setTemplateStatus(data.id, status)) throw appError("templateNotFound");
    return { ok: true, status };
  });

/** Every marketplace review, newest first, for moderation. */
export const listReviewComments = createServerFn({ method: "POST" }).handler(
  async (): Promise<AdminTemplateReviewItem[]> => {
    const { db } = await requireAdmin();
    return db.listTemplateReviewsForAdmin();
  },
);

/** Deletes any marketplace review by id. */
export const deleteReviewComment = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string } => {
    const id = (input as { id?: unknown } | null)?.id;
    if (typeof id !== "string" || !id.trim()) throw appError("invalidTemplateId");
    return { id: id.trim() };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const { db } = await requireAdmin();
    if (!db.deleteTemplateReviewById(data.id)) throw appError("messageNotFound");
    return { ok: true };
  });

/** Hosting settings, every hosted bot and the newest alerts for the admin panel. */
export const getHostingAdminData = createServerFn({ method: "POST" }).handler(
  async (): Promise<HostingAdminData> => {
    const { db } = await requireAdmin();
    const { getAppSettings } = await import("./app-settings.server");
    return {
      settings: getAppSettings(),
      hostings: db.listBotHostingOverview().map((row) => ({
        botId: row.bot_id,
        botName: row.bot_name ?? row.bot_id,
        userEmail: row.user_email ?? "—",
        status: row.status,
        pid: row.pid,
        mode: row.mode,
        restarts: row.restarts ?? 0,
        restartAttempts: row.restart_attempts ?? 0,
        healthOk: row.health_ok === null ? null : row.health_ok === 1,
        healthCheckedAt: row.health_checked_at ?? null,
        healthError: row.health_error ?? null,
        lastError: row.last_error ?? null,
        startedAt: row.started_at ?? null,
        logRows: row.log_rows ?? 0,
      })),
      alerts: db.listRecentHostingAlerts(50).map((alert) => ({
        id: alert.id,
        botName: alert.bot_name ?? alert.bot_id,
        userEmail: alert.user_email ?? "—",
        kind: alert.kind,
        severity: alert.severity,
        message: alert.message,
        createdAt: alert.created_at,
      })),
    };
  },
);

/** Replaces the operational settings; values are clamped by app-settings.ts. */
export const saveHostingSettings = createServerFn({ method: "POST" })
  .validator((input: unknown): { settings: unknown } => ({ settings: input }))
  .handler(async ({ data }): Promise<{ settings: AppSettings }> => {
    await requireAdmin();
    const { updateAppSettings } = await import("./app-settings.server");
    return { settings: updateAppSettings(data.settings) };
  });

// ---------------------------------------------------------------------------
// User directory: search, account status, bots and bot quotas
// ---------------------------------------------------------------------------

function parseAdminUserId(input: unknown): string {
  const id = (input as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !id.trim()) throw appError("invalidUserId");
  return id.trim();
}

function toAdminUser(row: AdminUserRow): AdminUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    locale: row.locale,
    createdAt: row.created_at,
    isAdmin: row.is_admin === 1,
    isBanned: row.is_banned === 1,
    banReason: row.ban_reason,
    bannedAt: row.banned_at,
    botQuota: row.bot_quota,
    ownedBots: row.owned_bots,
    sharedBots: row.shared_bots,
    hostedBots: row.hosted_bots,
    templates: row.templates,
  };
}

function toAdminUserBot(row: AdminUserBotRow) {
  return {
    id: row.id,
    name: row.name,
    platform: row.platform,
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    hostingStatus: row.hosting_status,
    desiredRunning: row.desired_running === 1,
  };
}

/** One page of accounts matching an email/name search, newest first. */
export const listAdminUsers = createServerFn({ method: "POST" })
  .validator((input: unknown): { search: string; page: number } => {
    const i = input as { search?: unknown; page?: unknown } | null;
    return {
      search: normalizeUserSearch(i?.search),
      page: normalizeAdminUsersPage(i?.page),
    };
  })
  .handler(async ({ data }): Promise<AdminUserList> => {
    const { db } = await requireAdmin();
    const total = db.countAdminUsers(data.search);
    const users = db.listAdminUsers(
      data.search,
      ADMIN_USERS_PAGE_SIZE,
      data.page * ADMIN_USERS_PAGE_SIZE,
    );
    const { defaultBotQuota, maxHostedBotsPerUser } = await import("./user-limits.server");
    return {
      users: users.map(toAdminUser),
      total,
      page: data.page,
      pageSize: ADMIN_USERS_PAGE_SIZE,
      defaultBotQuota: defaultBotQuota(),
      maxHostedBots: maxHostedBotsPerUser(),
    };
  });

/** One account with the bots it owns, for the admin detail panel. */
export const getAdminUser = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string } => ({ id: parseAdminUserId(input) }))
  .handler(async ({ data }): Promise<AdminUserDetail | null> => {
    const { db } = await requireAdmin();
    const user = db.getAdminUser(data.id);
    if (!user) return null;
    return {
      ...toAdminUser(user),
      bots: db.listAdminUserBots(data.id).map(toAdminUserBot),
    };
  });

/** Bans or unblocks one account; a ban deletes the account and emails its owner. */
export const setUserBan = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string; banned: boolean; reason: string | null } => {
    const i = input as { id?: unknown; banned?: unknown; reason?: unknown } | null;
    return {
      id: parseAdminUserId(input),
      banned: i?.banned === true,
      reason:
        typeof i?.reason === "string" && i.reason.trim() ? i.reason.trim().slice(0, 500) : null,
    };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const { db } = await requireAdmin();
    const target = db.getAdminUser(data.id);
    if (!target) throw appError("accountNotFound");
    if (target.is_admin === 1) throw appError("cannotBanAdmin");
    if (!data.banned) {
      // Old blocked accounts can still be unblocked; a new ban deletes the account.
      if (!db.setUserBanned(data.id, false, null)) throw appError("accountNotFound");
      return { ok: true };
    }
    // A ban deletes the account. Stop hosted processes and remove media first,
    // because they live outside the database; the rows then cascade away.
    const owned = db.listBots(data.id).filter((bot) => bot.user_id === data.id);
    if (owned.length > 0) {
      const { removeHosting } = await import("./hosting.server");
      const { removeBotMediaDir } = await import("./media.server");
      for (const bot of owned) {
        try {
          await removeHosting(bot.id);
        } catch (err) {
          log.error("Failed to stop hosted bot while banning a user", { err, botId: bot.id });
        }
        removeBotMediaDir(bot.id);
      }
    }
    // Tell the owner by email. A delivery failure must not undo the ban.
    try {
      const { sendEmail } = await import("./email.server");
      const { userContentLocale } = await import("./server-locale.server");
      const { mailStrings } = await import("./i18n/server-mail");
      const mails = mailStrings(userContentLocale(target.locale));
      await sendEmail({
        to: target.email,
        subject: mails.accountDeletedSubject,
        text: mails.accountDeletedBody,
      });
    } catch (err) {
      log.error("Failed to send account deletion email", { err, userId: data.id });
    }
    db.destroyAllSessions(data.id);
    db.deleteUserAccount(data.id);
    return { ok: true };
  });

/** Overrides an account's bot allowance; null restores the built-in default. */
export const setUserBotQuota = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string; quota: number | null } => {
    const i = input as { id?: unknown; quota?: unknown } | null;
    const quota = i?.quota === null || i?.quota === undefined ? null : Number(i.quota);
    if (quota !== null && (!Number.isInteger(quota) || quota < 0 || quota > MAX_BOT_QUOTA)) {
      throw appError("invalidBotQuota");
    }
    return { id: parseAdminUserId(input), quota };
  })
  .handler(async ({ data }): Promise<{ ok: true; quota: number | null }> => {
    const { db } = await requireAdmin();
    if (!db.setUserBotQuota(data.id, data.quota)) throw appError("accountNotFound");
    return { ok: true, quota: data.quota };
  });

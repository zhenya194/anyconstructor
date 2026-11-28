import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";
import type { AppSettings } from "./app-settings";
import type { TemplateReview } from "./db.server";
import type { TemplateStatus } from "./templates";

export type { TemplateReview };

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

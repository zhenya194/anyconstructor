import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";

import type { BotAuditRecord } from "./audit";

/**
 * Records one sandbox command run in the bot's project journal (the journal
 * shows stored simulation runs alongside flow edits and invites).
 */
export const logSimulationRun = createServerFn({ method: "POST" })
  .validator((input: unknown): { botId: string; command: string } => {
    const i = input as { botId?: unknown; command?: unknown } | null;
    const botId = typeof i?.botId === "string" ? i.botId : "";
    if (!botId) throw appError("invalidBotId");
    const command = typeof i?.command === "string" ? i.command.trim().slice(0, 120) : "";
    return { botId, command };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.recordSimulationRun(user.id, data.botId, data.command);
    return { ok: true };
  });

/** Audit trail of one bot: flow edits, invites, cancellations and removals. */
export const listBotAudit = createServerFn({ method: "POST" })
  .validator((input: unknown): { botId: string; limit?: number } => {
    const i = input as { botId?: unknown; limit?: unknown } | null;
    const botId = typeof i?.botId === "string" ? i.botId : "";
    if (!botId) throw appError("invalidBotId");
    const limit =
      typeof i?.limit === "number" && Number.isFinite(i.limit)
        ? Math.min(500, Math.max(1, Math.floor(i.limit)))
        : 200;
    return { botId, limit };
  })
  .handler(async ({ data }): Promise<BotAuditRecord[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    return db.listBotAudit(data.botId, data.limit);
  });

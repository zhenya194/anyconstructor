import { createServerFn } from "@tanstack/react-start";

import type { BotAuditRecord } from "./audit";

/** Audit trail of one bot: flow edits, invites, cancellations and removals. */
export const listBotAudit = createServerFn({ method: "POST" })
  .validator((input: unknown): { botId: string; limit?: number } => {
    const i = input as { botId?: unknown; limit?: unknown } | null;
    const botId = typeof i?.botId === "string" ? i.botId : "";
    if (!botId) throw new Error("Некорректный id бота");
    const limit =
      typeof i?.limit === "number" && Number.isFinite(i.limit)
        ? Math.min(500, Math.max(1, Math.floor(i.limit)))
        : 200;
    return { botId, limit };
  })
  .handler(async ({ data }): Promise<BotAuditRecord[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    db.requireBotAccess(user.id, data.botId);
    return db.listBotAudit(data.botId, data.limit);
  });

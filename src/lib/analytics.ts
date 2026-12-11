import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";

import type { BotAnalyticsSummary } from "./analytics-events";

/** All-time analytics summary of one bot (hosted events only, no message text). */
export const getBotAnalytics = createServerFn({ method: "POST" })
  .validator((input: unknown): { botId: string } => {
    const i = input as { botId?: unknown } | null;
    const botId = typeof i?.botId === "string" ? i.botId : "";
    if (!botId) throw appError("invalidBotId");
    return { botId };
  })
  .handler(async ({ data }): Promise<BotAnalyticsSummary> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    return db.getBotAnalyticsSummary(data.botId);
  });

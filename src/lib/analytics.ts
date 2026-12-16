import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";

import {
  isAnalyticsPeriod,
  type BotAnalyticsPeriod,
  type BotAnalyticsSummary,
} from "./analytics-events";

/** Period analytics summary of one bot (hosted events only, no message text). */
export const getBotAnalytics = createServerFn({ method: "POST" })
  .validator((input: unknown): { botId: string; days: BotAnalyticsPeriod } => {
    const i = input as { botId?: unknown; days?: unknown } | null;
    const botId = typeof i?.botId === "string" ? i.botId : "";
    if (!botId) throw appError("invalidBotId");
    const rawDays = i?.days;
    const days: BotAnalyticsPeriod = rawDays === undefined ? 7 : (rawDays as BotAnalyticsPeriod);
    if (!isAnalyticsPeriod(days)) throw appError("invalidPeriod");
    return { botId, days };
  })
  .handler(async ({ data }): Promise<BotAnalyticsSummary> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    return db.getBotAnalyticsSummary(data.botId, data.days);
  });

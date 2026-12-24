import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";
import { filterFlowForPlatform, parseFlow, type Flow, type Platform } from "./flow";
import type { Locale } from "./i18n/types";

/** Public data the embeddable widget needs; never includes bot secrets or ownership fields. */
export type WidgetBot = {
  id: string;
  name: string;
  platform: Platform;
  flow: Flow;
};

function parseWidgetId(input: unknown): { id: string } {
  const id = (input as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !id) throw appError("invalidBotId");
  return { id };
}

function toWidgetBot(bot: { id: string; name: string; platform: string; flow: Flow }): WidgetBot {
  const platform: Platform = bot.platform === "discord" ? "discord" : "telegram";
  return {
    id: bot.id,
    name: bot.name,
    platform,
    flow: filterFlowForPlatform(parseFlow(bot.flow), platform),
  };
}

/**
 * Public widget runtime data. The embed URL carries the bot id, so any site
 * visitor can load and run the flow without signing in to AnyConstructor.
 */
export const getPublicWidget = createServerFn({ method: "POST" })
  .validator(parseWidgetId)
  .handler(async ({ data }): Promise<WidgetBot | null> => {
    const db = await import("./db.server");
    const bot = db.getBotForWidget(data.id);
    return bot ? toWidgetBot(bot) : null;
  });

/**
 * Preview data for the authenticated editor flow. Only the owner and the
 * project's co-authors get a result; everyone else receives null and sees the
 * localized «no access» screen.
 */
export const getWidgetPreview = createServerFn({ method: "POST" })
  .validator(parseWidgetId)
  .handler(async ({ data }): Promise<WidgetBot | null> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) return null;
    const bot = db.getBot(user.id, data.id);
    return bot ? toWidgetBot(bot) : null;
  });

/** HTML snippet copied by the editor's «Embed» button. */
export function widgetEmbedSnippet(
  origin: string,
  botId: string,
  locale?: Locale | string | null,
): string {
  const base = origin.replace(/\/+$/, "");
  const query = locale ? `?locale=${encodeURIComponent(locale)}` : "";
  const src = `${base}/embed/${encodeURIComponent(botId)}${query}`;
  const attr = src
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<iframe src="${attr}" width="380" height="600" style="border:0;border-radius:16px;max-width:100%;" loading="lazy" title="AnyConstructor"></iframe>`;
}

/** Clipboard write kept behind one helper so the editor and tests share the same call. */
export async function copyText(text: string): Promise<void> {
  await navigator.clipboard.writeText(text);
}

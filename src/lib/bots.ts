import { createServerFn } from "@tanstack/react-start";

import type { CodeStyle } from "./codegen";
import { parseFlow, type Flow } from "./flow";
import { isTemplateId, templateFlow, type TemplateId } from "./templates";

export type { CodeStyle };

export type Bot = {
  id: string;
  user_id: string;
  name: string;
  platform: string;
  username: string | null;
  flow: unknown;
  is_active: boolean;
  created_at: string;
};

export type BotPlatformFilter = "all" | "telegram" | "discord";

export interface BotFilterOptions {
  search?: string;
  platform?: BotPlatformFilter;
}

export function filterBots<T extends { name: string; platform: string }>(
  bots: T[],
  options: BotFilterOptions = {},
): T[] {
  const query = options.search?.trim().toLowerCase() ?? "";
  const platform = options.platform ?? "all";

  return bots.filter((bot) => {
    const matchesName = query === "" || bot.name.toLowerCase().includes(query);
    const matchesPlatform =
      platform === "all" || bot.platform.toLowerCase() === platform.toLowerCase();
    return matchesName && matchesPlatform;
  });
}

function parseId(input: unknown): { id: string } {
  const id = (input as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !id) throw new Error("Некорректный id бота");
  return { id };
}

export const listBots = createServerFn({ method: "POST" }).handler(async (): Promise<Bot[]> => {
  const db = await import("./db.server");
  const user = db.currentSessionUser();
  if (!user) throw new Error("Не авторизован");
  return db.listBots(user.id);
});

export const createBot = createServerFn({ method: "POST" })
  .validator(
    (input: unknown): { name: string; platform: "telegram" | "discord"; template: TemplateId } => {
      const i = input as { name?: unknown; platform?: unknown; template?: unknown } | null;
      const name = typeof i?.name === "string" ? i.name.trim() : "";
      if (!name) throw new Error("Введите название бота");
      return {
        name,
        platform: i?.platform === "discord" ? "discord" : "telegram",
        template: isTemplateId(i?.template) ? i.template : "base",
      };
    },
  )
  .handler(async ({ data }): Promise<Bot> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    const flow = parseFlow(templateFlow(data.template, data.platform));
    return db.createBot(user.id, data.name, data.platform, flow);
  });

export const getBot = createServerFn({ method: "POST" })
  .validator(parseId)
  .handler(async ({ data }): Promise<Bot | null> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    return db.getBot(user.id, data.id);
  });

export const saveBotFlow = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string; flow: unknown } => {
    return { ...parseId(input), flow: (input as { flow?: unknown } | null)?.flow };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    const flow: Flow = parseFlow(data.flow);
    db.updateBotFlow(user.id, data.id, flow);
    return { ok: true };
  });

export const deleteBot = createServerFn({ method: "POST" })
  .validator(parseId)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    db.deleteBot(user.id, data.id);
    return { ok: true };
  });

export const downloadBotCode = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string; style: CodeStyle; flow: unknown } => {
    const i = input as { id?: unknown; style?: unknown; flow?: unknown } | null;
    return {
      ...parseId(i),
      style: i?.style === "multi" ? "multi" : "single",
      flow: i?.flow,
    };
  })
  .handler(async ({ data }): Promise<{ filename: string; content: string }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    const bot = db.getBot(user.id, data.id);
    if (!bot) throw new Error("Бот не найден");
    const platform = bot.platform === "discord" ? "discord" : "telegram";
    const { generateBotFiles } = await import("./codegen");
    const { zipFilesBase64 } = await import("./zip.server");
    const files = generateBotFiles(bot.name, parseFlow(data.flow), data.style, platform);
    return {
      filename: `${botSlug(bot.name)}-code.zip`,
      content: zipFilesBase64(files),
    };
  });

function botSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "bot";
}

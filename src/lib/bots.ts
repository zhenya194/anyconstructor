import { createServerFn } from "@tanstack/react-start";

import type { CodeStyle } from "./codegen";
import { parseFlow, filterFlowForPlatform, type Flow } from "./flow";
import {
  CUSTOM_TEMPLATE_PREFIX,
  isTemplateChoice,
  isTemplateId,
  templateFlow,
  type TemplateChoice,
} from "./templates";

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
  /** "owner" for own bots, "editor" for bots shared with the current user. */
  role?: "owner" | "editor";
  /** True when the current user is a collaborator rather than the owner. */
  shared?: boolean;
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
    (
      input: unknown,
    ): { name: string; platform: "telegram" | "discord"; template: TemplateChoice } => {
      const i = input as { name?: unknown; platform?: unknown; template?: unknown } | null;
      const name = parseBotName(i?.name);
      return {
        name,
        platform: i?.platform === "discord" ? "discord" : "telegram",
        template: isTemplateChoice(i?.template) ? i.template : "base",
      };
    },
  )
  .handler(async ({ data }): Promise<Bot> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    const flow = initialFlowFor(db, user.id, data.template, data.platform);
    return db.createBot(user.id, data.name, data.platform, flow);
  });

/** Built-in starter scenario or the current user's saved template, fitted to `platform`. */
function initialFlowFor(
  db: typeof import("./db.server"),
  userId: string,
  template: TemplateChoice,
  platform: "telegram" | "discord",
): Flow {
  if (isTemplateId(template)) return parseFlow(templateFlow(template, platform));
  const saved = db.getUserTemplate(userId, template.slice(CUSTOM_TEMPLATE_PREFIX.length));
  if (!saved) throw new Error("Шаблон не найден");
  return filterFlowForPlatform(parseFlow(saved.flow), platform);
}

export const getBot = createServerFn({ method: "POST" })
  .validator(parseId)
  .handler(async ({ data }): Promise<Bot | null> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    return db.getBot(user.id, data.id);
  });

const MAX_BOT_NAME_LENGTH = 80;

/** Trims and validates a new bot name shared by create/rename flows. */
export function parseBotName(input: unknown): string {
  const name = typeof input === "string" ? input.trim() : "";
  if (!name) throw new Error("Введите название бота");
  if (name.length > MAX_BOT_NAME_LENGTH) {
    throw new Error(`Название бота не должно превышать ${MAX_BOT_NAME_LENGTH} символов`);
  }
  return name;
}

export const renameBot = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string; name: string } => {
    const { id } = parseId(input);
    return { id, name: parseBotName((input as { name?: unknown } | null)?.name) };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    db.updateBotName(user.id, data.id, data.name);
    return { ok: true };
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

export type Collaborator = {
  id: string;
  email: string;
  display_name: string | null;
  created_at: string;
};

export type PendingInvite = {
  id: string;
  email: string;
  display_name: string | null;
  created_at: string;
};

function parseBotId(input: unknown): { botId: string } {
  const botId = (input as { botId?: unknown } | null)?.botId;
  if (typeof botId !== "string" || !botId) throw new Error("Некорректный id бота");
  return { botId };
}

function parseEmail(input: unknown): { botId: string; email: string } {
  const { botId } = parseBotId(input);
  const email =
    typeof (input as { email?: unknown } | null)?.email === "string"
      ? ((input as { email: string }).email ?? "").trim().toLowerCase()
      : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Некорректный email");
  return { botId, email };
}

function parseToken(input: unknown): { token: string } {
  const token = (input as { token?: unknown } | null)?.token;
  if (typeof token !== "string" || !token) throw new Error("Некорректный токен приглашения");
  return { token };
}

function parseRemoveCollaborator(input: unknown): { botId: string; userId: string } {
  const { botId } = parseBotId(input);
  const userId = (input as { userId?: unknown } | null)?.userId;
  if (typeof userId !== "string" || !userId) throw new Error("Некорректный id пользователя");
  return { botId, userId };
}

function parseCancelInvite(input: unknown): { botId: string; inviteId: string } {
  const { botId } = parseBotId(input);
  const inviteId = (input as { inviteId?: unknown } | null)?.inviteId;
  if (typeof inviteId !== "string" || !inviteId) throw new Error("Некорректный id приглашения");
  return { botId, inviteId };
}

export function inviteMailContent(
  inviterName: string,
  botName: string,
): {
  subject: string;
  body: string;
} {
  return {
    subject: "Приглашение присоединиться к проекту",
    body: `${inviterName} пригласил(а) вас присоединиться к проекту-боту «${botName}» в BotForge в качестве соавтора. Нажмите кнопку ниже, чтобы принять приглашение.`,
  };
}

function sendInviteMail(
  db: typeof import("./db.server"),
  userId: string,
  inviterName: string,
  botName: string,
  token: string,
): void {
  const { subject, body } = inviteMailContent(inviterName, botName);
  db.createMail(userId, subject, body, "invite", JSON.stringify({ token, botName }));
}

export const listPendingInvites = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<PendingInvite[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    db.requireBotAccess(user.id, data.botId);
    return db.listPendingInvites(data.botId);
  });

export const cancelInvite = createServerFn({ method: "POST" })
  .validator(parseCancelInvite)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    db.requireBotOwner(user.id, data.botId);
    const ok = db.cancelInvite(data.botId, data.inviteId);
    if (!ok) throw new Error("Приглашение не найдено или уже принято");
    return { ok: true };
  });

export const listCollaborators = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<Collaborator[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    db.requireBotAccess(user.id, data.botId);
    return db.listCollaborators(data.botId);
  });

export const addCollaborator = createServerFn({ method: "POST" })
  .validator(parseEmail)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    const bot = db.requireBotOwner(user.id, data.botId);
    if (data.email === user.email.toLowerCase()) {
      throw new Error("Нельзя пригласить владельца бота");
    }
    const inviterName = user.display_name || user.email;
    const target = db.findUserByEmail(data.email);
    if (!target) {
      throw new Error("Пользователь с такой почтой не зарегистрирован");
    }
    if (target && db.isCollaborator(data.botId, target.id)) {
      throw new Error("Этот пользователь уже соавтор");
    }
    // Pending invite for the same bot+email: block duplicate sends.
    const pending = db.findPendingInvite(data.botId, data.email);
    if (pending) {
      throw new Error("Приглашение этому пользователю уже отправлено");
    }
    const { token } = db.createInvite(data.botId, data.email, user.id);
    sendInviteMail(db, target.id, inviterName, bot.name, token);
    return { ok: true };
  });

export const removeCollaborator = createServerFn({ method: "POST" })
  .validator(parseRemoveCollaborator)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    db.requireBotOwner(user.id, data.botId);
    db.removeCollaborator(data.botId, data.userId);
    return { ok: true };
  });

export const getInvite = createServerFn({ method: "POST" })
  .validator(parseToken)
  .handler(
    async ({
      data,
    }): Promise<{
      botName: string;
      inviterName: string;
      email: string;
      accepted: boolean;
    } | null> => {
      const db = await import("./db.server");
      const user = db.currentSessionUser();
      if (!user) throw new Error("Не авторизован");
      const invite = db.findInviteByToken(data.token);
      if (!invite) return null;
      return {
        botName: invite.botName,
        inviterName: invite.inviterName,
        email: invite.email,
        accepted: invite.accepted,
      };
    },
  );

export const acceptInvite = createServerFn({ method: "POST" })
  .validator(parseToken)
  .handler(async ({ data }): Promise<{ botId: string }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw new Error("Не авторизован");
    const invite = db.findInviteByToken(data.token);
    if (!invite) throw new Error("Приглашение не найдено или уже использовано");
    if (invite.accepted) return { botId: invite.bot_id };
    if (invite.email !== user.email.toLowerCase()) {
      throw new Error("Это приглашение отправлено на другой адрес");
    }
    const result = db.acceptInvite(data.token, user.id);
    if (!result) throw new Error("Приглашение не найдено или уже использовано");
    return result;
  });

function botSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "bot";
}

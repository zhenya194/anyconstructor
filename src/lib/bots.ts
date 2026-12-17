import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";

import type { CodeStyle } from "./codegen";
import type { Locale } from "./i18n/types";
import { parseFlow, filterFlowForPlatform, type Flow } from "./flow";
import {
  invitePermissions,
  limitPermissions,
  parseCollaboratorRole,
  parseInviteTtlDays,
  parsePermissions,
  type BotPermissions,
  type BotRole,
  type CollaboratorRole,
} from "./roles";
import {
  CUSTOM_TEMPLATE_PREFIX,
  builtinTemplateRef,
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
  flow: Flow;
  is_active: boolean;
  created_at: string;
  /** "owner" for own bots; otherwise the role the owner gave the current user. */
  role?: BotRole;
  /** Effective granular permissions of the current user (owners get all). */
  permissions?: BotPermissions;
  /** True when the current user is a collaborator rather than the owner. */
  shared?: boolean;
  /** Revision stamp; changes on every edit and is used for conflict detection. */
  updated_at: string;
};

/** List rows without the (potentially huge) flow payload — the dashboard never reads it. */
export type BotSummary = Omit<Bot, "flow">;

function parseId(input: unknown): { id: string } {
  const id = (input as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !id) throw appError("invalidBotId");
  return { id };
}

export const listBots = createServerFn({ method: "POST" }).handler(
  async (): Promise<BotSummary[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    return db.listBots(user.id);
  },
);

export const createBot = createServerFn({ method: "POST" })
  .validator(
    (
      input: unknown,
    ): {
      name: string;
      platform: "telegram" | "discord";
      template: TemplateChoice;
      /** UI language of the creator, so starter copy is localized. */
      locale: string | null;
    } => {
      const i = input as {
        name?: unknown;
        platform?: unknown;
        template?: unknown;
        locale?: unknown;
      } | null;
      const name = parseBotName(i?.name);
      return {
        name,
        platform: i?.platform === "discord" ? "discord" : "telegram",
        template: isTemplateChoice(i?.template) ? i.template : "empty",
        locale: typeof i?.locale === "string" ? i.locale : null,
      };
    },
  )
  .handler(async ({ data }): Promise<Bot> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.enforceBotQuota(user.id);
    const { userContentLocale } = await import("./server-locale.server");
    const locale = userContentLocale(data.locale ?? user.locale);
    const flow = initialFlowFor(db, user.id, data.template, data.platform, locale);
    return db.createBot(user.id, data.name, data.platform, flow);
  });

/**
 * Creates a bot from a public template of any user (marketplace "Use template").
 * `platform` lets the user pick Telegram or Discord; old platform-bound
 * built-in links fall back to the platform encoded in their id.
 */
export const createBotFromPublicTemplate = createServerFn({ method: "POST" })
  .validator(
    (
      input: unknown,
    ): { name: string; templateId: string; platform: "telegram" | "discord" | null } => {
      const i = input as { name?: unknown; templateId?: unknown; platform?: unknown } | null;
      if (typeof i?.templateId !== "string" || !i.templateId) throw appError("invalidTemplateId");
      const platform =
        i?.platform === "discord" ? "discord" : i?.platform === "telegram" ? "telegram" : null;
      return { name: parseBotName(i.name), templateId: i.templateId, platform };
    },
  )
  .handler(async ({ data }): Promise<Bot> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.enforceBotQuota(user.id);
    const builtin = builtinTemplateRef(data.templateId);
    if (builtin) {
      const platform = data.platform ?? builtin.platform ?? "telegram";
      const { userContentLocale } = await import("./server-locale.server");
      const flow = parseFlow(
        templateFlow(builtin.template, platform, userContentLocale(user.locale)),
      );
      return db.createBot(user.id, data.name, platform, flow);
    }
    const saved = db.getPublicTemplate(data.templateId);
    if (!saved) throw appError("templateNotFound");
    const platform = data.platform ?? (saved.platform === "discord" ? "discord" : "telegram");
    return db.createBot(
      user.id,
      data.name,
      platform,
      filterFlowForPlatform(parseFlow(saved.flow), platform),
    );
  });

/** Built-in starter scenario or the current user's saved template, fitted to `platform`. */
function initialFlowFor(
  db: typeof import("./db.server"),
  userId: string,
  template: TemplateChoice,
  platform: "telegram" | "discord",
  locale: Locale,
): Flow {
  if (isTemplateId(template)) return parseFlow(templateFlow(template, platform, locale));
  const saved = db.getUserTemplate(userId, template.slice(CUSTOM_TEMPLATE_PREFIX.length));
  if (!saved) throw appError("templateNotFound");
  return filterFlowForPlatform(parseFlow(saved.flow), platform);
}

export const getBot = createServerFn({ method: "POST" })
  .validator(parseId)
  .handler(async ({ data }): Promise<Bot | null> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    return db.getBot(user.id, data.id);
  });

const MAX_BOT_NAME_LENGTH = 80;

/** Serialized-flow cap: keeps SQLite rows and in-memory zips bounded. */
export const MAX_FLOW_BYTES = 512 * 1024;

/** Rejects oversized flows before they reach the database or the zip builder. */
export function checkFlowSize(flow: unknown): void {
  let size = 0;
  try {
    size = JSON.stringify(flow ?? null)?.length ?? 0;
  } catch {
    size = MAX_FLOW_BYTES + 1; // unserializable input: fail closed
  }
  if (size > MAX_FLOW_BYTES) throw appError("flowTooLarge");
}

/** Trims and validates a new bot name shared by create/rename flows. */
export function parseBotName(input: unknown): string {
  const name = typeof input === "string" ? input.trim() : "";
  if (!name) throw appError("botNameRequired");
  if (name.length > MAX_BOT_NAME_LENGTH) {
    throw appError("botNameTooLong", MAX_BOT_NAME_LENGTH);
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
    if (!user) throw appError("unauthorized");
    db.updateBotName(user.id, data.id, data.name);
    return { ok: true };
  });

export const saveBotFlow = createServerFn({ method: "POST" })
  .validator((input: unknown): { id: string; flow: unknown; baseUpdatedAt?: string } => {
    const flow = (input as { flow?: unknown } | null)?.flow;
    const baseUpdatedAt = (input as { baseUpdatedAt?: unknown } | null)?.baseUpdatedAt;
    checkFlowSize(flow);
    return {
      ...parseId(input),
      flow,
      // Optional: when the client sends the revision it loaded, an edit made on
      // top of another user's save is rejected instead of silently overwriting it.
      ...(typeof baseUpdatedAt === "string" && baseUpdatedAt ? { baseUpdatedAt } : {}),
    };
  })
  .handler(async ({ data }): Promise<{ ok: true; updatedAt: string }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const flow: Flow = parseFlow(data.flow);
    const updatedAt = db.updateBotFlow(user.id, data.id, flow, data.baseUpdatedAt);
    // Fans the saved revision out to every other editor of this bot: they apply
    // it immediately (or merge it over their unsaved edits) instead of waiting
    // for a refetch or hitting the conflict guard on their next save.
    const bus = await import("./realtime/bus.server");
    bus.broadcast(data.id, {
      type: "flow",
      botId: data.id,
      flow,
      updatedAt,
      userId: user.id,
      userName: user.display_name || user.email,
    });
    return { ok: true, updatedAt };
  });

export const deleteBot = createServerFn({ method: "POST" })
  .validator(parseId)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotOwner(user.id, data.id);
    // Stop the hosted process and drop its working directory before the row
    // (and the cascading hosting record) disappears.
    const hosting = await import("./hosting.server");
    await hosting.removeHosting(data.id);
    // Uploaded media files live on disk; drop them together with the bot row.
    const { removeBotMediaDir } = await import("./media.server");
    removeBotMediaDir(data.id);
    db.deleteBot(user.id, data.id);
    return { ok: true };
  });

export const downloadBotCode = createServerFn({ method: "POST" })
  .validator(
    (input: unknown): { id: string; style: CodeStyle; flow: unknown; includeSecrets: boolean } => {
      const i = input as {
        id?: unknown;
        style?: unknown;
        flow?: unknown;
        includeSecrets?: unknown;
      } | null;
      checkFlowSize(i?.flow);
      return {
        ...parseId(i),
        style: i?.style === "multi" ? "multi" : "single",
        flow: i?.flow,
        includeSecrets: i?.includeSecrets === true,
      };
    },
  )
  .handler(async ({ data }): Promise<{ filename: string; content: string }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const bot = db.getBot(user.id, data.id);
    if (!bot) throw appError("botNotFound");
    const platform = bot.platform === "discord" ? "discord" : "telegram";
    const flow = parseFlow(data.flow);
    const { generateBotFiles } = await import("./codegen");
    const { zipFilesBase64 } = await import("./zip.server");
    const { flowSecretRefs } = await import("./flow");
    let secretValues: Record<string, string> | undefined;
    if (data.includeSecrets) {
      // Embedding real secret values needs the explicit «secrets» permission.
      db.requireBotCapability(user.id, data.id, "secrets");
      const refs = flowSecretRefs(flow);
      secretValues = db.getBotSecretValues(data.id, refs);
    }
    const mediaServer = await import("./media.server");
    const { files: mediaFiles } = await mediaServer.mediaAssetsForFlow(data.id, flow);
    const mediaPaths = new Map(
      Object.keys(mediaFiles).map((p) => {
        const file = p.slice(p.lastIndexOf("/") + 1);
        const dot = file.lastIndexOf(".");
        return [dot > 0 ? file.slice(0, dot) : file, p];
      }),
    );
    const files = generateBotFiles(bot.name, flow, data.style, platform, {
      ...(secretValues ? { secretValues } : {}),
      mediaPaths,
    });
    return {
      filename: `${botSlug(bot.name)}-code.zip`,
      content: zipFilesBase64({ ...files, ...mediaFiles }),
    };
  });

export type Collaborator = {
  id: string;
  email: string;
  display_name: string | null;
  created_at: string;
  role: CollaboratorRole;
  permissions: BotPermissions;
};

export type PendingInvite = {
  id: string;
  email: string;
  display_name: string | null;
  created_at: string;
  expires_at: string;
  role: CollaboratorRole;
  permissions: BotPermissions;
};

function parseBotId(input: unknown): { botId: string } {
  const botId = (input as { botId?: unknown } | null)?.botId;
  if (typeof botId !== "string" || !botId) throw appError("invalidBotId");
  return { botId };
}

type InviteInput = {
  botId: string;
  email: string;
  role: CollaboratorRole;
  permissions: BotPermissions;
  ttlDays: number;
};

function parseInviteInput(input: unknown): InviteInput {
  const { botId } = parseBotId(input);
  const i = input as {
    email?: unknown;
    role?: unknown;
    permissions?: unknown;
    ttlDays?: unknown;
  } | null;
  const email = typeof i?.email === "string" ? i.email.trim().toLowerCase() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw appError("invalidEmail");
  return {
    botId,
    email,
    role: parseCollaboratorRole(i?.role),
    permissions: parsePermissions(i?.permissions),
    ttlDays: parseInviteTtlDays(i?.ttlDays),
  };
}

function parseUpdateCollaborator(input: unknown): {
  botId: string;
  userId: string;
  role: CollaboratorRole;
  permissions: BotPermissions;
} {
  const { botId, userId } = parseRemoveCollaborator(input);
  const i = input as { role?: unknown; permissions?: unknown } | null;
  return {
    botId,
    userId,
    role: parseCollaboratorRole(i?.role),
    permissions: parsePermissions(i?.permissions),
  };
}

function parseToken(input: unknown): { token: string } {
  const token = (input as { token?: unknown } | null)?.token;
  if (typeof token !== "string" || !token) throw appError("invalidInviteToken");
  return { token };
}

function parseRemoveCollaborator(input: unknown): { botId: string; userId: string } {
  const { botId } = parseBotId(input);
  const userId = (input as { userId?: unknown } | null)?.userId;
  if (typeof userId !== "string" || !userId) throw appError("invalidUserId");
  return { botId, userId };
}

function parseCancelInvite(input: unknown): { botId: string; inviteId: string } {
  const { botId } = parseBotId(input);
  const inviteId = (input as { inviteId?: unknown } | null)?.inviteId;
  if (typeof inviteId !== "string" || !inviteId) throw appError("invalidInviteId");
  return { botId, inviteId };
}

async function sendInviteMail(
  db: typeof import("./db.server"),
  userId: string,
  inviterName: string,
  botName: string,
  token: string,
): Promise<void> {
  const { userContentLocale } = await import("./server-locale.server");
  const { mailStrings } = await import("./i18n/server-mail");
  const mails = mailStrings(userContentLocale(db.getUserLocale(userId)));
  db.createMail(
    userId,
    mails.inviteSubject,
    mails.inviteBody(inviterName, botName),
    "invite",
    JSON.stringify({ token, botName }),
  );
}

export const listPendingInvites = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<PendingInvite[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    return db.listPendingInvites(data.botId);
  });

export const cancelInvite = createServerFn({ method: "POST" })
  .validator(parseCancelInvite)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotCapability(user.id, data.botId, "invite");
    const ok = db.cancelInvite(data.botId, data.inviteId);
    if (!ok) throw appError("inviteGone");
    return { ok: true };
  });

export const listCollaborators = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<Collaborator[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    return db.listCollaborators(data.botId);
  });

export const addCollaborator = createServerFn({ method: "POST" })
  .validator(parseInviteInput)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const access = db.requireBotCapability(user.id, data.botId, "invite");
    const { bot } = access;
    if (data.email === user.email.toLowerCase()) {
      throw appError("cannotInviteOwner");
    }
    const inviterName = user.display_name || user.email;
    const target = db.findUserByEmail(data.email);
    if (target?.id === bot.user_id) throw appError("cannotInviteOwner");
    // Never reveal whether the email is registered: an invite is created either
    // way. Registered users get the mail now; others get it on signup
    // (see signUp's pendingInvitesForEmail delivery).
    if (target && db.isCollaborator(data.botId, target.id)) {
      throw appError("alreadyCollaborator");
    }
    // Pending invite for the same bot+email: block duplicate sends.
    const pending = db.findPendingInvite(data.botId, data.email);
    if (pending) {
      throw appError("inviteAlreadySent");
    }
    // A non-owner inviter can only hand out permissions they hold themselves.
    const requested = invitePermissions(data.role, data.permissions);
    const permissions =
      access.role === "owner" ? requested : limitPermissions(requested, access.permissions);
    const { token } = db.createInvite(data.botId, data.email, user.id, {
      role: data.role,
      permissions,
      ttlDays: data.ttlDays,
    });
    if (target) {
      await sendInviteMail(db, target.id, inviterName, bot.name, token);
    }
    return { ok: true };
  });

export const updateCollaborator = createServerFn({ method: "POST" })
  .validator(parseUpdateCollaborator)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotOwner(user.id, data.botId);
    // Grants are stored as-is (also for viewers) so a role switch keeps them:
    // effectivePermissions masks them for viewers, and switching back to editor
    // restores what the owner had granted before.
    const ok = db.updateCollaboratorSettings(data.botId, data.userId, data.role, data.permissions);
    if (!ok) throw appError("collaboratorNotFound");
    return { ok: true };
  });

export const removeCollaborator = createServerFn({ method: "POST" })
  .validator(parseRemoveCollaborator)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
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
      role: CollaboratorRole;
      expiresAt: string;
    } | null> => {
      const db = await import("./db.server");
      const user = db.currentSessionUser();
      if (!user) throw appError("unauthorized");
      const invite = db.findInviteByToken(data.token);
      if (!invite) return null;
      return {
        botName: invite.botName,
        inviterName: invite.inviterName,
        email: invite.email,
        accepted: invite.accepted,
        role: invite.role,
        expiresAt: invite.expires_at,
      };
    },
  );

export const acceptInvite = createServerFn({ method: "POST" })
  .validator(parseToken)
  .handler(async ({ data }): Promise<{ botId: string }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const invite = db.findInviteByToken(data.token);
    if (!invite) throw appError("inviteGone");
    if (invite.accepted) return { botId: invite.bot_id };
    if (invite.email !== user.email.toLowerCase()) {
      throw appError("inviteWrongAccount");
    }
    const result = db.acceptInvite(data.token, user.id);
    if (!result) throw appError("inviteGone");
    return result;
  });

function botSlug(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug.length > 0 ? slug : "bot";
}

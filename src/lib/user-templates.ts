import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";

import type { SavedTemplate } from "./db.server";
import { parseFlow } from "./flow";
import {
  MAX_SAVED_TEMPLATES,
  MAX_TEMPLATE_NAME,
  parseTemplateVisibility,
  type TemplateVisibility,
} from "./templates";

export type { SavedTemplate, TemplateVisibility };
export { MAX_SAVED_TEMPLATES, MAX_TEMPLATE_NAME };

function parseId(input: unknown): { id: string } {
  const id = (input as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !id) throw appError("invalidTemplateId");
  return { id };
}

function parseSaveInput(input: unknown): {
  botId: string;
  name: string;
  flow: unknown;
  visibility: TemplateVisibility;
} {
  const i = input as {
    botId?: unknown;
    name?: unknown;
    flow?: unknown;
    visibility?: unknown;
  } | null;
  const botId = typeof i?.botId === "string" ? i.botId : "";
  if (!botId) throw appError("invalidBotId");
  const name = typeof i?.name === "string" ? i.name.trim().slice(0, MAX_TEMPLATE_NAME) : "";
  if (!name) throw appError("templateNameRequired");
  return {
    botId,
    name,
    flow: i?.flow,
    visibility: parseTemplateVisibility(i?.visibility),
  };
}

/** Templates saved by the current user, newest first. */
export const listUserTemplates = createServerFn({ method: "POST" }).handler(
  async (): Promise<SavedTemplate[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    return db.listUserTemplates(user.id);
  },
);

/**
 * Stores the given flow (the editor's unsaved state) as a reusable template.
 * Anyone with access to the bot may save their own copy of its flow.
 */
export const saveBotAsTemplate = createServerFn({ method: "POST" })
  .validator(parseSaveInput)
  .handler(async ({ data }): Promise<SavedTemplate> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const { bot } = db.requireBotAccess(user.id, data.botId);
    if (db.countUserTemplates(user.id) >= MAX_SAVED_TEMPLATES) {
      throw appError("templateLimitReached", MAX_SAVED_TEMPLATES);
    }
    return db.createUserTemplate(
      user.id,
      data.name,
      bot.platform,
      parseFlow(data.flow),
      data.visibility,
    );
  });

/** Public templates shown in the marketplace. Browsing needs no account. */
export const listMarketplaceTemplates = createServerFn({ method: "POST" }).handler(
  async (): Promise<SavedTemplate[]> => {
    const db = await import("./db.server");
    return db.listPublicTemplates();
  },
);

export const deleteUserTemplate = createServerFn({ method: "POST" })
  .validator(parseId)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    if (!db.deleteUserTemplate(user.id, data.id)) throw appError("templateNotFound");
    return { ok: true };
  });

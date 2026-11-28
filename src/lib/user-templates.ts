import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";

import type { SavedTemplate } from "./db.server";
import { checkFlowSize } from "./bots";
import { filterFlowForPlatform, parseFlow } from "./flow";
import {
  BUILTIN_TEMPLATE_FALLBACK,
  MAX_SAVED_TEMPLATES,
  MAX_TEMPLATE_NAME,
  builtinMarketplaceTemplates,
  builtinTemplateRef,
  templateFlow,
  parseTemplateDescription,
  parseTemplateFeatures,
  parseTemplateVisibility,
  templateOutline,
  type TemplateOutline,
  type TemplateVisibility,
} from "./templates";

export type { SavedTemplate, TemplateVisibility };
export { MAX_SAVED_TEMPLATES, MAX_TEMPLATE_NAME };

function parseId(input: unknown): { id: string } {
  const id = (input as { id?: unknown } | null)?.id;
  if (typeof id !== "string" || !id) throw appError("invalidTemplateId");
  return { id };
}

function parseDetailsInput(input: unknown): { id: string; platform: "telegram" | "discord" } {
  const { id } = parseId(input);
  const platform = (input as { platform?: unknown } | null)?.platform;
  return { id, platform: platform === "discord" ? "discord" : "telegram" };
}

function parseSaveInput(input: unknown): {
  botId: string;
  name: string;
  description: string;
  features: string[];
  flow: unknown;
  visibility: TemplateVisibility;
} {
  const i = input as {
    botId?: unknown;
    name?: unknown;
    description?: unknown;
    features?: unknown;
    flow?: unknown;
    visibility?: unknown;
  } | null;
  const botId = typeof i?.botId === "string" ? i.botId : "";
  if (!botId) throw appError("invalidBotId");
  const name = typeof i?.name === "string" ? i.name.trim().slice(0, MAX_TEMPLATE_NAME) : "";
  if (!name) throw appError("templateNameRequired");
  checkFlowSize(i?.flow);
  return {
    botId,
    name,
    description: parseTemplateDescription(i?.description),
    features: parseTemplateFeatures(i?.features),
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
      data.description,
      data.features,
    );
  });

/** Built-in catalogue entries plus public templates, shown in the marketplace. */
export const listMarketplaceTemplates = createServerFn({ method: "POST" }).handler(
  async (): Promise<SavedTemplate[]> => {
    const db = await import("./db.server");
    const builtin = builtinMarketplaceTemplates().map(({ id, template }) => {
      // One card per template; the flow preview/count follows the Telegram layout.
      const flow = parseFlow(templateFlow(template, "telegram"));
      const meta = BUILTIN_TEMPLATE_FALLBACK[template];
      return {
        id,
        name: meta.name,
        platform: "telegram",
        description: meta.description,
        features: [],
        commandCount: flow.commands.length,
        visibility: "public" as const,
        status: "approved" as const,
        created_at: "",
      };
    });
    return [...builtin, ...db.listPublicTemplates()];
  },
);

/** One public template with the commands and blocks it contains (public page). */
export type PublicTemplateDetails = {
  id: string;
  name: string;
  platform: string;
  description: string;
  features: string[];
  outline: TemplateOutline;
};

/** Public template page data; null when the template is private or missing. */
export const getPublicTemplateDetails = createServerFn({ method: "POST" })
  .validator(parseDetailsInput)
  .handler(async ({ data }): Promise<PublicTemplateDetails | null> => {
    const builtin = builtinTemplateRef(data.id);
    if (builtin) {
      const meta = BUILTIN_TEMPLATE_FALLBACK[builtin.template];
      const platform = data.platform;
      const db = await import("./db.server");
      const { userContentLocale } = await import("./server-locale.server");
      const user = db.currentSessionUser();
      const locale = userContentLocale(user?.locale);
      return {
        id: data.id,
        name: meta.name,
        platform,
        description: meta.description,
        features: [],
        outline: templateOutline(parseFlow(templateFlow(builtin.template, platform, locale))),
      };
    }
    const db = await import("./db.server");
    const template = db.getPublicTemplate(data.id);
    if (!template) return null;
    return {
      id: template.id,
      name: template.name,
      platform: data.platform,
      description: template.description,
      features: template.features,
      outline: templateOutline(filterFlowForPlatform(parseFlow(template.flow), data.platform)),
    };
  });

export const deleteUserTemplate = createServerFn({ method: "POST" })
  .validator(parseId)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    if (!db.deleteUserTemplate(user.id, data.id)) throw appError("templateNotFound");
    return { ok: true };
  });

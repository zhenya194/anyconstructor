import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";

import type { SavedTemplate, TemplateReviewItem } from "./db.server";
import { checkFlowSize } from "./bots";
import { filterFlowForPlatform, parseFlow } from "./flow";
import {
  BUILTIN_TEMPLATE_FALLBACK,
  MAX_SAVED_TEMPLATES,
  MAX_TEMPLATE_NAME,
  builtinMarketplaceTemplates,
  builtinTemplateRef,
  templateFlow,
  parseReviewComment,
  parseReviewRating,
  parseTemplateDescription,
  parseTemplateFeatures,
  parseTemplateVisibility,
  templateOutline,
  templateReviewKey,
  type TemplateOutline,
  type TemplateVisibility,
} from "./templates";

export type { SavedTemplate, TemplateRatingSummary, TemplateReviewItem } from "./db.server";
export type { TemplateVisibility };
export { MAX_SAVED_TEMPLATES, MAX_TEMPLATE_NAME, MAX_REVIEW_COMMENT } from "./templates";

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
    // Saving a private copy is open to any co-author; only the `publish` grant
    // lets a non-owner submit the flow to the public marketplace.
    if (data.visibility === "public") db.requireBotCapability(user.id, data.botId, "publish");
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

function parseUpdateInput(input: unknown): {
  id: string;
  name: string;
  description: string;
  features?: string[];
  visibility: TemplateVisibility;
} {
  const { id } = parseId(input);
  const i = input as {
    name?: unknown;
    description?: unknown;
    features?: unknown;
    visibility?: unknown;
  } | null;
  const name = typeof i?.name === "string" ? i.name.trim().slice(0, MAX_TEMPLATE_NAME) : "";
  if (!name) throw appError("templateNameRequired");
  return {
    id,
    name,
    description: parseTemplateDescription(i?.description),
    ...(i?.features !== undefined ? { features: parseTemplateFeatures(i.features) } : {}),
    visibility: parseTemplateVisibility(i?.visibility),
  };
}

/**
 * Changes the name, description, features and visibility of a saved template.
 * The owner is the only one allowed to edit it; public templates go back to
 * moderation.
 */
export const updateUserTemplate = createServerFn({ method: "POST" })
  .validator(parseUpdateInput)
  .handler(async ({ data }): Promise<SavedTemplate> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    const updated = db.updateUserTemplate(user.id, data.id, {
      name: data.name,
      description: data.description,
      visibility: data.visibility,
      ...(data.features !== undefined ? { features: data.features } : {}),
    });
    if (!updated) throw appError("templateNotFound");
    return updated;
  });

/** Built-in catalogue entries plus public templates, shown in the marketplace. */
export const listMarketplaceTemplates = createServerFn({ method: "POST" }).handler(
  async (): Promise<SavedTemplate[]> => {
    const db = await import("./db.server");
    const ratings = db.templateRatingSummaries();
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
        rating: ratings[id]?.average ?? 0,
        ratingCount: ratings[id]?.count ?? 0,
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
  /** Display name of the template author; empty for built-in templates. */
  author: string;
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
        author: "",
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
      author: template.author ?? "",
      outline: templateOutline(filterFlowForPlatform(parseFlow(template.flow), data.platform)),
    };
  });

function parseSaveMarketplaceInput(input: unknown): {
  templateId: string;
  name: string;
  description: string;
  features: string[];
} {
  const i = input as {
    templateId?: unknown;
    name?: unknown;
    description?: unknown;
    features?: unknown;
  } | null;
  const templateId = typeof i?.templateId === "string" ? i.templateId : "";
  if (!templateId) throw appError("invalidTemplateId");
  return {
    templateId,
    name: typeof i?.name === "string" ? i.name.trim().slice(0, MAX_TEMPLATE_NAME) : "",
    description: parseTemplateDescription(i?.description),
    features: parseTemplateFeatures(i?.features),
  };
}

/**
 * Copies a marketplace template (built-in or public) into the user's own
 * templates, so it appears in the dashboard's «Мои шаблоны» picker.
 * Built-in cards cover both platforms; the copy keeps the Telegram layout
 * because the flow is fitted to the target platform when a bot is created.
 */
export const saveMarketplaceTemplate = createServerFn({ method: "POST" })
  .validator(parseSaveMarketplaceInput)
  .handler(async ({ data }): Promise<SavedTemplate> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    if (db.countUserTemplates(user.id) >= MAX_SAVED_TEMPLATES) {
      throw appError("templateLimitReached", MAX_SAVED_TEMPLATES);
    }
    const builtin = builtinTemplateRef(data.templateId);
    if (builtin) {
      const meta = BUILTIN_TEMPLATE_FALLBACK[builtin.template];
      const { userContentLocale } = await import("./server-locale.server");
      const locale = userContentLocale(user.locale);
      const flow = parseFlow(templateFlow(builtin.template, "telegram", locale));
      return db.createUserTemplate(
        user.id,
        data.name || meta.name,
        "telegram",
        flow,
        "private",
        data.description || meta.description,
        data.features,
      );
    }
    const saved = db.getPublicTemplate(data.templateId);
    if (!saved) throw appError("templateNotFound");
    const platform = saved.platform === "discord" ? "discord" : "telegram";
    return db.createUserTemplate(
      user.id,
      data.name || saved.name,
      platform,
      filterFlowForPlatform(parseFlow(saved.flow), platform),
      "private",
      data.description || saved.description,
      data.features.length > 0 ? data.features : saved.features,
    );
  });

/** Reviews of one marketplace template plus its average rating. */
export type TemplateReviewsResult = {
  average: number;
  count: number;
  reviews: TemplateReviewItem[];
};

function parseReviewTemplateInput(input: unknown): { templateId: string } {
  const i = input as { templateId?: unknown } | null;
  const raw = typeof i?.templateId === "string" ? i.templateId : "";
  if (!raw) throw appError("invalidTemplateId");
  return { templateId: templateReviewKey(raw) };
}

/** Reviews and the average rating of a marketplace template, newest first. */
export const listTemplateReviews = createServerFn({ method: "POST" })
  .validator(parseReviewTemplateInput)
  .handler(async ({ data }): Promise<TemplateReviewsResult> => {
    const db = await import("./db.server");
    if (!builtinTemplateRef(data.templateId) && !db.getPublicTemplate(data.templateId)) {
      throw appError("templateNotFound");
    }
    const user = db.currentSessionUser();
    return db.listTemplateReviews(data.templateId, user?.id ?? null);
  });

/**
 * Adds or replaces the signed-in user's review of a marketplace template.
 * The template must be a built-in card or an approved public template.
 */
export const submitTemplateReview = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    const { templateId } = parseReviewTemplateInput(input);
    const i = input as { rating?: unknown; comment?: unknown } | null;
    const rating = parseReviewRating(i?.rating);
    if (rating === null) throw appError("invalidReviewRating");
    return { templateId, rating, comment: parseReviewComment(i?.comment) };
  })
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    if (!builtinTemplateRef(data.templateId) && !db.getPublicTemplate(data.templateId)) {
      throw appError("templateNotFound");
    }
    db.upsertTemplateReview(user.id, data.templateId, data.rating, data.comment);
    return { ok: true };
  });

/** Removes the signed-in user's own review of a marketplace template. */
export const deleteTemplateReview = createServerFn({ method: "POST" })
  .validator(parseReviewTemplateInput)
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.deleteTemplateReview(user.id, data.templateId);
    return { ok: true };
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

import type { Locale } from "./i18n/types";
import { templateCopy, type TemplateCopy } from "./template-copy";
import {
  nestedBlocks,
  uid,
  type Block,
  type BlockType,
  type CommandBlock,
  type Flow,
  type InitBlock,
  type InitBlockType,
  type Platform,
  type TriggerKind,
} from "./flow";

/** Starter scenarios offered in the dashboard when creating a bot. */
export const TEMPLATE_IDS = ["empty", "base"] as const;

/** Built-in templates published in the marketplace instead of the create form. */
export const MARKETPLACE_TEMPLATE_IDS = ["quiz", "support", "faq", "feedback", "orders"] as const;

/** Every built-in template: dashboard starters plus the marketplace catalogue. */
export const BUILTIN_TEMPLATE_IDS = [...TEMPLATE_IDS, ...MARKETPLACE_TEMPLATE_IDS] as const;
export type TemplateId = (typeof BUILTIN_TEMPLATE_IDS)[number];
export type MarketplaceTemplateId = (typeof MARKETPLACE_TEMPLATE_IDS)[number];

export function isTemplateId(value: unknown): value is TemplateId {
  return typeof value === "string" && (BUILTIN_TEMPLATE_IDS as readonly string[]).includes(value);
}

/** Saved user templates are referenced as `custom:<id>` in the create-bot form. */
export const CUSTOM_TEMPLATE_PREFIX = "custom:";

export type TemplateChoice = TemplateId | `custom:${string}`;

/**
 * Built-in marketplace entries are addressed as `builtin:<template>`: one card
 * covers both Telegram and Discord, and the user picks the platform on creation.
 */
export const BUILTIN_TEMPLATE_PREFIX = "builtin:";

export type BuiltinTemplateRef = {
  template: MarketplaceTemplateId;
  /** Set only for old `builtin:<template>:<platform>` links. */
  platform: Platform | null;
};

export function builtinTemplateId(template: MarketplaceTemplateId): string {
  return `${BUILTIN_TEMPLATE_PREFIX}${template}`;
}

export function builtinTemplateRef(id: string): BuiltinTemplateRef | null {
  if (!id.startsWith(BUILTIN_TEMPLATE_PREFIX)) return null;
  const [template, platform, ...rest] = id.slice(BUILTIN_TEMPLATE_PREFIX.length).split(":");
  if (rest.length > 0 || !template) return null;
  if (!(MARKETPLACE_TEMPLATE_IDS as readonly string[]).includes(template)) return null;
  if (platform !== undefined && platform !== "telegram" && platform !== "discord") return null;
  return { template: template as MarketplaceTemplateId, platform: platform ?? null };
}

export type BuiltinMarketplaceEntry = {
  id: string;
  template: MarketplaceTemplateId;
};

/** One marketplace card per built-in template, in catalogue order. */
export function builtinMarketplaceTemplates(): BuiltinMarketplaceEntry[] {
  return MARKETPLACE_TEMPLATE_IDS.map((template) => ({
    id: builtinTemplateId(template),
    template,
  }));
}

/** Marketplace groups; user-published templates always belong to `community`. */
export const TEMPLATE_CATEGORIES = ["engagement", "support", "commerce", "community"] as const;
export type TemplateCategory = (typeof TEMPLATE_CATEGORIES)[number];

export function isTemplateCategory(value: unknown): value is TemplateCategory {
  return typeof value === "string" && (TEMPLATE_CATEGORIES as readonly string[]).includes(value);
}

/** Category of each built-in marketplace template. */
export const BUILTIN_TEMPLATE_CATEGORY: Record<MarketplaceTemplateId, TemplateCategory> = {
  quiz: "engagement",
  support: "support",
  faq: "support",
  feedback: "engagement",
  orders: "commerce",
};

/**
 * Category shown in the marketplace. Built-in cards keep their curated group;
 * templates saved by users are grouped as community templates.
 */
export function marketplaceTemplateCategory(id: string): TemplateCategory {
  const builtin = builtinTemplateRef(id);
  return builtin ? BUILTIN_TEMPLATE_CATEGORY[builtin.template] : "community";
}

/** Sort orders offered by the marketplace template list. */
export const MARKETPLACE_SORTS = ["default", "rating", "newest"] as const;
export type MarketplaceSort = (typeof MARKETPLACE_SORTS)[number];

/**
 * Orders marketplace templates for display. `default` keeps the server order.
 * `rating` puts the highest average first (more reviews break ties), and
 * `newest` puts the most recently created templates first; built-in templates
 * have no creation date, so they stay after the user-published ones.
 */
export function sortMarketplaceTemplates<
  T extends { rating: number; ratingCount: number; created_at: string },
>(list: T[], sort: MarketplaceSort): T[] {
  if (sort === "rating") {
    return [...list].sort((a, b) => b.rating - a.rating || b.ratingCount - a.ratingCount);
  }
  if (sort === "newest") {
    return [...list].sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  return list;
}

/**
 * Platforms a marketplace entry can start a bot on. Built-in cards and
 * user-saved templates fit both, since the flow is fitted to the target
 * platform when the bot is created.
 */
export function marketplaceTemplatePlatforms(_id: string): Platform[] {
  return ["telegram", "discord"];
}

/** English fallback shown before the UI localizes a built-in template. */
export const BUILTIN_TEMPLATE_FALLBACK: Record<
  MarketplaceTemplateId,
  { name: string; description: string }
> = {
  quiz: { name: "Quiz bot", description: "A quiz with questions and answers" },
  support: { name: "Support bot", description: "Ticket intake with a database" },
  faq: { name: "FAQ bot", description: "Ready answers to common questions" },
  feedback: { name: "Feedback bot", description: "Collects feedback into a database" },
  orders: { name: "Order bot", description: "Catalog, order intake and confirmation" },
};

export function isCustomTemplate(value: unknown): value is `custom:${string}` {
  return (
    typeof value === "string" &&
    value.length > CUSTOM_TEMPLATE_PREFIX.length &&
    value.startsWith(CUSTOM_TEMPLATE_PREFIX)
  );
}

/** Template id stored in the DB, or null for the built-in templates. */
export function customTemplateKey(value: TemplateChoice): string | null {
  return isCustomTemplate(value) ? value.slice(CUSTOM_TEMPLATE_PREFIX.length) : null;
}

export function isTemplateChoice(value: unknown): value is TemplateChoice {
  return isTemplateId(value) || isCustomTemplate(value);
}

/** Upper bound of saved templates per user and the longest template name. */
export const MAX_SAVED_TEMPLATES = 50;
export const MAX_TEMPLATE_NAME = 80;

/** Public template page metadata: a short description and a list of features. */
export const MAX_TEMPLATE_DESCRIPTION = 400;
export const MAX_TEMPLATE_FEATURES = 10;
export const MAX_TEMPLATE_FEATURE_LENGTH = 80;

/** Trims the optional description of a saved template. */
export function parseTemplateDescription(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, MAX_TEMPLATE_DESCRIPTION) : "";
}

/** Cleans the feature list: trimmed, non-empty, deduplicated and capped. */
export function parseTemplateFeatures(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const feature = item.trim().slice(0, MAX_TEMPLATE_FEATURE_LENGTH);
    if (feature) seen.add(feature);
    if (seen.size >= MAX_TEMPLATE_FEATURES) break;
  }
  return [...seen];
}

/** Longest review comment kept for a marketplace template. */
export const MAX_REVIEW_COMMENT = 1000;

/**
 * Key that stores reviews of a marketplace entry. Old `builtin:<template>:<platform>`
 * links alias the same card, so they share one review thread.
 */
export function templateReviewKey(id: string): string {
  const builtin = builtinTemplateRef(id);
  return builtin ? builtinTemplateId(builtin.template) : id;
}

/** Accepts whole-star ratings from 1 to 5; anything else is invalid. */
export function parseReviewRating(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  return value >= 1 && value <= 5 ? value : null;
}

/** Trims the optional review comment and caps its length. */
export function parseReviewComment(value: unknown): string {
  return typeof value === "string" ? value.trim().slice(0, MAX_REVIEW_COMMENT) : "";
}

/** One handler of a saved template, as shown on the public template page. */
export type TemplateCommandOutline = {
  trigger: TriggerKind;
  name: string;
  description: string;
  /** All blocks of the handler, nested container blocks included. */
  blocks: BlockType[];
};

/** What a template contains: handlers, their blocks and the initialization blocks. */
export type TemplateOutline = {
  commands: TemplateCommandOutline[];
  init: InitBlockType[];
  /** Canvas-only blocks that belong to no handler. */
  standalone: BlockType[];
};

/** Flattens nested container blocks (admin/dialog) into a single type list. */
function blockTypes(blocks: Block[], out: BlockType[] = []): BlockType[] {
  for (const block of blocks) {
    out.push(block.type);
    const nested = nestedBlocks(block);
    if (nested) blockTypes(nested, out);
  }
  return out;
}

/** Derives the commands and blocks of a flow for the template page and editor preview. */
export function templateOutline(flow: Flow): TemplateOutline {
  return {
    commands: flow.commands.map((command) => ({
      trigger: command.trigger,
      name: command.name,
      description: command.description,
      blocks: blockTypes(command.blocks),
    })),
    init: flow.init.map((block) => block.type),
    standalone: blockTypes(flow.standaloneBlocks ?? []),
  };
}

/** Public templates appear in the marketplace; private ones stay in the owner's menu. */
export type TemplateVisibility = "public" | "private";

export function parseTemplateVisibility(value: unknown): TemplateVisibility {
  return value === "public" ? "public" : "private";
}

/**
 * Review state of a public template. New submissions start as `pending` and are
 * invisible in the marketplace until an administrator approves them; private
 * templates are always `approved` because they never leave the owner's menu.
 */
export type TemplateStatus = "pending" | "approved" | "rejected";

export function parseTemplateStatus(value: unknown): TemplateStatus {
  return value === "pending" || value === "rejected" ? value : "approved";
}

function message(text: string): Block {
  return { id: uid(), type: "message", text };
}

function command(name: string, description: string, blocks: Block[]): CommandBlock {
  return { id: uid(), trigger: "command", name, description, blocks };
}

function onMessage(name: string, description: string, blocks: Block[]): CommandBlock {
  return { id: uid(), trigger: "message", name, description, blocks };
}

/** Quiz flow: real quiz polls on Telegram, reaction-based polls on Discord. */
function quizCommands(platform: Platform, copy: TemplateCopy["quiz"]): CommandBlock[] {
  const [first, second] = copy.questions;
  const poll = (q: (typeof copy.questions)[number]): Block =>
    platform === "telegram"
      ? { id: uid(), type: "quiz", ...q }
      : { id: uid(), type: "poll", question: q.question, options: q.options };
  const hint = platform === "telegram" ? copy.correctHintTelegram : copy.correctHintDiscord;
  return [
    command("start", copy.startDescription, [
      message(copy.intro),
      poll(first),
      message(`${hint} ${copy.continueHint}`),
    ]),
    onMessage(copy.nextTrigger, copy.nextDescription, [
      message(copy.secondIntro),
      poll(second),
      message(copy.finalMessage),
    ]),
  ];
}

/** Support flow: asks for the problem, saves it to SQLite and offers an operator. */
function supportCommands(copy: TemplateCopy["support"]): CommandBlock[] {
  return [
    command("start", copy.startDescription, [
      message(copy.greeting),
      { id: uid(), type: "ask", text: copy.askText, variable: "problem" },
      {
        id: uid(),
        type: "db_insert",
        table: "tickets",
        values: [{ column: "message", value: "{problem}" }],
      },
      message(copy.thanks),
    ]),
    onMessage(copy.operatorTrigger, copy.operatorDescription, [message(copy.operatorMessage)]),
  ];
}

/** FAQ flow: /start lists the topics and message handlers answer each one. */
function faqCommands(copy: TemplateCopy["faq"]): CommandBlock[] {
  return [
    command("start", copy.startDescription, [message(copy.intro), message(copy.topics)]),
    onMessage(copy.deliveryTrigger, copy.deliveryDescription, [message(copy.deliveryAnswer)]),
    onMessage(copy.paymentTrigger, copy.paymentDescription, [message(copy.paymentAnswer)]),
    onMessage(copy.refundTrigger, copy.refundDescription, [message(copy.refundAnswer)]),
  ];
}

/** Feedback flow: asks for an opinion and stores it in SQLite. */
function feedbackCommands(copy: TemplateCopy["feedback"]): CommandBlock[] {
  return [
    command("start", copy.startDescription, [
      message(copy.intro),
      { id: uid(), type: "ask", text: copy.askText, variable: "feedback" },
      {
        id: uid(),
        type: "db_insert",
        table: "feedback",
        values: [{ column: "message", value: "{feedback}" }],
      },
      message(copy.thanks),
    ]),
  ];
}

/** Order flow: shows a small catalogue and saves the order. */
function orderCommands(copy: TemplateCopy["orders"]): CommandBlock[] {
  return [
    command("start", copy.startDescription, [message(copy.catalog), message(copy.orderHint)]),
    onMessage(copy.orderTrigger, copy.orderDescription, [
      { id: uid(), type: "ask", text: copy.askItem, variable: "item" },
      { id: uid(), type: "ask", text: copy.askAddress, variable: "address" },
      {
        id: uid(),
        type: "db_insert",
        table: "orders",
        values: [
          { column: "item", value: "{item}" },
          { column: "address", value: "{address}" },
        ],
      },
      message(copy.confirmation),
    ]),
  ];
}

/** Localized copy of the "Base bot" starter: its /start description and greeting. */
export const BASE_TEMPLATE_COPY: Record<Locale, { description: string; greeting: string }> = {
  ru: { description: "Приветствие", greeting: "Привет! Бот готов к работе." },
  en: { description: "Greeting", greeting: "Hello!" },
  de: { description: "Begrüßung", greeting: "Hallo! Der Bot ist einsatzbereit." },
  es: { description: "Saludo", greeting: "¡Hola! El bot está listo." },
  uk: { description: "Привітання", greeting: "Привіт! Бот готовий до роботи." },
  be: { description: "Прывітанне", greeting: "Прывітанне! Бот гатовы да працы." },
  fr: { description: "Salutation", greeting: "Bonjour ! Le bot est prêt." },
  it: { description: "Saluto", greeting: "Ciao! Il bot è pronto." },
  zh: { description: "问候", greeting: "你好！机器人已准备就绪。" },
  ja: { description: "あいさつ", greeting: "こんにちは！ボットの準備ができました。" },
  ko: { description: "인사", greeting: "안녕하세요! 봇이 준비되었습니다." },
  pt: { description: "Saudação", greeting: "Olá! O bot está pronto." },
  hi: { description: "अभिवादन", greeting: "नमस्ते! बॉट तैयार है।" },
  tr: { description: "Karşılama", greeting: "Merhaba! Bot kullanıma hazır." },
  pl: { description: "Powitanie", greeting: "Cześć! Bot jest gotowy." },
};

/**
 * Builds the initial flow for a new bot from a template.
 * The layout is filled in later by `parseFlow` when the editor opens the bot.
 * `locale` localizes all starter copy: the base bot's greeting as well as the
 * questions, answers and order texts of the marketplace templates.
 */
export function templateFlow(
  template: TemplateId,
  platform: Platform,
  locale: Locale = "en",
): Flow {
  const init: InitBlock[] = [];
  const commands: CommandBlock[] = [];
  const copy = templateCopy(locale);

  // Discord has no Telegram-style command menu; the empty template has no init blocks at all.
  if (platform === "telegram" && template !== "empty") {
    init.push({ id: uid(), type: "commands_menu", all: true, commands: [] });
  }

  switch (template) {
    case "empty":
      // Deliberately blank: no commands, no init blocks.
      break;
    case "base":
      init.push({
        id: uid(),
        type: "db_init",
        tables: [{ name: "users", columns: [{ name: "name", type: "text" }] }],
      });
      {
        const copy = BASE_TEMPLATE_COPY[locale] ?? BASE_TEMPLATE_COPY.en;
        commands.push(command("start", copy.description, [message(copy.greeting)]));
      }
      break;
    case "quiz":
      commands.push(...quizCommands(platform, copy.quiz));
      break;
    case "support":
      init.push({
        id: uid(),
        type: "db_init",
        tables: [{ name: "tickets", columns: [{ name: "message", type: "text" }] }],
      });
      commands.push(...supportCommands(copy.support));
      break;
    case "faq":
      commands.push(...faqCommands(copy.faq));
      break;
    case "feedback":
      init.push({
        id: uid(),
        type: "db_init",
        tables: [{ name: "feedback", columns: [{ name: "message", type: "text" }] }],
      });
      commands.push(...feedbackCommands(copy.feedback));
      break;
    case "orders":
      init.push({
        id: uid(),
        type: "db_init",
        tables: [
          {
            name: "orders",
            columns: [
              { name: "item", type: "text" },
              { name: "address", type: "text" },
            ],
          },
        ],
      });
      commands.push(...orderCommands(copy.orders));
      break;
  }

  return { commands, init, layout: {}, initPos: { c: 0, r: 0 } };
}

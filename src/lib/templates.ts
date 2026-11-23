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
export const TEMPLATE_IDS = ["quiz", "support", "base"] as const;
export type TemplateId = (typeof TEMPLATE_IDS)[number];

export function isTemplateId(value: unknown): value is TemplateId {
  return typeof value === "string" && (TEMPLATE_IDS as readonly string[]).includes(value);
}

/** Saved user templates are referenced as `custom:<id>` in the create-bot form. */
export const CUSTOM_TEMPLATE_PREFIX = "custom:";

export type TemplateChoice = TemplateId | `custom:${string}`;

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

function message(text: string): Block {
  return { id: uid(), type: "message", text };
}

function command(name: string, description: string, blocks: Block[]): CommandBlock {
  return { id: uid(), trigger: "command", name, description, blocks };
}

function onMessage(name: string, description: string, blocks: Block[]): CommandBlock {
  return { id: uid(), trigger: "message", name, description, blocks };
}

const QUIZ_ONE = {
  question: "Сколько будет 7 × 8?",
  options: ["48", "54", "56", "64"],
  correct: 2,
  explanation: "7 × 8 = 56",
};

const QUIZ_TWO = {
  question: "Какой язык выполняется в браузерах?",
  options: ["Python", "JavaScript", "C++", "Java"],
  correct: 1,
  explanation: "JavaScript — язык браузеров.",
};

/** Quiz flow: real quiz polls on Telegram, reaction-based polls on Discord. */
function quizCommands(platform: Platform): CommandBlock[] {
  const poll = (q: typeof QUIZ_ONE): Block =>
    platform === "telegram"
      ? { id: uid(), type: "quiz", ...q }
      : { id: uid(), type: "poll", question: q.question, options: q.options };
  const hint =
    platform === "telegram"
      ? "Правильный ответ подсветится сразу."
      : "Отметьте вариант реакцией 1️⃣–4️⃣.";
  return [
    command("start", "Начать викторину", [
      message("🧠 Викторина! Первый вопрос:"),
      poll(QUIZ_ONE),
      message(`${hint} Напишите «ещё», чтобы продолжить.`),
    ]),
    onMessage("ещё", "Следующий вопрос", [
      message("Второй вопрос:"),
      poll(QUIZ_TWO),
      message("Это был последний вопрос. Напишите /start, чтобы начать заново."),
    ]),
  ];
}

/** Support flow: asks for the problem, saves it to SQLite and offers an operator. */
function supportCommands(): CommandBlock[] {
  return [
    command("start", "Начать диалог", [
      message(
        "Здравствуйте! С чем вам помочь? Опишите проблему одним сообщением — я сохраню обращение.",
      ),
      { id: uid(), type: "ask", text: "Что у вас случилось?", variable: "problem" },
      {
        id: uid(),
        type: "db_insert",
        table: "tickets",
        values: [{ column: "message", value: "{problem}" }],
      },
      message(
        "Спасибо! Обращение сохранено. Напишите «оператор», чтобы связаться с живым человеком.",
      ),
    ]),
    onMessage("оператор", "Связаться с оператором", [
      message("Оператор подключится к диалогу в течение 5 минут 🙌"),
    ]),
  ];
}

/**
 * Builds the initial flow for a new bot from a template.
 * The layout is filled in later by `parseFlow` when the editor opens the bot.
 */
export function templateFlow(template: TemplateId, platform: Platform): Flow {
  const init: InitBlock[] = [];
  const commands: CommandBlock[] = [];

  // Discord has no Telegram-style command menu.
  if (platform === "telegram") {
    init.push({ id: uid(), type: "commands_menu", all: true, commands: [] });
  }

  switch (template) {
    case "base":
      init.push({
        id: uid(),
        type: "db_init",
        tables: [{ name: "users", columns: [{ name: "name", type: "text" }] }],
      });
      commands.push(command("start", "Приветствие", [message("Hello!")]));
      break;
    case "quiz":
      commands.push(...quizCommands(platform));
      break;
    case "support":
      init.push({
        id: uid(),
        type: "db_init",
        tables: [{ name: "tickets", columns: [{ name: "message", type: "text" }] }],
      });
      commands.push(...supportCommands());
      break;
  }

  return { commands, init, layout: {}, initPos: { c: 0, r: 0 } };
}

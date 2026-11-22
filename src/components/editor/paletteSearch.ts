import type { BlockGroup } from "./meta";

export type PaletteSearchKind = "trigger" | "init" | "block";

/**
 * Extra keywords for the block palette search. Labels are already indexed in
 * the active UI language; these aliases add the vocabulary users actually type:
 * Russian stems, English terms and the shorthand used in the editor («БД»,
 * «ФСМ»). Keywords are matched as whole words or word prefixes, so short forms
 * like «удал» find «Удалить», and «кнопки» finds «кнопк…».
 *
 * Aliases are split by kind because the same type name exists in two
 * vocabularies: the «message» trigger and the «message» command block.
 */
const KEYWORDS: Record<PaletteSearchKind, Record<string, readonly string[]>> = {
  trigger: {
    command: ["команда", "command", "cmd", "слэш", "slash", "старт", "start"],
    message: ["сообщение", "message", "реакция", "reaction", "текст", "text", "любое"],
    callback: ["кнопка", "button", "callback", "колбэк", "инлайн", "inline", "нажатие", "click"],
  },
  init: {
    admin: ["админ", "admin", "администратор", "права", "permissions", "доступ", "access"],
    commands_menu: ["меню", "menu", "команды", "commands", "список"],
    db_init: ["бд", "db", "база", "database", "sql", "хранилище", "storage"],
  },
  block: {
    admin_if: ["если админ", "админ", "admin", "права", "permissions", "доступ", "access"],
    set_role: ["роль", "роли", "role", "выдать", "забрать", "grant", "revoke", "права"],
    message: ["сообщение", "message", "текст", "text", "отправить", "send", "написать"],
    buttons: ["кнопки", "кнопка", "buttons", "button", "inline", "инлайн", "callback", "меню"],
    select_menu: ["список", "меню", "select", "menu", "dropdown", "выпадающий", "choices"],
    embed: ["embed", "карточка", "card", "превью", "preview", "ссылка", "link", "url"],
    reply_keyboard: ["клавиатура", "keyboard", "reply", "кнопки", "buttons", "ввод", "input"],
    remove_keyboard: ["скрыть", "удалить", "убрать", "hide", "remove", "keyboard", "клавиатура"],
    poll: ["опрос", "голосование", "poll", "vote", "voting", "анкета"],
    quiz: ["викторина", "quiz", "тест", "test", "вопрос", "question", "trivia"],
    reaction: ["реакция", "reaction", "эмодзи", "emoji", "лайк", "like", "стикер"],
    pin_message: ["закрепить", "закреп", "pin", "pinned", "сообщение", "message"],
    delete_message: ["удалить", "delete", "remove", "стереть", "сообщение", "message"],
    ask: ["спросить", "ask", "вопрос", "question", "ввод", "input", "сохранить", "save"],
    set_variable: ["переменная", "variable", "var", "значение", "value", "set", "сохранить"],
    http_request: ["http", "запрос", "request", "api", "webhook", "url", "fetch", "внешний"],
    db_insert: ["бд", "db", "база", "database", "sql", "добавить", "insert", "create", "запись"],
    db_get: [
      "бд",
      "db",
      "база",
      "database",
      "sql",
      "получить",
      "get",
      "select",
      "найти",
      "find",
      "поиск",
      "search",
      "read",
    ],
    db_update: ["бд", "db", "база", "database", "sql", "обновить", "update", "изменить", "edit"],
    db_delete: ["бд", "db", "база", "database", "sql", "удалить", "delete", "drop", "стереть"],
    goto: ["переход", "перейти", "goto", "go to", "команда", "command", "jump", "ссылка"],
    delay: ["пауза", "задержка", "delay", "таймер", "timer", "ждать", "wait", "sleep"],
    fsm_set: [
      "фсм",
      "fsm",
      "шаг",
      "шаги",
      "step",
      "state",
      "состояние",
      "перейти",
      "goto",
      "диалог",
      "dialog",
      "сценарий",
      "scenario",
    ],
    fsm_listen: [
      "фсм",
      "fsm",
      "шаг",
      "step",
      "state",
      "состояние",
      "сообщение",
      "message",
      "ожидание",
      "wait",
      "listen",
      "диалог",
      "dialog",
    ],
    fsm_if: [
      "фсм",
      "fsm",
      "шаг",
      "step",
      "state",
      "состояние",
      "если",
      "if",
      "условие",
      "condition",
      "диалог",
      "dialog",
    ],
    fsm_reset: [
      "фсм",
      "fsm",
      "шаг",
      "step",
      "state",
      "состояние",
      "сброс",
      "reset",
      "диалог",
      "dialog",
    ],
  },
};

/** Every entry of a kind also matches these words («trigger», «init»…). */
const COMMON_KEYWORDS: Record<PaletteSearchKind, readonly string[]> = {
  trigger: ["триггер", "trigger", "событие", "event"],
  init: ["инициализация", "init", "настройка", "setting"],
  block: [],
};

export interface PaletteSearchItem {
  /** Which palette vocabulary the type belongs to. */
  kind: PaletteSearchKind;
  /** Stable block/trigger/init type, also indexed as a search term. */
  type: string;
  /** Label in the active UI language. */
  label: string;
  group?: BlockGroup;
  /** Localized group name, so «база данных» finds every DB block. */
  groupLabel?: string;
  /** Additional keywords for one specific item. */
  keywords?: readonly string[];
}

interface WeightedTerm {
  term: string;
  weight: number;
}

/** Lowercase, strip diacritics and punctuation, and collapse whitespace. */
export function normalizeSearch(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function addTerms(terms: WeightedTerm[], value: string | undefined, weight: number) {
  if (!value) return;
  const normalized = normalizeSearch(value);
  if (!normalized) return;
  terms.push({ term: normalized, weight });
  const words = normalized.split(" ");
  if (words.length > 1) {
    for (const word of words) terms.push({ term: word, weight: weight * 0.95 });
  }
}

// Longest endings first, so «кнопками» loses «ами» rather than just «и».
const CYRILLIC_ENDINGS = [
  "иями",
  "ями",
  "ами",
  "ого",
  "его",
  "ому",
  "ему",
  "ыми",
  "ими",
  "ая",
  "ое",
  "ые",
  "их",
  "ых",
  "ую",
  "юю",
  "ей",
  "ой",
  "ий",
  "ый",
  "ам",
  "ям",
  "ах",
  "ях",
  "ов",
  "ев",
  "ии",
  "ия",
  "ию",
  "ем",
  "ом",
  "а",
  "я",
  "о",
  "е",
  "ы",
  "и",
  "у",
  "ю",
  "ь",
];

/**
 * Tiny stemmer for search only. It lets «кнопки» find «кнопка» and
 * «сообщения» find «Сообщение» without a full morphological dictionary.
 */
function stemWord(word: string): string {
  if (word.includes(" ")) return word;
  if (!/\p{Script=Cyrillic}/u.test(word)) {
    if (word.length > 4 && word.endsWith("ing")) return word.slice(0, -3);
    if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
    if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
    return word;
  }
  for (const ending of CYRILLIC_ENDINGS) {
    if (word.length - ending.length >= 3 && word.endsWith(ending)) {
      return word.slice(0, -ending.length);
    }
  }
  return word;
}

/**
 * How well a single normalized term matches a query token. Prefix matches rank
 * above substring matches, and the comparison is bidirectional so both
 * «удал» → «удалить» and «кнопки» → «кнопка» work.
 */
function termScore(term: string, token: string): number {
  if (term === token) return 100;
  if (term.startsWith(token)) return 90;
  if (token.startsWith(term) && term.length >= 3) return 80;
  if (token.length >= 3 && term.includes(token)) return 40;

  const termStem = stemWord(term);
  const tokenStem = stemWord(token);
  if (termStem !== term || tokenStem !== token) {
    if (termStem === tokenStem) return 95;
    if (termStem.startsWith(tokenStem)) return 85;
    if (tokenStem.startsWith(termStem) && termStem.length >= 3) return 75;
  }
  return 0;
}

function itemScore(item: PaletteSearchItem, tokens: readonly string[]): number | null {
  const terms: WeightedTerm[] = [];
  addTerms(terms, item.label, 3);
  addTerms(terms, item.groupLabel, 1.5);
  addTerms(terms, item.type, 1.2);
  for (const keyword of KEYWORDS[item.kind][item.type] ?? []) addTerms(terms, keyword, 1);
  for (const keyword of COMMON_KEYWORDS[item.kind]) addTerms(terms, keyword, 1);
  for (const keyword of item.keywords ?? []) addTerms(terms, keyword, 1);

  let total = 0;
  for (const token of tokens) {
    let best = 0;
    for (const { term, weight } of terms) {
      const score = termScore(term, token) * weight;
      if (score > best) best = score;
    }
    // Every token must match something: «удалить бд» narrows the list instead
    // of unioning everything that mentions either word.
    if (best === 0) return null;
    total += best;
  }
  return total;
}

/**
 * Filters palette entries by a free-form query and sorts them by relevance.
 * An empty query returns the original order, so the normal palette layout is
 * untouched until the user starts typing.
 */
export function searchPalette<T extends PaletteSearchItem>(
  items: readonly T[],
  query: string,
): T[] {
  const tokens = normalizeSearch(query).split(" ").filter(Boolean);
  if (tokens.length === 0) return [...items];

  return items
    .map((item, index) => ({ item, index, score: itemScore(item, tokens) }))
    .filter((entry): entry is { item: T; index: number; score: number } => entry.score !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}

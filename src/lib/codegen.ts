import type { Block, CommandBlock, Flow, InlineButton, Platform } from "./flow";

/** Code layout style: one bot.py, or a small package of modules. */
export type CodeStyle = "single" | "multi";

/** Generated project files: relative path → file content. */
export type GeneratedFiles = Record<string, string>;

const INDENT = "    ";
const utf8 = new TextEncoder();

/** Python string literal for arbitrary text (JSON escaping is valid Python). */
function pyStr(s: string): string {
  return JSON.stringify(s);
}

/** Non-empty text for Telegram calls: the API rejects empty message text. */
function pyText(s: string): string {
  return s.length > 0 ? pyStr(s) : '"\\u200b"';
}

/** True when the text references a stored variable as {name}. */
function hasVarRef(s: string): boolean {
  return /\{[a-zA-Z_][a-zA-Z0-9_]*\}/.test(s);
}

/** Python expression for user-facing text: a plain literal, or fmt() when it references variables. */
function emitText(s: string): string {
  return hasVarRef(s) ? `fmt(${pyText(s)}, uvars)` : pyText(s);
}

/** Python identifier from arbitrary trigger text, with a fallback. */
function pyIdent(name: string, fallback: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_]/g, "_").replace(/^(\d)/, "_$1");
  return /[a-zA-Z]/.test(cleaned) ? cleaned : fallback;
}

/** Python tuple literal for SQL parameters (a one-element tuple needs a trailing comma). */
function pyTuple(items: string[]): string {
  if (items.length === 0) return "()";
  if (items.length === 1) return `(${items[0]},)`;
  return `(${items.join(", ")})`;
}

/** ` WHERE a = ? AND b = ?` for the given conditions (empty when there are none). */
function whereSql(conds: { column: string }[]): string {
  if (conds.length === 0) return "";
  return ` WHERE ${conds.map((c) => `"${c.column}" = ?`).join(" AND ")}`;
}

/** callback_data must be 1–64 bytes; fall back to the label and clip. */
function callbackData(btn: InlineButton): string {
  const s = btn.value.length > 0 ? btn.value : btn.label;
  if (utf8.encode(s).length <= 64) return s;
  let out = "";
  let used = 0;
  for (const ch of s) {
    const n = utf8.encode(ch).length;
    if (used + n > 64) break;
    out += ch;
    used += n;
  }
  return out;
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Indented suite body; adds `pass` (at the body's own level) when it holds no statement. */
function suite(lines: string[], level: number): string[] {
  const hasStmt = lines.some((l) => {
    const t = l.trim();
    return t.length > 0 && !t.startsWith("#");
  });
  return hasStmt ? lines : [...lines, `${INDENT.repeat(level)}pass`];
}

/** Unique python-safe identifier per command, in flow order. */
function commandIdents(flow: Flow): string[] {
  const used = new Set<string>();
  const counters: { command: number; message: number } = { command: 0, message: 0 };
  return flow.commands.map((c, i) => {
    const n = counters[c.trigger]++;
    const fallback = `${c.trigger === "command" ? "cmd" : "msg"}${n}`;
    let ident = pyIdent(c.name, fallback);
    if (used.has(ident)) ident = `${ident}_${i}`;
    used.add(ident);
    return ident;
  });
}

function adminDict(flow: Flow): string {
  const admins = new Map<string, Set<string>>();
  for (const b of flow.init) {
    if (b.type !== "admin") continue;
    for (const a of b.admins) {
      const id = a.userId.trim();
      if (!id) continue;
      const set = admins.get(id) ?? new Set<string>();
      for (const p of a.permissions) set.add(p);
      admins.set(id, set);
    }
  }
  if (admins.size === 0) return "ADMIN_PERMISSIONS: dict[int, set[str]] = {}";
  const lines = ["ADMIN_PERMISSIONS: dict[int, set[str]] = {"];
  for (const [id, perms] of admins) {
    const key = /^\d+$/.test(id) ? String(BigInt(id)) : "0";
    const vals = [...perms]
      .sort()
      .map((p) => pyStr(p))
      .join(", ");
    lines.push(`${INDENT}${key}: {${vals}},`);
  }
  lines.push("}");
  return lines.join("\n");
}

/** «Все команды» or an explicit selection, in flow order. */
function menuCommands(flow: Flow): CommandBlock[] {
  const menu = flow.init.find((b) => b.type === "commands_menu");
  if (!menu || menu.type !== "commands_menu") return [];
  const commands = flow.commands.filter((c) => c.trigger === "command" && c.name.length > 0);
  if (menu.all) return commands;
  return commands.filter((c) => menu.commands.includes(c.name));
}

function hasMenuBlock(flow: Flow): boolean {
  return flow.init.some((b) => b.type === "commands_menu");
}

/** Runtime capabilities used by a block list (drives imports and helpers). */
type Needs = {
  inline: boolean;
  replyKb: boolean;
  removeKb: boolean;
  reaction: boolean;
  ask: boolean;
  http: boolean;
  delay: boolean;
  adminIf: boolean;
  fmt: boolean;
  sent: boolean;
  db: boolean;
  fsm: boolean;
};

function newNeeds(): Needs {
  return {
    inline: false,
    replyKb: false,
    removeKb: false,
    reaction: false,
    ask: false,
    http: false,
    delay: false,
    adminIf: false,
    fmt: false,
    sent: false,
    db: false,
    fsm: false,
  };
}

/** User-facing strings a block can carry; drives {variable} substitution. */
function blockTexts(b: Block): string[] {
  switch (b.type) {
    case "message":
      return [b.text];
    case "buttons":
      return [b.text, ...b.buttons.map((x) => x.label)];
    case "reply_keyboard":
      return [b.text, b.placeholder, ...b.rows.flat()];
    case "remove_keyboard":
      return [b.text];
    case "poll":
      return [b.question, ...b.options];
    case "quiz":
      return [b.question, ...b.options, b.explanation];
    case "ask":
      return [b.text];
    case "set_variable":
      return [b.value];
    case "http_request":
      return [b.url, b.body];
    case "db_insert":
      return b.values.map((v) => v.value);
    case "db_get":
      return b.conditions.map((c) => c.value);
    case "db_update":
      return [...b.values.map((v) => v.value), ...b.conditions.map((c) => c.value)];
    case "db_delete":
      return b.conditions.map((c) => c.value);
    case "embed":
      return [b.title, b.description];
    default:
      return [];
  }
}

function scanNeeds(blocks: Block[], n: Needs): void {
  for (const b of blocks) {
    if (blockTexts(b).some(hasVarRef)) n.fmt = true;
    switch (b.type) {
      case "buttons":
        if (b.buttons.length > 0) n.inline = true;
        break;
      case "reply_keyboard":
        n.replyKb = true;
        break;
      case "remove_keyboard":
        n.removeKb = true;
        break;
      case "reaction":
        n.reaction = true;
        break;
      case "ask":
        n.ask = true;
        break;
      case "http_request":
        n.http = true;
        break;
      case "delay":
        n.delay = true;
        break;
      case "pin_message":
        n.sent = true;
        break;
      case "delete_message":
        if (b.target === "bot_last") n.sent = true;
        break;
      case "admin_if":
        n.adminIf = true;
        scanNeeds(b.blocks, n);
        break;
      case "fsm_if":
      case "fsm_listen":
        n.fsm = true;
        scanNeeds(b.blocks, n);
        break;
      case "fsm_set":
      case "fsm_reset":
        n.fsm = true;
        break;
      case "db_insert":
      case "db_get":
      case "db_update":
      case "db_delete":
        n.db = true;
        break;
    }
  }
}

function mergeNeeds(a: Needs, b: Needs): Needs {
  return {
    inline: a.inline || b.inline,
    replyKb: a.replyKb || b.replyKb,
    removeKb: a.removeKb || b.removeKb,
    reaction: a.reaction || b.reaction,
    ask: a.ask || b.ask,
    http: a.http || b.http,
    delay: a.delay || b.delay,
    adminIf: a.adminIf || b.adminIf,
    fmt: a.fmt || b.fmt,
    sent: a.sent || b.sent,
    db: a.db || b.db,
    fsm: a.fsm || b.fsm,
  };
}

/** aiogram type imports required by the given capabilities. */
function typeImports(n: Needs, opts: { menu: boolean; callbacks: boolean }): string[] {
  const types = ["Message"];
  if (opts.callbacks) types.push("CallbackQuery");
  if (n.inline) types.push("InlineKeyboardButton", "InlineKeyboardMarkup");
  if (n.replyKb) types.push("KeyboardButton", "ReplyKeyboardMarkup");
  if (n.removeKb) types.push("ReplyKeyboardRemove");
  if (n.reaction) types.push("ReactionTypeEmoji");
  if (opts.menu) types.push("BotCommand");
  return types.sort();
}

type Ctx = {
  idents: string[];
  modules: string[];
  names: string[];
};

function gotoLines(target: string, level: number, ctx: Ctx): string[] {
  const i = INDENT.repeat(level);
  const idx = ctx.names.indexOf(target);
  if (idx < 0) return [`${i}pass  # переход к «${target}»: команда не найдена`];
  if (ctx.modules.length > 0) {
    return [`${i}from .${ctx.modules[idx]} import run as _goto`, `${i}await _goto(message)`];
  }
  return [`${i}await run_${ctx.idents[idx]}(message)`];
}

/** One hoisted «message on step» handler: its step, the optional variable and the inner blocks. */
type StepListener = { step: string; variable: string; blocks: Block[]; guards: string[] };

/**
 * Collects every configured step listener of a block tree. `guards` are the enclosing
 * container conditions (outermost first), so a listener nested in «Если админ» keeps that check.
 * Listeners without a step name are disabled together with their subtree.
 */
function collectStepListeners(blocks: Block[], guards: string[], out: StepListener[]): void {
  for (const b of blocks) {
    switch (b.type) {
      case "fsm_listen": {
        const step = b.step.trim();
        if (step.length > 0) {
          out.push({ step, variable: b.variable, blocks: b.blocks, guards });
          collectStepListeners(b.blocks, guards, out);
        }
        break;
      }
      case "admin_if":
        collectStepListeners(b.blocks, [...guards, "is_admin(uid)"], out);
        break;
      case "fsm_if": {
        const step = b.step.trim();
        if (step.length > 0) {
          collectStepListeners(b.blocks, [...guards, `user_step_of(uid) == ${pyStr(step)}`], out);
        }
        break;
      }
    }
  }
}

/** Listeners of a whole flow, in command order. */
function stepListenersOf(flow: Flow): StepListener[] {
  const out: StepListener[] = [];
  for (const c of flow.commands) collectStepListeners(c.blocks, [], out);
  return out;
}

/** Body of a hoisted step listener: uid/uvars, the optional message capture and the guarded blocks. */
function renderListenerBody(l: StepListener, ctx: Ctx): string[] {
  const n = newNeeds();
  scanNeeds(l.blocks, n);
  const level = 1 + l.guards.length;
  const body = [
    ...(l.variable.length > 0
      ? [
          `${INDENT.repeat(level)}uvars[${pyStr(l.variable)}] = message.text or message.caption or ""`,
        ]
      : []),
    ...renderBlocks(l.blocks, level, ctx, n.sent),
  ];
  const lines = [
    `${INDENT}uid = message.from_user.id if message.from_user else 0`,
    `${INDENT}uvars = user_vars_of(uid)`,
    ...(n.sent ? [`${INDENT}sent_msg = None`] : []),
  ];
  for (let g = 0; g < l.guards.length; g++) lines.push(`${INDENT.repeat(1 + g)}if ${l.guards[g]}:`);
  lines.push(...suite(body, level));
  return lines;
}

/** Decorator that fires a listener while the user is on its step. */
function listenerDecorator(step: string): string {
  return `@router.message(lambda m: m.from_user is not None and user_step_of(m.from_user.id) == ${pyStr(step)})`;
}

function renderBlocks(blocks: Block[], level: number, ctx: Ctx, track: boolean): string[] {
  const out: string[] = [];
  for (const b of blocks) out.push(...renderBlock(b, level, ctx, track));
  return out;
}

function renderBlock(b: Block, level: number, ctx: Ctx, track: boolean): string[] {
  const i = INDENT.repeat(level);
  // When pin/delete needs the bot's last message, every send stores it in `sent_msg`.
  const lead = track ? "sent_msg = " : "";
  switch (b.type) {
    case "message":
      return [`${i}${lead}await message.answer(${emitText(b.text)})`];
    case "buttons": {
      if (b.buttons.length === 0) return [`${i}${lead}await message.answer(${emitText(b.text)})`];
      const lines = [
        `${i}${lead}await message.answer(`,
        `${i}${INDENT}${emitText(b.text)},`,
        `${i}${INDENT}reply_markup=InlineKeyboardMarkup(`,
        `${i}${INDENT}${INDENT}inline_keyboard=[`,
      ];
      for (const row of chunk(b.buttons, 2)) {
        const btns = row.map((btn) => {
          const kw =
            btn.kind === "url"
              ? `url=${pyStr(btn.value)}`
              : `callback_data=${pyStr(callbackData(btn))}`;
          return `InlineKeyboardButton(text=${emitText(btn.label)}, ${kw})`;
        });
        lines.push(`${i}${INDENT}${INDENT}${INDENT}[${btns.join(", ")}],`);
      }
      lines.push(`${i}${INDENT}${INDENT}],`, `${i}${INDENT}),`, `${i})`);
      return lines;
    }
    case "reply_keyboard": {
      const lines = [
        `${i}${lead}await message.answer(`,
        `${i}${INDENT}${emitText(b.text)},`,
        `${i}${INDENT}reply_markup=ReplyKeyboardMarkup(`,
        `${i}${INDENT}${INDENT}keyboard=[`,
      ];
      for (const row of b.rows) {
        const btns = row.map((label) => `KeyboardButton(text=${emitText(label)})`);
        lines.push(`${i}${INDENT}${INDENT}${INDENT}[${btns.join(", ")}],`);
      }
      lines.push(
        `${i}${INDENT}${INDENT}],`,
        `${i}${INDENT}${INDENT}resize_keyboard=${b.resize ? "True" : "False"},`,
        `${i}${INDENT}${INDENT}one_time_keyboard=${b.oneTime ? "True" : "False"},`,
      );
      if (b.placeholder.length > 0) {
        lines.push(`${i}${INDENT}${INDENT}input_field_placeholder=${emitText(b.placeholder)},`);
      }
      lines.push(`${i}${INDENT}),`, `${i})`);
      return lines;
    }
    case "remove_keyboard":
      return [
        `${i}${lead}await message.answer(${emitText(b.text)}, reply_markup=ReplyKeyboardRemove())`,
      ];
    case "poll":
      return [
        `${i}${lead}await message.answer_poll(${emitText(b.question)}, [${b.options.map(emitText).join(", ")}])`,
      ];
    case "quiz": {
      const args = [
        emitText(b.question),
        `[${b.options.map(emitText).join(", ")}]`,
        'type="quiz"',
        `correct_option_ids=[${b.correct}]`,
      ];
      if (b.explanation.length > 0) args.push(`explanation=${emitText(b.explanation)}`);
      return [`${i}${lead}await message.answer_poll(${args.join(", ")})`];
    }
    case "reaction":
      return [
        `${i}await message.react([ReactionTypeEmoji(emoji=${pyStr(b.emoji)})], is_big=${b.big ? "True" : "False"})`,
      ];
    case "ask":
      return [
        `${i}${lead}await message.answer(${emitText(b.text)})`,
        `${i}uvars[${pyStr(b.variable)}] = await wait_for_reply(message)`,
      ];
    case "set_variable":
      return [`${i}uvars[${pyStr(b.variable)}] = ${emitText(b.value)}`];
    case "pin_message":
      return [`${i}if sent_msg is not None:`, `${i}${INDENT}await sent_msg.pin()`];
    case "delete_message":
      return b.target === "user"
        ? [`${i}await message.delete()`]
        : [`${i}if sent_msg is not None:`, `${i}${INDENT}await sent_msg.delete()`];
    case "http_request": {
      const args = [pyStr(b.method), emitText(b.url)];
      if (b.body.length > 0) args.push(emitText(b.body));
      const call = `await http_request(${args.join(", ")})`;
      return [b.variable.length > 0 ? `${i}uvars[${pyStr(b.variable)}] = ${call}` : `${i}${call}`];
    }
    case "goto":
      return gotoLines(b.command, level, ctx);
    case "delay":
      return [`${i}await asyncio.sleep(${b.seconds})`];
    case "fsm_set":
      return b.step.trim().length > 0
        ? [`${i}set_user_step(uid, ${pyStr(b.step.trim())})`]
        : [`${i}pass  # укажите шаг диалога`];
    case "fsm_reset":
      return [`${i}clear_user_step(uid)`];
    case "fsm_if": {
      const step = b.step.trim();
      if (step.length === 0) return [`${i}pass  # укажите шаг диалога`];
      return [
        `${i}if user_step_of(uid) == ${pyStr(step)}:`,
        ...suite(renderBlocks(b.blocks, level + 1, ctx, track), level + 1),
      ];
    }
    case "fsm_listen":
      // Hoisted into its own top-level handler by stepListenersOf().
      return [
        b.step.trim().length > 0
          ? `${i}# шаг «${b.step.trim()}»: сообщения обрабатывает отдельный обработчик`
          : `${i}# не указан шаг — обработчик сообщения не добавлен`,
      ];
    case "admin_if":
      return [
        `${i}if is_admin(uid):`,
        ...suite(renderBlocks(b.blocks, level + 1, ctx, track), level + 1),
      ];
    case "db_insert": {
      const vals = b.values.filter((v) => v.column.length > 0);
      if (b.table.length === 0 || vals.length === 0)
        return [`${i}pass  # укажите таблицу и столбцы`];
      const sql = `INSERT INTO "${b.table}" (${vals.map((v) => `"${v.column}"`).join(", ")}) VALUES (${vals.map(() => "?").join(", ")})`;
      return [`${i}db_exec(${pyStr(sql)}, ${pyTuple(vals.map((v) => emitText(v.value)))})`];
    }
    case "db_get": {
      if (b.table.length === 0 || b.variable.length === 0)
        return [`${i}pass  # укажите таблицу и переменную`];
      const conds = b.conditions.filter((c) => c.column.length > 0);
      const sql = `SELECT ${b.column.length > 0 ? `"${b.column}"` : "*"} FROM "${b.table}"${whereSql(conds)}`;
      return [
        `${i}_db_row = db_fetch_one(${pyStr(sql)}, ${pyTuple(conds.map((c) => emitText(c.value)))})`,
        `${i}uvars[${pyStr(b.variable)}] = str(_db_row[0]) if _db_row is not None and _db_row[0] is not None else ""`,
      ];
    }
    case "db_update": {
      const sets = b.values.filter((v) => v.column.length > 0);
      const conds = b.conditions.filter((c) => c.column.length > 0);
      if (b.table.length === 0 || sets.length === 0)
        return [`${i}pass  # укажите таблицу и столбцы`];
      const sql = `UPDATE "${b.table}" SET ${sets.map((v) => `"${v.column}" = ?`).join(", ")}${whereSql(conds)}`;
      const params = [
        ...sets.map((v) => emitText(v.value)),
        ...conds.map((c) => emitText(c.value)),
      ];
      return [`${i}db_exec(${pyStr(sql)}, ${pyTuple(params)})`];
    }
    case "db_delete": {
      if (b.table.length === 0) return [`${i}pass  # укажите таблицу`];
      const conds = b.conditions.filter((c) => c.column.length > 0);
      const sql = `DELETE FROM "${b.table}"${whereSql(conds)}`;
      return [`${i}db_exec(${pyStr(sql)}, ${pyTuple(conds.map((c) => emitText(c.value)))})`];
    }
    case "embed":
    case "set_role":
      // Discord-only blocks never reach Telegram codegen (the palette hides them).
      return [`${i}pass  # блок доступен только в Discord`];
  }
}

function renderRunnerBody(blocks: Block[], level: number, ctx: Ctx): string[] {
  const i = INDENT.repeat(level);
  const n = newNeeds();
  scanNeeds(blocks, n);
  return [
    `${i}uid = message.from_user.id if message.from_user else 0`,
    `${i}uvars = user_vars_of(uid)`,
    ...(n.sent ? [`${i}sent_msg = None`] : []),
    ...renderBlocks(blocks, level, ctx, n.sent),
  ];
}

/** One-line docstring text, safe to embed between triple quotes. */
function docText(s: string): string {
  return s.replace(/"/g, "'").replace(/\s+/g, " ").trim().slice(0, 60);
}

function menuSetup(menu: CommandBlock[]): string[] {
  if (menu.length === 0) return [`${INDENT}await bot.set_my_commands([])`];
  const lines = [`${INDENT}await bot.set_my_commands(`, `${INDENT}${INDENT}[`];
  for (const c of menu) {
    const desc = c.description.trim() || c.name;
    lines.push(
      `${INDENT}${INDENT}${INDENT}BotCommand(command=${pyStr(c.name)}, description=${pyStr(desc)}),`,
    );
  }
  lines.push(`${INDENT}${INDENT}]`, `${INDENT})`);
  return lines;
}

function readme(entry: string, withDb: boolean): string {
  return [
    "# Бот из BotForge",
    "",
    "Код на Python 3.14 + Aiogram 3 + python-dotenv.",
    "",
    "## Запуск",
    "",
    "1. Установите Python 3.14.",
    "2. Создайте окружение: `python -m venv .venv` и активируйте его.",
    "3. Установите зависимости: `pip install -r requirements.txt`.",
    "4. Впишите токен бота (от [@BotFather](https://t.me/BotFather)) в файл `.env`:",
    "   `BOT_TOKEN=`",
    `5. Запустите бота: \`python ${entry}\`.`,
    ...(withDb ? ["   Файл базы данных `bot.db` создастся рядом с кодом при первом запуске."] : []),
    "",
  ].join("\n");
}

const ENV_FILE = ["# Токен бота от @BotFather", "BOT_TOKEN=", ""].join("\n");

function requirements(withHttp: boolean): string {
  const lines = ["aiogram>=3.31,<4", "python-dotenv>=1.0"];
  if (withHttp) lines.push("aiohttp>=3.10");
  return [...lines, ""].join("\n");
}

function pythonFile(doc: string, body: string): string {
  return `"""${doc}"""\n\n${body.trimEnd()}\n`;
}

const STORAGE_BODY = `import asyncio
import re

from aiogram.types import Message

USER_VARS: dict[int, dict[str, str]] = {}
PENDING_REPLIES: dict[int, asyncio.Future[str]] = {}
_VAR_RE = re.compile(r"\\{([a-zA-Z_][a-zA-Z0-9_]*)\\}")


def user_vars_of(user_id: int) -> dict[str, str]:
    return USER_VARS.setdefault(user_id, {})


def fmt(text: str, uvars: dict[str, str]) -> str:
    return _VAR_RE.sub(lambda m: uvars.get(m.group(1), m.group(0)), text)


async def wait_for_reply(message: Message) -> str:
    uid = message.from_user.id if message.from_user else 0
    fut: asyncio.Future[str] = asyncio.get_running_loop().create_future()
    old = PENDING_REPLIES.pop(uid, None)
    if old is not None and not old.done():
        old.set_result("")
    PENDING_REPLIES[uid] = fut
    return await fut`;

/** Dialog step helpers appended to storage.py when the flow uses the FSM blocks. */
const STEP_BODY = `USER_STEPS: dict[int, str] = {}


def user_step_of(user_id: int) -> str:
    return USER_STEPS.get(user_id, "")


def set_user_step(user_id: int, step: str) -> None:
    USER_STEPS[user_id] = step


def clear_user_step(user_id: int) -> None:
    USER_STEPS.pop(user_id, None)`;

const API_BODY = `import aiohttp


async def http_request(method: str, url: str, body: str = "") -> str:
    timeout = aiohttp.ClientTimeout(total=30)
    async with aiohttp.ClientSession(timeout=timeout) as session:
        if method.upper() == "POST":
            async with session.post(
                url,
                data=body.encode("utf-8"),
                headers={"Content-Type": "application/json"},
            ) as resp:
                return await resp.text()
        async with session.get(url) as resp:
            return await resp.text()`;

/** SQLite helpers shared by the multi-style db.py and the single-file bot.py. */
const DB_HELPERS_BODY = `DB_PATH = Path(__file__).with_name("bot.db")


def db_exec(sql: str, params: tuple = ()) -> None:
    conn = sqlite3.connect(DB_PATH)
    try:
        conn.execute(sql, params)
        conn.commit()
    finally:
        conn.close()


def db_fetch_one(sql: str, params: tuple = ()) -> sqlite3.Row | None:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        return conn.execute(sql, params).fetchone()
    finally:
        conn.close()`;

/** `def init_db()` with a CREATE TABLE per table of the flow's DB init blocks. */
function initDbDef(flow: Flow): string[] {
  const lines: string[] = ["def init_db() -> None:"];
  const body: string[] = [];
  for (const b of flow.init) {
    if (b.type !== "db_init") continue;
    for (const t of b.tables) {
      if (t.name.length === 0) continue;
      const cols = t.columns.filter((c) => c.name.length > 0);
      if (cols.length === 0) continue;
      // Every table gets an auto id unless the user declared their own `id` column.
      const decls = [
        ...(cols.some((c) => c.name === "id") ? [] : ['"id" INTEGER PRIMARY KEY AUTOINCREMENT']),
        ...cols.map((c) => `"${c.name}" ${c.type.toUpperCase()}`),
      ];
      const sql = `CREATE TABLE IF NOT EXISTS "${t.name}" (${decls.join(", ")})`;
      body.push(`${INDENT}db_exec(${pyStr(sql)})`);
    }
  }
  return [...lines, ...suite(body, 1)];
}

const COMMON_BODY = `from aiogram import Router
from aiogram.types import CallbackQuery, Message

from storage import PENDING_REPLIES

router = Router()


@router.message(lambda m: m.from_user is not None and m.from_user.id in PENDING_REPLIES)
async def capture_reply(message: Message) -> None:
    uid = message.from_user.id if message.from_user else 0
    fut = PENDING_REPLIES.pop(uid, None)
    if fut is not None and not fut.done():
        fut.set_result(message.text or message.caption or "")


@router.callback_query()
async def on_callback(callback: CallbackQuery) -> None:
    await callback.answer()`;

/** Generates the whole Telegram project as path → content for the chosen layout style. */
function generateTelegramFiles(botName: string, flow: Flow, style: CodeStyle): GeneratedFiles {
  const idents = commandIdents(flow);
  const names = flow.commands.map((c) => c.name);
  const modules = style === "multi" ? idents.map((x) => `h_${x}`) : [];
  const ctx: Ctx = { idents, modules, names };

  const allNeeds = flow.commands
    .map((c) => {
      const n = newNeeds();
      scanNeeds(c.blocks, n);
      return n;
    })
    .reduce(mergeNeeds, newNeeds());

  const hasDbInit = flow.init.some((b) => b.type === "db_init");
  const needsDb = allNeeds.db || hasDbInit;

  const files: GeneratedFiles = {
    ".env": ENV_FILE,
    "requirements.txt": requirements(allNeeds.http),
    "README.md": readme(style === "single" ? "bot.py" : "main.py", needsDb),
  };

  if (style === "single") {
    files["bot.py"] = singleFile(flow, allNeeds, ctx, botName);
    return files;
  }

  files["config.py"] = pythonFile(
    "Настройки бота: токен и администраторы.",
    `import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name(".env"))

BOT_TOKEN = os.getenv("BOT_TOKEN", "")
if not BOT_TOKEN:
    raise SystemExit("Укажите BOT_TOKEN в файле .env")

${adminDict(flow)}


def is_admin(user_id: int) -> bool:
    return user_id in ADMIN_PERMISSIONS`,
  );
  files["storage.py"] = pythonFile(
    "Переменные пользователей и ожидание их ответов.",
    allNeeds.fsm ? `${STORAGE_BODY}\n\n${STEP_BODY}` : STORAGE_BODY,
  );
  if (allNeeds.http) files["api.py"] = pythonFile("HTTP-запросы к внешним API.", API_BODY);
  if (needsDb) {
    files["db.py"] = pythonFile(
      "SQLite: таблицы и данные бота.",
      [
        "import sqlite3",
        "from pathlib import Path",
        "",
        DB_HELPERS_BODY,
        "",
        ...initDbDef(flow),
      ].join("\n"),
    );
  }
  files["handlers/common.py"] = pythonFile(
    "Ответы на кнопки и сбор ответов пользователя.",
    COMMON_BODY,
  );

  const cmdIdx = flow.commands
    .map((c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "command");
  const msgIdx = flow.commands
    .map((c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "message");

  const modNames = [...cmdIdx, ...msgIdx].map((i) => modules[i]!);
  const listeners = stepListenersOf(flow);
  const imports = [
    "from aiogram import Router",
    `from . import ${[...modNames, ...(listeners.length > 0 ? ["steps"] : []), "common"].sort().join(", ")}`,
  ];

  // Handler precedence: commands, then reply capture (common), then step listeners, then triggers.
  const initLines = ["router = Router()"];
  for (const i of cmdIdx) initLines.push(`router.include_router(${modules[i]}.router)`);
  initLines.push("router.include_router(common.router)");
  if (listeners.length > 0) initLines.push("router.include_router(steps.router)");
  for (const i of msgIdx) initLines.push(`router.include_router(${modules[i]}.router)`);
  files["handlers/__init__.py"] = pythonFile(
    "Обработчики бота.",
    [...imports, "", ...initLines].join("\n"),
  );

  for (const i of [...cmdIdx, ...msgIdx]) {
    const cmd = flow.commands[i]!;
    files[`handlers/${modules[i]}.py`] = moduleFile(cmd, ctx);
  }
  if (listeners.length > 0) files["handlers/steps.py"] = stepsModuleFile(listeners, ctx);

  files["main.py"] = pythonFile(
    "Точка входа: запуск бота.",
    mainBody(flow, { menu: hasMenuBlock(flow), fromConfig: true, dbInit: hasDbInit }),
  );
  return files;
}

function moduleFile(cmd: CommandBlock, ctx: Ctx): string {
  const n = newNeeds();
  scanNeeds(cmd.blocks, n);
  const isCmd = cmd.trigger === "command";
  const doc = isCmd ? `Команда /${cmd.name}.` : `Реакция на сообщение «${docText(cmd.name)}».`;

  const lines: string[] = [];
  if (n.delay) lines.push("import asyncio");
  const aiogram = isCmd ? ["Router"] : ["F", "Router"];
  lines.push(`from aiogram import ${aiogram.sort().join(", ")}`);
  if (isCmd) lines.push("from aiogram.filters import Command");
  lines.push(
    `from aiogram.types import ${typeImports(n, { menu: false, callbacks: false }).join(", ")}`,
  );
  lines.push("");
  const local: string[] = [];
  if (n.adminIf) local.push("from config import is_admin");
  if (n.http) local.push("from api import http_request");
  if (n.db) local.push("from db import db_exec, db_fetch_one");
  const fromStorage = ["user_vars_of"];
  if (n.ask) fromStorage.push("wait_for_reply");
  if (n.fmt) fromStorage.push("fmt");
  if (n.fsm) fromStorage.push("user_step_of", "set_user_step", "clear_user_step");
  local.push(`from storage import ${fromStorage.join(", ")}`);
  lines.push(...local.sort());
  lines.push("");
  lines.push("router = Router()");
  lines.push("");
  lines.push("");
  lines.push("async def run(message: Message) -> None:");
  lines.push(...renderRunnerBody(cmd.blocks, 1, ctx));
  lines.push("");
  lines.push("");
  if (isCmd) {
    lines.push(`@router.message(Command(${pyStr(cmd.name)}))`);
    lines.push("async def handle(message: Message) -> None:");
  } else {
    lines.push(`@router.message(F.text == ${pyStr(cmd.name)})`);
    lines.push("async def handle(message: Message) -> None:");
  }
  lines.push(`${INDENT}await run(message)`);

  return pythonFile(doc, lines.join("\n"));
}

/** handlers/steps.py: one router handling messages that arrive while a dialog step is active. */
function stepsModuleFile(listeners: StepListener[], ctx: Ctx): string {
  const n = newNeeds();
  for (const l of listeners) scanNeeds(l.blocks, n);
  const viaAdmin = listeners.some((l) => l.guards.some((g) => g.startsWith("is_admin")));

  const lines: string[] = [];
  if (n.delay) lines.push("import asyncio");
  lines.push("from aiogram import Router");
  lines.push("from aiogram.types import Message");
  lines.push("");
  const local: string[] = [];
  if (viaAdmin || n.adminIf) local.push("from config import is_admin");
  if (n.http) local.push("from api import http_request");
  if (n.db) local.push("from db import db_exec, db_fetch_one");
  const fromStorage = ["user_vars_of", "user_step_of", "set_user_step", "clear_user_step"];
  if (n.ask) fromStorage.push("wait_for_reply");
  if (n.fmt) fromStorage.push("fmt");
  local.push(`from storage import ${fromStorage.join(", ")}`);
  lines.push(...local.sort());
  lines.push("");
  lines.push("router = Router()");
  listeners.forEach((l, li) => {
    lines.push("");
    lines.push("");
    lines.push(listenerDecorator(l.step));
    lines.push(`async def step${li}(message: Message) -> None:`);
    lines.push(...renderListenerBody(l, ctx));
  });

  return pythonFile("Сообщения на шагах диалога.", lines.join("\n"));
}

function mainBody(
  flow: Flow,
  opts: { menu: boolean; fromConfig: boolean; dbInit: boolean },
): string {
  const lines: string[] = [];
  lines.push("import asyncio");
  lines.push("");
  lines.push("from aiogram import Bot, Dispatcher");
  if (opts.menu) lines.push("from aiogram.types import BotCommand");
  lines.push("");
  if (opts.fromConfig) lines.push("from config import BOT_TOKEN");
  if (opts.dbInit) lines.push("from db import init_db");
  lines.push("from handlers import router");
  lines.push("");
  lines.push("dp = Dispatcher()");
  lines.push("dp.include_router(router)");
  lines.push("");
  lines.push("");
  lines.push("async def main() -> None:");
  lines.push(`${INDENT}bot = Bot(BOT_TOKEN)`);
  if (opts.dbInit) lines.push(`${INDENT}init_db()`);
  if (opts.menu) lines.push(...menuSetup(menuCommands(flow)));
  lines.push(`${INDENT}await dp.start_polling(bot)`);
  lines.push("");
  lines.push("");
  lines.push('if __name__ == "__main__":');
  lines.push(`${INDENT}asyncio.run(main())`);
  return lines.join("\n");
}

function singleFile(flow: Flow, allNeeds: Needs, ctx: Ctx, botName: string): string {
  const cmdIdx = flow.commands
    .map((c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "command");
  const msgIdx = flow.commands
    .map((c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "message");
  const hasDbInit = flow.init.some((b) => b.type === "db_init");
  const needsDb = allNeeds.db || hasDbInit;

  const types = typeImports(allNeeds, { menu: hasMenuBlock(flow), callbacks: true });
  const aiogram = ["Bot", "Dispatcher", "Router"];
  if (msgIdx.length > 0) aiogram.push("F");

  const lines: string[] = [];
  lines.push("import asyncio");
  lines.push("import os");
  lines.push("import re");
  if (needsDb) lines.push("import sqlite3");
  lines.push("from pathlib import Path");
  lines.push("");
  if (allNeeds.http) lines.push("import aiohttp");
  lines.push(`from aiogram import ${aiogram.sort().join(", ")}`);
  if (cmdIdx.length > 0) lines.push("from aiogram.filters import Command");
  lines.push(`from aiogram.types import ${types.join(", ")}`);
  lines.push("from dotenv import load_dotenv");
  lines.push("");
  lines.push('load_dotenv(Path(__file__).with_name(".env"))');
  lines.push("");
  lines.push('BOT_TOKEN = os.getenv("BOT_TOKEN", "")');
  lines.push("if not BOT_TOKEN:");
  lines.push(`${INDENT}raise SystemExit("Укажите BOT_TOKEN в файле .env")`);
  lines.push("");
  lines.push(adminDict(flow));
  lines.push("");
  lines.push("USER_VARS: dict[int, dict[str, str]] = {}");
  lines.push("PENDING_REPLIES: dict[int, asyncio.Future[str]] = {}");
  lines.push("");
  lines.push("");
  lines.push("def is_admin(user_id: int) -> bool:");
  lines.push(`${INDENT}return user_id in ADMIN_PERMISSIONS`);
  lines.push("");
  lines.push("");
  lines.push("def user_vars_of(user_id: int) -> dict[str, str]:");
  lines.push(`${INDENT}return USER_VARS.setdefault(user_id, {})`);
  if (allNeeds.fsm) {
    lines.push("");
    lines.push("");
    lines.push("USER_STEPS: dict[int, str] = {}");
    lines.push("");
    lines.push("");
    lines.push("def user_step_of(user_id: int) -> str:");
    lines.push(`${INDENT}return USER_STEPS.get(user_id, "")`);
    lines.push("");
    lines.push("");
    lines.push("def set_user_step(user_id: int, step: str) -> None:");
    lines.push(`${INDENT}USER_STEPS[user_id] = step`);
    lines.push("");
    lines.push("");
    lines.push("def clear_user_step(user_id: int) -> None:");
    lines.push(`${INDENT}USER_STEPS.pop(user_id, None)`);
  }
  lines.push("");
  lines.push("");
  lines.push("async def wait_for_reply(message: Message) -> str:");
  lines.push(`${INDENT}uid = message.from_user.id if message.from_user else 0`);
  lines.push(`${INDENT}fut: asyncio.Future[str] = asyncio.get_running_loop().create_future()`);
  lines.push(`${INDENT}old = PENDING_REPLIES.pop(uid, None)`);
  lines.push(`${INDENT}if old is not None and not old.done():`);
  lines.push(`${INDENT}${INDENT}old.set_result("")`);
  lines.push(`${INDENT}PENDING_REPLIES[uid] = fut`);
  lines.push(`${INDENT}return await fut`);
  lines.push("");
  lines.push("");
  lines.push('_VAR_RE = re.compile(r"\\{([a-zA-Z_][a-zA-Z0-9_]*)\\}")');
  lines.push("");
  lines.push("");
  lines.push("def fmt(text: str, uvars: dict[str, str]) -> str:");
  lines.push(`${INDENT}return _VAR_RE.sub(lambda m: uvars.get(m.group(1), m.group(0)), text)`);
  if (allNeeds.http) {
    lines.push("");
    lines.push("");
    // API_BODY minus its `import aiohttp` header: the def and its body.
    for (const l of API_BODY.split("\n").slice(3)) lines.push(l);
  }
  if (needsDb) {
    lines.push("");
    lines.push("");
    for (const l of DB_HELPERS_BODY.split("\n")) lines.push(l);
    if (hasDbInit) {
      lines.push("");
      lines.push("");
      lines.push(...initDbDef(flow));
    }
  }
  lines.push("");
  lines.push("");
  lines.push("dp = Dispatcher()");
  lines.push("router = Router()");

  // Handler precedence: commands, then reply capture, then message triggers.
  const emitPair = (i: number) => {
    const cmd = flow.commands[i]!;
    lines.push("");
    lines.push("");
    lines.push(
      `# ${cmd.trigger === "command" ? `Команда /${cmd.name}` : `Реакция на «${docText(cmd.name)}»`}`,
    );
    lines.push(`async def run_${ctx.idents[i]}(message: Message) -> None:`);
    lines.push(...renderRunnerBody(cmd.blocks, 1, ctx));
    lines.push("");
    lines.push("");
    if (cmd.trigger === "command") {
      lines.push(`@router.message(Command(${pyStr(cmd.name)}))`);
    } else {
      lines.push(`@router.message(F.text == ${pyStr(cmd.name)})`);
    }
    lines.push(`async def on_${ctx.idents[i]}(message: Message) -> None:`);
    lines.push(`${INDENT}await run_${ctx.idents[i]}(message)`);
  };

  for (const i of cmdIdx) emitPair(i);

  lines.push("");
  lines.push("");
  lines.push("# Ответы на кнопки и сбор ответов пользователя");
  lines.push(
    "@router.message(lambda m: m.from_user is not None and m.from_user.id in PENDING_REPLIES)",
  );
  lines.push("async def capture_reply(message: Message) -> None:");
  lines.push(`${INDENT}uid = message.from_user.id if message.from_user else 0`);
  lines.push(`${INDENT}fut = PENDING_REPLIES.pop(uid, None)`);
  lines.push(`${INDENT}if fut is not None and not fut.done():`);
  lines.push(`${INDENT}${INDENT}fut.set_result(message.text or message.caption or "")`);
  lines.push("");
  lines.push("");
  lines.push("@router.callback_query()");
  lines.push("async def on_callback(callback: CallbackQuery) -> None:");
  lines.push(`${INDENT}await callback.answer()`);

  // Step listeners run after the reply capture and before the exact-text message triggers.
  const listeners = stepListenersOf(flow);
  if (listeners.length > 0) {
    lines.push("");
    lines.push("");
    lines.push("# Сообщения на шагах диалога");
    listeners.forEach((l, li) => {
      lines.push("");
      lines.push("");
      lines.push(listenerDecorator(l.step));
      lines.push(`async def on_dialog_step${li}(message: Message) -> None:`);
      lines.push(...renderListenerBody(l, ctx));
    });
  }

  for (const i of msgIdx) emitPair(i);

  lines.push("");
  lines.push("");
  lines.push("dp.include_router(router)");
  lines.push("");
  lines.push("");
  lines.push("async def main() -> None:");
  lines.push(`${INDENT}bot = Bot(BOT_TOKEN)`);
  if (hasDbInit) lines.push(`${INDENT}init_db()`);
  if (hasMenuBlock(flow)) lines.push(...menuSetup(menuCommands(flow)));
  lines.push(`${INDENT}await dp.start_polling(bot)`);
  lines.push("");
  lines.push("");
  lines.push('if __name__ == "__main__":');
  lines.push(`${INDENT}asyncio.run(main())`);

  return pythonFile(`Telegram-бот «${docText(botName)}», собранный в BotForge.`, lines.join("\n"));
}

const DISCORD_POLL_EMOJIS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];

const DISCORD_ENV_FILE = [
  "# Токен Discord-бота из Discord Developer Portal",
  "DISCORD_TOKEN=",
  "",
].join("\n");

function discordRequirements(withHttp: boolean): string {
  const lines = ["discord.py>=2.3.0,<3.0.0", "python-dotenv>=1.0.0"];
  if (withHttp) lines.push("aiohttp>=3.10.0");
  return [...lines, ""].join("\n");
}

function discordReadme(entry: string, withDb: boolean): string {
  return [
    "# Discord-бот из BotForge",
    "",
    "Код на Python 3 + discord.py + python-dotenv.",
    "",
    "## Настройка и запуск",
    "",
    "1. Создайте бота в [Discord Developer Portal](https://discord.com/developers/applications):",
    "   - Создайте приложение (**New Application**), перейдите в раздел **Bot**.",
    "   - Нажмите **Reset Token** и скопируйте токен.",
    "   - В блоке **Privileged Gateway Intents** обязательно включите **Message Content Intent**.",
    "2. Добавьте бота на свой сервер через **OAuth2 → URL Generator**:",
    "   - Выберите область `bot`.",
    "   - Выберите права (`Send Messages`, `Embed Links`, `Add Reactions`, `Manage Roles` и др.).",
    "   - Откройте сгенерированную ссылку в браузере и добавьте бота на сервер.",
    "3. Установите зависимости: `pip install -r requirements.txt`.",
    "4. Впишите токен бота в файл `.env`:",
    "   `DISCORD_TOKEN=ваш_токен`",
    `5. Запустите бота: \`python ${entry}\`.`,
    ...(withDb ? ["   Файл базы данных `bot.db` создастся рядом с кодом при первом запуске."] : []),
    "",
  ].join("\n");
}

const DISCORD_BUTTONS_BODY = `def make_buttons_view(buttons_data: list[tuple[str, str, str]]) -> discord.ui.View:
    view = discord.ui.View(timeout=None)
    for label, kind, val in buttons_data:
        if kind == "url":
            view.add_item(discord.ui.Button(label=label, url=val))
        else:
            btn = discord.ui.Button(
                label=label,
                style=discord.ButtonStyle.primary,
                custom_id=(val or label)[:100],
            )

            async def _cb(interaction: discord.Interaction) -> None:
                await interaction.response.defer()

            btn.callback = _cb
            view.add_item(btn)
    return view`;

const DISCORD_STORAGE_BODY = `import asyncio
import re

import discord

USER_VARS: dict[int, dict[str, str]] = {}
PENDING_REPLIES: dict[int, asyncio.Future[str]] = {}
_VAR_RE = re.compile(r"\\{([a-zA-Z_][a-zA-Z0-9_]*)\\}")


def user_vars_of(user_id: int) -> dict[str, str]:
    return USER_VARS.setdefault(user_id, {})


def fmt(text: str, uvars: dict[str, str]) -> str:
    return _VAR_RE.sub(lambda m: uvars.get(m.group(1), m.group(0)), text)


async def wait_for_reply(message: discord.Message) -> str:
    uid = message.author.id
    fut: asyncio.Future[str] = asyncio.get_running_loop().create_future()
    old = PENDING_REPLIES.pop(uid, None)
    if old is not None and not old.done():
        old.set_result("")
    PENDING_REPLIES[uid] = fut
    return await fut`;

type DiscordNeeds = {
  http: boolean;
  delay: boolean;
  adminIf: boolean;
  fmt: boolean;
  sent: boolean;
  buttons: boolean;
  ask: boolean;
  poll: boolean;
  reaction: boolean;
  setRole: boolean;
  embed: boolean;
  db: boolean;
};

function newDiscordNeeds(): DiscordNeeds {
  return {
    http: false,
    delay: false,
    adminIf: false,
    fmt: false,
    sent: false,
    buttons: false,
    ask: false,
    poll: false,
    reaction: false,
    setRole: false,
    embed: false,
    db: false,
  };
}

function scanDiscordNeeds(blocks: Block[], n: DiscordNeeds): void {
  for (const b of blocks) {
    if (blockTexts(b).some(hasVarRef)) n.fmt = true;
    switch (b.type) {
      case "buttons":
        if (b.buttons.length > 0) n.buttons = true;
        break;
      case "poll":
        n.poll = true;
        break;
      case "reaction":
        n.reaction = true;
        break;
      case "ask":
        n.ask = true;
        break;
      case "http_request":
        n.http = true;
        break;
      case "delay":
        n.delay = true;
        break;
      case "pin_message":
        n.sent = true;
        break;
      case "delete_message":
        if (b.target === "bot_last") n.sent = true;
        break;
      case "admin_if":
        n.adminIf = true;
        scanDiscordNeeds(b.blocks, n);
        break;
      case "set_role":
        n.setRole = true;
        break;
      case "embed":
        n.embed = true;
        break;
      case "db_insert":
      case "db_get":
      case "db_update":
      case "db_delete":
        n.db = true;
        break;
    }
  }
}

function mergeDiscordNeeds(a: DiscordNeeds, b: DiscordNeeds): DiscordNeeds {
  return {
    http: a.http || b.http,
    delay: a.delay || b.delay,
    adminIf: a.adminIf || b.adminIf,
    fmt: a.fmt || b.fmt,
    sent: a.sent || b.sent,
    buttons: a.buttons || b.buttons,
    ask: a.ask || b.ask,
    poll: a.poll || b.poll,
    reaction: a.reaction || b.reaction,
    setRole: a.setRole || b.setRole,
    embed: a.embed || b.embed,
    db: a.db || b.db,
  };
}

function renderDiscordBlocks(blocks: Block[], level: number, ctx: Ctx, track: boolean): string[] {
  const out: string[] = [];
  for (const b of blocks) out.push(...renderDiscordBlock(b, level, ctx, track));
  return out;
}

function renderDiscordBlock(b: Block, level: number, ctx: Ctx, track: boolean): string[] {
  const i = INDENT.repeat(level);
  const lead = track ? "sent_msg = " : "";
  switch (b.type) {
    case "message":
      return [`${i}${lead}await message.channel.send(${emitText(b.text)})`];
    case "buttons": {
      if (b.buttons.length === 0)
        return [`${i}${lead}await message.channel.send(${emitText(b.text)})`];
      const tuples = b.buttons.map(
        (btn) => `(${emitText(btn.label)}, ${pyStr(btn.kind)}, ${pyStr(btn.value)})`,
      );
      return [
        `${i}${lead}await message.channel.send(`,
        `${i}${INDENT}${emitText(b.text)},`,
        `${i}${INDENT}view=make_buttons_view([${tuples.join(", ")}]),`,
        `${i})`,
      ];
    }
    case "embed": {
      const parts: string[] = [];
      if (b.title) parts.push(`title=${emitText(b.title)}`);
      if (b.description) parts.push(`description=${emitText(b.description)}`);
      if (b.color) {
        const hex = b.color.replace(/^#/, "");
        parts.push(`color=0x${hex}`);
      }
      if (!b.title && !b.description) {
        parts.push('description="\\u200b"');
      }
      return [
        `${i}${lead}await message.channel.send(`,
        `${i}${INDENT}embed=discord.Embed(${parts.join(", ")}),`,
        `${i})`,
      ];
    }
    case "set_role": {
      const roleIdNum = b.roleId.replace(/\D/g, "");
      const actionMethod = b.action === "give" ? "add_roles" : "remove_roles";
      if (!roleIdNum) return [`${i}pass  # укажите ID роли`];
      return [
        `${i}if message.guild is not None and isinstance(message.author, discord.Member):`,
        `${i}${INDENT}_role = message.guild.get_role(${roleIdNum})`,
        `${i}${INDENT}if _role is not None:`,
        `${i}${INDENT}${INDENT}try:`,
        `${i}${INDENT}${INDENT}${INDENT}await message.author.${actionMethod}(_role)`,
        `${i}${INDENT}${INDENT}except discord.DiscordException:`,
        `${i}${INDENT}${INDENT}${INDENT}pass`,
      ];
    }
    case "poll": {
      const lines = [
        `${i}_poll_lines = [f"📊 **{${emitText(b.question)}}**\\n"]`,
        ...b.options.map(
          (opt, idx) =>
            `${i}_poll_lines.append(f"${DISCORD_POLL_EMOJIS[idx] ?? "▪️"} {${emitText(opt)}}")`,
        ),
      ];
      const targetMsg = track ? "sent_msg" : "_poll_msg";
      lines.push(`${i}${targetMsg} = await message.channel.send("\\n".join(_poll_lines))`);
      for (let idx = 0; idx < b.options.length; idx++) {
        const em = DISCORD_POLL_EMOJIS[idx] ?? "▪️";
        lines.push(
          `${i}try:`,
          `${i}${INDENT}await ${targetMsg}.add_reaction(${pyStr(em)})`,
          `${i}except discord.DiscordException:`,
          `${i}${INDENT}pass`,
        );
      }
      return lines;
    }
    case "quiz":
    case "reply_keyboard":
    case "remove_keyboard":
      return [`${i}pass  # блок не поддерживается в Discord`];
    case "reaction":
      return [
        `${i}try:`,
        `${i}${INDENT}await message.add_reaction(${pyStr(b.emoji)})`,
        `${i}except discord.DiscordException:`,
        `${i}${INDENT}pass`,
      ];
    case "ask":
      return [
        `${i}${lead}await message.channel.send(${emitText(b.text)})`,
        `${i}uvars[${pyStr(b.variable)}] = await wait_for_reply(message)`,
      ];
    case "set_variable":
      return [`${i}uvars[${pyStr(b.variable)}] = ${emitText(b.value)}`];
    case "pin_message":
      return [
        `${i}try:`,
        `${i}${INDENT}if sent_msg is not None:`,
        `${i}${INDENT}${INDENT}await sent_msg.pin()`,
        `${i}except discord.DiscordException:`,
        `${i}${INDENT}pass`,
      ];
    case "delete_message":
      return b.target === "user"
        ? [
            `${i}try:`,
            `${i}${INDENT}await message.delete()`,
            `${i}except discord.DiscordException:`,
            `${i}${INDENT}pass`,
          ]
        : [
            `${i}try:`,
            `${i}${INDENT}if sent_msg is not None:`,
            `${i}${INDENT}${INDENT}await sent_msg.delete()`,
            `${i}except discord.DiscordException:`,
            `${i}${INDENT}pass`,
          ];
    case "http_request": {
      const args = [pyStr(b.method), emitText(b.url)];
      if (b.body.length > 0) args.push(emitText(b.body));
      const call = `await http_request(${args.join(", ")})`;
      return [b.variable.length > 0 ? `${i}uvars[${pyStr(b.variable)}] = ${call}` : `${i}${call}`];
    }
    case "goto":
      return gotoLines(b.command, level, ctx);
    case "delay":
      return [`${i}await asyncio.sleep(${b.seconds})`];
    case "fsm_set":
    case "fsm_reset":
    case "fsm_if":
    case "fsm_listen":
      return [`${i}pass  # блок не поддерживается в Discord`];
    case "admin_if":
      return [
        `${i}if is_admin(uid):`,
        ...suite(renderDiscordBlocks(b.blocks, level + 1, ctx, track), level + 1),
      ];
    case "db_insert": {
      const vals = b.values.filter((v) => v.column.length > 0);
      if (b.table.length === 0 || vals.length === 0)
        return [`${i}pass  # укажите таблицу и столбцы`];
      const sql = `INSERT INTO "${b.table}" (${vals.map((v) => `"${v.column}"`).join(", ")}) VALUES (${vals.map(() => "?").join(", ")})`;
      return [`${i}db_exec(${pyStr(sql)}, ${pyTuple(vals.map((v) => emitText(v.value)))})`];
    }
    case "db_get": {
      if (b.table.length === 0 || b.variable.length === 0)
        return [`${i}pass  # укажите таблицу и переменную`];
      const conds = b.conditions.filter((c) => c.column.length > 0);
      const sql = `SELECT ${b.column.length > 0 ? `"${b.column}"` : "*"} FROM "${b.table}"${whereSql(conds)}`;
      return [
        `${i}_db_row = db_fetch_one(${pyStr(sql)}, ${pyTuple(conds.map((c) => emitText(c.value)))})`,
        `${i}uvars[${pyStr(b.variable)}] = str(_db_row[0]) if _db_row is not None and _db_row[0] is not None else ""`,
      ];
    }
    case "db_update": {
      const sets = b.values.filter((v) => v.column.length > 0);
      const conds = b.conditions.filter((c) => c.column.length > 0);
      if (b.table.length === 0 || sets.length === 0)
        return [`${i}pass  # укажите таблицу и столбцы`];
      const sql = `UPDATE "${b.table}" SET ${sets.map((v) => `"${v.column}" = ?`).join(", ")}${whereSql(conds)}`;
      const params = [
        ...sets.map((v) => emitText(v.value)),
        ...conds.map((c) => emitText(c.value)),
      ];
      return [`${i}db_exec(${pyStr(sql)}, ${pyTuple(params)})`];
    }
    case "db_delete": {
      if (b.table.length === 0) return [`${i}pass  # укажите таблицу`];
      const conds = b.conditions.filter((c) => c.column.length > 0);
      const sql = `DELETE FROM "${b.table}"${whereSql(conds)}`;
      return [`${i}db_exec(${pyStr(sql)}, ${pyTuple(conds.map((c) => emitText(c.value)))})`];
    }
  }
}

function renderDiscordRunnerBody(blocks: Block[], level: number, ctx: Ctx): string[] {
  const i = INDENT.repeat(level);
  const n = newDiscordNeeds();
  scanDiscordNeeds(blocks, n);
  return [
    `${i}uid = message.author.id`,
    `${i}uvars = user_vars_of(uid)`,
    ...(n.sent ? [`${i}sent_msg = None`] : []),
    ...renderDiscordBlocks(blocks, level, ctx, n.sent),
  ];
}

function singleFileDiscord(flow: Flow, allNeeds: DiscordNeeds, ctx: Ctx, botName: string): string {
  const hasDbInit = flow.init.some((b) => b.type === "db_init");
  const needsDb = allNeeds.db || hasDbInit;
  const cmdIdx = flow.commands
    .map((c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "command");
  const msgIdx = flow.commands
    .map((c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "message");

  const lines: string[] = [];
  lines.push("import asyncio");
  lines.push("import os");
  lines.push("import re");
  if (needsDb) lines.push("import sqlite3");
  lines.push("from pathlib import Path");
  lines.push("");
  if (allNeeds.http) lines.push("import aiohttp");
  lines.push("import discord");
  lines.push("from discord.ext import commands");
  lines.push("from dotenv import load_dotenv");
  lines.push("");
  lines.push('load_dotenv(Path(__file__).with_name(".env"))');
  lines.push("");
  lines.push('DISCORD_TOKEN = os.getenv("DISCORD_TOKEN", "")');
  lines.push("if not DISCORD_TOKEN:");
  lines.push(`${INDENT}raise SystemExit("Укажите DISCORD_TOKEN в файле .env")`);
  lines.push("");
  lines.push(adminDict(flow));
  lines.push("");
  lines.push("USER_VARS: dict[int, dict[str, str]] = {}");
  lines.push("PENDING_REPLIES: dict[int, asyncio.Future[str]] = {}");
  lines.push("");
  lines.push("");
  lines.push("def is_admin(user_id: int) -> bool:");
  lines.push(`${INDENT}return user_id in ADMIN_PERMISSIONS`);
  lines.push("");
  lines.push("");
  lines.push("def user_vars_of(user_id: int) -> dict[str, str]:");
  lines.push(`${INDENT}return USER_VARS.setdefault(user_id, {})`);
  lines.push("");
  lines.push("");
  lines.push("async def wait_for_reply(message: discord.Message) -> str:");
  lines.push(`${INDENT}uid = message.author.id`);
  lines.push(`${INDENT}fut: asyncio.Future[str] = asyncio.get_running_loop().create_future()`);
  lines.push(`${INDENT}old = PENDING_REPLIES.pop(uid, None)`);
  lines.push(`${INDENT}if old is not None and not old.done():`);
  lines.push(`${INDENT}${INDENT}old.set_result("")`);
  lines.push(`${INDENT}PENDING_REPLIES[uid] = fut`);
  lines.push(`${INDENT}return await fut`);
  lines.push("");
  lines.push("");
  lines.push('_VAR_RE = re.compile(r"\\{([a-zA-Z_][a-zA-Z0-9_]*)\\}")');
  lines.push("");
  lines.push("");
  lines.push("def fmt(text: str, uvars: dict[str, str]) -> str:");
  lines.push(`${INDENT}return _VAR_RE.sub(lambda m: uvars.get(m.group(1), m.group(0)), text)`);

  if (allNeeds.buttons) {
    lines.push("");
    lines.push("");
    for (const l of DISCORD_BUTTONS_BODY.split("\n")) lines.push(l);
  }

  if (allNeeds.http) {
    lines.push("");
    lines.push("");
    for (const l of API_BODY.split("\n").slice(3)) lines.push(l);
  }

  if (needsDb) {
    lines.push("");
    lines.push("");
    for (const l of DB_HELPERS_BODY.split("\n")) lines.push(l);
    if (hasDbInit) {
      lines.push("");
      lines.push("");
      lines.push(...initDbDef(flow));
    }
  }

  lines.push("");
  lines.push("");
  lines.push("intents = discord.Intents.default()");
  lines.push("intents.message_content = True");
  lines.push('bot = commands.Bot(command_prefix=["!", "/"], intents=intents, help_command=None)');

  for (const i of [...cmdIdx, ...msgIdx]) {
    const cmd = flow.commands[i]!;
    lines.push("");
    lines.push("");
    lines.push(
      `# ${cmd.trigger === "command" ? `Команда /${cmd.name}` : `Реакция на «${docText(cmd.name)}»`}`,
    );
    lines.push(`async def run_${ctx.idents[i]}(message: discord.Message) -> None:`);
    lines.push(...renderDiscordRunnerBody(cmd.blocks, 1, ctx));
  }

  for (const i of cmdIdx) {
    const cmd = flow.commands[i]!;
    lines.push("");
    lines.push("");
    lines.push(`@bot.command(name=${pyStr(cmd.name)})`);
    lines.push(`async def cmd_${ctx.idents[i]}(ctx: commands.Context) -> None:`);
    lines.push(`${INDENT}await run_${ctx.idents[i]}(ctx.message)`);
  }

  lines.push("");
  lines.push("");
  lines.push("@bot.event");
  lines.push("async def on_message(message: discord.Message) -> None:");
  lines.push(`${INDENT}if message.author.bot:`);
  lines.push(`${INDENT}${INDENT}return`);
  lines.push("");
  lines.push(`${INDENT}uid = message.author.id`);
  lines.push(`${INDENT}fut = PENDING_REPLIES.pop(uid, None)`);
  lines.push(`${INDENT}if fut is not None and not fut.done():`);
  lines.push(`${INDENT}${INDENT}fut.set_result(message.content or "")`);
  lines.push(`${INDENT}${INDENT}return`);

  for (const i of msgIdx) {
    const cmd = flow.commands[i]!;
    lines.push("");
    lines.push(`${INDENT}if message.content == ${pyStr(cmd.name)}:`);
    lines.push(`${INDENT}${INDENT}await run_${ctx.idents[i]}(message)`);
    lines.push(`${INDENT}${INDENT}return`);
  }

  lines.push("");
  lines.push(`${INDENT}await bot.process_commands(message)`);

  lines.push("");
  lines.push("");
  lines.push("@bot.event");
  lines.push("async def on_ready() -> None:");
  lines.push(`${INDENT}print(f"Бот {bot.user} успешно запущен!")`);

  lines.push("");
  lines.push("");
  lines.push("def main() -> None:");
  if (hasDbInit) lines.push(`${INDENT}init_db()`);
  lines.push(`${INDENT}bot.run(DISCORD_TOKEN)`);
  lines.push("");
  lines.push("");
  lines.push('if __name__ == "__main__":');
  lines.push(`${INDENT}main()`);

  return pythonFile(`Discord-бот «${docText(botName)}», собранный в BotForge.`, lines.join("\n"));
}

function discordModuleFile(cmd: CommandBlock, ctx: Ctx): string {
  const n = newDiscordNeeds();
  scanDiscordNeeds(cmd.blocks, n);
  const isCmd = cmd.trigger === "command";
  const doc = isCmd ? `Команда /${cmd.name}.` : `Реакция на сообщение «${docText(cmd.name)}».`;

  const lines: string[] = [];
  if (n.delay) lines.push("import asyncio");
  lines.push("import discord");
  lines.push("");
  const local: string[] = [];
  if (n.adminIf) local.push("from config import is_admin");
  if (n.http) local.push("from api import http_request");
  if (n.db) local.push("from db import db_exec, db_fetch_one");
  const fromStorage = ["user_vars_of"];
  if (n.ask) fromStorage.push("wait_for_reply");
  if (n.fmt) fromStorage.push("fmt");
  if (n.buttons) fromStorage.push("make_buttons_view");
  local.push(`from storage import ${fromStorage.sort().join(", ")}`);
  lines.push(...local.sort());
  lines.push("");
  lines.push("");
  lines.push("async def run(message: discord.Message) -> None:");
  lines.push(...renderDiscordRunnerBody(cmd.blocks, 1, ctx));

  return pythonFile(doc, lines.join("\n"));
}

function generateDiscordFiles(botName: string, flow: Flow, style: CodeStyle): GeneratedFiles {
  const idents = commandIdents(flow);
  const names = flow.commands.map((c) => c.name);
  const modules = style === "multi" ? idents.map((x) => `h_${x}`) : [];
  const ctx: Ctx = { idents, modules, names };

  const allNeeds = flow.commands
    .map((c) => {
      const n = newDiscordNeeds();
      scanDiscordNeeds(c.blocks, n);
      return n;
    })
    .reduce(mergeDiscordNeeds, newDiscordNeeds());

  const hasDbInit = flow.init.some((b) => b.type === "db_init");
  const needsDb = allNeeds.db || hasDbInit;

  const files: GeneratedFiles = {
    ".env": DISCORD_ENV_FILE,
    "requirements.txt": discordRequirements(allNeeds.http),
    "README.md": discordReadme(style === "single" ? "bot.py" : "main.py", needsDb),
  };

  if (style === "single") {
    files["bot.py"] = singleFileDiscord(flow, allNeeds, ctx, botName);
    return files;
  }

  files["config.py"] = pythonFile(
    "Настройки бота: токен и администраторы.",
    `import os
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name(".env"))

DISCORD_TOKEN = os.getenv("DISCORD_TOKEN", "")
if not DISCORD_TOKEN:
    raise SystemExit("Укажите DISCORD_TOKEN в файле .env")

${adminDict(flow)}


def is_admin(user_id: int) -> bool:
    return user_id in ADMIN_PERMISSIONS`,
  );

  const storageParts = [DISCORD_STORAGE_BODY];
  if (allNeeds.buttons) {
    storageParts.push(DISCORD_BUTTONS_BODY);
  }
  files["storage.py"] = pythonFile(
    "Переменные пользователей и ожидание их ответов.",
    storageParts.join("\n\n"),
  );

  if (allNeeds.http) files["api.py"] = pythonFile("HTTP-запросы к внешним API.", API_BODY);
  if (needsDb) {
    files["db.py"] = pythonFile(
      "SQLite: таблицы и данные бота.",
      [
        "import sqlite3",
        "from pathlib import Path",
        "",
        DB_HELPERS_BODY,
        "",
        ...initDbDef(flow),
      ].join("\n"),
    );
  }

  const cmdIdx = flow.commands
    .map((c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "command");
  const msgIdx = flow.commands
    .map((c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "message");

  for (const i of [...cmdIdx, ...msgIdx]) {
    const cmd = flow.commands[i]!;
    files[`handlers/${modules[i]}.py`] = discordModuleFile(cmd, ctx);
  }

  const modNames = [...cmdIdx, ...msgIdx].map((i) => modules[i]!);
  const hLines: string[] = [
    "import discord",
    "from discord.ext import commands",
    "from storage import PENDING_REPLIES",
    `from . import ${[...new Set(modNames)].sort().join(", ")}`,
    "",
    "",
    "def setup_handlers(bot: commands.Bot) -> None:",
  ];
  for (const i of cmdIdx) {
    const cmd = flow.commands[i]!;
    hLines.push(
      `${INDENT}@bot.command(name=${pyStr(cmd.name)})`,
      `${INDENT}async def cmd_${idents[i]}(ctx: commands.Context) -> None:`,
      `${INDENT}${INDENT}await ${modules[i]}.run(ctx.message)`,
      "",
    );
  }
  hLines.push(
    `${INDENT}@bot.event`,
    `${INDENT}async def on_message(message: discord.Message) -> None:`,
    `${INDENT}${INDENT}if message.author.bot:`,
    `${INDENT}${INDENT}${INDENT}return`,
    "",
    `${INDENT}${INDENT}uid = message.author.id`,
    `${INDENT}${INDENT}fut = PENDING_REPLIES.pop(uid, None)`,
    `${INDENT}${INDENT}if fut is not None and not fut.done():`,
    `${INDENT}${INDENT}${INDENT}fut.set_result(message.content or "")`,
    `${INDENT}${INDENT}${INDENT}return`,
  );
  for (const i of msgIdx) {
    const cmd = flow.commands[i]!;
    hLines.push(
      "",
      `${INDENT}${INDENT}if message.content == ${pyStr(cmd.name)}:`,
      `${INDENT}${INDENT}${INDENT}await ${modules[i]}.run(message)`,
      `${INDENT}${INDENT}${INDENT}return`,
    );
  }
  hLines.push("", `${INDENT}${INDENT}await bot.process_commands(message)`);
  files["handlers/__init__.py"] = pythonFile("Обработчики бота.", hLines.join("\n"));

  const mainLines = [
    "import discord",
    "from discord.ext import commands",
    "",
    "import config",
    "from handlers import setup_handlers",
    ...(hasDbInit ? ["from db import init_db"] : []),
    "",
    "intents = discord.Intents.default()",
    "intents.message_content = True",
    'bot = commands.Bot(command_prefix=["!", "/"], intents=intents, help_command=None)',
    "",
    "",
    "@bot.event",
    "async def on_ready() -> None:",
    `${INDENT}print(f"Бот {bot.user} успешно запущен!")`,
    "",
    "",
    "setup_handlers(bot)",
    "",
    "",
    "def main() -> None:",
    ...(hasDbInit ? [`${INDENT}init_db()`] : []),
    `${INDENT}bot.run(config.DISCORD_TOKEN)`,
    "",
    "",
    'if __name__ == "__main__":',
    `${INDENT}main()`,
  ];
  files["main.py"] = pythonFile("Точка входа: запуск бота.", mainLines.join("\n"));

  return files;
}

/** Generates the whole project as path → content for the chosen platform and layout style. */
export function generateBotFiles(
  botName: string,
  flow: Flow,
  style: CodeStyle,
  platform: Platform = "telegram",
): GeneratedFiles {
  if (platform === "discord") {
    return generateDiscordFiles(botName, flow, style);
  }
  return generateTelegramFiles(botName, flow, style);
}

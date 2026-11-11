import type { Block, CommandBlock, Flow, InlineButton } from "./flow";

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

/** Indented suite body; adds `pass` when the body holds no statement. */
function suite(lines: string[]): string[] {
  const hasStmt = lines.some((l) => {
    const t = l.trim();
    return t.length > 0 && !t.startsWith("#");
  });
  return hasStmt ? lines : [...lines, `${INDENT}pass`];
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
    case "admin_if":
      return [
        `${i}if is_admin(uid):`,
        ...suite(renderBlocks(b.blocks, level + 1, ctx, track)).map((l) => l),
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
  return [...lines, ...suite(body)];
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

/** Generates the whole project as path → content for the chosen layout style. */
export function generateBotFiles(botName: string, flow: Flow, style: CodeStyle): GeneratedFiles {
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
  files["storage.py"] = pythonFile("Переменные пользователей и ожидание их ответов.", STORAGE_BODY);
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
  const imports = [
    "from aiogram import Router",
    `from . import ${[...modNames, "common"].sort().join(", ")}`,
  ];

  // Handler precedence: commands, then reply capture (common), then message triggers.
  const initLines = ["router = Router()"];
  for (const i of cmdIdx) initLines.push(`router.include_router(${modules[i]}.router)`);
  initLines.push("router.include_router(common.router)");
  for (const i of msgIdx) initLines.push(`router.include_router(${modules[i]}.router)`);
  files["handlers/__init__.py"] = pythonFile(
    "Обработчики бота.",
    [...imports, "", ...initLines].join("\n"),
  );

  for (const i of [...cmdIdx, ...msgIdx]) {
    const cmd = flow.commands[i]!;
    files[`handlers/${modules[i]}.py`] = moduleFile(cmd, ctx);
  }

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

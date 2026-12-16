import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";

import { generateBotFiles, type GeneratedFiles } from "@/lib/codegen";
import type { Block, CommandBlock, Flow, InitBlock } from "@/lib/flow";
import { zipFilesBase64 } from "@/lib/zip.server";

const cmd = (
  name: string,
  blocks: Block[],
  trigger: "command" | "message" | "callback" = "command",
): CommandBlock => ({
  id: `id-${name}`,
  trigger,
  name,
  description: "",
  blocks,
});

const msg = (text: string): Block => ({ id: text, type: "message", text });
const flow = (commands: CommandBlock[], init: InitBlock[] = []): Flow => ({
  commands,
  init,
  layout: {},
  initPos: { c: 0, r: 0 },
});

describe("generateBotFiles: webhook mode", () => {
  it("emits an aiohttp webhook server and polling still cleans an old webhook", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [msg("hi")])]),
      "single",
      "telegram",
      {
        webhook: {
          port: 41234,
          secret: "abc123",
          path: "/webhook/abc123",
          url: "https://example.com/webhook/abc123",
        },
      },
    );
    const py = files["bot.py"]!;
    expect(py).toContain("from aiohttp import web");
    expect(py).toContain("WEBHOOK_MODE");
    expect(py).toContain('WEBHOOK_PORT = int(os.getenv("WEBHOOK_PORT", "41234"))');
    expect(py).toContain("dp.feed_webhook_update(bot, update)");
    expect(py).toContain("await bot.set_webhook(WEBHOOK_URL");
    expect(py).toContain("await bot.delete_webhook(drop_pending_updates=False)");
    expect(files["requirements.txt"]).toContain("aiohttp>=3.10");
  });

  it("keeps polling as the default without adding aiohttp", () => {
    const files = generateBotFiles("demo", flow([cmd("start", [msg("hi")])]), "single");
    expect(files["bot.py"]).toContain('WEBHOOK_MODE = os.getenv("WEBHOOK_MODE", "0")');
    expect(files["bot.py"]).not.toContain("from aiohttp import web");
    expect(files["requirements.txt"]).not.toContain("aiohttp");
  });
});

describe("generateBotFiles: single style", () => {
  it("packs bot.py, .env, requirements.txt and README", () => {
    const files = generateBotFiles("Мой бот", flow([cmd("start", [msg("Привет!")])]), "single");
    expect(Object.keys(files).sort()).toEqual([".env", "README.md", "bot.py", "requirements.txt"]);
    expect(files[".env"]).toContain("BOT_TOKEN=");
    expect(files["requirements.txt"]).toContain("aiogram>=3.31,<4");
    expect(files["requirements.txt"]).toContain("python-dotenv>=1.0");
  });

  it("registers commands, message triggers and the reply capture in order", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [msg("hi")]), cmd("Привет", [msg("и тебе привет")], "message")]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain('Command("start")');
    expect(py).toContain('F.text == "Привет"');
    expect(py).toContain("async def run_start(message: Message, uid: int | None = None) -> None:");
    expect(py).toContain("async def capture_reply(message: Message) -> None:");
    // Commands are handled before the capture; message triggers after it.
    expect(py.indexOf("Command(")).toBeLessThan(py.indexOf("capture_reply"));
    expect(py.indexOf("capture_reply")).toBeLessThan(py.indexOf("F.text =="));
  });

  it("generates callback triggers as F.data handlers before the catch-all answer", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("start", [
          {
            id: "b",
            type: "buttons",
            text: "choose",
            buttons: [{ label: "Pay", kind: "callback", value: "pay" }],
          },
        ]),
        cmd("pay", [msg("paid")], "callback"),
      ]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain('@router.callback_query(F.data == "pay")');
    expect(py).toContain("async def on_pay(callback: CallbackQuery) -> None:");
    expect(py).toContain(
      "await run_pay(message, callback.from_user.id if callback.from_user else 0)",
    );
    expect(py).toContain("await callback.answer()");
    // The specific handler is registered before the catch-all callback answer.
    expect(py.indexOf('F.data == "pay"')).toBeLessThan(py.indexOf("async def on_callback"));
  });

  it("escapes quotes and newlines as valid Python string literals", () => {
    const files = generateBotFiles("demo", flow([cmd("start", [msg('say "hi"\nnow')])]), "single");
    expect(files["bot.py"]).toContain('await message.answer("say \\"hi\\"\\nnow")');
  });

  it("sends a zero-width space when a message text is empty", () => {
    const files = generateBotFiles("demo", flow([cmd("start", [msg("")])]), "single");
    expect(files["bot.py"]).toContain('await message.answer("\\u200b")');
  });

  it("generates quiz, reaction, ask, delay and inline buttons", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("start", [
          {
            id: "q",
            type: "quiz",
            question: "Столица?",
            options: ["Москва", "Париж"],
            correct: 1,
            explanation: "Это Париж",
          },
          { id: "r", type: "reaction", emoji: "👍", big: true },
          { id: "a", type: "ask", text: "Как зовут?", variable: "user_name" },
          { id: "d", type: "delay", seconds: 3 },
          {
            id: "b",
            type: "buttons",
            text: "Выбери",
            buttons: [
              { label: "Один", kind: "callback", value: "one" },
              { label: "Два", kind: "url", value: "https://example.com" },
            ],
          },
        ]),
      ]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain(
      'await message.answer_poll("Столица?", ["Москва", "Париж"], type="quiz", correct_option_ids=[1], explanation="Это Париж")',
    );
    expect(py).toContain('await message.react([ReactionTypeEmoji(emoji="👍")], is_big=True)');
    expect(py).toContain('uvars["user_name"] = await wait_for_reply(uid)');
    expect(py).toContain("await asyncio.sleep(3)");
    expect(py).toContain('InlineKeyboardButton(text="Один", callback_data="one")');
    expect(py).toContain('InlineKeyboardButton(text="Два", url="https://example.com")');
  });

  it("indents admin-if bodies and keeps goto calls resolvable", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("start", [
          {
            id: "g",
            type: "goto",
            command: "help",
          },
          {
            id: "ai",
            type: "admin_if",
            permission: "settings",
            blocks: [{ id: "m", type: "message", text: "секрет" }],
          },
        ]),
        cmd("help", [msg("справка")]),
      ]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("await run_help(message, uid)");
    // The guard carries the block's permission: any admin is not enough.
    expect(py).toContain('if is_admin(uid, "settings"):');
    expect(py).toMatch(/if is_admin\(uid, "settings"\):\n {8}await message\.answer\("секрет"\)/);
  });

  it("raises loudly on a missing goto target instead of failing silently", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [{ id: "g", type: "goto", command: "nope" }])]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("raise RuntimeError(\"goto: unknown command 'nope'\")");
    expect(py).toContain("# переход к «nope»: команда не найдена");
  });

  it("fills the Telegram command menu from the commands_menu block", () => {
    const files = generateBotFiles(
      "demo",
      flow(
        [cmd("start", [msg("hi")], "command"), cmd("help", [msg("h")], "command")],
        [{ id: "menu", type: "commands_menu", all: false, commands: ["id-help"] }],
      ),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain('BotCommand(command="help"');
    expect(py).not.toContain('BotCommand(command="start"');
  });

  it("skips dead commands_menu ids with a comment in the generated code", () => {
    const files = generateBotFiles(
      "demo",
      flow(
        [cmd("start", [msg("hi")])],
        [{ id: "menu", type: "commands_menu", all: false, commands: ["id-start", "gone"] }],
      ),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain('BotCommand(command="start"');
    expect(py).toContain("Меню ссылается на удалённые команды: «gone»");
  });

  it("substitutes {variable} refs in url button values", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("start", [
          {
            id: "b",
            type: "buttons",
            text: "Ссылка",
            buttons: [{ label: "Открыть", kind: "url", value: "https://x.com/{chat}" }],
          },
        ]),
      ]),
      "single",
    );
    expect(files["bot.py"]).toContain('url=fmt("https://x.com/{chat}", uvars)');
  });

  it("warns at startup about Discord callback buttons without a handler", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("menu", [
          {
            id: "btn1",
            type: "buttons",
            text: "Действие",
            buttons: [{ label: "Клик", kind: "callback", value: "act_click" }],
          },
        ]),
      ]),
      "single",
      "discord",
    );
    const py = files["bot.py"]!;
    expect(py).toContain('("Клик", "callback", "act_click")  # нужен ручной обработчик');
    expect(py).toContain(
      'print("⚠️ Кнопки-колбэки без обработчика: «Клик» — добавьте обработчик вручную")',
    );
  });

  it("dedupes db_init tables/columns and quotes SQL identifiers safely", () => {
    const files = generateBotFiles(
      "demo",
      flow(
        [cmd("start", [msg("hi")])],
        [
          {
            id: "dbi",
            type: "db_init",
            tables: [
              {
                name: "users",
                columns: [
                  { name: "name", type: "text" },
                  { name: "NAME", type: "text" },
                  { name: "", type: "text" },
                ],
              },
              { name: "users", columns: [{ name: "x", type: "text" }] },
            ],
          },
        ],
      ),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain(
      'db_exec("CREATE TABLE IF NOT EXISTS \\"users\\" (\\"id\\" INTEGER PRIMARY KEY AUTOINCREMENT, \\"name\\" TEXT)")',
    );
    expect(py).not.toContain('"NAME"');
    expect(py.match(/CREATE TABLE/g)).toHaveLength(1);
  });

  it("treats an uppercase ID column as the explicit id column", () => {
    const files = generateBotFiles(
      "demo",
      flow(
        [cmd("start", [msg("hi")])],
        [
          {
            id: "dbi",
            type: "db_init",
            tables: [
              {
                name: "users",
                columns: [
                  { name: "ID", type: "integer" },
                  { name: "name", type: "text" },
                ],
              },
            ],
          },
        ],
      ),
      "single",
    );
    const py = files["bot.py"]!;
    // SQLite column names are case-insensitive: an implicit lowercase "id"
    // next to "ID" would make CREATE TABLE fail at import.
    expect(py).toContain(
      'db_exec("CREATE TABLE IF NOT EXISTS \\"users\\" (\\"ID\\" INTEGER, \\"name\\" TEXT)")',
    );
    expect(py).not.toContain("AUTOINCREMENT");
  });

  it("collects admins from the admin init block", () => {
    const files = generateBotFiles(
      "demo",
      flow(
        [cmd("start", [msg("hi")])],
        [
          {
            id: "adm",
            type: "admin",
            admins: [{ userId: "123", permissions: ["broadcast", "settings"] }],
          },
        ],
      ),
      "single",
    );
    expect(files["bot.py"]).toContain("ADMIN_PERMISSIONS: dict[int, set[str]] = {");
    expect(files["bot.py"]).toContain('123: {"broadcast", "settings"},');
    expect(files["bot.py"]).toContain('def is_admin(user_id: int, permission: str = "") -> bool:');
    expect(files["bot.py"]).toContain(
      'return permission == "" or permission in ADMIN_PERMISSIONS[user_id]',
    );
  });

  it("gates «Если админ» on the block's permission in both styles", () => {
    const guardedFlow = () =>
      flow(
        [
          cmd("start", [
            {
              id: "ai",
              type: "admin_if",
              permission: "stats",
              blocks: [msg("stats only")],
            },
          ]),
        ],
        [{ id: "adm", type: "admin", admins: [{ userId: "7", permissions: ["stats"] }] }],
      );

    const single = generateBotFiles("demo", guardedFlow(), "single");
    const py = single["bot.py"]!;
    expect(py).toContain('if is_admin(uid, "stats"):');
    expect(py).not.toContain("if is_admin(uid):");
    // The runtime check must consult the administrator's permission set.
    expect(py).toContain('return permission == "" or permission in ADMIN_PERMISSIONS[user_id]');

    const multi = generateBotFiles("demo", guardedFlow(), "multi");
    const all = Object.values(multi).join("\n");
    expect(multi["config.py"]).toContain(
      'def is_admin(user_id: int, permission: str = "") -> bool:',
    );
    expect(all).toContain('if is_admin(uid, "stats"):');
  });

  it("generates variable blocks, message pin/delete and {variable} substitution", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("start", [
          msg("Привет, {user_name}!"),
          { id: "v", type: "set_variable", variable: "status", value: "active" },
          { id: "v2", type: "set_variable", variable: "copy", value: "{status}!" },
          { id: "p", type: "pin_message" },
          { id: "d1", type: "delete_message", target: "bot_last" },
          { id: "d2", type: "delete_message", target: "user" },
        ]),
      ]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("def fmt(text: str, uvars: dict[str, str]) -> str:");
    expect(py).toContain('sent_msg = await message.answer(fmt("Привет, {user_name}!", uvars))');
    expect(py).toContain('uvars["status"] = "active"');
    expect(py).toContain('uvars["copy"] = fmt("{status}!", uvars)');
    expect(py).toContain("sent_msg = None");
    expect(py).toContain("if sent_msg is not None:");
    expect(py).toContain("await sent_msg.pin()");
    expect(py).toContain("await sent_msg.delete()");
    expect(py).toContain("await message.delete()");
  });

  it("keeps plain literals untouched and skips sent_msg tracking without pin/delete", () => {
    const files = generateBotFiles("demo", flow([cmd("start", [msg("без переменных")])]), "single");
    const py = files["bot.py"]!;
    expect(py).toContain('await message.answer("без переменных")');
    expect(py).not.toContain("sent_msg");
  });

  it("imports fmt in multi-file handlers only when a text uses variables", () => {
    const plain = generateBotFiles("demo", flow([cmd("start", [msg("hi")])]), "multi");
    expect(plain["handlers/h_start.py"]).not.toContain("fmt");
    expect(plain["storage.py"]).toContain("def fmt");
    const withVars = generateBotFiles("demo", flow([cmd("start", [msg("hi {name}")])]), "multi");
    expect(withVars["handlers/h_start.py"]).toContain(
      "from storage import track_analytics, user_vars_of, fmt",
    );
  });

  it("adds aiohttp to requirements only when an HTTP block exists", () => {
    const withoutHttp = generateBotFiles("demo", flow([cmd("start", [msg("hi")])]), "single");
    expect(withoutHttp["requirements.txt"]).not.toContain("aiohttp");
    const withHttp = generateBotFiles(
      "demo",
      flow([
        cmd("start", [
          {
            id: "h1",
            type: "http_request",
            method: "GET",
            url: "https://x",
            body: "",
            variable: "r",
          },
          {
            id: "h2",
            type: "http_request",
            method: "POST",
            url: "https://y",
            body: '{"a":1}',
            variable: "",
          },
        ]),
      ]),
      "single",
    );
    expect(withHttp["requirements.txt"]).toContain("aiohttp>=3.10");
    expect(withHttp["bot.py"]).toContain('uvars["r"] = await http_request("GET", "https://x")');
    expect(withHttp["bot.py"]).toContain('await http_request("POST", "https://y", "{\\"a\\":1}")');
  });

  it("generates SQLite helpers, init_db and the four DB queries in one file", () => {
    const files = generateBotFiles(
      "demo",
      flow(
        [
          cmd("start", [
            {
              id: "ins",
              type: "db_insert",
              table: "users",
              values: [
                { column: "name", value: "{user_name}" },
                { column: "age", value: "18" },
              ],
            },
            {
              id: "get",
              type: "db_get",
              table: "users",
              column: "name",
              conditions: [{ column: "id", value: "1" }],
              variable: "found",
            },
            {
              id: "upd",
              type: "db_update",
              table: "users",
              values: [{ column: "age", value: "19" }],
              conditions: [{ column: "id", value: "1" }],
            },
            {
              id: "del",
              type: "db_delete",
              table: "users",
              conditions: [{ column: "id", value: "2" }],
            },
            msg("Готово: {found}"),
          ]),
        ],
        [
          {
            id: "dbi",
            type: "db_init",
            tables: [
              {
                name: "users",
                columns: [
                  { name: "id", type: "integer" },
                  { name: "name", type: "text" },
                ],
              },
            ],
          },
        ],
      ),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("import sqlite3");
    expect(py).toContain("def db_exec(sql: str, params: tuple = ()) -> None:");
    expect(py).toContain("def init_db() -> None:");
    expect(py).toContain(
      'db_exec("CREATE TABLE IF NOT EXISTS \\"users\\" (\\"id\\" INTEGER, \\"name\\" TEXT)")',
    );
    expect(py).toContain("    init_db()");
    expect(py).toContain(
      'db_exec("INSERT INTO \\"users\\" (\\"name\\", \\"age\\") VALUES (?, ?)", (fmt("{user_name}", uvars), "18"))',
    );
    expect(py).toContain(
      '_db_row = db_fetch_one("SELECT \\"name\\" FROM \\"users\\" WHERE \\"id\\" = ?", ("1",))',
    );
    expect(py).toContain(
      'uvars["found"] = str(_db_row[0]) if _db_row is not None and _db_row[0] is not None else ""',
    );
    expect(py).toContain(
      'db_exec("UPDATE \\"users\\" SET \\"age\\" = ? WHERE \\"id\\" = ?", ("19", "1"))',
    );
    expect(py).toContain('db_exec("DELETE FROM \\"users\\" WHERE \\"id\\" = ?", ("2",))');
    expect(files["README.md"]).toContain("bot.db");
  });

  it("skips all SQLite code when the flow has no DB blocks", () => {
    const files = generateBotFiles("demo", flow([cmd("start", [msg("hi")])]), "single");
    expect(files["bot.py"]).not.toContain("sqlite3");
    expect(files["bot.py"]).not.toContain("init_db");
    expect(files["README.md"]).not.toContain("bot.db");
  });
});

describe("generateBotFiles: FSM dialog steps", () => {
  const fsmFlow = (blocks: Block[]): Flow => flow([cmd("start", blocks)]);

  it("emits the dialog-step storage helpers only when FSM blocks are used", () => {
    const withFsm = generateBotFiles(
      "demo",
      fsmFlow([{ id: "s", type: "fsm_set", step: "ask" }]),
      "single",
    );
    const py = withFsm["bot.py"]!;
    expect(py).toContain("USER_STEPS: dict[int, str] = {}");
    expect(py).toContain("def user_step_of(user_id: int) -> str:");
    expect(py).toContain("def set_user_step(user_id: int, step: str) -> None:");
    expect(py).toContain("def clear_user_step(user_id: int) -> None:");

    const withoutFsm = generateBotFiles("demo", fsmFlow([msg("hi")]), "single");
    expect(withoutFsm["bot.py"]).not.toContain("USER_STEPS");
    expect(withoutFsm["bot.py"]).not.toContain("user_step_of");
  });

  it("sets and resets the current step", () => {
    const files = generateBotFiles(
      "demo",
      fsmFlow([
        { id: "s", type: "fsm_set", step: "ask_name" },
        msg("Как тебя зовут?"),
        { id: "r", type: "fsm_reset" },
      ]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain('set_user_step(uid, "ask_name")');
    expect(py).toContain("clear_user_step(uid)");
  });

  it("hoists step listeners into a handler before message triggers and after reply capture", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("start", [
          {
            id: "l",
            type: "fsm_listen",
            step: "ask_name",
            variable: "answer",
            blocks: [msg("Привет, {answer}!")],
          },
        ]),
        cmd("Привет", [msg("yo")], "message"),
      ]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toContain('user_step_of(m.from_user.id) == "ask_name"');
    expect(py).toContain("async def on_dialog_step0(message: Message) -> None:");
    expect(py).toContain('uvars["answer"] = message.text or message.caption or ""');
    // The in-command block is just a comment; the real work lives in the hoisted handler.
    expect(py).toContain("# шаг «ask_name»: сообщения обрабатывает отдельный обработчик");
    expect(py.indexOf("capture_reply")).toBeLessThan(py.indexOf("on_dialog_step0"));
    expect(py.indexOf("on_dialog_step0")).toBeLessThan(py.indexOf('F.text == "Привет"'));
  });

  it("keeps the enclosing admin guard for listeners nested in «Если админ»", () => {
    const files = generateBotFiles(
      "demo",
      fsmFlow([
        {
          id: "ai",
          type: "admin_if",
          permission: "settings",
          blocks: [
            {
              id: "l",
              type: "fsm_listen",
              step: "ask_token",
              variable: "",
              blocks: [msg("ok")],
            },
          ],
        },
      ]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).toMatch(
      /on_dialog_step0[\s\S]*?if is_admin\(uid, "settings"\):\n {8}await message\.answer\("ok"\)/,
    );
  });

  it("skips listeners without a step instead of generating a broken handler", () => {
    const files = generateBotFiles(
      "demo",
      fsmFlow([{ id: "l", type: "fsm_listen", step: "  ", variable: "", blocks: [msg("never")] }]),
      "single",
    );
    const py = files["bot.py"]!;
    expect(py).not.toContain("on_dialog_step");
    expect(py).toContain("# не указан шаг — обработчик сообщения не добавлен");
  });

  it("renders «Если шаг» as a guarded suite", () => {
    const files = generateBotFiles(
      "demo",
      fsmFlow([
        {
          id: "fi",
          type: "fsm_if",
          step: "ask_name",
          blocks: [msg("вы на шаге")],
        },
      ]),
      "single",
    );
    expect(files["bot.py"]).toMatch(
      /if user_step_of\(uid\) == "ask_name":\n {8}await message\.answer\("вы на шаге"\)/,
    );
  });

  it("writes handlers/steps.py in the multi style between common and message triggers", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("start", [
          {
            id: "l",
            type: "fsm_listen",
            step: "ask_name",
            variable: "",
            blocks: [{ id: "m", type: "message", text: "ok" }],
          },
        ]),
        cmd("Привет", [msg("yo")], "message"),
      ]),
      "multi",
    );
    expect(files["handlers/steps.py"]).toContain("router = Router()");
    expect(files["handlers/steps.py"]).toContain('user_step_of(m.from_user.id) == "ask_name"');
    expect(files["handlers/steps.py"]).toContain("async def step0(message: Message) -> None:");
    expect(files["handlers/common.py"]).toBeDefined();
    const init = files["handlers/__init__.py"]!;
    expect(init.indexOf("common.router")).toBeLessThan(init.indexOf("steps.router"));
    expect(init.indexOf("steps.router")).toBeLessThan(init.indexOf("h_msg0.router"));
    expect(files["storage.py"]).toContain("USER_STEPS");
    expect(files["handlers/h_start.py"]).toContain(
      "from storage import track_analytics, user_vars_of, user_step_of, set_user_step, clear_user_step",
    );
  });

  it("omits handlers/steps.py and the storage helpers when no listener is configured", () => {
    const files = generateBotFiles("demo", fsmFlow([msg("hi")]), "multi");
    expect(files["handlers/steps.py"]).toBeUndefined();
    expect(files["storage.py"]).not.toContain("USER_STEPS");
  });

  it("emits a Discord-unsupported comment instead of the block", () => {
    const files = generateBotFiles(
      "demo",
      fsmFlow([
        {
          id: "s",
          type: "fsm_set",
          step: "ask",
        },
        {
          id: "fi",
          type: "fsm_if",
          step: "ask",
          blocks: [msg("внутренняя")],
        },
      ]),
      "single",
      "discord",
    );
    const py = files["bot.py"]!;
    expect(py).toContain("pass  # блок не поддерживается в Discord");
    expect(py).not.toContain("set_user_step");
    expect(py).not.toContain("USER_STEPS");
  });
});

describe("generateBotFiles: multi style", () => {
  it("splits the bot into modules with one handler per trigger", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [msg("hi")]), cmd("Привет", [msg("yo")], "message")]),
      "multi",
    );
    expect(Object.keys(files).sort()).toEqual([
      ".env",
      "README.md",
      "config.py",
      "handlers/__init__.py",
      "handlers/common.py",
      "handlers/h_msg0.py",
      "handlers/h_start.py",
      "main.py",
      "requirements.txt",
      "storage.py",
    ]);
    expect(files["handlers/h_start.py"]).toContain('Command("start")');
    expect(files["handlers/h_start.py"]).toContain(
      "async def run(message: Message, uid: int | None = None) -> None:",
    );
    expect(files["handlers/h_msg0.py"]).toContain('F.text == "Привет"');
    expect(files["config.py"]).toContain("BOT_TOKEN");
    expect(files["storage.py"]).toContain("PENDING_REPLIES");
    expect(files["main.py"]).toContain("await dp.start_polling(bot)");
  });

  it("writes callback triggers to their own module, included before common", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [msg("hi")]), cmd("pay", [msg("paid")], "callback")]),
      "multi",
    );
    const mod = files["handlers/h_pay.py"]!;
    expect(mod).toContain('@router.callback_query(F.data == "pay")');
    expect(mod).toContain("async def handle(callback: CallbackQuery) -> None:");
    expect(mod).toContain("await run(message, callback.from_user.id if callback.from_user else 0)");
    expect(mod).toContain("await callback.answer()");
    const init = files["handlers/__init__.py"]!;
    expect(init.indexOf("h_pay.router")).toBeLessThan(init.indexOf("common.router"));
    expect(init).toContain("h_pay");
  });

  it("includes routers in handler precedence order", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("Привет", [msg("yo")], "message"), cmd("start", [msg("hi")])]),
      "multi",
    );
    const init = files["handlers/__init__.py"]!;
    expect(init.indexOf("h_start.router")).toBeLessThan(init.indexOf("common.router"));
    expect(init.indexOf("common.router")).toBeLessThan(init.indexOf("h_msg0.router"));
  });

  it("wires goto through sibling modules", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [{ id: "g", type: "goto", command: "help" }]), cmd("help", [msg("h")])]),
      "multi",
    );
    expect(files["handlers/h_start.py"]).toContain("from .h_help import run as _goto");
    expect(files["handlers/h_start.py"]).toContain("await _goto(message, uid)");
  });

  it("keeps .env next to the code in both styles", () => {
    for (const style of ["single", "multi"] as const) {
      const files = generateBotFiles("demo", flow([cmd("start", [])]), style);
      expect(files[".env"]).toContain("BOT_TOKEN=");
    }
  });

  it("emits db.py and wires init_db into main and the handler imports", () => {
    const files = generateBotFiles(
      "demo",
      flow(
        [
          cmd("start", [
            {
              id: "get",
              type: "db_get",
              table: "users",
              column: "",
              conditions: [],
              variable: "v",
            },
            msg("hi {v}"),
          ]),
        ],
        [
          {
            id: "dbi",
            type: "db_init",
            tables: [{ name: "users", columns: [{ name: "name", type: "text" }] }],
          },
        ],
      ),
      "multi",
    );
    expect(files["db.py"]).toContain("def db_fetch_one");
    expect(files["db.py"]).toContain("def init_db() -> None:");
    // No user-defined `id` column: the generator prepends an autoincrement primary key.
    expect(files["db.py"]).toContain(
      'db_exec("CREATE TABLE IF NOT EXISTS \\"users\\" (\\"id\\" INTEGER PRIMARY KEY AUTOINCREMENT, \\"name\\" TEXT)")',
    );
    expect(files["handlers/h_start.py"]).toContain(
      "from db import db_exec, db_fetch_all, db_fetch_one",
    );
    expect(files["main.py"]).toContain("from db import init_db");
    expect(files["main.py"]).toContain("    init_db()");
    // A SELECT without a named column reads the row's first column.
    expect(files["handlers/h_start.py"]).toContain(
      '_db_row = db_fetch_one("SELECT * FROM \\"users\\"", ())',
    );
  });

  it("omits db.py when no block touches the database", () => {
    const files = generateBotFiles("demo", flow([cmd("start", [msg("hi")])]), "multi");
    expect(files["db.py"]).toBeUndefined();
    expect(files["main.py"]).not.toContain("init_db");
  });
});

describe("generateBotFiles: Discord platform", () => {
  it("packs Discord project in single-file style", () => {
    const files = generateBotFiles(
      "ДС бот",
      flow([
        cmd("start", [
          msg("Привет из Discord!"),
          {
            id: "emb1",
            type: "embed",
            title: "Инфо",
            description: "Описание {user_name}",
            color: "#5865f2",
          },
          {
            id: "role1",
            type: "set_role",
            action: "give",
            roleId: "987654321098765432",
          },
        ]),
      ]),
      "single",
      "discord",
    );

    expect(Object.keys(files).sort()).toEqual([".env", "README.md", "bot.py", "requirements.txt"]);
    expect(files[".env"]).toContain("DISCORD_TOKEN=");
    expect(files["requirements.txt"]).toContain("discord.py>=2.3");
    expect(files["README.md"]).toContain("Discord");

    const py = files["bot.py"]!;
    expect(py).toContain("import discord");
    expect(py).toContain("from discord.ext import commands");
    expect(py).toContain('DISCORD_TOKEN = os.getenv("DISCORD_TOKEN", "")');
    expect(py).toContain('commands.Bot(command_prefix="!"');
    expect(py).toContain('await message.channel.send("Привет из Discord!")');
    expect(py).toContain('title="Инфо"');
    expect(py).toContain("description=fmt(");
    expect(py).toContain("color=0x5865f2");
    expect(py).toContain("message.guild.get_role(987654321098765432)");
    expect(py).toContain("await message.author.add_roles(_role)");
    expect(py).toContain('@bot.tree.command(name="start", description="start")');
    expect(py).toContain("async def slash_start(interaction: discord.Interaction) -> None:");
    expect(py).toContain("await interaction.response.defer()");
    expect(py).toContain("SlashMessage(interaction)");
    expect(py).toContain("await bot.tree.sync()");
    expect(py).toContain("async def on_message(message: discord.Message) -> None:");
    expect(py).toContain("bot.run(DISCORD_TOKEN)");
  });

  it("generates buttons, poll, reactions, and ask in Discord", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("menu", [
          {
            id: "btn1",
            type: "buttons",
            text: "Выберите действие",
            buttons: [
              { label: "Сайт", kind: "url", value: "https://example.com" },
              { label: "Клик", kind: "callback", value: "act_click" },
            ],
          },
          {
            id: "poll1",
            type: "poll",
            question: "Как дела?",
            options: ["Хорошо", "Отлично"],
          },
          {
            id: "react1",
            type: "reaction",
            emoji: "🔥",
            big: false,
          },
          {
            id: "ask1",
            type: "ask",
            text: "Как тебя зовут?",
            variable: "name",
          },
        ]),
      ]),
      "single",
      "discord",
    );

    const py = files["bot.py"]!;
    expect(py).toContain("def make_buttons_view");
    expect(py).toContain('view=make_buttons_view([("Сайт", "url", "https://example.com")');
    // Poll lines avoid nested same-quote f-strings (they break on Python < 3.12).
    expect(py).toContain('_poll_lines = ["📊 **" + "Как дела?" + "**\\n"]');
    expect(py).toContain('_poll_lines.append("1️⃣" + " " + "Хорошо")');
    expect(py).toContain('await message.add_reaction("🔥")');
    expect(py).toContain("await wait_for_reply(message)");
    expect(py).toContain('uvars["name"] = await wait_for_reply(message)');
  });

  it("packs Discord project in multi-file style", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("start", [msg("hi")]), cmd("Привет", [msg("ку")], "message")]),
      "multi",
      "discord",
    );

    expect(files["main.py"]).toBeDefined();
    expect(files["config.py"]).toBeDefined();
    expect(files["storage.py"]).toBeDefined();
    expect(files["handlers/__init__.py"]).toBeDefined();
    expect(files["handlers/h_start.py"]).toBeDefined();
    expect(files["handlers/h_msg0.py"]).toBeDefined();

    expect(files["config.py"]).toContain("DISCORD_TOKEN");
    expect(files["main.py"]).toContain("setup_handlers(bot)");
    expect(files["main.py"]).toContain("bot.run(config.DISCORD_TOKEN)");
    expect(files["main.py"]).toContain("await bot.tree.sync()");
    expect(files["main.py"]).toContain('commands.Bot(command_prefix="!"');
    expect(files["handlers/__init__.py"]).toContain(
      '@bot.tree.command(name="start", description="start")',
    );
    expect(files["handlers/__init__.py"]).toContain("await interaction.response.defer()");
    expect(files["handlers/__init__.py"]).toContain('if message.content == "Привет":');
    expect(files["handlers/__init__.py"]).toContain("class SlashMessage");
  });

  it("generates a select menu that stores the choice in a variable", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("menu", [
          {
            id: "sm1",
            type: "select_menu",
            text: "Выбери размер",
            placeholder: "Размер",
            options: ["S", "M", "L"],
            variable: "size",
          },
          msg("Размер: {size}"),
        ]),
      ]),
      "single",
      "discord",
    );

    const py = files["bot.py"]!;
    expect(py).toContain(
      "def make_select_view(options: list[str], variable: str, placeholder: str)",
    );
    expect(py).toContain('view=make_select_view(["S", "M", "L"], "size", "Размер"),');
    expect(py).toContain("discord.ui.Select(");
    expect(py).toContain("discord.SelectOption");
    expect(py).toContain("user_vars_of(interaction.user.id)[variable] = str(values[0])");
    expect(py).toContain("if not _msg.sent:");
  });

  it("ships make_select_view in storage.py for the multi-file style", () => {
    const files = generateBotFiles(
      "demo",
      flow([
        cmd("menu", [
          {
            id: "sm1",
            type: "select_menu",
            text: "Выбери размер",
            placeholder: "",
            options: ["S", "M"],
            variable: "size",
          },
        ]),
      ]),
      "multi",
      "discord",
    );

    expect(files["storage.py"]).toContain("def make_select_view");
    expect(files["handlers/h_menu.py"]).toContain("make_select_view");
  });

  it("omits the slash machinery entirely when the flow has no slash commands", () => {
    const files = generateBotFiles(
      "demo",
      flow([cmd("Привет", [msg("ку")], "message")]),
      "single",
      "discord",
    );

    const py = files["bot.py"]!;
    expect(py).not.toContain("SlashMessage");
    expect(py).not.toContain("bot.tree.sync");
    expect(py).not.toContain("_TREE_SYNCED");
    expect(py).toContain("async def on_message(");
  });

  it("falls back to the command name when the slash description is empty", () => {
    const files = generateBotFiles(
      "demo",
      flow([{ ...cmd("start", [msg("hi")]), description: "   " }]),
      "single",
      "discord",
    );

    expect(files["bot.py"]).toContain('description="start"');
  });
});

describe("Telegram Stars codegen removal", () => {
  it("emits no invoice, refund or pre-checkout code", () => {
    for (const style of ["single", "multi"] as const) {
      const files = generateBotFiles("plain", flow([cmd("start", [msg("hi")])]), style);
      const source = Object.values(files).join("\n");
      expect(source).not.toContain("answer_invoice");
      expect(source).not.toContain("PreCheckoutQuery");
      expect(source).not.toContain("successful_payment");
      expect(source).not.toContain("refund_star_payment");
      expect(source).not.toContain("LabeledPrice");
    }
  });
});

describe("generateBotFiles: analytics events", () => {
  const richFlow = flow([
    cmd("start", [msg("hi")]),
    cmd("Привет", [msg("и тебе")], "message"),
    cmd("menu", [msg("меню")], "callback"),
  ]);

  it("emits marker events without message text in Telegram single style", () => {
    const py = generateBotFiles("demo", richFlow, "single")["bot.py"]!;
    expect(py).toContain("__AC_ANALYTICS__");
    expect(py).toContain('track_analytics("command"');
    expect(py).toContain('track_analytics("callback"');
    expect(py).toContain('track_analytics("message"');
    // Catch-all message counting is the last handler before include_router.
    const catchAll = py.indexOf("async def track_message");
    const include = py.indexOf("dp.include_router(router)");
    expect(catchAll).toBeGreaterThan(-1);
    expect(catchAll).toBeLessThan(include);
  });

  it("emits marker events in Telegram multi style (modules, common, steps router order)", () => {
    const files = generateBotFiles("demo", richFlow, "multi");
    const source = Object.values(files).join("\n");
    expect(source).toContain("__AC_ANALYTICS__");
    expect(source).toContain('track_analytics("command"');
    expect(source).toContain('track_analytics("callback"');
    expect(source).toContain('track_analytics("message"');
    const init = files["handlers/__init__.py"]!;
    expect(init.indexOf("async def track_message")).toBeGreaterThan(
      init.indexOf("router.include_router(common.router)"),
    );
  });

  it("emits marker events for Discord slash and messages in both styles", () => {
    for (const style of ["single", "multi"] as const) {
      const files = generateBotFiles("demo", richFlow, style, "discord");
      const source = Object.values(files).join("\n");
      expect(source).toContain("__AC_ANALYTICS__");
      expect(source).toContain('track_analytics("command", interaction.user.id');
      expect(source).toContain('track_analytics("message", uid)');
    }
  });

  it("never puts message text into the analytics payload", () => {
    const secret = "VERY-SECRET-TEXT";
    const files = generateBotFiles("demo", flow([cmd("start", [msg(secret)])]), "single");
    const py = files["bot.py"]!;
    const markerLines = py.split("\n").filter((l) => l.includes("__AC_ANALYTICS__"));
    expect(markerLines.length).toBeGreaterThan(0);
    for (const line of markerLines) expect(line).not.toContain(secret);
  });
});

describe("zipFilesBase64", () => {
  it("produces a zip archive carrying every file name", () => {
    const files: GeneratedFiles = { "bot.py": "print('hi')\n", ".env": "BOT_TOKEN=\n" };
    const raw = Buffer.from(zipFilesBase64(files), "base64");
    expect(raw.subarray(0, 4).toString("latin1")).toBe("PK\u0003\u0004");
    expect(raw.includes(Buffer.from("bot.py"))).toBe(true);
    expect(raw.includes(Buffer.from(".env"))).toBe(true);
    // End-of-central-directory signature sits at the very end.
    expect(raw.subarray(-22, -18).toString("latin1")).toBe("PK\u0005\u0006");
  });

  it("packs raw binary entries as-is", () => {
    const raw = Buffer.from(zipFilesBase64({ "media/a.bin": new Uint8Array([1, 2, 3]) }), "base64");
    expect(raw.subarray(0, 4).toString("latin1")).toBe("PK\u0003\u0004");
    expect(raw.includes(Buffer.from("media/a.bin"))).toBe(true);
    const nameLen = raw.readUInt16LE(26);
    const compSize = raw.readUInt32LE(18);
    const comp = raw.subarray(30 + nameLen, 30 + nameLen + compSize);
    expect([...inflateRawSync(comp)]).toEqual([1, 2, 3]);
  });

  it("round-trips content through deflate", () => {
    const content = "await message.answer('hi')\n".repeat(50);
    const raw = Buffer.from(zipFilesBase64({ "bot.py": content }), "base64");
    // Local header: compressed size at 18, uncompressed at 22, name len at 26.
    const nameLen = raw.readUInt16LE(26);
    const compSize = raw.readUInt32LE(18);
    const comp = raw.subarray(30 + nameLen, 30 + nameLen + compSize);
    expect(inflateRawSync(comp).toString("utf8")).toBe(content);
  });
});

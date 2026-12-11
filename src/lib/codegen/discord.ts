import type { Block, CommandBlock, Flow, MediaAttachment, MessageBlock } from "../flow";
import { flowSecretRefs, getCommandBlocks, hasSecretRef } from "../flow";
import { nestedBlocks } from "../flow/grid";
import {
  ANALYTICS_HELPER,
  API_BODY,
  API_DEFS,
  DB_HELPERS_BODY,
  INDENT,
  IS_ADMIN_DEF,
  SCHEDULE_HELPER_BODY,
  broadcastSql,
  hasBroadcast,
  scheduleArgs,
  scheduleLabel,
  scheduledBlocks,
  adminDict,
  adminGuard,
  blockTexts,
  commandIdents,
  docText,
  emitHttpText,
  emitText,
  escapeIdent,
  mediaRefPath,
  gotoLines,
  hasVarRef,
  initDbDef,
  pyStr,
  pyTuple,
  pythonFile,
  secretEnvLines,
  suite,
  whereSql,
  type CodeStyle,
  type Ctx,
  type GeneratedFiles,
} from "./shared";
const DISCORD_POLL_EMOJIS = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"];

function envFile(flow: Flow, secretValues?: Record<string, string>): string {
  const lines = ["# Токен Discord-бота из Discord Developer Portal", "DISCORD_TOKEN="];
  lines.push(...secretEnvLines(flowSecretRefs(flow), secretValues), "");
  return lines.join("\n");
}

function discordRequirements(withHttp: boolean): string {
  const lines = ["discord.py>=2.3.0,<3.0.0", "python-dotenv>=1.0.0"];
  if (withHttp) lines.push("aiohttp>=3.10.0");
  return [...lines, ""].join("\n");
}

function discordReadme(
  entry: string,
  withDb: boolean,
  secretNames: string[],
  secretsIncluded: boolean,
  withMedia = false,
): string {
  const lines = [
    "# Discord-бот из AnyConstructor",
    "",
    "Код на Python 3.12+ + discord.py + python-dotenv.",
    "",
    "## Настройка и запуск",
    "",
    "1. Создайте бота в [Discord Developer Portal](https://discord.com/developers/applications):",
    "   - Создайте приложение (**New Application**), перейдите в раздел **Bot**.",
    "   - Нажмите **Reset Token** и скопируйте токен.",
    "   - В блоке **Privileged Gateway Intents** обязательно включите **Message Content Intent** (нужен для триггеров на сообщения и ответа на «Спросить и сохранить»; слэш-командам он не требуется).",
    "2. Добавьте бота на свой сервер через **OAuth2 → URL Generator**:",
    "   - Выберите области `bot` и `applications.commands` (без второй слэш-команды не появятся).",
    "   - Выберите права (`Send Messages`, `Embed Links`, `Add Reactions`, `Manage Roles` и др.).",
    "   - Откройте сгенерированную ссылку в браузере и добавьте бота на сервер.",
    "   Команды бота — слэш-команды (`/start`, …): при первом запуске бот синхронизирует их с Discord (кнопка `/` в чате показывает список).",
    "3. Установите зависимости: `pip install -r requirements.txt`.",
    "4. Впишите токен бота в файл `.env`:",
    "   `DISCORD_TOKEN=ваш_токен`",
  ];
  if (secretNames.length > 0) {
    lines.push(
      secretsIncluded
        ? `   Значения секретов ${secretNames.join(", ")} уже вписаны — никому не показывайте этот архив.`
        : `   Также заполните секреты: ${secretNames.join(", ")} (используются в «HTTP-запросе»).`,
    );
  }
  lines.push(`5. Запустите бота: \`python ${entry}\`.`);
  if (withDb) {
    lines.push("   Файл базы данных `bot.db` создастся рядом с кодом при первом запуске.");
  }
  if (withMedia) {
    lines.push("   Загруженные медиа лежат в папке `media/` рядом с кодом.");
  }
  lines.push("");
  return lines.join("\n");
}

/** Discord app-command descriptions are 1–100 chars; fall back to the command name. */
function slashDescription(description: string, name: string): string {
  const d = description.replace(/\s+/g, " ").trim().slice(0, 100);
  return d.length > 0 ? d : name;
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
                track_analytics("callback", interaction.user.id, (val or label)[:100])
                await interaction.response.defer()

            btn.callback = _cb
            view.add_item(btn)
    return view`;

/**
 * Factory of a select-menu view. The chosen option is written into the user's
 * variables (like «Спросить и сохранить»), then the interaction is acknowledged.
 */
const DISCORD_SELECT_BODY = `def make_select_view(options: list[str], variable: str, placeholder: str) -> discord.ui.View:
    view = discord.ui.View(timeout=None)
    cleaned = [s[:100] for s in dict.fromkeys(s.strip() for s in options) if s][:25] or ["—"]
    select = discord.ui.Select(
        placeholder=(placeholder or "Выберите вариант")[:150],
        options=[discord.SelectOption(label=o, value=o) for o in cleaned],
        custom_id="anyconstructor_select_" + str(abs(hash((variable, tuple(cleaned)))))[:16],
        min_values=1,
        max_values=1,
    )

    async def _cb(interaction: discord.Interaction) -> None:
        track_analytics("callback", interaction.user.id, variable or None)
        if variable:
            values = (interaction.data or {}).get("values", [])
            if values:
                user_vars_of(interaction.user.id)[variable] = str(values[0])
        await interaction.response.defer()

    select.callback = _cb
    view.add_item(select)
    return view`;

/**
 * Shim that lets slash-command interactions reuse the message-oriented handlers:
 * sends go through the interaction response/follow-ups, `author`/`guild` map to the
 * invoking user/member. `.delete()`/`.add_reaction()` raise so the blocks that
 * cannot make sense in a slash command are skipped by their try/except guards.
 */
const DISCORD_SLASH_BODY = `class SlashMessage:
    """Adapts a slash-command interaction to the bits of a message the handlers use."""

    def __init__(self, interaction: discord.Interaction) -> None:
        self._interaction = interaction
        self.author = interaction.user
        self.guild = interaction.guild
        self.content = ""
        self.sent = False
        self.channel = _SlashChannel(interaction, self)

    async def delete(self) -> None:
        raise discord.DiscordException("slash-команде нечего удалять")

    async def add_reaction(self, emoji) -> None:
        raise discord.DiscordException("слэш-команда не привязана к сообщению")


class _SlashChannel:
    """Answers the interaction first (or goes through follow-ups after the defer)."""

    def __init__(self, interaction: discord.Interaction, owner: "SlashMessage") -> None:
        self._interaction = interaction
        self._owner = owner

    async def send(self, content=None, **kwargs) -> discord.Message:
        if not self._interaction.response.is_done():
            await self._interaction.response.defer()
        self._owner.sent = True
        return await self._interaction.followup.send(content=content, **kwargs)`;

const DISCORD_STORAGE_BODY = `import asyncio
import json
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
    return await fut


def track_analytics(kind: str, user_id=None, command=None) -> None:
    try:
        print("__AC_ANALYTICS__ " + json.dumps({"kind": kind, "user_id": user_id, "command": command}, ensure_ascii=False), flush=True)
    except Exception:
        pass`;

/**
 * Discord attachment expression for a media block: a URL or Telegram file_id
 * cannot be attached by discord.py, so those become a text link; an uploaded
 * file is sent as `discord.File` from the project `media/` directory.
 */
function discordMediaFileExpr(media: MediaAttachment, ctx: Ctx): string | null {
  if (media.source === "file") {
    const projectPath = ctx.mediaPaths?.get(media.file) ?? mediaRefPath(media.file);
    return `discord.File(${pyStr(projectPath)})`;
  }
  return null;
}

type DiscordNeeds = {
  http: boolean;
  /** True when any block text references {secret:NAME}. */
  secrets: boolean;
  delay: boolean;
  adminIf: boolean;
  fmt: boolean;
  sent: boolean;
  buttons: boolean;
  selectMenu: boolean;
  ask: boolean;
  poll: boolean;
  reaction: boolean;
  setRole: boolean;
  embed: boolean;
  db: boolean;
  /** A block attaches an uploaded media file (drives pathlib import in single-file mode). */
  mediaFile: boolean;
  /** A broadcast or scheduled message block is present (drives DM + scheduler). */
  broadcast: boolean;
};

function newDiscordNeeds(): DiscordNeeds {
  return {
    http: false,
    secrets: false,
    delay: false,
    adminIf: false,
    fmt: false,
    sent: false,
    buttons: false,
    selectMenu: false,
    ask: false,
    poll: false,
    reaction: false,
    setRole: false,
    embed: false,
    db: false,
    mediaFile: false,
    broadcast: false,
  };
}

function scanDiscordNeeds(blocks: Block[], n: DiscordNeeds): void {
  for (const b of blocks) {
    if (blockTexts(b).some(hasVarRef)) n.fmt = true;
    if (blockTexts(b).some(hasSecretRef)) n.secrets = true;
    if (b.type === "message" && b.media?.source === "file") n.mediaFile = true;
    if (b.type === "message" && (b.recipients === "all" || b.schedule)) n.broadcast = true;
    switch (b.type) {
      case "buttons":
        if (b.buttons.length > 0) n.buttons = true;
        break;
      case "select_menu":
        if (b.options.length > 0) n.selectMenu = true;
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
      case "edit_message":
        n.sent = true;
        if (b.media?.source === "file") n.mediaFile = true;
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
    secrets: a.secrets || b.secrets,
    delay: a.delay || b.delay,
    adminIf: a.adminIf || b.adminIf,
    fmt: a.fmt || b.fmt,
    sent: a.sent || b.sent,
    buttons: a.buttons || b.buttons,
    selectMenu: a.selectMenu || b.selectMenu,
    ask: a.ask || b.ask,
    poll: a.poll || b.poll,
    reaction: a.reaction || b.reaction,
    setRole: a.setRole || b.setRole,
    embed: a.embed || b.embed,
    db: a.db || b.db,
    mediaFile: a.mediaFile || b.mediaFile,
    broadcast: a.broadcast || b.broadcast,
  };
}

/** Lines sending a message block into a user's DM (Discord has no bot.send_message). */
function discordDmLines(b: MessageBlock, level: number, ctx: Ctx, userExpr: string): string[] {
  const i = INDENT.repeat(level);
  if (!b.media) return [`${i}await ${userExpr}.send(${emitText(b.text)})`];
  const link = b.media.source === "url" ? b.media.url : b.media.fileId;
  const fileExpr = discordMediaFileExpr(b.media, ctx);
  if (fileExpr) {
    return [`${i}await ${userExpr}.send(${emitText(b.text)}, file=${fileExpr})`];
  }
  return [
    `${i}await ${userExpr}.send(${emitText(b.text)}${link ? ` + "\\n" + ${pyStr(link)}` : ""})`,
  ];
}

/** Body lines of one scheduled job (level 2: inside `while True`, after the sleep). */
function discordScheduledBody(b: MessageBlock, ctx: Ctx): string[] {
  const i2 = INDENT.repeat(2);
  const sql = broadcastSql(b);
  if (!sql)
    return [`${i2}pass  # укажите получателей «всем пользователям» и таблицу в блоке «Сообщение»`];
  return [
    `${i2}_targets = db_fetch_all(${pyStr(sql)})`,
    `${i2}for _tgt in _targets:`,
    `${i2}${INDENT}try:`,
    `${i2}${INDENT}${INDENT}_user = await bot.fetch_user(int(_tgt[0]))`,
    ...discordDmLines(b, 4, ctx, "_user"),
    `${i2}${INDENT}except Exception:`,
    `${i2}${INDENT}${INDENT}pass`,
  ];
}

/** Emits one background job per scheduled message block (no-op when there are none). */
function discordScheduledDefs(flow: Flow, ctx: Ctx): string[] {
  const out: string[] = [];
  scheduledBlocks(flow).forEach((b, idx) => {
    const schedule = b.schedule!;
    out.push(`# Расписание: ${scheduleLabel(schedule)}`);
    out.push(`async def _scheduled_${idx}(bot) -> None:`);
    out.push(`${INDENT}while True:`);
    out.push(
      `${INDENT}${INDENT}await asyncio.sleep(_seconds_until_next_run(${scheduleArgs(schedule)}))`,
    );
    out.push(...discordScheduledBody(b, ctx));
    out.push("");
    out.push("");
  });
  return out;
}

/** Guarded task starts for on_ready (it fires again on reconnects, so start once). */
function discordScheduledStarts(flow: Flow, indent: string): string[] {
  if (scheduledBlocks(flow).length === 0) return [];
  return [
    `${indent}global _SCHEDULED_STARTED`,
    `${indent}if not _SCHEDULED_STARTED:`,
    `${indent}${INDENT}_SCHEDULED_STARTED = True`,
    ...scheduledBlocks(flow).map(
      (_, idx) => `${indent}${INDENT}asyncio.create_task(_scheduled_${idx}(bot))`,
    ),
  ];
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
    case "message": {
      if (b.schedule) {
        return [
          `${i}# по расписанию (${scheduleLabel(b.schedule)}): рассылку выполняет фоновая задача _scheduled_*`,
        ];
      }
      const sql = broadcastSql(b);
      if (sql) {
        return [
          `${i}# рассылка: всем пользователям из таблицы «${b.broadcastTable ?? ""}»`,
          `${i}_targets = db_fetch_all(${pyStr(sql)})`,
          `${i}for _tgt in _targets:`,
          `${i}${INDENT}try:`,
          `${i}${INDENT}${INDENT}_user = await bot.fetch_user(int(_tgt[0]))`,
          ...discordDmLines(b, level + 2, ctx, "_user"),
          `${i}${INDENT}except Exception:`,
          `${i}${INDENT}${INDENT}pass`,
        ];
      }
      if (!b.media) return [`${i}${lead}await message.channel.send(${emitText(b.text)})`];
      const link = b.media.source === "url" ? b.media.url : b.media.fileId;
      const fileExpr = discordMediaFileExpr(b.media, ctx);
      if (fileExpr) {
        return [`${i}${lead}await message.channel.send(${emitText(b.text)}, file=${fileExpr})`];
      }
      return [
        `${i}${lead}await message.channel.send(${emitText(b.text)}${link ? ` + "\\n" + ${pyStr(link)}` : ""})`,
      ];
    }
    case "buttons": {
      if (b.buttons.length === 0)
        return [`${i}${lead}await message.channel.send(${emitText(b.text)})`];
      const tuples = b.buttons.map((btn) => {
        const tuple = `(${emitText(btn.label)}, ${pyStr(btn.kind)}, ${
          btn.kind === "url" ? emitText(btn.value) : pyStr(btn.value)
        })`;
        // url values go through fmt() so {variable} refs work; callback custom_ids stay
        // plain literals (the view answers every press, and discord.py caps custom_id at 100).
        return btn.kind === "callback" ? `${tuple}  # нужен ручной обработчик` : tuple;
      });
      return [
        `${i}${lead}await message.channel.send(`,
        `${i}${INDENT}${emitText(b.text)},`,
        `${i}${INDENT}view=make_buttons_view([${tuples.join(", ")}]),`,
        `${i})`,
      ];
    }
    case "select_menu": {
      const opts = b.options.map((o) => emitText(o));
      if (opts.length === 0) return [`${i}pass  # добавьте варианты списка`];
      const placeholder = b.placeholder.trim().length > 0 ? emitText(b.placeholder) : '""';
      return [
        `${i}${lead}await message.channel.send(`,
        `${i}${INDENT}${emitText(b.text)},`,
        `${i}${INDENT}view=make_select_view([${opts.join(", ")}], ${pyStr(b.variable.trim())}, ${placeholder}),`,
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
        `${i}_poll_lines = ["📊 **" + ${emitText(b.question)} + "**\\n"]`,
        ...b.options.map(
          (opt, idx) =>
            `${i}_poll_lines.append(${pyStr(DISCORD_POLL_EMOJIS[idx] ?? "▪️")} + " " + ${emitText(opt)})`,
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
    case "edit_message": {
      const fileExpr = b.media ? discordMediaFileExpr(b.media, ctx) : null;
      const link = b.media?.source === "url" ? b.media.url : (b.media?.fileId ?? "");
      const content =
        link && !fileExpr ? `${emitText(b.text)} + "\\n" + ${pyStr(link)}` : emitText(b.text);
      const editArgs = fileExpr ? `${content}, attachments=[${fileExpr}]` : content;
      return [
        `${i}try:`,
        `${i}${INDENT}if sent_msg is not None:`,
        `${i}${INDENT}${INDENT}await sent_msg.edit(content=${editArgs})`,
        `${i}except discord.DiscordException:`,
        `${i}${INDENT}pass`,
      ];
    }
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
      const args = [pyStr(b.method), emitHttpText(b.url)];
      if (b.body.length > 0) args.push(emitHttpText(b.body));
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
        `${i}if ${adminGuard(b.permission)}:`,
        ...suite(renderDiscordBlocks(b.blocks, level + 1, ctx, track), level + 1),
      ];
    case "db_insert": {
      const vals = b.values.filter((v) => v.column.length > 0);
      if (b.table.length === 0 || vals.length === 0)
        return [`${i}pass  # укажите таблицу и столбцы`];
      const sql = `INSERT INTO ${escapeIdent(b.table)} (${vals.map((v) => `${escapeIdent(v.column)}`).join(", ")}) VALUES (${vals.map(() => "?").join(", ")})`;
      return [`${i}db_exec(${pyStr(sql)}, ${pyTuple(vals.map((v) => emitText(v.value)))})`];
    }
    case "db_get": {
      if (b.table.length === 0 || b.variable.length === 0)
        return [`${i}pass  # укажите таблицу и переменную`];
      const conds = b.conditions.filter((c) => c.column.length > 0);
      const sql = `SELECT ${b.column.length > 0 ? escapeIdent(b.column) : "*"} FROM ${escapeIdent(b.table)}${whereSql(conds)}`;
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
      const sql = `UPDATE ${escapeIdent(b.table)} SET ${sets.map((v) => `${escapeIdent(v.column)} = ?`).join(", ")}${whereSql(conds)}`;
      const params = [
        ...sets.map((v) => emitText(v.value)),
        ...conds.map((c) => emitText(c.value)),
      ];
      return [`${i}db_exec(${pyStr(sql)}, ${pyTuple(params)})`];
    }
    case "db_delete": {
      if (b.table.length === 0) return [`${i}pass  # укажите таблицу`];
      const conds = b.conditions.filter((c) => c.column.length > 0);
      const sql = `DELETE FROM ${escapeIdent(b.table)}${whereSql(conds)}`;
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

/**
 * Labels of every callback-kind inline button in the flow (nested blocks included).
 * The generated bot answers them but has no per-button handlers yet.
 */
function callbackButtonLabels(flow: Flow): string[] {
  const out: string[] = [];
  const walk = (blocks: Block[]): void => {
    for (const b of blocks) {
      if (b.type === "buttons") {
        for (const btn of b.buttons) {
          if (btn.kind === "callback" && btn.label.trim().length > 0 && !out.includes(btn.label))
            out.push(btn.label);
        }
      }
      const nested = nestedBlocks(b);
      if (nested) walk(nested);
    }
  };
  for (const c of flow.commands) walk(c.blocks);
  return out;
}

/** Startup print that warns about callback buttons needing a manual handler. */
function callbackWarningPrint(labels: string[], indent: string): string {
  return `${indent}print(${pyStr(`⚠️ Кнопки-колбэки без обработчика: ${labels.map((l) => `«${docText(l)}»`).join(", ")} — добавьте обработчик вручную`)})`;
}

function singleFileDiscord(
  flow: Flow,
  allNeeds: DiscordNeeds,
  ctx: Ctx,
  botName: string,
  cbLabels: string[],
): string {
  const hasDbInit = flow.init.some((b) => b.type === "db_init");
  const needsDb = allNeeds.db || hasDbInit || hasBroadcast(flow);
  const scheduled = scheduledBlocks(flow);
  const cmdIdx = flow.commands
    .map((_c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "command");
  const msgIdx = flow.commands
    .map((_c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "message");

  const lines: string[] = [];
  lines.push("import asyncio");
  if (scheduled.length > 0) lines.push("import datetime");
  lines.push("import json");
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
  lines.push(IS_ADMIN_DEF);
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
  lines.push("");
  lines.push("");
  for (const l of ANALYTICS_HELPER.split("\n")) lines.push(l);

  if (allNeeds.buttons) {
    lines.push("");
    lines.push("");
    for (const l of DISCORD_BUTTONS_BODY.split("\n")) lines.push(l);
  }

  if (allNeeds.selectMenu) {
    lines.push("");
    lines.push("");
    for (const l of DISCORD_SELECT_BODY.split("\n")) lines.push(l);
  }

  if (allNeeds.http) {
    lines.push("");
    lines.push("");
    // Defs only — os/re/aiohttp are already imported at the top of the file.
    for (const l of API_DEFS.split("\n")) lines.push(l);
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

  if (scheduled.length > 0) {
    lines.push("");
    lines.push("");
    for (const l of SCHEDULE_HELPER_BODY.split("\n")) lines.push(l);
    lines.push("");
    lines.push("");
    lines.push(...discordScheduledDefs(flow, ctx));
    lines.pop();
    lines.pop();
  }

  const hasSlash = cmdIdx.length > 0;

  if (hasSlash) {
    lines.push("");
    lines.push("");
    for (const l of DISCORD_SLASH_BODY.split("\n")) lines.push(l);
  }

  lines.push("");
  lines.push("");
  if (hasSlash) lines.push("_TREE_SYNCED = False");
  if (scheduled.length > 0) lines.push("_SCHEDULED_STARTED = False");
  lines.push("intents = discord.Intents.default()");
  lines.push("intents.message_content = True");
  lines.push('bot = commands.Bot(command_prefix="!", intents=intents, help_command=None)');

  for (const i of [...cmdIdx, ...msgIdx]) {
    const cmd = flow.commands[i]!;
    lines.push("");
    lines.push("");
    lines.push(
      `# ${cmd.trigger === "command" ? `Команда /${docText(cmd.name)}` : `Реакция на «${docText(cmd.name)}»`}`,
    );
    lines.push(`async def run_${ctx.idents[i]}(message: discord.Message) -> None:`);
    lines.push(...renderDiscordRunnerBody(cmd.blocks, 1, ctx));
  }

  for (const i of cmdIdx) {
    const cmd = flow.commands[i]!;
    lines.push("");
    lines.push("");
    lines.push(
      `@bot.tree.command(name=${pyStr(cmd.name)}, description=${pyStr(slashDescription(cmd.description, cmd.name))})`,
    );
    lines.push(`async def slash_${ctx.idents[i]}(interaction: discord.Interaction) -> None:`);
    lines.push(`${INDENT}track_analytics("command", interaction.user.id, ${pyStr(cmd.name)})`);
    lines.push(`${INDENT}await interaction.response.defer()`);
    lines.push(`${INDENT}_msg = SlashMessage(interaction)`);
    lines.push(`${INDENT}await run_${ctx.idents[i]}(_msg)`);
    lines.push(`${INDENT}if not _msg.sent:`);
    lines.push(`${INDENT}${INDENT}await interaction.followup.send("✅", ephemeral=True)`);
  }

  lines.push("");
  lines.push("");
  lines.push("@bot.event");
  lines.push("async def on_message(message: discord.Message) -> None:");
  lines.push(`${INDENT}if message.author.bot:`);
  lines.push(`${INDENT}${INDENT}return`);
  lines.push("");
  lines.push(`${INDENT}uid = message.author.id`);
  lines.push(`${INDENT}track_analytics("message", uid)`);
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
  lines.push("");
  lines.push("@bot.event");
  lines.push("async def on_ready() -> None:");
  if (hasSlash) {
    lines.push(`${INDENT}global _TREE_SYNCED`);
    lines.push(`${INDENT}if not _TREE_SYNCED:`);
    lines.push(`${INDENT}${INDENT}try:`);
    lines.push(`${INDENT}${INDENT}${INDENT}_synced = await bot.tree.sync()`);
    lines.push(
      `${INDENT}${INDENT}${INDENT}print(f"Slash-команды синхронизированы: {len(_synced)}")`,
    );
    lines.push(`${INDENT}${INDENT}except discord.DiscordException as e:`);
    lines.push(
      `${INDENT}${INDENT}${INDENT}print(f"Не удалось синхронизировать slash-команды: {e}")`,
    );
    lines.push(`${INDENT}${INDENT}_TREE_SYNCED = True`);
  }
  lines.push(...discordScheduledStarts(flow, INDENT));
  lines.push(`${INDENT}print(f"Бот {bot.user} успешно запущен!")`);
  if (cbLabels.length > 0) lines.push(callbackWarningPrint(cbLabels, INDENT));

  lines.push("");
  lines.push("");
  lines.push("def main() -> None:");
  if (hasDbInit) lines.push(`${INDENT}init_db()`);
  lines.push(`${INDENT}bot.run(DISCORD_TOKEN)`);
  lines.push("");
  lines.push("");
  lines.push('if __name__ == "__main__":');
  lines.push(`${INDENT}main()`);

  return pythonFile(
    `Discord-бот «${docText(botName)}», собранный в AnyConstructor.`,
    lines.join("\n"),
  );
}

function discordModuleFile(cmd: CommandBlock, ctx: Ctx): string {
  const n = newDiscordNeeds();
  scanDiscordNeeds(cmd.blocks, n);
  const isCmd = cmd.trigger === "command";
  const doc = isCmd
    ? `Команда /${docText(cmd.name)}.`
    : `Реакция на сообщение «${docText(cmd.name)}».`;

  const lines: string[] = [];
  if (n.delay) lines.push("import asyncio");
  lines.push("import discord");
  lines.push("");
  const local: string[] = [];
  if (n.adminIf) local.push("from config import is_admin");
  if (n.http)
    local.push(
      n.secrets ? "from api import fmt_secrets, http_request" : "from api import http_request",
    );
  if (n.db || n.broadcast) local.push("from db import db_exec, db_fetch_all, db_fetch_one");
  const fromStorage = ["user_vars_of"];
  if (n.ask) fromStorage.push("wait_for_reply");
  if (n.fmt) fromStorage.push("fmt");
  if (n.buttons) fromStorage.push("make_buttons_view");
  if (n.selectMenu) fromStorage.push("make_select_view");
  local.push(`from storage import ${fromStorage.sort().join(", ")}`);
  lines.push(...local.sort());
  lines.push("");
  if (n.broadcast) {
    lines.push("bot = None  # ссылку на бота ставит setup_handlers, нужна для рассылки в DM");
    lines.push("");
  }
  lines.push("");
  lines.push("async def run(message: discord.Message) -> None:");
  lines.push(...renderDiscordRunnerBody(cmd.blocks, 1, ctx));

  return pythonFile(doc, lines.join("\n"));
}

export function generateDiscordFiles(
  botName: string,
  rawFlow: Flow,
  style: CodeStyle,
  opts: { secretValues?: Record<string, string>; mediaPaths?: Map<string, string> } = {},
): GeneratedFiles {
  const flow: Flow = {
    ...rawFlow,
    commands: rawFlow.commands.map((c) => ({
      ...c,
      blocks: getCommandBlocks(c, rawFlow),
    })),
  };
  const idents = commandIdents(flow);
  const names = flow.commands.map((c) => c.name);
  const modules = style === "multi" ? idents.map((x) => `h_${x}`) : [];
  const ctx: Ctx = { idents, modules, names, mediaPaths: opts.mediaPaths };

  const allNeeds = flow.commands
    .map((c) => {
      const n = newDiscordNeeds();
      scanDiscordNeeds(c.blocks, n);
      return n;
    })
    .reduce(mergeDiscordNeeds, newDiscordNeeds());

  const hasDbInit = flow.init.some((b) => b.type === "db_init");
  const needsDb = allNeeds.db || hasDbInit || hasBroadcast(flow);
  const scheduled = scheduledBlocks(flow);

  const files: GeneratedFiles = {
    ".env": envFile(flow, opts.secretValues),
    "requirements.txt": discordRequirements(allNeeds.http),
    "README.md": discordReadme(
      style === "single" ? "bot.py" : "main.py",
      needsDb,
      flowSecretRefs(flow),
      opts.secretValues !== undefined,
      allNeeds.mediaFile,
    ),
  };

  const cbLabels = callbackButtonLabels(flow);

  if (style === "single") {
    files["bot.py"] = singleFileDiscord(flow, allNeeds, ctx, botName, cbLabels);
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


${IS_ADMIN_DEF}`,
  );

  const storageParts = [DISCORD_STORAGE_BODY];
  if (allNeeds.buttons) {
    storageParts.push(DISCORD_BUTTONS_BODY);
  }
  if (allNeeds.selectMenu) {
    storageParts.push(DISCORD_SELECT_BODY);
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
    .map((_c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "command");
  const msgIdx = flow.commands
    .map((_c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "message");

  for (const i of [...cmdIdx, ...msgIdx]) {
    const cmd = flow.commands[i]!;
    files[`handlers/${modules[i]}.py`] = discordModuleFile(cmd, ctx);
  }

  const modNames = [...cmdIdx, ...msgIdx].map((i) => modules[i]!);
  const hasSlash = cmdIdx.length > 0;
  const hLines: string[] = [
    "import discord",
    "from discord.ext import commands",
    "from storage import PENDING_REPLIES, track_analytics",
    ...(modNames.length > 0 ? [`from . import ${[...new Set(modNames)].sort().join(", ")}`] : []),
    "",
  ];
  if (hasSlash) hLines.push(...DISCORD_SLASH_BODY.split("\n"), "");
  hLines.push("", "def setup_handlers(bot: commands.Bot) -> None:");
  if (hasBroadcast(flow)) {
    for (const mod of [...new Set(modNames)]) hLines.push(`${INDENT}${mod}.bot = bot`);
  }
  for (const i of cmdIdx) {
    const cmd = flow.commands[i]!;
    hLines.push(
      `${INDENT}@bot.tree.command(name=${pyStr(cmd.name)}, description=${pyStr(slashDescription(cmd.description, cmd.name))})`,
      `${INDENT}async def slash_${idents[i]}(interaction: discord.Interaction) -> None:`,
      `${INDENT}${INDENT}track_analytics("command", interaction.user.id, ${pyStr(cmd.name)})`,
      `${INDENT}${INDENT}await interaction.response.defer()`,
      `${INDENT}${INDENT}_msg = SlashMessage(interaction)`,
      `${INDENT}${INDENT}await ${modules[i]}.run(_msg)`,
      `${INDENT}${INDENT}if not _msg.sent:`,
      `${INDENT}${INDENT}${INDENT}await interaction.followup.send("✅", ephemeral=True)`,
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
    `${INDENT}${INDENT}track_analytics("message", uid)`,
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
  files["handlers/__init__.py"] = pythonFile("Обработчики бота.", hLines.join("\n"));

  const mainLines = [
    "import asyncio",
    ...(scheduled.length > 0 ? ["import datetime"] : []),
    "import discord",
    "from discord.ext import commands",
    "",
    "import config",
    "from handlers import setup_handlers",
    ...(hasDbInit ? ["from db import init_db"] : []),
    ...(scheduled.length > 0 ? ["from db import db_fetch_all"] : []),
    "",
    ...(hasSlash ? ["_TREE_SYNCED = False", ""] : []),
    ...(scheduled.length > 0 ? ["_SCHEDULED_STARTED = False", ""] : []),
    "intents = discord.Intents.default()",
    "intents.message_content = True",
    'bot = commands.Bot(command_prefix="!", intents=intents, help_command=None)',
    "",
    "",
    ...(scheduled.length > 0
      ? [...SCHEDULE_HELPER_BODY.split("\n"), "", "", ...discordScheduledDefs(flow, ctx)]
      : []),
    "@bot.event",
    "async def on_ready() -> None:",
    ...(hasSlash
      ? [
          `${INDENT}global _TREE_SYNCED`,
          `${INDENT}if not _TREE_SYNCED:`,
          `${INDENT}${INDENT}try:`,
          `${INDENT}${INDENT}${INDENT}_synced = await bot.tree.sync()`,
          `${INDENT}${INDENT}${INDENT}print(f"Slash-команды синхронизированы: {len(_synced)}")`,
          `${INDENT}${INDENT}except discord.DiscordException as e:`,
          `${INDENT}${INDENT}${INDENT}print(f"Не удалось синхронизировать slash-команды: {e}")`,
          `${INDENT}${INDENT}_TREE_SYNCED = True`,
        ]
      : []),
    ...discordScheduledStarts(flow, INDENT),
    `${INDENT}print(f"Бот {bot.user} успешно запущен!")`,
    ...(cbLabels.length > 0 ? [callbackWarningPrint(cbLabels, INDENT)] : []),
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

import type {
  Block,
  CommandBlock,
  Flow,
  InlineButton,
  MediaAttachment,
  MessageBlock,
} from "../flow";
import { callbackPayload, flowSecretRefs, getCommandBlocks, hasSecretRef } from "../flow";
import {
  API_DEFS,
  API_BODY,
  DB_HELPERS_BODY,
  INDENT,
  ANALYTICS_HELPER,
  STORAGE_BODY,
  IS_ADMIN_DEF,
  SCHEDULE_HELPER_BODY,
  adminDict,
  adminGuard,
  blockTexts,
  broadcastSql,
  hasBroadcast,
  commandIdents,
  docText,
  emitHttpText,
  emitText,
  mediaRefPath,
  escapeIdent,
  gotoLines,
  hasVarRef,
  initDbDef,
  pyStr,
  pyTuple,
  pythonFile,
  scheduleArgs,
  scheduleLabel,
  scheduledBlocks,
  secretEnvLines,
  suite,
  whereSql,
  type CodeStyle,
  type Ctx,
  type GeneratedFiles,
} from "./shared";

/** Callback payload for a value, honoring Telegram's 64-byte callback_data limit. */
function callbackData(btn: InlineButton): string {
  return callbackPayload(btn.value.length > 0 ? btn.value : btn.label);
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Menu picks resolved to live commands; dead menu entries are reported separately. */
type MenuSelection = { commands: CommandBlock[]; dead: string[] };

function menuCommands(flow: Flow): MenuSelection {
  const menu = flow.init.find((b) => b.type === "commands_menu");
  if (!menu || menu.type !== "commands_menu") return { commands: [], dead: [] };
  const commands = flow.commands.filter((c) => c.trigger === "command" && c.name.length > 0);
  if (menu.all) return { commands, dead: [] };
  // The menu stores command ids (stable across renames); ids that no longer exist
  // are skipped loudly in the generated code instead of silently shrinking the menu.
  const byId = new Map(commands.map((c) => [c.id, c]));
  const out: CommandBlock[] = [];
  const dead: string[] = [];
  for (const entry of menu.commands) {
    const hit = byId.get(entry);
    if (hit) out.push(hit);
    else dead.push(entry);
  }
  return { commands: out, dead };
}

function hasMenuBlock(flow: Flow): boolean {
  return flow.init.some((b) => b.type === "commands_menu");
}

/** Telegram send* method per media kind (aiogram Message.answer_*). */
const TG_MEDIA_METHOD: Record<MediaAttachment["kind"], string> = {
  photo: "answer_photo",
  video: "answer_video",
  animation: "answer_animation",
  document: "answer_document",
  audio: "answer_audio",
  sticker: "answer_sticker",
};

/**
 * Python expression for a media argument of a `message.answer_*` call:
 * URL / file_id go verbatim; an uploaded file becomes an FSInputFile opened
 * relative to the generated project root.
 */
function tgMediaExpr(media: MediaAttachment, ctx: Ctx): string {
  if (media.source === "url") return pyStr(media.url);
  if (media.source === "file_id") return pyStr(media.fileId);
  const projectPath = ctx.mediaPaths?.get(media.file) ?? `media/${media.file}`;
  return `FSInputFile(${pyStr(projectPath)})`;
}

/** Runtime capabilities used by a block list (drives imports and helpers). */
type Needs = {
  inline: boolean;
  replyKb: boolean;
  removeKb: boolean;
  reaction: boolean;
  ask: boolean;
  http: boolean;
  /** True when any block text references {secret:NAME} (drives the fmt_secrets import). */
  secrets: boolean;
  delay: boolean;
  adminIf: boolean;
  fmt: boolean;
  sent: boolean;
  db: boolean;
  fsm: boolean;
  /** A block attaches uploaded media (drives the FSInputFile import). */
  mediaFile: boolean;
  /** An edit_message with media is present (drives InputMedia* imports). */
  editMedia: boolean;
  /** A broadcast or scheduled message block is present (drives the scheduler + db helpers). */
  broadcast: boolean;
};

function newNeeds(): Needs {
  return {
    inline: false,
    replyKb: false,
    removeKb: false,
    reaction: false,
    ask: false,
    http: false,
    secrets: false,
    delay: false,
    adminIf: false,
    fmt: false,
    sent: false,
    db: false,
    fsm: false,
    mediaFile: false,
    editMedia: false,
    broadcast: false,
  };
}

/** User-facing strings a block can carry; drives {variable} substitution. */

function scanNeeds(blocks: Block[], n: Needs): void {
  for (const b of blocks) {
    if (blockTexts(b).some(hasVarRef)) n.fmt = true;
    if (blockTexts(b).some(hasSecretRef)) n.secrets = true;
    if (b.type === "message" && b.media?.source === "file") n.mediaFile = true;
    if (b.type === "message" && (b.recipients === "all" || b.schedule)) n.broadcast = true;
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
      case "edit_message":
        n.sent = true;
        if (b.media?.source === "file") n.mediaFile = true;
        if (b.media) n.editMedia = true;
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
    secrets: a.secrets || b.secrets,
    delay: a.delay || b.delay,
    adminIf: a.adminIf || b.adminIf,
    fmt: a.fmt || b.fmt,
    sent: a.sent || b.sent,
    db: a.db || b.db,
    fsm: a.fsm || b.fsm,
    mediaFile: a.mediaFile || b.mediaFile,
    editMedia: a.editMedia || b.editMedia,
    broadcast: a.broadcast || b.broadcast,
  };
}

/** aiogram type imports required by the given capabilities. */
function typeImports(
  n: Needs,
  opts: { menu: boolean; callbacks: boolean; webhook?: boolean },
): string[] {
  const types = ["Message"];
  if (opts.webhook) types.push("Update");
  if (opts.callbacks) types.push("CallbackQuery");
  if (n.inline) types.push("InlineKeyboardButton", "InlineKeyboardMarkup");
  if (n.replyKb) types.push("KeyboardButton", "ReplyKeyboardMarkup");
  if (n.removeKb) types.push("ReplyKeyboardRemove");
  if (n.reaction) types.push("ReactionTypeEmoji");
  if (n.mediaFile) types.push("FSInputFile");
  if (n.editMedia)
    types.push(
      "InputMediaAnimation",
      "InputMediaAudio",
      "InputMediaDocument",
      "InputMediaPhoto",
      "InputMediaVideo",
    );
  if (opts.menu) types.push("BotCommand");
  return types.sort();
}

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
        collectStepListeners(b.blocks, [...guards, adminGuard(b.permission)], out);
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

/** aiogram Bot send* method per media kind (answer_* are Message methods, send_* are Bot methods). */
const TG_SEND_METHOD: Record<MediaAttachment["kind"], string> = {
  photo: "send_photo",
  video: "send_video",
  animation: "send_animation",
  document: "send_document",
  audio: "send_audio",
  sticker: "send_sticker",
};

/**
 * Lines sending a message block to one recipient via a Bot object
 * (`message.bot` inside a handler, the `bot` argument in a scheduled job).
 */
function tgSendToLines(
  b: MessageBlock,
  level: number,
  ctx: Ctx,
  botExpr: string,
  targetExpr: string,
  varsExpr = "uvars",
): string[] {
  const i = INDENT.repeat(level);
  if (!b.media)
    return [`${i}await ${botExpr}.send_message(${targetExpr}, ${emitText(b.text, varsExpr)})`];
  const method = TG_SEND_METHOD[b.media.kind];
  const caption =
    b.media.kind === "sticker" || b.text.length === 0 ? "" : emitText(b.text, varsExpr);
  return [
    caption.length > 0
      ? `${i}await ${botExpr}.${method}(${targetExpr}, ${tgMediaExpr(b.media, ctx)}, caption=${caption})`
      : `${i}await ${botExpr}.${method}(${targetExpr}, ${tgMediaExpr(b.media, ctx)})`,
  ];
}

/** Body lines of one scheduled job (level 2: inside `while True`, after the sleep). */
function tgScheduledBody(b: MessageBlock, ctx: Ctx): string[] {
  const i2 = INDENT.repeat(2);
  const sql = broadcastSql(b);
  if (!sql)
    return [`${i2}pass  # укажите получателей «всем пользователям» и таблицу в блоке «Сообщение»`];
  return [
    `${i2}_targets = db_fetch_all(${pyStr(sql)})`,
    `${i2}for _tgt in _targets:`,
    `${i2}${INDENT}try:`,
    ...tgSendToLines(b, 4, ctx, "bot", "_tgt[0]"),
    `${i2}${INDENT}except Exception:`,
    `${i2}${INDENT}${INDENT}pass`,
  ];
}

/** Emits one background job per scheduled message block (no-op when there are none). */
function tgScheduledDefs(flow: Flow, ctx: Ctx): string[] {
  const out: string[] = [];
  scheduledBlocks(flow).forEach((b, idx) => {
    const schedule = b.schedule!;
    out.push(`# Расписание: ${scheduleLabel(schedule)}`);
    out.push(`async def _scheduled_${idx}(bot) -> None:`);
    out.push(`${INDENT}while True:`);
    out.push(
      `${INDENT}${INDENT}await asyncio.sleep(_seconds_until_next_run(${scheduleArgs(schedule)}))`,
    );
    out.push(...tgScheduledBody(b, ctx));
    out.push("");
    out.push("");
  });
  return out;
}

function tgScheduledStarts(flow: Flow, indent: string): string[] {
  return scheduledBlocks(flow).map(
    (_, idx) => `${indent}asyncio.create_task(_scheduled_${idx}(bot))`,
  );
}

function renderBlock(b: Block, level: number, ctx: Ctx, track: boolean): string[] {
  const i = INDENT.repeat(level);
  // When pin/delete needs the bot's last message, every send stores it in `sent_msg`.
  const lead = track ? "sent_msg = " : "";
  switch (b.type) {
    case "message": {
      const sql = broadcastSql(b);
      if (b.schedule) {
        return [
          `${i}# по расписанию (${scheduleLabel(b.schedule)}): рассылку выполняет фоновая задача _scheduled_*`,
        ];
      }
      if (sql) {
        return [
          `${i}# рассылка: всем пользователям из таблицы «${b.broadcastTable ?? ""}»`,
          `${i}_targets = db_fetch_all(${pyStr(sql)})`,
          `${i}for _tgt in _targets:`,
          `${i}${INDENT}try:`,
          ...tgSendToLines(b, level + 2, ctx, "message.bot", "_tgt[0]"),
          `${i}${INDENT}except Exception:`,
          `${i}${INDENT}${INDENT}pass`,
        ];
      }
      if (!b.media) return [`${i}${lead}await message.answer(${emitText(b.text)})`];
      const method = TG_MEDIA_METHOD[b.media.kind];
      const caption = b.media.kind === "sticker" || b.text.length === 0 ? "" : emitText(b.text);
      return [
        caption.length > 0
          ? `${i}${lead}await message.${method}(${tgMediaExpr(b.media, ctx)}, caption=${caption})`
          : `${i}${lead}await message.${method}(${tgMediaExpr(b.media, ctx)})`,
      ];
    }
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
          // url values go through fmt() so {variable} refs work; callback_data stays a
          // plain literal because the generated dispatcher answers every callback and
          // Telegram's 64-byte callback_data limit is enforced by callbackData().
          const kw =
            btn.kind === "url"
              ? `url=${emitText(btn.value)}`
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
        `${i}${lead}await message.answer_poll(${emitText(b.question)}, [${b.options.map((o) => emitText(o)).join(", ")}])`,
      ];
    case "quiz": {
      const args = [
        emitText(b.question),
        `[${b.options.map((o) => emitText(o)).join(", ")}]`,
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
        `${i}uvars[${pyStr(b.variable)}] = await wait_for_reply(uid)`,
      ];
    case "set_variable":
      return [`${i}uvars[${pyStr(b.variable)}] = ${emitText(b.value)}`];
    case "pin_message":
      return [`${i}if sent_msg is not None:`, `${i}${INDENT}await sent_msg.pin()`];
    case "delete_message":
      return b.target === "user"
        ? [`${i}await message.delete()`]
        : [`${i}if sent_msg is not None:`, `${i}${INDENT}await sent_msg.delete()`];
    case "edit_message": {
      if (!b.media) {
        return [
          `${i}if sent_msg is not None:`,
          `${i}${INDENT}await sent_msg.edit_text(${emitText(b.text)})`,
        ];
      }
      // Media edit: swap the attachment (caption = new text), keep the message.
      const method = b.media.kind;
      const mediaExpr = tgMediaExpr(b.media, ctx);
      const inputMedia = `InputMedia${method.charAt(0).toUpperCase()}${method.slice(1)}`;
      const captionArg = b.media.kind === "sticker" ? "" : `, caption=${emitText(b.text)}`;
      return [
        `${i}if sent_msg is not None:`,
        `${i}${INDENT}await sent_msg.edit_media(media=${inputMedia}(${mediaExpr}${captionArg}))`,
      ];
    }
    case "http_request": {
      const args = [pyStr(b.method), emitHttpText(b.url)];
      if (b.body.length > 0) args.push(emitHttpText(b.body));
      const call = `await http_request(${args.join(", ")})`;
      return [b.variable.length > 0 ? `${i}uvars[${pyStr(b.variable)}] = ${call}` : `${i}${call}`];
    }
    case "goto":
      return gotoLines(b.command, level, ctx, "uid");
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
        `${i}if ${adminGuard(b.permission)}:`,
        ...suite(renderBlocks(b.blocks, level + 1, ctx, track), level + 1),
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
    case "embed":
    case "set_role":
    case "select_menu":
      // Discord-only blocks never reach Telegram codegen (the palette hides them).
      return [`${i}pass  # блок доступен только в Discord`];
  }
}

/**
 * Body of a handler run: resolves the presser's uid (for callbacks the presser
 * is callback.from_user, not the message author, which is the bot itself), the
 * variables dict and the optional sent-message tracker, then renders the blocks.
 */
function renderRunnerBody(
  blocks: Block[],
  level: number,
  ctx: Ctx,
  uidExpr = "message.from_user.id if message.from_user else 0",
): string[] {
  const i = INDENT.repeat(level);
  const n = newNeeds();
  scanNeeds(blocks, n);
  return [
    `${i}uid = ${uidExpr}`,
    `${i}uvars = user_vars_of(uid)`,
    ...(n.sent ? [`${i}sent_msg = None`] : []),
    ...renderBlocks(blocks, level, ctx, n.sent),
  ];
}

/** One-line docstring text, safe to embed between triple quotes. */

function menuSetup(menu: MenuSelection): string[] {
  const lines: string[] = [];
  if (menu.dead.length > 0)
    lines.push(
      `${INDENT}# Меню ссылается на удалённые команды: ${menu.dead.map((d) => `«${docText(d)}»`).join(", ")}`,
    );
  if (menu.commands.length === 0) {
    lines.push(`${INDENT}await bot.set_my_commands([])`);
    return lines;
  }
  lines.push(`${INDENT}await bot.set_my_commands(`, `${INDENT}${INDENT}[`);
  for (const c of menu.commands) {
    const desc = c.description.trim() || c.name;
    lines.push(
      `${INDENT}${INDENT}${INDENT}BotCommand(command=${pyStr(c.name)}, description=${pyStr(desc)}),`,
    );
  }
  lines.push(`${INDENT}${INDENT}]`, `${INDENT})`);
  return lines;
}

function readme(
  entry: string,
  withDb: boolean,
  secretNames: string[],
  secretsIncluded: boolean,
  withMedia = false,
): string {
  const lines = [
    "# Бот из AnyConstructor",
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

function envFile(flow: Flow, secretValues?: Record<string, string>): string {
  const lines = ["# Токен бота от @BotFather", "BOT_TOKEN="];
  lines.push(...secretEnvLines(flowSecretRefs(flow), secretValues), "");
  return lines.join("\n");
}

function requirements(withHttp: boolean): string {
  const lines = ["aiogram>=3.31,<4", "python-dotenv>=1.0"];
  if (withHttp) lines.push("aiohttp>=3.10");
  return [...lines, ""].join("\n");
}

type WebhookDef = { port: number; secret: string; path: string; url: string };

/**
 * Webhook settings read from .env. The hosting manager writes these values;
 * a downloaded project leaves WEBHOOK_MODE=0 and keeps long polling.
 */
function webhookConfig(defs: { webhook?: WebhookDef | undefined }): string {
  const w = defs.webhook;
  return [
    `WEBHOOK_MODE = os.getenv("WEBHOOK_MODE", "${w ? "1" : "0"}") == "1"`,
    `WEBHOOK_PORT = int(os.getenv("WEBHOOK_PORT", "${w?.port ?? 8080}"))`,
    `WEBHOOK_PATH = os.getenv("WEBHOOK_PATH", ${JSON.stringify(w?.path ?? "/webhook")})`,
    `WEBHOOK_URL = os.getenv("WEBHOOK_URL", "")`,
    `WEBHOOK_SECRET = os.getenv("WEBHOOK_SECRET", "")`,
  ].join("\n");
}

const STEP_BODY = `USER_STEPS: dict[int, str] = {}


def user_step_of(user_id: int) -> str:
    return USER_STEPS.get(user_id, "")


def set_user_step(user_id: int, step: str) -> None:
    USER_STEPS[user_id] = step


def clear_user_step(user_id: int) -> None:
    USER_STEPS.pop(user_id, None)`;

const COMMON_BODY = `from aiogram import Router
from aiogram.types import CallbackQuery, Message

from storage import PENDING_REPLIES, track_analytics

router = Router()


@router.message(lambda m: m.from_user is not None and m.from_user.id in PENDING_REPLIES)
async def capture_reply(message: Message) -> None:
    uid = message.from_user.id if message.from_user else 0
    track_analytics("message", uid)
    fut = PENDING_REPLIES.pop(uid, None)
    if fut is not None and not fut.done():
        fut.set_result(message.text or message.caption or "")


@router.callback_query()
async def on_callback(callback: CallbackQuery) -> None:
    track_analytics("callback", callback.from_user.id if callback.from_user else None)
    await callback.answer()`;

export function generateTelegramFiles(
  botName: string,
  rawFlow: Flow,
  style: CodeStyle,
  opts: {
    secretValues?: Record<string, string>;
    webhook?: { port: number; secret: string; path: string; url: string };
    mediaPaths?: Map<string, string>;
  } = {},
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
      const n = newNeeds();
      scanNeeds(c.blocks, n);
      return n;
    })
    .reduce(mergeNeeds, newNeeds());

  const hasDbInit = flow.init.some((b) => b.type === "db_init");
  const needsDb = allNeeds.db || hasDbInit || hasBroadcast(flow);

  const secretNames = flowSecretRefs(flow);
  const defs = { webhook: opts.webhook };
  const files: GeneratedFiles = {
    ".env": envFile(flow, opts.secretValues),
    "requirements.txt": requirements(allNeeds.http || !!opts.webhook),
    "README.md": readme(
      style === "single" ? "bot.py" : "main.py",
      needsDb,
      secretNames,
      opts.secretValues !== undefined,
      allNeeds.mediaFile,
    ),
  };

  if (style === "single") {
    files["bot.py"] = singleFile(flow, allNeeds, ctx, botName, opts.webhook);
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

${webhookConfig(defs)}

${adminDict(flow)}


${IS_ADMIN_DEF}`,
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
    .map((_c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "command");
  const msgIdx = flow.commands
    .map((_c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "message");
  const cbIdx = flow.commands
    .map((_c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "callback");

  const modNames = [...cmdIdx, ...cbIdx, ...msgIdx].map((i) => modules[i]!);
  const listeners = stepListenersOf(flow);
  const imports = [
    "from aiogram import Router",
    "from aiogram.types import Message",
    "from storage import track_analytics",
    `from . import ${[...modNames, ...(listeners.length > 0 ? ["steps"] : []), "common"].sort().join(", ")}`,
  ];

  // Handler precedence (different update types never shadow each other): commands and
  // callback handlers first, then the reply capture + catch-all answer (common),
  // then step listeners, then plain message triggers.
  const initLines = ["router = Router()"];
  for (const i of cmdIdx) initLines.push(`router.include_router(${modules[i]}.router)`);
  for (const i of cbIdx) initLines.push(`router.include_router(${modules[i]}.router)`);
  initLines.push("router.include_router(common.router)");
  if (listeners.length > 0) initLines.push("router.include_router(steps.router)");
  for (const i of msgIdx) initLines.push(`router.include_router(${modules[i]}.router)`);
  // Catch-all message counting goes last, after every specific handler above.
  initLines.push(
    "",
    "@router.message()",
    "async def track_message(message: Message) -> None:",
    `${INDENT}track_analytics("message", message.from_user.id if message.from_user else None)`,
  );
  files["handlers/__init__.py"] = pythonFile(
    "Обработчики бота.",
    [...imports, "", ...initLines].join("\n"),
  );

  for (const i of [...cmdIdx, ...cbIdx, ...msgIdx]) {
    const cmd = flow.commands[i]!;
    files[`handlers/${modules[i]}.py`] = moduleFile(cmd, ctx);
  }
  if (listeners.length > 0) files["handlers/steps.py"] = stepsModuleFile(listeners, ctx);

  files["main.py"] = pythonFile(
    "Точка входа: запуск бота.",
    mainBody(
      flow,
      {
        menu: hasMenuBlock(flow),
        fromConfig: true,
        dbInit: hasDbInit,
        webhook: opts.webhook,
      },
      ctx,
    ),
  );
  return files;
}

function moduleFile(cmd: CommandBlock, ctx: Ctx): string {
  const n = newNeeds();
  scanNeeds(cmd.blocks, n);
  const isCmd = cmd.trigger === "command";
  const isCb = cmd.trigger === "callback";
  const doc = isCmd
    ? `Команда /${docText(cmd.name)}.`
    : isCb
      ? `Отвечает на нажатие inline-кнопки «${docText(cmd.name)}».`
      : `Реакция на сообщение «${docText(cmd.name)}».`;

  const lines: string[] = [];
  if (n.delay) lines.push("import asyncio");
  const aiogram = isCmd ? ["Router"] : ["F", "Router"];
  lines.push(`from aiogram import ${aiogram.sort().join(", ")}`);
  if (isCmd) lines.push("from aiogram.filters import Command");
  lines.push(
    `from aiogram.types import ${typeImports(n, { menu: false, callbacks: isCb }).join(", ")}`,
  );
  lines.push("");
  const local: string[] = [];
  if (n.adminIf) local.push("from config import is_admin");
  if (n.http)
    local.push(
      n.secrets ? "from api import fmt_secrets, http_request" : "from api import http_request",
    );
  if (n.db || n.broadcast) local.push("from db import db_exec, db_fetch_all, db_fetch_one");
  const fromStorage = ["track_analytics", "user_vars_of"];
  if (n.ask) fromStorage.push("wait_for_reply");
  if (n.fmt) fromStorage.push("fmt");
  if (n.fsm) fromStorage.push("user_step_of", "set_user_step", "clear_user_step");
  local.push(`from storage import ${fromStorage.join(", ")}`);
  lines.push(...local.sort());
  lines.push("");
  lines.push("router = Router()");
  lines.push("");
  lines.push("");
  // Callback handlers need the presser's uid (message.from_user is the bot itself);
  // uid is also threaded through `goto`, so every run() accepts it.
  lines.push("async def run(message: Message, uid: int | None = None) -> None:");
  lines.push(
    ...renderRunnerBody(
      cmd.blocks,
      1,
      ctx,
      "uid if uid is not None else (message.from_user.id if message.from_user else 0)",
    ),
  );
  lines.push("");
  lines.push("");
  if (isCmd) {
    lines.push(`@router.message(Command(${pyStr(cmd.name)}))`);
    lines.push("async def handle(message: Message) -> None:");
    lines.push(
      `${INDENT}track_analytics("command", message.from_user.id if message.from_user else None, ${pyStr(cmd.name)})`,
    );
    lines.push(`${INDENT}await run(message)`);
  } else if (isCb) {
    lines.push(`@router.callback_query(F.data == ${pyStr(callbackPayload(cmd.name))})`);
    lines.push("async def handle(callback: CallbackQuery) -> None:");
    lines.push(
      `${INDENT}track_analytics("callback", callback.from_user.id if callback.from_user else None, ${pyStr(cmd.name)})`,
    );
    lines.push(`${INDENT}message = callback.message`);
    lines.push(`${INDENT}if message is None:`);
    lines.push(`${INDENT}${INDENT}await callback.answer()`);
    lines.push(`${INDENT}${INDENT}return`);
    lines.push(`${INDENT}await run(message, callback.from_user.id if callback.from_user else 0)`);
    lines.push(`${INDENT}await callback.answer()`);
  } else {
    lines.push(`@router.message(F.text == ${pyStr(cmd.name)})`);
    lines.push("async def handle(message: Message) -> None:");
    lines.push(
      `${INDENT}track_analytics("message", message.from_user.id if message.from_user else None, ${pyStr(cmd.name)})`,
    );
    lines.push(`${INDENT}await run(message)`);
  }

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
  lines.push(
    `from aiogram.types import ${typeImports(n, { menu: false, callbacks: false }).join(", ")}`,
  );
  lines.push("");
  const local: string[] = [];
  if (viaAdmin || n.adminIf) local.push("from config import is_admin");
  if (n.http)
    local.push(
      n.secrets ? "from api import fmt_secrets, http_request" : "from api import http_request",
    );
  if (n.db || n.broadcast) local.push("from db import db_exec, db_fetch_all, db_fetch_one");
  const fromStorage = [
    "track_analytics",
    "user_vars_of",
    "user_step_of",
    "set_user_step",
    "clear_user_step",
  ];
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
    lines.push(
      `${INDENT}track_analytics("message", message.from_user.id if message.from_user else None)`,
    );
    lines.push(...renderListenerBody(l, ctx));
  });

  return pythonFile("Сообщения на шагах диалога.", lines.join("\n"));
}

function mainBody(
  flow: Flow,
  opts: { menu: boolean; fromConfig: boolean; dbInit: boolean; webhook?: WebhookDef | undefined },
  ctx: Ctx = { idents: [], modules: [], names: [] },
): string {
  const webhook = !!opts.webhook;
  const scheduled = scheduledBlocks(flow);
  const lines: string[] = [];
  lines.push("import asyncio");
  if (scheduled.length > 0) lines.push("import datetime");
  lines.push("");
  if (webhook) lines.push("from aiohttp import web");
  lines.push("from aiogram import Bot, Dispatcher");
  if (opts.menu || webhook) {
    const types = [opts.menu ? "BotCommand" : null, webhook ? "Update" : null].filter(Boolean);
    lines.push(`from aiogram.types import ${types.join(", ")}`);
  }
  lines.push("");
  if (opts.fromConfig) {
    lines.push(
      webhook
        ? "from config import (\n    BOT_TOKEN,\n    WEBHOOK_MODE,\n    WEBHOOK_PORT,\n    WEBHOOK_PATH,\n    WEBHOOK_URL,\n    WEBHOOK_SECRET,\n)"
        : "from config import BOT_TOKEN",
    );
  }
  if (opts.dbInit) lines.push("from db import init_db");
  if (scheduled.length > 0) lines.push("from db import db_fetch_all");
  lines.push("from handlers import router");
  lines.push("");
  lines.push("dp = Dispatcher()");
  lines.push("dp.include_router(router)");
  lines.push("");
  lines.push("");
  if (scheduled.length > 0) {
    for (const l of SCHEDULE_HELPER_BODY.split("\n")) lines.push(l);
    lines.push("");
    lines.push("");
    lines.push(...tgScheduledDefs(flow, ctx));
  }
  lines.push("async def main() -> None:");
  lines.push(`${INDENT}bot = Bot(BOT_TOKEN)`);
  if (opts.dbInit) lines.push(`${INDENT}init_db()`);
  lines.push(...tgScheduledStarts(flow, INDENT));
  if (opts.menu) lines.push(...menuSetup(menuCommands(flow)));
  if (webhook) {
    lines.push(`${INDENT}if WEBHOOK_MODE:`);
    lines.push(`${INDENT}${INDENT}app = web.Application()`);
    lines.push(`${INDENT}${INDENT}async def on_update(request: web.Request) -> web.Response:`);
    lines.push(`${INDENT}${INDENT}${INDENT}data = await request.json()`);
    lines.push(
      `${INDENT}${INDENT}${INDENT}update = Update.model_validate(data, context={"bot": bot})`,
    );
    lines.push(`${INDENT}${INDENT}${INDENT}await dp.feed_webhook_update(bot, update)`);
    lines.push(`${INDENT}${INDENT}${INDENT}return web.Response()`);
    lines.push(`${INDENT}${INDENT}app.router.add_post(WEBHOOK_PATH, on_update)`);
    lines.push(`${INDENT}${INDENT}runner = web.AppRunner(app)`);
    lines.push(`${INDENT}${INDENT}await runner.setup()`);
    lines.push(`${INDENT}${INDENT}site = web.TCPSite(runner, "127.0.0.1", WEBHOOK_PORT)`);
    lines.push(`${INDENT}${INDENT}await site.start()`);
    lines.push(
      `${INDENT}${INDENT}await bot.set_webhook(WEBHOOK_URL, secret_token=WEBHOOK_SECRET, drop_pending_updates=False)`,
    );
    lines.push(`${INDENT}${INDENT}print(f"Webhook listening on 127.0.0.1:{WEBHOOK_PORT}")`);
    lines.push(`${INDENT}${INDENT}await asyncio.Event().wait()`);
    lines.push(`${INDENT}${INDENT}return`);
    lines.push(`${INDENT}await bot.delete_webhook(drop_pending_updates=False)`);
  }
  lines.push(`${INDENT}await dp.start_polling(bot)`);
  lines.push("");
  lines.push("");
  lines.push('if __name__ == "__main__":');
  lines.push(`${INDENT}asyncio.run(main())`);
  return lines.join("\n");
}

function singleFile(
  flow: Flow,
  allNeeds: Needs,
  ctx: Ctx,
  botName: string,
  webhook?: WebhookDef | undefined,
): string {
  const cmdIdx = flow.commands
    .map((_c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "command");
  const msgIdx = flow.commands
    .map((_c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "message");
  const cbIdx = flow.commands
    .map((_c, i) => i)
    .filter((i) => flow.commands[i]!.trigger === "callback");
  const hasDbInit = flow.init.some((b) => b.type === "db_init");
  const needsDb = allNeeds.db || hasDbInit || hasBroadcast(flow);
  const scheduled = scheduledBlocks(flow);

  const types = typeImports(allNeeds, {
    menu: hasMenuBlock(flow),
    callbacks: true,
    webhook: !!webhook,
  });
  const aiogram = ["Bot", "Dispatcher", "Router"];
  if (msgIdx.length > 0 || cbIdx.length > 0) aiogram.push("F");

  const lines: string[] = [];
  lines.push("import asyncio");
  if (scheduled.length > 0) lines.push("import datetime");
  lines.push("import json");
  lines.push("import os");
  lines.push("import re");
  if (needsDb) lines.push("import sqlite3");
  lines.push("from pathlib import Path");
  lines.push("");
  if (webhook) lines.push("from aiohttp import web");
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
  lines.push(webhookConfig({ ...(webhook ? { webhook } : {}) }));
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
  lines.push("async def wait_for_reply(user_id: int) -> str:");
  lines.push(`${INDENT}fut: asyncio.Future[str] = asyncio.get_running_loop().create_future()`);
  lines.push(`${INDENT}old = PENDING_REPLIES.pop(user_id, None)`);
  lines.push(`${INDENT}if old is not None and not old.done():`);
  lines.push(`${INDENT}${INDENT}old.set_result("")`);
  lines.push(`${INDENT}PENDING_REPLIES[user_id] = fut`);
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
    lines.push(...tgScheduledDefs(flow, ctx));
    lines.pop();
    lines.pop();
  }
  lines.push("");
  lines.push("");
  lines.push("dp = Dispatcher()");
  lines.push("router = Router()");

  // Handler precedence (the update types never shadow each other): commands and
  // callback handlers first, then the reply capture, then message triggers. The
  // callback handlers must come before the catch-all callback answer.
  const emitPair = (i: number) => {
    const cmd = flow.commands[i]!;
    const isCmd = cmd.trigger === "command";
    const isCb = cmd.trigger === "callback";
    lines.push("");
    lines.push("");
    lines.push(
      `# ${isCmd ? `Команда /${docText(cmd.name)}` : isCb ? `Нажатие кнопки «${docText(cmd.name)}»` : `Реакция на «${docText(cmd.name)}»`}`,
    );
    lines.push(`async def run_${ctx.idents[i]}(message: Message, uid: int | None = None) -> None:`);
    lines.push(
      ...renderRunnerBody(
        cmd.blocks,
        1,
        ctx,
        "uid if uid is not None else (message.from_user.id if message.from_user else 0)",
      ),
    );
    lines.push("");
    lines.push("");
    if (isCmd) {
      lines.push(`@router.message(Command(${pyStr(cmd.name)}))`);
      lines.push(`async def on_${ctx.idents[i]}(message: Message) -> None:`);
      lines.push(
        `${INDENT}track_analytics("command", message.from_user.id if message.from_user else None, ${pyStr(cmd.name)})`,
      );
      lines.push(`${INDENT}await run_${ctx.idents[i]}(message)`);
    } else if (isCb) {
      lines.push(`@router.callback_query(F.data == ${pyStr(callbackPayload(cmd.name))})`);
      lines.push(`async def on_${ctx.idents[i]}(callback: CallbackQuery) -> None:`);
      lines.push(
        `${INDENT}track_analytics("callback", callback.from_user.id if callback.from_user else None, ${pyStr(cmd.name)})`,
      );
      lines.push(`${INDENT}message = callback.message`);
      lines.push(`${INDENT}if message is None:`);
      lines.push(`${INDENT}${INDENT}await callback.answer()`);
      lines.push(`${INDENT}${INDENT}return`);
      lines.push(
        `${INDENT}await run_${ctx.idents[i]}(message, callback.from_user.id if callback.from_user else 0)`,
      );
      lines.push(`${INDENT}await callback.answer()`);
    } else {
      lines.push(`@router.message(F.text == ${pyStr(cmd.name)})`);
      lines.push(`async def on_${ctx.idents[i]}(message: Message) -> None:`);
      lines.push(
        `${INDENT}track_analytics("message", message.from_user.id if message.from_user else None, ${pyStr(cmd.name)})`,
      );
      lines.push(`${INDENT}await run_${ctx.idents[i]}(message)`);
    }
  };

  for (const i of cmdIdx) emitPair(i);
  for (const i of cbIdx) emitPair(i);

  lines.push("");
  lines.push("");
  lines.push("# Ответы на кнопки и сбор ответов пользователя");
  lines.push(
    "@router.message(lambda m: m.from_user is not None and m.from_user.id in PENDING_REPLIES)",
  );
  lines.push("async def capture_reply(message: Message) -> None:");
  lines.push(`${INDENT}uid = message.from_user.id if message.from_user else 0`);
  lines.push(`${INDENT}track_analytics("message", uid)`);
  lines.push(`${INDENT}fut = PENDING_REPLIES.pop(uid, None)`);
  lines.push(`${INDENT}if fut is not None and not fut.done():`);
  lines.push(`${INDENT}${INDENT}fut.set_result(message.text or message.caption or "")`);
  lines.push("");
  lines.push("");
  lines.push("@router.callback_query()");
  lines.push("async def on_callback(callback: CallbackQuery) -> None:");
  lines.push(
    `${INDENT}track_analytics("callback", callback.from_user.id if callback.from_user else None)`,
  );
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
      lines.push(
        `${INDENT}track_analytics("message", message.from_user.id if message.from_user else None)`,
      );
      lines.push(...renderListenerBody(l, ctx));
    });
  }

  for (const i of msgIdx) emitPair(i);

  // Catch-all message counting goes last, after every specific handler above.
  lines.push("");
  lines.push("");
  lines.push("@router.message()");
  lines.push("async def track_message(message: Message) -> None:");
  lines.push(
    `${INDENT}track_analytics("message", message.from_user.id if message.from_user else None)`,
  );

  lines.push("");
  lines.push("");
  lines.push("dp.include_router(router)");
  lines.push("");
  lines.push("");
  lines.push("async def main() -> None:");
  lines.push(`${INDENT}bot = Bot(BOT_TOKEN)`);
  if (hasDbInit) lines.push(`${INDENT}init_db()`);
  lines.push(...tgScheduledStarts(flow, INDENT));
  if (hasMenuBlock(flow)) lines.push(...menuSetup(menuCommands(flow)));
  if (webhook) {
    lines.push(`${INDENT}if WEBHOOK_MODE:`);
    lines.push(`${INDENT}${INDENT}app = web.Application()`);
    lines.push(`${INDENT}${INDENT}async def on_update(request: web.Request) -> web.Response:`);
    lines.push(`${INDENT}${INDENT}${INDENT}data = await request.json()`);
    lines.push(
      `${INDENT}${INDENT}${INDENT}update = Update.model_validate(data, context={"bot": bot})`,
    );
    lines.push(`${INDENT}${INDENT}${INDENT}await dp.feed_webhook_update(bot, update)`);
    lines.push(`${INDENT}${INDENT}${INDENT}return web.Response()`);
    lines.push(`${INDENT}${INDENT}app.router.add_post(WEBHOOK_PATH, on_update)`);
    lines.push(`${INDENT}${INDENT}runner = web.AppRunner(app)`);
    lines.push(`${INDENT}${INDENT}await runner.setup()`);
    lines.push(`${INDENT}${INDENT}site = web.TCPSite(runner, "127.0.0.1", WEBHOOK_PORT)`);
    lines.push(`${INDENT}${INDENT}await site.start()`);
    lines.push(
      `${INDENT}${INDENT}await bot.set_webhook(WEBHOOK_URL, secret_token=WEBHOOK_SECRET, drop_pending_updates=False)`,
    );
    lines.push(`${INDENT}${INDENT}print(f"Webhook listening on 127.0.0.1:{WEBHOOK_PORT}")`);
    lines.push(`${INDENT}${INDENT}await asyncio.Event().wait()`);
    lines.push(`${INDENT}${INDENT}return`);
    lines.push(`${INDENT}await bot.delete_webhook(drop_pending_updates=False)`);
  }
  lines.push(`${INDENT}await dp.start_polling(bot)`);
  lines.push("");
  lines.push("");
  lines.push('if __name__ == "__main__":');
  lines.push(`${INDENT}asyncio.run(main())`);

  return pythonFile(
    `Telegram-бот «${docText(botName)}», собранный в AnyConstructor.`,
    lines.join("\n"),
  );
}

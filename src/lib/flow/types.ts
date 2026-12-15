/** Block/flow type definitions for the visual bot builder. */

/**
 * Kind of media a «Сообщение» block can attach: Telegram send* methods map 1:1
 * (photo/video/animation/document/audio/sticker); on Discord every kind goes
 * through `discord.File`.
 */
export type MediaKind = "photo" | "video" | "animation" | "document" | "audio" | "sticker";

/** How the media source is identified: a public URL, a Telegram file_id, or a file uploaded to the builder (bot asset). */
export type MediaSourceKind = "url" | "file_id" | "file";

/**
 * Media attached to a message/edit block. Only one of `url` / `fileId` / `file`
 * is meaningful, picked by `source`; the others stay empty so old flows and
 * hand-edited JSON keep a predictable shape.
 */
export type MediaAttachment = {
  kind: MediaKind;
  source: MediaSourceKind;
  /** Public http(s) URL of the media (source "url"). */
  url: string;
  /** Telegram file_id (source "file_id"; ignored by the Discord generator). */
  fileId: string;
  /** Uploaded asset id from the bot media store (source "file"). */
  file: string;
  /** Original file name of the upload, shown in the editor as a hint. */
  name: string;
};

/** Who a «Сообщение» block sends to: the triggering user, or every id in a DB table column. */
export type MessageRecipients = "current" | "all";

/** Repeat rule of a «Сообщение» block. Times are local bot time ("HH:MM"). */
export type MessageSchedule =
  | { kind: "daily"; time: string }
  | { kind: "weekly"; weekday: number; time: string }
  | { kind: "interval"; everyMinutes: number };

export type MessageBlock = {
  id: string;
  type: "message";
  text: string;
  media?: MediaAttachment;
  /** "all" = broadcast to every user id from `broadcastTable`.`broadcastColumn` (old flows: "current"). */
  recipients?: MessageRecipients;
  /** DB table with recipient ids (recipients "all" only). */
  broadcastTable?: string;
  /** Column holding user ids; empty/absent = "id". */
  broadcastColumn?: string;
  /** Optional repeat rule: the block also runs by itself, without a trigger. */
  schedule?: MessageSchedule;
};

/** Bot platform: codegen, palette gating and command prefix depend on it. */
export type Platform = "telegram" | "discord";

/** Discord-only rich embed: title, description and an optional "#rrggbb" accent color. */
export type EmbedBlock = {
  id: string;
  type: "embed";
  title: string;
  description: string;
  color: string;
};

/** Gives or removes a Discord role from the user who triggered the handler. */
export type SetRoleBlock = {
  id: string;
  type: "set_role";
  action: "give" | "remove";
  /** Discord role snowflake (up to 20 digits). */
  roleId: string;
};

/** Inline keyboard button: "callback" posts data back to the bot, "url" opens a link. */
export type InlineButtonKind = "callback" | "url";
export type InlineButton = { label: string; kind: InlineButtonKind; value: string };
export type ButtonsBlock = { id: string; type: "buttons"; text: string; buttons: InlineButton[] };

/** ReplyKeyboardMarkup: custom keyboard under the message input field, one row per array. */
export type ReplyKeyboardBlock = {
  id: string;
  type: "reply_keyboard";
  text: string;
  rows: string[][];
  resize: boolean;
  oneTime: boolean;
  placeholder: string;
};
/** ReplyKeyboardRemove: hides the custom keyboard. */
export type RemoveKeyboardBlock = { id: string; type: "remove_keyboard"; text: string };

/** Discord select menu (discord.ui.Select): the chosen option is stored in a variable. */
export type SelectMenuBlock = {
  id: string;
  type: "select_menu";
  text: string;
  placeholder: string;
  /** 1–25 options (the Discord limit). */
  options: string[];
  /** Variable that receives the chosen option; empty = do not store. */
  variable: string;
};

export type PollBlock = { id: string; type: "poll"; question: string; options: string[] };

/** Quiz poll (sendPoll type=quiz): one correct option and an optional explanation. */
export type QuizBlock = {
  id: string;
  type: "quiz";
  question: string;
  options: string[];
  /** Index of the correct option. */
  correct: number;
  explanation: string;
};

/** Emoji reaction on the triggering user message (setMessageReaction). */
export type ReactionBlock = { id: string; type: "reaction"; emoji: string; big: boolean };

/** Prompts the user for a reply and stores it in a variable. */
export type AskBlock = { id: string; type: "ask"; text: string; variable: string };

/** Writes a text (with {variable} substitution) into a variable. */
export type SetVariableBlock = {
  id: string;
  type: "set_variable";
  variable: string;
  value: string;
};

/** Pins the last message the bot sent earlier in the same handler run. */
export type PinMessageBlock = { id: string; type: "pin_message" };

/** What a «Удалить сообщение» block removes: the bot's last message or the user's own. */
export type MessageTarget = "bot_last" | "user";

export type DeleteMessageBlock = { id: string; type: "delete_message"; target: MessageTarget };

/**
 * Replaces the text (and optionally the media) of the last message the bot sent
 * earlier in the same handler run — the edit counterpart of pin/delete.
 */
export type EditMessageBlock = {
  id: string;
  type: "edit_message";
  text: string;
  media?: MediaAttachment;
};

/** Ready-made integration presets for an http_request block (manual = raw fields). */
export type HttpPresetKind = "google_sheets" | "notion" | "openai" | "claude";

/** One manual request header: value may carry `{secret:NAME}` / `{variable}` refs. */
export type HttpHeader = { name: string; value: string };

/**
 * Calls an external endpoint and optionally stores the response body in a variable.
 * With `preset`, method/url/body/headers are built from `presetFields` (see
 * `resolveHttpRequest`); without it the raw manual fields are used. Auth keys
 * enter only as `{secret:NAME}` references — via the preset secret field, a
 * header value, the URL or the body.
 */
export type HttpRequestBlock = {
  id: string;
  type: "http_request";
  method: "GET" | "POST";
  url: string;
  body: string;
  variable: string;
  headers?: HttpHeader[];
  preset?: HttpPresetKind;
  presetFields?: Record<string, string>;
};

/** Jumps to the blocks of another command in the same flow. */
export type GotoBlock = { id: string; type: "goto"; command: string };

export type DelayBlock = { id: string; type: "delay"; seconds: number };

/**
 * FSM-style dialog blocks (Telegram only): the bot remembers which step of a
 * multi-step dialogue each user is currently at. Names in the UI avoid FSM jargon.
 */

/** Remembers that the user has moved to the given dialog step. */
export type FsmSetBlock = { id: string; type: "fsm_set"; step: string };

/** Forgets the user's current dialog step (back to the initial state). */
export type FsmResetBlock = { id: string; type: "fsm_reset" };

/** Runs the inner blocks only when the user is on the given dialog step. */
export type FsmIfBlock = { id: string; type: "fsm_if"; step: string; blocks: Block[] };

/** Handles any incoming message while the user is on the given step; optionally saves it. */
export type FsmListenBlock = {
  id: string;
  type: "fsm_listen";
  step: string;
  /** Optional variable that receives the incoming message text. */
  variable: string;
  blocks: Block[];
};

/** What a bot administrator is allowed to do. */
export type AdminPermission =
  "broadcast" | "manage_users" | "moderation" | "stats" | "settings" | "content";

/** One administrator: a user id plus what they are allowed to do. */
export type AdminEntry = { userId: string; permissions: AdminPermission[] };

/** Registers bot administrators by user id (bot initialization). */
export type AdminBlock = {
  id: string;
  type: "admin";
  admins: AdminEntry[];
};

/** Runs the inner blocks only when the triggering user is a registered admin WITH the given permission. */
export type AdminIfBlock = {
  id: string;
  type: "admin_if";
  /** Permission the admin must hold (old flows default to "settings"). */
  permission: AdminPermission;
  blocks: Block[];
};

/** Slash commands shown in the Telegram command menu (setMyCommands). */
export type CommandsMenuBlock = {
  id: string;
  type: "commands_menu";
  /** true = every slash command of the flow («Все команды»). */
  all: boolean;
  /** Command ids from `flow.commands`, used when `all` is false. */
  commands: string[];
};

/** Column type of a table created by the DB init block (SQLite affinity). */
export type DbColumnType = "text" | "integer" | "real";

export type DbColumn = { name: string; type: DbColumnType };
export type DbTable = { name: string; columns: DbColumn[] };

/** Creates the bot's SQLite tables when the bot starts (bot initialization). */
export type DbInitBlock = { id: string; type: "db_init"; tables: DbTable[] };

/** One «столбец → значение» pair: an INSERT/UPDATE value or a WHERE condition. */
export type DbPair = { column: string; value: string };

/** INSERT INTO … — appends a row. */
export type DbInsertBlock = { id: string; type: "db_insert"; table: string; values: DbPair[] };

/** SELECT … — stores the found value into a variable (empty column = the row's first column). */
export type DbGetBlock = {
  id: string;
  type: "db_get";
  table: string;
  column: string;
  conditions: DbPair[];
  variable: string;
};

/** UPDATE … SET — changes the matching rows. */
export type DbUpdateBlock = {
  id: string;
  type: "db_update";
  table: string;
  values: DbPair[];
  conditions: DbPair[];
};

/** DELETE FROM … — removes the matching rows (no conditions = every row). */
export type DbDeleteBlock = { id: string; type: "db_delete"; table: string; conditions: DbPair[] };

export type Block =
  | MessageBlock
  | ButtonsBlock
  | PollBlock
  | QuizBlock
  | DelayBlock
  | ReplyKeyboardBlock
  | RemoveKeyboardBlock
  | SelectMenuBlock
  | ReactionBlock
  | AskBlock
  | SetVariableBlock
  | PinMessageBlock
  | DeleteMessageBlock
  | EditMessageBlock
  | HttpRequestBlock
  | GotoBlock
  | AdminIfBlock
  | FsmSetBlock
  | FsmResetBlock
  | FsmIfBlock
  | FsmListenBlock
  | DbInsertBlock
  | DbGetBlock
  | DbUpdateBlock
  | DbDeleteBlock
  | EmbedBlock
  | SetRoleBlock;
export type BlockType = Block["type"];

/** Bot-level blocks that live outside commands (the «Инициализация» section). */
export type InitBlock = AdminBlock | CommandsMenuBlock | DbInitBlock;
export type InitBlockType = InitBlock["type"];

/**
 * What starts a handler: a /slash command, a specific incoming message or an
 * inline-button callback (Telegram only; the button's callback_data is matched).
 */
export type TriggerKind = "command" | "message" | "callback";
export type CommandBlock = {
  id: string;
  trigger: TriggerKind;
  /** Command name without a slash for "command"; the matched message text / callback_data otherwise. */
  name: string;
  description: string;
  blocks: Block[];
};
export type Connection = {
  id: string;
  fromId: string;
  toId: string;
  fromPort?: string | undefined;
  toPort?: string | undefined;
};

export type Flow = {
  commands: CommandBlock[];
  init: InitBlock[];
  layout: Layout;
  initPos: Cell;
  standaloneBlocks?: Block[];
  connections?: Connection[];
};

/**
 * Position on a grid, in cell pitches. Values may be fractional: a block dropped by the pointer
 * keeps its exact pixel spot instead of snapping to the lattice.
 */
export type Cell = { c: number; r: number };

/** Visual placement of cards and blocks on the grid: item id → cell. */
export type Layout = Record<string, Cell>;

/**
 * A block tile as it sits on its container's grid. `px` is its rendered size when known;
 * drop collision checks use it because a card's cell footprint rounds up to whole cells.
 */
export type PlacedItem = { id: string; pos: Cell; size: Footprint; px?: { w: number; h: number } };

/** How many cells an item covers. */
export type Footprint = { cw: number; ch: number };

/** Blocks that wrap a nested block grid: «Если админ» and the dialog-step blocks. */
export type ContainerBlock = AdminIfBlock | FsmIfBlock | FsmListenBlock;

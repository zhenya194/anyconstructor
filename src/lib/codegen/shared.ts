import {
  hasSecretRef,
  httpRequestTexts,
  resolveHttpRequest,
  type Block,
  type Flow,
  type HttpHeader,
  type HttpRequestBlock,
  type MessageBlock,
  type MessageSchedule,
} from "../flow";
import { nestedBlocks } from "../flow/grid";

/** Code layout style: one bot.py, or a small package of modules. */
export type CodeStyle = "single" | "multi";

/** Generated project files: relative path → file content. */
export type GeneratedFiles = Record<string, string>;

export const INDENT = "    ";

/** Python string literal for arbitrary text (JSON escaping is valid Python). */
export function pyStr(s: string): string {
  return JSON.stringify(s);
}

/** Non-empty text for Telegram calls: the API rejects empty message text. */
export function pyText(s: string): string {
  return s.length > 0 ? pyStr(s) : '"\\u200b"';
}

/** True when the text references a stored variable as {name}. */
export function hasVarRef(s: string): boolean {
  return /\{[a-zA-Z_][a-zA-Z0-9_]*\}/.test(s);
}

/** Python expression for user-facing text: a plain literal, or fmt() when it references variables. */
export function emitText(s: string, varsExpr = "uvars"): string {
  return hasVarRef(s) ? `fmt(${pyText(s)}, ${varsExpr})` : pyText(s);
}

/**
 * Broadcast target of a message block: the table/column holding recipient ids,
 * or null when the block goes to the current user (or names no table).
 */
export function broadcastTarget(b: Block): { table: string; column: string } | null {
  if (b.type !== "message" || b.recipients !== "all") return null;
  const table = (b.broadcastTable ?? "").trim();
  if (table.length === 0) return null;
  const column = (b.broadcastColumn ?? "").trim() || "id";
  return { table, column };
}

/** SQL selecting every recipient id of a broadcast target. */
export function broadcastSql(b: Block): string | null {
  const target = broadcastTarget(b);
  if (!target) return null;
  return `SELECT ${escapeIdent(target.column)} FROM ${escapeIdent(target.table)}`;
}

/** True when any message block in the flow broadcasts to a DB table. */
export function hasBroadcast(flow: Flow): boolean {
  let found = false;
  const walk = (blocks: Block[]): void => {
    for (const b of blocks) {
      if (broadcastTarget(b)) found = true;
      const nested = nestedBlocks(b);
      if (nested) walk(nested);
    }
  };
  for (const c of flow.commands) walk(c.blocks);
  return found;
}

/** Every message block carrying a schedule, in flow order (nested included). */
export function scheduledBlocks(flow: Flow): MessageBlock[] {
  const out: MessageBlock[] = [];
  const walk = (blocks: Block[]): void => {
    for (const b of blocks) {
      if (b.type === "message" && b.schedule) out.push(b);
      const nested = nestedBlocks(b);
      if (nested) walk(nested);
    }
  };
  for (const c of flow.commands) walk(c.blocks);
  return out;
}

const WEEKDAYS_RU = [
  "понедельник",
  "вторник",
  "среда",
  "четверг",
  "пятница",
  "суббота",
  "воскресенье",
];

/** Short Russian description of a schedule rule, for generated-code comments. */
export function scheduleLabel(schedule: MessageSchedule): string {
  switch (schedule.kind) {
    case "daily":
      return `каждый день в ${schedule.time}`;
    case "weekly":
      return `каждый ${WEEKDAYS_RU[schedule.weekday] ?? "понедельник"} в ${schedule.time}`;
    case "interval":
      return `каждые ${schedule.everyMinutes} мин`;
  }
}

/** Python arguments of _seconds_until_next_run(...) for a schedule rule. */
export function scheduleArgs(schedule: MessageSchedule): string {
  switch (schedule.kind) {
    case "daily":
      return `${pyStr("daily")}, ${pyStr(schedule.time)}, 0, 0`;
    case "weekly":
      return `${pyStr("weekly")}, ${pyStr(schedule.time)}, ${schedule.weekday}, 0`;
    case "interval":
      return `${pyStr("interval")}, "09:00", 0, ${schedule.everyMinutes}`;
  }
}

/**
 * Runtime helper (needs `import datetime`) computing seconds until the next run
 * of a daily/weekly rule in local time; interval rules tick by their period.
 * Weekday follows the Python convention, Monday = 0.
 */
export const SCHEDULE_HELPER_BODY = `def _seconds_until_next_run(kind: str, time_str: str, weekday: int, every_minutes: int) -> int:
    if kind == "interval":
        return max(60, every_minutes * 60)
    now = datetime.datetime.now()
    target = now.replace(hour=int(time_str[:2]), minute=int(time_str[3:5]), second=0, microsecond=0)
    if kind == "daily":
        if target <= now:
            target += datetime.timedelta(days=1)
    else:
        add = (weekday - now.weekday()) % 7
        if add == 0 and target <= now:
            add = 7
        target += datetime.timedelta(days=add)
    return max(1, int((target - now).total_seconds()))`;

/**
 * Python expression for http_request args: resolves `{var}` like emitText, plus
 * `{secret:NAME}` against the process environment (generated bots read .env).
 * Secrets never flow through `fmt()` — only this dedicated path sees them.
 */
export function emitHttpText(s: string): string {
  const vars = hasVarRef(s);
  const secrets = hasSecretRef(s);
  const literal = pyText(s);
  if (vars && secrets) return `fmt(fmt_secrets(${literal}), uvars)`;
  if (secrets) return `fmt_secrets(${literal})`;
  return emitText(s);
}

/**
 * Python call for one http_request block. Without headers the call stays the
 * historical shape (`await http_request("GET", url)` / with body). With
 * headers a fourth kwarg carries the resolved header dict; each value goes
 * through emitHttpText so `{var}` and `{secret:NAME}` resolve the same way.
 */
export function httpRequestCall(b: HttpRequestBlock): string {
  const resolved = resolveHttpRequest(b);
  const args = [pyStr(resolved.method), emitHttpText(resolved.url)];
  if (resolved.body.length > 0) args.push(emitHttpText(resolved.body));
  if (resolved.headers.length > 0) {
    const pairs = resolved.headers
      .map((h: HttpHeader) => `${pyStr(h.name)}: ${emitHttpText(h.value)}`)
      .join(", ");
    args.push(`headers={${pairs}}`);
  }
  return `await http_request(${args.join(", ")})`;
}

/** Escapes one .env value (python-dotenv double-quoted style). */
export function envValue(value: string): string {
  if (value.length === 0) return "";
  if (!/[^A-Za-z0-9_./+=-]/.test(value)) return value;
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r?\n/g, "\\n")}"`;
}

/**
 * .env lines for the secrets referenced by the flow's http_request blocks.
 * Empty when the flow references no secrets. With `values` the real secret
 * values are embedded (download dialog opt-in); otherwise empty keys.
 */
export function secretEnvLines(names: string[], values?: Record<string, string>): string[] {
  if (names.length === 0) return [];
  const lines = ["", "# Секреты (в http_request — {secret:ИМЯ})"];
  for (const name of names) {
    lines.push(`${name}=${values ? envValue(values[name] ?? "") : ""}`);
  }
  return lines;
}

/** Python identifier from arbitrary trigger text, with a fallback. */
export function pyIdent(name: string, fallback: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9_]/g, "_").replace(/^(\d)/, "_$1");
  return /[a-zA-Z]/.test(cleaned) ? cleaned : fallback;
}

/** Python tuple literal for SQL parameters (a one-element tuple needs a trailing comma). */
export function pyTuple(items: string[]): string {
  if (items.length === 0) return "()";
  if (items.length === 1) return `(${items[0]},)`;
  return `(${items.join(", ")})`;
}

/** Double-quoted SQL identifier with internal quotes doubled (injection hardening). */
export function escapeIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** ` WHERE a = ? AND b = ?` for the given conditions (empty when there are none). */
export function whereSql(conds: { column: string }[]): string {
  if (conds.length === 0) return "";
  return ` WHERE ${conds.map((c) => `${escapeIdent(c.column)} = ?`).join(" AND ")}`;
}

export function suite(lines: string[], level: number): string[] {
  const hasStmt = lines.some((l) => {
    const t = l.trim();
    return t.length > 0 && !t.startsWith("#");
  });
  return hasStmt ? lines : [...lines, `${INDENT.repeat(level)}pass`];
}

/** Unique python-safe identifier per command, in flow order. */
export function commandIdents(flow: Flow): string[] {
  const used = new Set<string>();
  const counters: Record<string, number> = { command: 0, message: 0, callback: 0 };
  return flow.commands.map((c, i) => {
    const n = counters[c.trigger] ?? 0;
    counters[c.trigger] = n + 1;
    const fallback = `${c.trigger === "command" ? "cmd" : c.trigger === "callback" ? "cb" : "msg"}${n}`;
    let ident = pyIdent(c.name, fallback);
    if (used.has(ident)) ident = `${ident}_${i}`;
    used.add(ident);
    return ident;
  });
}

/**
 * Python guard for «Если админ»: the triggering user must be a registered
 * administrator holding the permission chosen in the block. Mirrors the
 * simulator's isAdmin(flow, permission) so the preview and the generated bot
 * agree on who runs the inner blocks.
 */
export function adminGuard(permission: string | null | undefined): string {
  return `is_admin(uid, ${pyStr(permission ?? "settings")})`;
}

/** Runtime definition of the guard used by adminGuard(), emitted once per bot. */
export const IS_ADMIN_DEF = [
  'def is_admin(user_id: int, permission: str = "") -> bool:',
  `${INDENT}if user_id not in ADMIN_PERMISSIONS:`,
  `${INDENT}${INDENT}return False`,
  `${INDENT}return permission == "" or permission in ADMIN_PERMISSIONS[user_id]`,
].join("\n");

export function adminDict(flow: Flow): string {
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

export function blockTexts(b: Block): string[] {
  switch (b.type) {
    case "message":
      return [b.text, ...(b.media?.source === "url" ? [b.media.url] : [])];
    case "edit_message":
      return [b.text, ...(b.media?.source === "url" ? [b.media.url] : [])];
    case "buttons":
      return [b.text, ...b.buttons.map((x) => x.label), ...b.buttons.map((x) => x.value)];
    case "reply_keyboard":
      return [b.text, b.placeholder, ...b.rows.flat()];
    case "remove_keyboard":
      return [b.text];
    case "select_menu":
      return [b.text, b.placeholder, ...b.options];
    case "poll":
      return [b.question, ...b.options];
    case "quiz":
      return [b.question, ...b.options, b.explanation];
    case "ask":
      return [b.text];
    case "set_variable":
      return [b.value];
    case "http_request":
      return httpRequestTexts(b);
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

export type Ctx = {
  idents: string[];
  modules: string[];
  names: string[];
  /**
   * Uploaded-media paths by asset id (project-relative, e.g. `media/<id>.jpg`).
   * Codegen reads `media/<file>` verbatim — it never knows the real extension.
   * Empty when the caller has no store access (tests, previews).
   */
  mediaPaths?: Map<string, string> | undefined;
};

/** ``media/<asset id>`` as generated code references it before ext resolution. */
export function mediaRefPath(assetId: string): string {
  return `media/${assetId}`;
}

/**
 * `uidExpr` (optional) is forwarded to the callee's run() when the target bot's
 * run accepts it — the Telegram codegen passes the current uid so a callback-
 * triggered handler does not resolve the author as the bot itself. Discord omits it.
 */
export function gotoLines(target: string, level: number, ctx: Ctx, uidExpr?: string): string[] {
  const i = INDENT.repeat(level);
  const idx = ctx.names.indexOf(target);
  if (idx < 0)
    return [
      `${i}raise RuntimeError(${pyStr(`goto: unknown command '${target}'`)})  # переход к «${docText(target)}»: команда не найдена`,
    ];
  const args = uidExpr ? `message, ${uidExpr}` : "message";
  if (ctx.modules.length > 0) {
    return [`${i}from .${ctx.modules[idx]} import run as _goto`, `${i}await _goto(${args})`];
  }
  return [`${i}await run_${ctx.idents[idx]}(${args})`];
}

/** One hoisted «message on step» handler: its step, the optional variable and the inner blocks. */

export function docText(s: string): string {
  return s.replace(/\\/g, "").replace(/"/g, "'").replace(/\s+/g, " ").trim().slice(0, 60);
}

export function pythonFile(doc: string, body: string): string {
  return `"""${doc}"""\n\n${body.trimEnd()}\n`;
}

/** Service line printed by generated bots; hosting turns it into an analytics event (no message text). */
export const ANALYTICS_HELPER = `def track_analytics(kind: str, user_id=None, command=None) -> None:
    try:
        print("__AC_ANALYTICS__ " + json.dumps({"kind": kind, "user_id": user_id, "command": command}, ensure_ascii=False), flush=True)
    except Exception:
        pass`;

export const STORAGE_BODY = `import asyncio
import json
import re

USER_VARS: dict[int, dict[str, str]] = {}
PENDING_REPLIES: dict[int, asyncio.Future[str]] = {}
_VAR_RE = re.compile(r"\\{([a-zA-Z_][a-zA-Z0-9_]*)\\}")


def user_vars_of(user_id: int) -> dict[str, str]:
    return USER_VARS.setdefault(user_id, {})


def fmt(text: str, uvars: dict[str, str]) -> str:
    return _VAR_RE.sub(lambda m: uvars.get(m.group(1), m.group(0)), text)


async def wait_for_reply(user_id: int) -> str:
    fut: asyncio.Future[str] = asyncio.get_running_loop().create_future()
    old = PENDING_REPLIES.pop(user_id, None)
    if old is not None and not old.done():
        old.set_result("")
    PENDING_REPLIES[user_id] = fut
    return await fut


def track_analytics(kind: str, user_id=None, command=None) -> None:
    try:
        print("__AC_ANALYTICS__ " + json.dumps({"kind": kind, "user_id": user_id, "command": command}, ensure_ascii=False), flush=True)
    except Exception:
        pass`;

/** Imports for api.py / the multi-file layout. */
const API_IMPORTS = `import os
import re

import aiohttp`;

/**
 * fmt_secrets resolves `{secret:NAME}` against the process environment (the
 * generated bot reads .env). Deliberately NOT folded into fmt(): secrets must
 * never reach user-visible message text.
 */
export const API_DEFS = `_SECRET_RE = re.compile(r"\\{secret:([A-Za-z_][A-Za-z0-9_]*)\\}")


def fmt_secrets(text: str) -> str:
    return _SECRET_RE.sub(lambda m: os.environ.get(m.group(1), ""), text)


async def http_request(method: str, url: str, body: str = "", headers: dict | None = None) -> str:
    timeout = aiohttp.ClientTimeout(total=30)
    hdrs = dict(headers) if headers else {}
    async with aiohttp.ClientSession(timeout=timeout) as session:
        if method.upper() == "POST":
            hdrs.setdefault("Content-Type", "application/json")
            async with session.post(
                url,
                data=body.encode("utf-8"),
                headers=hdrs,
            ) as resp:
                return await resp.text()
        async with session.get(url, headers=hdrs or None) as resp:
            return await resp.text()`;

/** Imports + defs, written to api.py in the multi-file layout. */
export const API_BODY = `${API_IMPORTS}


${API_DEFS}`;

/** SQLite helpers shared by the multi-style db.py and the single-file bot.py. */
export const DB_HELPERS_BODY = `DB_PATH = Path(__file__).with_name("bot.db")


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
        conn.close()


def db_fetch_all(sql: str, params: tuple = ()) -> list[sqlite3.Row]:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        return conn.execute(sql, params).fetchall()
    finally:
        conn.close()`;

/** `def init_db()` with a CREATE TABLE per table of the flow's DB init blocks. */
export function initDbDef(flow: Flow): string[] {
  const lines: string[] = ["def init_db() -> None:"];
  const body: string[] = [];
  const seenTables = new Set<string>();
  for (const b of flow.init) {
    if (b.type !== "db_init") continue;
    for (const t of b.tables) {
      if (t.name.length === 0) continue;
      const tableKey = t.name.toLowerCase();
      if (seenTables.has(tableKey)) continue;
      seenTables.add(tableKey);
      // Dedupe columns by name (case-insensitive, first wins): a repeated column
      // would make the generated CREATE TABLE crash the bot at import.
      const cols: { name: string; type: string }[] = [];
      const seenCols = new Set<string>();
      for (const c of t.columns) {
        if (c.name.length === 0) continue;
        const colKey = c.name.toLowerCase();
        if (seenCols.has(colKey)) continue;
        seenCols.add(colKey);
        cols.push(c);
      }
      if (cols.length === 0) continue;
      // Every table gets an auto id unless the user declared their own `id` column.
      const decls = [
        ...(cols.some((c) => c.name.toLowerCase() === "id")
          ? []
          : ['"id" INTEGER PRIMARY KEY AUTOINCREMENT']),
        ...cols.map((c) => `${escapeIdent(c.name)} ${c.type.toUpperCase()}`),
      ];
      const sql = `CREATE TABLE IF NOT EXISTS ${escapeIdent(t.name)} (${decls.join(", ")})`;
      body.push(`${INDENT}db_exec(${pyStr(sql)})`);
    }
  }
  return [...lines, ...suite(body, 1)];
}

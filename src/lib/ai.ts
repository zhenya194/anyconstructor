import { createServerFn } from "@tanstack/react-start";
import { appError } from "./errors";
import type { Flow } from "./flow";
import {
  canonicalCommandName,
  collectBlockIds,
  extractBlockDeep,
  findBlockDeep,
  nestedBlocks,
  parseFlow,
  uid,
} from "./flow";
import type { AiMessage } from "./db.server";
import type { AiOperation, ChatMessage } from "./openrouter.server";

export type AiMessageView = AiMessage;

const MAX_MESSAGE = 4000;
const HISTORY_WINDOW = 20;

// ---------------------------------------------------------------------------
// Input parsing
// ---------------------------------------------------------------------------

function parseBotId(input: unknown): { botId: string } {
  const botId = (input as { botId?: unknown } | null)?.botId;
  if (typeof botId !== "string" || !botId) throw appError("invalidBotId");
  return { botId };
}

function parseSend(input: unknown): { botId: string; message: string } {
  const { botId } = parseBotId(input);
  const raw = (input as { message?: unknown } | null)?.message;
  const message = typeof raw === "string" ? raw.trim() : "";
  if (!message) throw appError("messageEmpty");
  if (message.length > MAX_MESSAGE) throw appError("messageTooLong");
  return { botId, message };
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You are AnyConstructor AI, an assistant embedded in a visual bot builder. The user is editing a bot project; you can answer questions about it and modify it with operations.

The current project is a "flow" JSON document:
- "commands": list of handlers. Each has id, trigger ("command" = /slash command, "message" = incoming text, "callback" = inline-button callback_data), name (command: ^[a-z0-9_]{1,32}$, no slash), description, blocks.
- "init": bot-initialization blocks (admin, commands_menu, db_init).
- "blocks": blocks run when the handler triggers. Container blocks (fsm_if, fsm_listen, admin_if) carry a nested "blocks" array.
- "layout": grid cells per block id (ignore it; the editor re-lays out automatically).

Block types and their JSON fields (all values are strings unless noted; fill only the fields relevant to the block):
- message {text}
- buttons {text, buttons:[{label, kind:"callback"|"url", value}]} — url values must start with http(s):// or tg://; callback buttons need a non-empty value
- reply_keyboard {text, rows:[["label",...],...], resize:bool, oneTime:bool, placeholder} (Telegram only)
- remove_keyboard {text} (Telegram only)
- select_menu {text, placeholder, options:[string, 1..25], variable} (Discord only)
- poll {question, options:[string, 2..10]} (Telegram only)
- quiz {question, options:[string, 2..10], correct:<0-based index>, explanation} (Telegram only)
- reaction {emoji, big:bool}
- ask {text, variable}
- set_variable {variable, value} — value may reference earlier variables as {variable}
- pin_message {}
- delete_message {target:"bot_last"|"user"}
- http_request manual {method:"GET"|"POST", url, body, variable, headers:[{name,value}]} — headers optional (max 20, values may use {secret:NAME})
- http_request preset {preset:"google_sheets"|"notion"|"openai"|"claude", presetFields:{...}, variable} — prefer a preset when the user names the service: google_sheets fields {spreadsheetId, sheet, values (one cell per line), apiKey (secret NAME)}; notion {pageId, title, content, token (secret NAME)}; openai {model:"gpt-4o-mini"|"gpt-4o"|"gpt-4.1-mini", prompt, apiKey (secret NAME)}; claude {model:"claude-sonnet-4-5"|"claude-opus-4-5"|"claude-haiku-4-5", prompt, apiKey (secret NAME)}. method/url/body are then built automatically; never put raw keys in fields — only secret names
- goto {command:"<command name without slash>"}
- delay {seconds: 1..60}
- fsm_set {step}, fsm_reset {} (Telegram only)
- fsm_if {step, blocks:[...]} (Telegram only)
- fsm_listen {step, variable, blocks:[...]} (Telegram only)
- admin_if {permission:"broadcast"|"manage_users"|"moderation"|"stats"|"settings"|"content", blocks:[...]}
- db_insert {table, values:[{column, value}]}
- db_get {table, column, conditions:[{column, value}], variable} — column "" reads the row's first column
- db_update {table, values:[{column, value}], conditions:[{column, value}]}
- db_delete {table, conditions:[{column, value}]} — empty conditions deletes every row
- embed {title, description, color:"#rrggbb"} (Discord only)
- set_role {action:"give"|"remove", roleId:<digits>} (Discord only)

Init blocks:
- admin {admins:[{userId:"<digits>", permissions:[...]}]}
- commands_menu {all:bool, commands:[<command ids>]} (Telegram only)
- db_init {tables:[{name, columns:[{name, type:"text"|"integer"|"real"}]}]} — table/column names: latin letters, digits, underscore

Variable names must match ^[a-zA-Z_][a-zA-Z0-9_]*$.

Operations (the "operations" array of the answer). Set unused fields of an operation to null:
- add_command {trigger, name, description}
- update_command {commandId, trigger, name, description}
- delete_command {commandId}
- add_block {commandId, parentBlockId, blockJson} — parentBlockId null for top level, or the id of an fsm_if/fsm_listen/admin_if block to nest inside it
- update_block {blockId, patchJson} — patchJson is a JSON object merged into the block; id and type are preserved
- delete_block {blockId}
- add_init {blockJson}
- update_init {initId, patchJson}
- delete_init {initId}

Rules:
- blockJson and patchJson are JSON-encoded strings holding one block object; never include an "id" field.
- Reference existing commands by the id from the flow JSON. Operations are applied in order; a command created earlier in the same operations array can be referenced by the name you gave it.
- Never invent ids for existing items; never change an existing id.
- Respect the platform: {PLATFORM}. Do not add blocks the platform cannot run; if the user asks for one, say so in the reply instead.
- When the user asks a question, answer it and return operations: [].
- When you change the project, briefly say what you changed in "reply".
- Keep "reply" concise (a few sentences, in the user's language).
- Output ONLY the structured JSON object {reply, operations}.`;

// ---------------------------------------------------------------------------
// Applying operations to the flow
// ---------------------------------------------------------------------------

function parseJsonObject(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function resolveCommand(
  f: Flow,
  ref: { commandId?: string | null; name?: string | null },
): Flow["commands"][number] | undefined {
  if (ref.commandId) {
    const byId = f.commands.find((c) => c.id === ref.commandId);
    if (byId) return byId;
    // Also allow referencing a just-created command by its name. When an id is
    // given, never fall back to `name`: in update_command that field is the new
    // name, not a reference to some other command.
    const cn = canonicalCommandName(ref.commandId);
    return f.commands.find((c) => c.trigger === "command" && c.name === cn);
  }
  if (ref.name) {
    const cn = canonicalCommandName(ref.name);
    const byName = f.commands.find((c) => c.trigger === "command" && c.name === cn);
    if (byName) return byName;
    const trimmed = ref.name.trim();
    return f.commands.find((c) => c.trigger !== "command" && c.name === trimmed);
  }
  return undefined;
}

const COMMAND_NAME_RE = /^[a-z0-9_]{1,32}$/;

export type ApplyResult = { flow: Flow; applied: number; skipped: number };

/** Applies model operations to a flow copy; the result is re-normalized via parseFlow. */
export function applyAiOperations(flow: Flow, ops: AiOperation[]): ApplyResult {
  const f = structuredClone(flow);
  let applied = 0;
  let skipped = 0;

  for (const op of ops) {
    switch (op.op) {
      case "add_command": {
        const trigger = op.trigger ?? "command";
        let name = (op.name ?? "").trim();
        if (trigger === "command") {
          name = canonicalCommandName(name);
          if (!COMMAND_NAME_RE.test(name)) {
            skipped++;
            break;
          }
        } else if (!name) {
          skipped++;
          break;
        } else {
          name = name.replace(/[\r\n]+/g, " ").slice(0, 256);
        }
        // Duplicates would make the flow unsavable; treat as no-op.
        if (f.commands.some((c) => c.name.trim() === name.trim())) {
          skipped++;
          break;
        }
        f.commands.push({
          id: uid(),
          trigger,
          name,
          description: (op.description ?? "").trim().slice(0, 200),
          blocks: [],
        });
        applied++;
        break;
      }
      case "update_command": {
        const cmd = resolveCommand(f, op);
        if (!cmd) {
          skipped++;
          break;
        }
        const nextTrigger = op.trigger ?? cmd.trigger;
        let nextName = cmd.name;
        if (typeof op.name === "string" && op.name.trim()) {
          nextName =
            nextTrigger === "command"
              ? canonicalCommandName(op.name)
              : op.name
                  .trim()
                  .replace(/[\r\n]+/g, " ")
                  .slice(0, 256);
        }
        if (nextTrigger === "command" && !COMMAND_NAME_RE.test(nextName)) {
          skipped++;
          break;
        }
        // A rename onto another command's name must not make the flow unsavable.
        if (f.commands.some((c) => c.id !== cmd.id && c.name.trim() === nextName.trim())) {
          skipped++;
          break;
        }
        cmd.trigger = nextTrigger;
        cmd.name = nextName;
        if (typeof op.description === "string")
          cmd.description = op.description.trim().slice(0, 200);
        applied++;
        break;
      }
      case "delete_command": {
        const cmd = resolveCommand(f, op);
        if (!cmd) {
          skipped++;
          break;
        }
        f.commands = f.commands.filter((c) => c.id !== cmd.id);
        // Only this command's own ids may lose their cells: collecting them from a
        // copy restricted to the deleted command keeps unrelated standalone and
        // init blocks where the user placed them.
        for (const id of collectBlockIds({
          ...f,
          commands: [cmd],
          init: [],
          standaloneBlocks: [],
        })) {
          delete f.layout[id];
        }
        delete f.layout[cmd.id];
        applied++;
        break;
      }
      case "add_block": {
        const cmd = resolveCommand(f, op);
        const raw = parseJsonObject(op.blockJson);
        const type = typeof raw?.["type"] === "string" ? (raw["type"] as string) : null;
        if (!cmd || !raw || !type) {
          skipped++;
          break;
        }
        const block = {
          ...raw,
          id: uid(),
          type,
        } as unknown as Flow["commands"][number]["blocks"][number];
        if (op.parentBlockId) {
          const parent = findBlockDeep(cmd.blocks, op.parentBlockId);
          const list = parent ? nestedBlocks(parent) : null;
          if (!list) {
            skipped++;
            break;
          }
          list.push(block);
        } else {
          cmd.blocks.push(block);
        }
        applied++;
        break;
      }
      case "update_block": {
        const blockId = op.blockId;
        const patch = parseJsonObject(op.patchJson);
        if (!blockId || !patch) {
          skipped++;
          break;
        }
        let target: Record<string, unknown> | undefined;
        for (const c of f.commands) {
          const found = findBlockDeep(c.blocks, blockId);
          if (found) {
            target = found as unknown as Record<string, unknown>;
            break;
          }
        }
        if (!target) {
          const standalone = findBlockDeep(f.standaloneBlocks ?? [], blockId);
          if (standalone) target = standalone as unknown as Record<string, unknown>;
        }
        if (!target) {
          skipped++;
          break;
        }
        const id = target["id"];
        const type = target["type"];
        Object.assign(target, patch, { id, type });
        applied++;
        break;
      }
      case "delete_block": {
        const blockId = op.blockId;
        if (!blockId) {
          skipped++;
          break;
        }
        let removed = false;
        for (const c of f.commands) {
          if (extractBlockDeep(c.blocks, blockId)) {
            removed = true;
            break;
          }
        }
        if (!removed && extractBlockDeep(f.standaloneBlocks ?? [], blockId)) {
          removed = true;
        }
        if (!removed) {
          skipped++;
          break;
        }
        delete f.layout[blockId];
        applied++;
        break;
      }
      case "add_init": {
        const raw = parseJsonObject(op.blockJson);
        const type = typeof raw?.["type"] === "string" ? (raw["type"] as string) : null;
        if (!raw || !type) {
          skipped++;
          break;
        }
        const isInit = type === "admin" || type === "commands_menu" || type === "db_init";
        if (!isInit) {
          skipped++;
          break;
        }
        f.init.push({ ...raw, id: uid(), type } as unknown as Flow["init"][number]);
        applied++;
        break;
      }
      case "update_init": {
        const initId = op.initId;
        const target = initId ? f.init.find((b) => b.id === initId) : undefined;
        const patch = parseJsonObject(op.patchJson);
        if (!target || !patch) {
          skipped++;
          break;
        }
        const t = target as unknown as Record<string, unknown>;
        const id = t["id"];
        const type = t["type"];
        Object.assign(t, patch, { id, type });
        applied++;
        break;
      }
      case "delete_init": {
        const initId = op.initId;
        const before = f.init.length;
        f.init = f.init.filter((b) => b.id !== initId);
        if (f.init.length === before) {
          skipped++;
          break;
        }
        if (initId) delete f.layout[initId];
        applied++;
        break;
      }
    }
  }

  // parseFlow normalizes everything: drops unknown block types, repairs
  // malformed values, and re-lays out the grid (missing cells, stale entries).
  const out = parseFlow(f);
  return { flow: out, applied, skipped };
}

// ---------------------------------------------------------------------------
// Server functions
// ---------------------------------------------------------------------------

export const listAiMessages = createServerFn({ method: "POST" })
  .validator(parseBotId)
  .handler(async ({ data }): Promise<AiMessageView[]> => {
    const db = await import("./db.server");
    const user = db.currentSessionUser();
    if (!user) throw appError("unauthorized");
    db.requireBotAccess(user.id, data.botId);
    return db.listAiMessages(data.botId, user.id);
  });

export const sendAiMessage = createServerFn({ method: "POST" })
  .validator(parseSend)
  .handler(
    async ({
      data,
    }): Promise<{ reply: string; flow: Flow; appliedOps: number; skippedOps: number }> => {
      const db = await import("./db.server");
      const user = db.currentSessionUser();
      if (!user) throw appError("unauthorized");
      // The assistant proposes flow edits and spends the server's AI credits, so
      // it is an editing action: viewers must not be able to call it.
      const { bot } = db.requireBotCapability(user.id, data.botId, "edit");
      // Each call is a paid model request on the server's account; cap the rate
      // so one account cannot run up the bill.
      const { AI_USER_LIMIT } = await import("./auth-rate");
      db.enforceRateLimit(`ai:${user.id}`, AI_USER_LIMIT);
      // Server-only: fetch/fs/API-key live behind this dynamic import.
      const { generateAiResponse } = await import("./openrouter.server");
      // Provider and model are chosen in the admin panel; keys stay in .env.
      const { getAppSettings } = await import("./app-settings.server");
      const aiSettings = getAppSettings().ai;

      const platform = bot.platform === "discord" ? "discord" : "telegram";
      const currentFlow = parseFlow(bot.flow);
      const history = db.listAiMessages(data.botId, user.id, HISTORY_WINDOW);

      const messages: ChatMessage[] = [
        { role: "system", content: SYSTEM_PROMPT.replace("{PLATFORM}", platform) },
        { role: "user", content: `Current flow JSON:\n${JSON.stringify(currentFlow)}` },
        ...history.map((m) => ({ role: m.role, content: m.content })),
        { role: "user", content: data.message },
      ];

      // Structured output with exactly one retry inside generateAiResponse.
      const parsed = await generateAiResponse(messages, aiSettings);

      // Preview only: the proposed flow goes back to the editor, which shows the
      // diff and persists it through saveBotFlow once the user accepts.
      const {
        flow: nextFlow,
        applied,
        skipped,
      } = applyAiOperations(currentFlow, parsed.operations);
      db.addAiMessage(data.botId, user.id, "user", data.message);
      db.addAiMessage(data.botId, user.id, "assistant", parsed.reply);

      return { reply: parsed.reply, flow: nextFlow, appliedOps: applied, skippedOps: skipped };
    },
  );

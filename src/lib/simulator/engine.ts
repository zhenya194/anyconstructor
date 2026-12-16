/**
 * Client-side simulator of the visual flow. It reimplements the semantics of the
 * generated Python bots (see lib/codegen/*) in TypeScript so the editor sandbox
 * can actually *run* a flow instead of drawing it.
 *
 * Hard guarantees:
 * - The real bot is never started: no server functions, no token, no polling.
 * - Telegram/Discord API is never called (except `http_request` blocks, which
 *   perform a plain browser `fetch` because the generated bot does a real HTTP call).
 * - The app's own database is never touched: `db_*` blocks operate on a throwaway
 *   in-memory SQLite-like store seeded from the flow's `db_init` block.
 */
import type { AdminPermission, Block, Flow, HttpHeader, Platform, TriggerKind } from "../flow";
import { callbackPayload, getCommandBlocks, hasSecretRef, resolveHttpRequest } from "../flow";
import type { SimJournalEvent, SimJournalInput } from "./journal";
import { ru } from "../i18n/locales/ru";
import type { Translation } from "../i18n/types";

/** Localized simulator notes; defaults to Russian (kept for tests and non-localized callers). */
export type SimulatorMessages = Translation["simulator"];

export type SimButton = { label: string; kind: "callback" | "url"; value: string };
export type SimPoll = {
  question: string;
  options: string[];
  isQuiz: boolean;
  correct: number;
  explanation: string;
  voted: number | null;
};
export type SimEmbed = { title: string; description: string; color: string };
/** Media shown inside a simulated bot message (URL / file_id / uploaded file). */
export type SimMedia = {
  kind: "photo" | "video" | "animation" | "document" | "audio" | "sticker";
  source: "url" | "file_id" | "file";
  url: string;
  fileId: string;
  file: string;
  name: string;
};
export type SimSelect = {
  placeholder: string;
  variable: string;
  options: string[];
  /** Index of the option the tester picked (re-pick allowed). */
  picked: number | null;
};

export type FeedItem =
  | {
      id: string;
      kind: "bot";
      text: string;
      media?: SimMedia | undefined;
      buttons?: SimButton[];
      poll?: SimPoll;
      embed?: SimEmbed;
      select?: SimSelect;
      pinned: boolean;
      ts: number;
    }
  | { id: string; kind: "user"; text: string; ts: number }
  | {
      id: string;
      kind: "note";
      tone: "info" | "warn" | "ok" | "error";
      text: string;
      ts: number;
    };

export type ReplyKeyboardState = {
  rows: string[][];
  placeholder: string;
  oneTime: boolean;
} | null;

export type SimSnapshot = {
  feed: FeedItem[];
  replyKeyboard: ReplyKeyboardState;
  /** {variable} store, like USER_VARS in the generated bot (per simulated user). */
  vars: Record<string, string>;
  /** FSM dialog step, like USER_STEPS in the generated bot. */
  step: string;
  /** "typing…" indicator while a handler runs or a delay is in progress. */
  typing: boolean;
  /** True while a handler is executing (input is still accepted, runs queue up). */
  running: boolean;
};

const initialSnapshot = (): SimSnapshot => ({
  feed: [],
  replyKeyboard: null,
  vars: {},
  step: "",
  typing: false,
  running: false,
});

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** {name} substitution, mirroring `fmt()` from lib/codegen/shared.ts. */
export function fmtVars(text: string, uvars: Record<string, string>): string {
  return text.replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (m, name: string) => uvars[name] ?? m);
}

/**
 * Server-side executor for http_request blocks whose text contains
 * `{secret:NAME}` references. The engine itself never sees secret values —
 * the proxy substitutes them server-side and returns the response.
 */
export type HttpProxy = (req: {
  method: "GET" | "POST";
  url: string;
  body: string;
  headers: HttpHeader[];
}) => Promise<{ status: number; ok: boolean; body: string; error?: string }>;

type FeedInput =
  | Omit<Extract<FeedItem, { kind: "bot" }>, "id" | "ts">
  | Omit<Extract<FeedItem, { kind: "user" }>, "id" | "ts">
  | Omit<Extract<FeedItem, { kind: "note" }>, "id" | "ts">;

function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

type SimTable = {
  columns: { name: string; type: "text" | "integer" | "real" }[];
  autoId: boolean;
  /** Next AUTOINCREMENT value; SQLite never reuses ids of deleted rows. */
  nextId: number;
  rows: Record<string, string | number>[];
};

type Guard = { kind: "admin"; permission: AdminPermission } | { kind: "step"; step: string };
type StepListener = {
  step: string;
  variable: string;
  blocks: Block[];
  guards: Guard[];
  command: { id: string; name: string; trigger: TriggerKind };
};

const cloneRows = (rows: string[][]) => rows.map((r) => r.map((c) => c));

export class FlowSimulator {
  readonly platform: Platform;
  /** Tester identity: null = ordinary (non-admin) user, otherwise an admin's user id. */
  testerId: string | null = null;
  /** Scales `delay` blocks (tests and impatient users). 1 = real seconds. */
  delayScale: number;

  private snap: SimSnapshot = initialSnapshot();
  private listeners = new Set<() => void>();
  private tables = new Map<string, SimTable>();
  /** Bump per reset/restart; async continuations from an old run check this. */
  private generation = 0;
  /** Optional sink for the editor journal (command runs, blocks, errors). */
  private onEvent: ((event: SimJournalEvent) => void) | undefined;
  /** Command whose blocks are currently executing; attached to block events. */
  private currentCommand: StepListener["command"] | null = null;
  private msg: SimulatorMessages;
  /** Secret-aware http executor; absent in tests and non-editor contexts. */
  private httpProxy: HttpProxy | undefined;

  constructor(
    platform: Platform,
    opts: {
      delayScale?: number;
      onEvent?: (event: SimJournalEvent) => void;
      messages?: SimulatorMessages;
      httpProxy?: HttpProxy;
    } = {},
  ) {
    this.platform = platform;
    this.delayScale = opts.delayScale ?? 1;
    this.onEvent = opts.onEvent;
    this.msg = opts.messages ?? ru.simulator;
    this.httpProxy = opts.httpProxy;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): SimSnapshot => this.snap;

  private emit(patch: Partial<SimSnapshot>) {
    this.snap = { ...this.snap, ...patch };
    for (const l of this.listeners) l();
  }

  /** Sends one structured event to the journal sink (when the editor attached one). */
  private journal(input: SimJournalInput) {
    if (!this.onEvent) return;
    this.onEvent({
      id: uid(),
      ts: Date.now(),
      kind: input.kind,
      actorId: this.testerId,
      command: input.command ?? null,
      blockType: input.blockType ?? null,
      blockId: input.blockId ?? null,
      text: input.text ?? "",
      tone: input.tone ?? "info",
    });
  }

  private pushItem(item: FeedInput): FeedItem {
    const full = { ...item, id: uid(), ts: Date.now() } as FeedItem;
    this.emit({ feed: [...this.snap.feed, full] });
    return full;
  }

  private note(text: string, tone: "info" | "warn" | "ok" | "error" = "info") {
    this.journal({ kind: "note", text, tone, command: this.currentCommand });
    this.pushItem({ kind: "note", tone, text });
  }

  private patchItem(id: string, fn: (item: FeedItem) => FeedItem) {
    this.emit({ feed: this.snap.feed.map((x) => (x.id === id ? fn(x) : x)) });
  }

  private lastBotItem(): Extract<FeedItem, { kind: "bot" }> | undefined {
    for (let i = this.snap.feed.length - 1; i >= 0; i--) {
      const it = this.snap.feed[i]!;
      if (it.kind === "bot") return it;
    }
    return undefined;
  }

  private lastUserItem(): Extract<FeedItem, { kind: "user" }> | undefined {
    for (let i = this.snap.feed.length - 1; i >= 0; i--) {
      const it = this.snap.feed[i]!;
      if (it.kind === "user") return it;
    }
    return undefined;
  }

  private removeItem(id: string) {
    this.emit({ feed: this.snap.feed.filter((x) => x.id !== id) });
  }

  // --- Init / lifecycle -------------------------------------------------

  /** Clears everything and re-runs the flow's init blocks, like a bot (re)start. */
  restart(flow: Flow) {
    this.generation += 1;
    this.currentCommand = null;
    this.tables = new Map();
    this.pendingAsk = null;
    this.snap = initialSnapshot();
    this.journal({ kind: "reset" });
    this.runInit(flow, this.generation);
  }

  private runInit(flow: Flow, g: number) {
    if (flow.init.length === 0) return;
    this.note(this.msg.initStart, "info");
    for (const b of flow.init) {
      if (this.generation !== g) return;
      this.journal({ kind: "init", blockType: b.type, blockId: b.id });
      switch (b.type) {
        case "admin": {
          const n = b.admins.filter((a) => a.userId.trim().length > 0).length;
          this.note(this.msg.adminsRegistered(n), "ok");
          break;
        }
        case "commands_menu": {
          if (this.platform === "discord") {
            this.note(this.msg.commandsMenuTelegramOnly, "warn");
            break;
          }
          // commands_menu stores command ids; resolve them to the visible names.
          const names = new Map(
            flow.commands
              .filter((c) => c.trigger === "command" && c.name.trim().length > 0)
              .map((c) => [c.id, c.name.trim()] as const),
          );
          const picked = b.all
            ? [...names.values()]
            : [...names].filter(([id]) => b.commands.includes(id)).map(([, name]) => name);
          this.note(
            picked.length > 0
              ? this.msg.menuCommandsInstalled(picked.map((n) => `/${n}`).join(" "))
              : this.msg.menuCommandsNone,
            "ok",
          );
          break;
        }
        case "db_init": {
          const created: string[] = [];
          for (const t of b.tables) {
            const name = t.name.trim();
            const cols = t.columns.filter((c) => c.name.trim().length > 0);
            if (!name || cols.length === 0) continue;
            this.tables.set(name.toLowerCase(), {
              // SQLite identifiers are case-insensitive: store table and column
              // names lowercased so blocks match regardless of the case typed.
              columns: cols.map((c) => ({ name: c.name.trim().toLowerCase(), type: c.type })),
              autoId: !cols.some((c) => c.name.trim().toLowerCase() === "id"),
              nextId: 1,
              rows: [],
            });
            created.push(name);
          }
          this.note(
            created.length > 0 ? this.msg.dbTablesCreated(created.join(", ")) : this.msg.dbNoTables,
            created.length > 0 ? "ok" : "warn",
          );
          break;
        }
      }
    }
  }

  // --- Public interactions ------------------------------------------------

  /** A user sends a plain text message. Mirrors aiogram dispatch precedence. */
  async sendText(flow: Flow, raw: string) {
    const text = raw.trim();
    if (!text) return;
    const g = this.generation;
    this.journal({ kind: "user", text });
    this.pushItem({ kind: "user", text });
    if (this.snap.replyKeyboard?.oneTime) {
      // Telegram hides a one-time keyboard after the user presses a button.
      this.emit({ replyKeyboard: null });
    }
    // A handler that awaits "ask" suspends forever; don't let that hang the caller.
    // The race returns as soon as control reaches the wait, and the chain keeps
    // running in the background (aiogram dispatches updates concurrently too).
    const suspend = new Promise<void>((resolve) => {
      this.suspendResolver = resolve;
    });
    const dispatchPromise = this.dispatch(flow, text, g);
    const handled = await Promise.race([dispatchPromise, suspend.then(() => true)]);
    this.suspendResolver = null;
    if (!handled && this.generation === g) {
      this.note(this.msg.silentNoHandler, "warn");
    }
  }

  /** A user presses an inline (callback/url) button on a bot message. */
  async pressInline(flow: Flow, messageId: string, index: number) {
    const item = this.snap.feed.find((x) => x.id === messageId);
    if (!item || item.kind !== "bot" || !item.buttons) return;
    const btn = item.buttons[index];
    if (!btn) return;
    if (btn.kind === "url") return; // rendered as an <a href> in the UI
    const g = this.generation;
    const data = btn.value || btn.label;
    // The generated bot matches F.data against the (truncated) callback payload.
    const payload = callbackPayload(data);
    this.journal({ kind: "user", text: data });
    const cmd = flow.commands.find(
      (c) => c.trigger === "callback" && callbackPayload(c.name) === payload,
    );
    if (!cmd) {
      this.note(this.msg.inlineButtonPressed(btn.label, data), "warn");
      return;
    }
    const suspend = new Promise<void>((resolve) => {
      this.suspendResolver = resolve;
    });
    const dispatchPromise = this.runCommand(
      flow,
      { id: cmd.id, name: cmd.name, trigger: cmd.trigger },
      getCommandBlocks(cmd, flow),
      0,
      g,
    ).then(() => true);
    const handled = await Promise.race([dispatchPromise, suspend.then(() => true)]);
    this.suspendResolver = null;
    if (!handled && this.generation === g) {
      this.note(this.msg.silentNoHandler, "warn");
    }
  }

  /** A user picks an option in a select menu; the choice is stored like `interaction.data.values`. */
  pressSelect(messageId: string, optionIndex: number) {
    const item = this.snap.feed.find((x) => x.id === messageId);
    if (!item || item.kind !== "bot" || !item.select) return;
    const s = item.select;
    const label = s.options[optionIndex];
    if (label === undefined) return;
    this.patchItem(messageId, (it) =>
      it.kind === "bot" && it.select
        ? { ...it, select: { ...it.select, picked: optionIndex } }
        : it,
    );
    if (s.variable) this.setVar(s.variable, label);
    this.note(
      s.variable ? this.msg.selectPicked(label, s.variable) : this.msg.selectPicked(label),
      "info",
    );
  }

  /** A user votes in a poll / answers a quiz. */
  votePoll(messageId: string, optionIndex: number) {
    this.patchItem(messageId, (item) => {
      if (item.kind !== "bot" || !item.poll) return item;
      const poll = item.poll;
      if (poll.voted !== null) return item;
      return { ...item, poll: { ...poll, voted: optionIndex } };
    });
    const item = this.snap.feed.find((x) => x.id === messageId);
    if (item && item.kind === "bot" && item.poll && item.poll.isQuiz) {
      const { correct, explanation } = item.poll;
      if (optionIndex === correct) this.note(this.msg.quizCorrect, "ok");
      else this.note(this.msg.quizWrong(explanation === "" ? undefined : explanation), "warn");
    }
  }

  // --- Dispatch ------------------------------------------------------------

  private collectListeners(
    command: StepListener["command"],
    blocks: Block[],
    guards: Guard[],
    out: StepListener[],
  ) {
    for (const b of blocks) {
      switch (b.type) {
        case "fsm_listen": {
          const step = b.step.trim();
          if (step.length > 0) {
            out.push({ step, variable: b.variable.trim(), blocks: b.blocks, guards, command });
            this.collectListeners(command, b.blocks, guards, out);
          }
          break;
        }
        case "admin_if":
          this.collectListeners(
            command,
            b.blocks,
            [...guards, { kind: "admin", permission: b.permission ?? "settings" }],
            out,
          );
          break;
        case "fsm_if": {
          const step = b.step.trim();
          if (step.length > 0) {
            this.collectListeners(command, b.blocks, [...guards, { kind: "step", step }], out);
          }
          break;
        }
      }
    }
  }

  /**
   * Mirrors the generated bot's `is_admin(user_id, permission)`: the tester must
   * be registered in an admin init block AND hold the required permission.
   */
  private isAdmin(flow: Flow, permission: AdminPermission): boolean {
    if (this.testerId === null) return false;
    for (const b of flow.init) {
      if (b.type !== "admin") continue;
      for (const a of b.admins) {
        if (a.userId.trim() === this.testerId && a.permissions.includes(permission)) {
          return true;
        }
      }
    }
    return false;
  }

  private guardsPass(guards: Guard[], flow: Flow): boolean {
    return guards.every((g) =>
      g.kind === "admin" ? this.isAdmin(flow, g.permission) : this.snap.step === g.step,
    );
  }

  private async dispatch(flow: Flow, text: string, g: number): Promise<boolean> {
    // 1) Pending "ask" captures the message (PENDING_REPLIES in the generated bot).
    if (this.pendingAsk) {
      const { variable, resolve } = this.pendingAsk;
      this.pendingAsk = null;
      if (variable) this.setVar(variable, text);
      resolve();
      return true;
    }
    // 2) FSM step listeners (handlers/steps.py in the generated bot), in flow order.
    const listeners: StepListener[] = [];
    for (const c of flow.commands) {
      this.collectListeners(
        { id: c.id, name: c.name, trigger: c.trigger },
        getCommandBlocks(c, flow),
        [],
        listeners,
      );
    }
    for (const l of listeners) {
      if (l.step === this.snap.step && this.guardsPass(l.guards, flow)) {
        if (l.variable) this.setVar(l.variable, text);
        await this.runCommand(flow, l.command, l.blocks, 0, g);
        return true;
      }
    }
    // 3) Slash commands (aiogram Command filter). "/cmd", "/cmd@BotName", case-insensitive.
    if (text.startsWith("/")) {
      const name = text.slice(1).split(/[\s@]/, 1)[0]?.toLowerCase() ?? "";
      const cmd = flow.commands.find(
        (c) => c.trigger === "command" && c.name.trim().toLowerCase() === name,
      );
      if (cmd) {
        await this.runCommand(
          flow,
          { id: cmd.id, name: cmd.name, trigger: cmd.trigger },
          getCommandBlocks(cmd, flow),
          0,
          g,
        );
        return true;
      }
      return false;
    }
    // 4) Exact-text message triggers (aiogram F.text == name).
    const cmd = flow.commands.find((c) => c.trigger === "message" && c.name === text);
    if (cmd) {
      await this.runCommand(
        flow,
        { id: cmd.id, name: cmd.name, trigger: cmd.trigger },
        getCommandBlocks(cmd, flow),
        0,
        g,
      );
      return true;
    }
    return false;
  }

  // --- Handler execution -----------------------------------------------------

  private pendingAsk: { variable: string; resolve: () => void } | null = null;
  /** Set while a dispatch is in flight; resolved when a handler hits an `ask` wait. */
  private suspendResolver: (() => void) | null = null;

  private waitForAnswer(variable: string): Promise<void> {
    return new Promise<void>((resolve) => {
      this.pendingAsk = { variable, resolve };
      this.suspendResolver?.();
    });
  }

  private setVar(name: string, value: string) {
    this.emit({ vars: { ...this.snap.vars, [name]: value } });
  }

  private setStep(step: string) {
    this.emit({ step });
  }

  /** Re-entrancy counter: nested `goto` runs must not clear the flag at their end. */
  private runningDepth = 0;

  /** Runs a command's blocks and tags every block event with that command. */
  private async runCommand(
    flow: Flow,
    command: StepListener["command"],
    blocks: Block[],
    depth: number,
    g: number,
  ) {
    const previous = this.currentCommand;
    this.currentCommand = command;
    this.journal({ kind: "command", command });
    try {
      await this.runBlocks(flow, blocks, depth, g);
    } finally {
      this.currentCommand = previous;
    }
  }

  /** Executes blocks (depth-capped). `g` — generation for stale-run checks. */
  private async runBlocks(flow: Flow, blocks: Block[], depth: number, g: number) {
    if (depth > 25) {
      this.note(this.msg.gotoTooDeep, "error");
      return;
    }
    this.runningDepth += 1;
    this.emit({ running: true });
    try {
      for (const b of blocks) {
        if (this.isStale(g)) return;
        await this.runBlock(flow, b, depth, g);
      }
    } finally {
      this.runningDepth = Math.max(0, this.runningDepth - 1);
      if (this.runningDepth === 0) this.emit({ running: false, typing: false });
    }
  }

  private isStale(g: number): boolean {
    return g !== this.generation;
  }

  private fmt(text: string): string {
    return fmtVars(text, this.snap.vars);
  }

  private async runBlock(flow: Flow, b: Block, depth: number, g: number) {
    this.journal({
      kind: "block",
      blockType: b.type,
      blockId: b.id,
      command: this.currentCommand,
    });
    const sendText = (
      text: string,
      extra: Partial<Omit<Extract<FeedItem, { kind: "bot" }>, "id" | "ts" | "kind">> = {},
    ) => {
      return this.pushItem({
        kind: "bot",
        text: this.fmt(text),
        pinned: false,
        ...extra,
      });
    };

    switch (b.type) {
      case "message": {
        if (b.schedule) {
          const label =
            b.schedule.kind === "daily"
              ? this.msg.scheduleDaily(b.schedule.time)
              : b.schedule.kind === "weekly"
                ? this.msg.scheduleWeekly(
                    this.msg.weekdays[b.schedule.weekday] ?? "",
                    b.schedule.time,
                  )
                : this.msg.scheduleInterval(b.schedule.everyMinutes);
          this.note(this.msg.scheduledSkipped(label), "info");
          return;
        }
        const broadcastTable = (b.recipients === "all" ? b.broadcastTable : undefined)?.trim();
        if (b.recipients === "all" && broadcastTable) {
          const column = (b.broadcastColumn ?? "").trim() || "id";
          const table = this.tables.get(broadcastTable.toLowerCase());
          const count = table?.rows.length ?? 0;
          if (!table || count === 0) {
            this.note(this.msg.broadcastNoRecipients(broadcastTable), "warn");
            return;
          }
          sendText(b.text, b.media ? { media: { ...b.media } } : {});
          this.note(this.msg.broadcastNote(count, broadcastTable, column), "info");
          return;
        }
        sendText(b.text, b.media ? { media: { ...b.media } } : {});
        return;
      }

      case "buttons": {
        const buttons = b.buttons.map((x) => ({
          label: this.fmt(x.label),
          kind: x.kind,
          value: this.fmt(x.value),
        }));
        sendText(b.text, buttons.length > 0 ? { buttons } : {});
        return;
      }

      case "select_menu": {
        if (this.platform === "telegram") {
          this.note(this.msg.selectMenuTelegramOnly, "warn");
          return;
        }
        const options = b.options.map((o) => this.fmt(o)).filter((o) => o.trim().length > 0);
        if (options.length === 0) {
          this.note(this.msg.selectMenuNoOptions, "warn");
          if (b.text.trim().length > 0) sendText(b.text);
          return;
        }
        sendText(b.text, {
          select: {
            placeholder: this.fmt(b.placeholder),
            variable: b.variable.trim(),
            options,
            picked: null,
          },
        });
        return;
      }

      case "reply_keyboard": {
        if (b.text.trim().length > 0) sendText(b.text);
        this.emit({
          replyKeyboard: {
            rows: cloneRows(b.rows),
            placeholder: this.fmt(b.placeholder),
            oneTime: b.oneTime,
          },
        });
        return;
      }

      case "remove_keyboard":
        if (b.text.trim().length > 0) sendText(b.text);
        this.emit({ replyKeyboard: null });
        return;

      case "poll":
        sendText("", {
          poll: {
            question: this.fmt(b.question) || this.msg.pollFallback,
            options: b.options.map((o) => this.fmt(o)),
            isQuiz: false,
            correct: -1,
            explanation: "",
            voted: null,
          },
        });
        return;

      case "quiz":
        if (this.platform === "discord") {
          this.note(this.msg.quizDiscordSkipped, "warn");
          return;
        }
        sendText("", {
          poll: {
            question: this.fmt(b.question) || this.msg.quizFallback,
            options: b.options.map((o) => this.fmt(o)),
            isQuiz: true,
            correct: b.correct,
            explanation: this.fmt(b.explanation),
            voted: null,
          },
        });
        return;

      case "reaction":
        this.note(this.msg.reactionNote(b.emoji, b.big));
        return;

      case "ask": {
        sendText(b.text);
        await this.waitForAnswer(b.variable.trim());
        return;
      }

      case "set_variable":
        if (b.variable.trim()) this.setVar(b.variable.trim(), this.fmt(b.value));
        return;

      case "pin_message": {
        const last = this.lastBotItem();
        if (last) {
          this.patchItem(last.id, (it) => (it.kind === "bot" ? { ...it, pinned: true } : it));
        } else {
          this.note(this.msg.pinNothing, "warn");
        }
        return;
      }

      case "edit_message": {
        const last = this.lastBotItem();
        if (!last) {
          this.note(this.msg.editNothing, "warn");
          return;
        }
        this.patchItem(last.id, (it) =>
          it.kind === "bot"
            ? { ...it, text: this.fmt(b.text), media: b.media ? { ...b.media } : undefined }
            : it,
        );
        return;
      }

      case "delete_message": {
        const target = b.target === "user" ? this.lastUserItem() : this.lastBotItem();
        if (target) this.removeItem(target.id);
        else this.note(this.msg.deleteNothing, "warn");
        return;
      }

      case "http_request": {
        const resolved = resolveHttpRequest(b);
        const method = resolved.method;
        const url = this.fmt(resolved.url);
        const body = method === "POST" ? this.fmt(resolved.body) : "";
        const headers = resolved.headers.map((h) => ({ name: h.name, value: this.fmt(h.value) }));
        if (!url.trim()) {
          this.note(this.msg.httpNoUrl, "warn");
          return;
        }
        const needsProxy =
          hasSecretRef(url) || hasSecretRef(body) || headers.some((h) => hasSecretRef(h.value));
        if (needsProxy) {
          // Secret values must never reach the browser: the request goes through
          // the server, which substitutes {secret:NAME} against the stored secrets.
          if (!this.httpProxy) {
            this.note(this.msg.secretProxyUnavailable, "error");
            if (b.variable.trim()) this.setVar(b.variable.trim(), "");
            return;
          }
          this.emit({ typing: true });
          try {
            const resp = await this.httpProxy({ method, url, body, headers });
            if (resp.error) {
              const msg = resp.error === "httpBlockedHost" ? this.msg.httpBlockedHost : resp.error;
              this.note(this.msg.httpError(method, url, msg), "error");
              if (b.variable.trim()) this.setVar(b.variable.trim(), "");
              return;
            }
            const preview = resp.body.length > 120 ? `${resp.body.slice(0, 120)}…` : resp.body;
            this.note(
              `HTTP ${method} ${url} → ${resp.status}${preview ? ` · ${preview}` : ""}`,
              resp.ok ? "info" : "warn",
            );
            if (b.variable.trim()) this.setVar(b.variable.trim(), resp.body);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            this.note(this.msg.httpError(method, url, msg), "error");
            if (b.variable.trim()) this.setVar(b.variable.trim(), "");
          } finally {
            this.emit({ typing: false });
          }
          return;
        }
        this.emit({ typing: true });
        try {
          const init: RequestInit = {
            method,
            signal: AbortSignal.timeout(30_000),
          };
          const headerObj: Record<string, string> = {};
          for (const h of headers) headerObj[h.name] = h.value;
          if (method === "POST") {
            init.body = body;
            if (!Object.keys(headerObj).some((k) => k.toLowerCase() === "content-type"))
              headerObj["Content-Type"] = "application/json";
          }
          if (Object.keys(headerObj).length > 0) init.headers = headerObj;
          const resp = await fetch(url, init);
          const responseBody = await resp.text();
          const preview =
            responseBody.length > 120 ? `${responseBody.slice(0, 120)}…` : responseBody;
          this.note(
            `HTTP ${method} ${url} → ${resp.status}${preview ? ` · ${preview}` : ""}`,
            resp.ok ? "info" : "warn",
          );
          if (b.variable.trim()) this.setVar(b.variable.trim(), responseBody);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.note(this.msg.httpError(method, url, msg), "error");
          if (b.variable.trim()) this.setVar(b.variable.trim(), "");
        } finally {
          this.emit({ typing: false });
        }
        return;
      }

      case "goto": {
        const target = flow.commands.find((c) => c.name === b.command.trim());
        if (!target) {
          this.note(this.msg.gotoTargetMissing(b.command || "…"), "warn");
          return;
        }
        await this.runCommand(
          flow,
          { id: target.id, name: target.name, trigger: target.trigger },
          // Match codegen/direct dispatch: blocks wired to the command run too.
          getCommandBlocks(target, flow),
          depth + 1,
          g,
        );
        return;
      }

      case "delay": {
        this.emit({ typing: true });
        const ms = Math.max(0, b.seconds) * 1000 * this.delayScale;
        this.note(this.msg.delayNote(b.seconds));
        await sleep(ms);
        this.emit({ typing: false });
        return;
      }

      case "fsm_set": {
        if (this.platform === "discord") {
          this.note(this.msg.fsmSetDiscordSkipped, "warn");
          return;
        }
        if (b.step.trim()) this.setStep(b.step.trim());
        else this.note(this.msg.fsmStepMissing, "warn");
        return;
      }

      case "fsm_reset":
        if (this.platform === "discord") {
          this.note(this.msg.fsmResetDiscordSkipped, "warn");
          return;
        }
        this.setStep("");
        return;

      case "fsm_if": {
        if (this.platform === "discord") {
          this.note(this.msg.fsmIfDiscordSkipped, "warn");
          return;
        }
        const step = b.step.trim();
        if (!step) {
          this.note(this.msg.fsmIfStepMissing, "warn");
          return;
        }
        if (this.snap.step === step) await this.runBlocks(flow, b.blocks, depth + 1, g);
        return;
      }

      case "fsm_listen":
        // Hoisted into a step handler by design (see collectListeners); nothing to run inline.
        return;

      case "admin_if":
        if (this.isAdmin(flow, b.permission ?? "settings"))
          await this.runBlocks(flow, b.blocks, depth + 1, g);
        return;

      case "db_insert": {
        const table = this.tables.get(b.table.trim().toLowerCase());
        const vals = b.values.filter((v) => v.column.trim().length > 0);
        if (!table) {
          this.note(this.msg.dbTableMissingInit(b.table || "…"), "error");
          return;
        }
        if (vals.length === 0) {
          this.note(this.msg.dbInsertNoColumns, "warn");
          return;
        }
        const row: Record<string, string | number> = {};
        if (table.autoId) row["id"] = table.nextId++;
        for (const v of vals)
          row[v.column.trim().toLowerCase()] = this.coerce(
            table,
            v.column.trim(),
            this.fmt(v.value),
          );
        table.rows.push(row);
        return;
      }

      case "db_get": {
        const table = this.tables.get(b.table.trim().toLowerCase());
        if (!table) {
          this.note(this.msg.dbTableMissing(b.table || "…"), "error");
          if (b.variable.trim()) this.setVar(b.variable.trim(), "");
          return;
        }
        const row = table.rows.find((r) => this.matchRow(table, r, b.conditions));
        // Without an explicit column the generated SQL is `SELECT *` and reads its
        // first column: the implicit `id` when the table has one, else the first
        // declared column.
        const col =
          b.column.trim().toLowerCase() ||
          (table.autoId ? "id" : (table.columns[0]?.name ?? "id"));
        const value = row ? String(row[col] ?? "") : "";
        if (b.variable.trim()) this.setVar(b.variable.trim(), value);
        return;
      }

      case "db_update": {
        const table = this.tables.get(b.table.trim().toLowerCase());
        const sets = b.values.filter((v) => v.column.trim().length > 0);
        if (!table) {
          this.note(this.msg.dbTableMissing(b.table || "…"), "error");
          return;
        }
        if (sets.length === 0) {
          this.note(this.msg.dbUpdateNoColumns, "warn");
          return;
        }
        for (const row of table.rows) {
          if (!this.matchRow(table, row, b.conditions)) continue;
          for (const v of sets)
            row[v.column.trim().toLowerCase()] = this.coerce(
              table,
              v.column.trim(),
              this.fmt(v.value),
            );
        }
        return;
      }

      case "db_delete": {
        const table = this.tables.get(b.table.trim().toLowerCase());
        if (!table) {
          this.note(this.msg.dbTableMissing(b.table || "…"), "error");
          return;
        }
        table.rows = table.rows.filter((r) => !this.matchRow(table, r, b.conditions));
        return;
      }

      case "embed": {
        if (this.platform === "telegram") {
          this.note(this.msg.embedTelegramOnly, "warn");
          return;
        }
        sendText("", {
          embed: {
            title: this.fmt(b.title),
            description: this.fmt(b.description),
            color: b.color || "#5865f2",
          },
        });
        return;
      }

      case "set_role": {
        if (this.platform === "telegram") {
          this.note(this.msg.roleTelegramOnly, "warn");
          return;
        }
        const role = b.roleId.trim();
        this.note(
          role ? this.msg.roleNote(b.action === "give", role) : this.msg.roleMissing,
          role ? "info" : "warn",
        );
        return;
      }
    }
  }

  /** Declared SQLite type of a column; the implicit AUTOINCREMENT id is integer. */
  private columnType(table: SimTable, column: string): "text" | "integer" | "real" | null {
    const name = column.trim().toLowerCase();
    const declared = table.columns.find((c) => c.name === name)?.type;
    if (declared) return declared;
    return table.autoId && name === "id" ? "integer" : null;
  }

  /**
   * Applies SQLite column affinity to an inserted/updated value. TEXT columns keep
   * strings verbatim ("0123" stays "0123"); numeric columns store numbers, like
   * the generated bot's typed CREATE TABLE does.
   */
  private coerce(table: SimTable, column: string, value: string): string | number {
    const type = this.columnType(table, column);
    if ((type === "integer" || type === "real") && value.trim() !== "") {
      const n = Number(value);
      if (Number.isFinite(n)) return n;
    }
    return value;
  }

  /** SQLite comparison: affinity applies to the parameter too, so "0123" matches 123. */
  private matchRow(
    table: SimTable,
    row: Record<string, string | number>,
    conditions: { column: string; value: string }[],
  ): boolean {
    return conditions
      .filter((c) => c.column.trim().length > 0)
      .every((c) => {
        const column = c.column.trim().toLowerCase();
        const expected = this.fmt(c.value);
        const actual = row[column] ?? "";
        const type = this.columnType(table, column);
        if ((type === "integer" || type === "real") && expected.trim() !== "") {
          const a = Number(actual);
          const b = Number(expected);
          if (Number.isFinite(a) && Number.isFinite(b)) return a === b;
        }
        return String(actual) === expected;
      });
  }
}

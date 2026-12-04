import { afterEach, describe, expect, it, vi } from "vitest";

import type { Block, CommandBlock, Flow, TriggerKind } from "@/lib/flow";
import { FlowSimulator } from "@/lib/simulator/engine";
import { ru } from "@/lib/i18n/locales/ru";

let seq = 0;
const bid = () => `x${++seq}`;

function cmd(name: string, trigger: TriggerKind, blocks: Block[]): CommandBlock {
  return { id: `c_${name}`, trigger, name, description: "", blocks };
}

function makeFlow(commands: CommandBlock[], init: Flow["init"] = []): Flow {
  return { commands, init, layout: {}, initPos: { c: 0, r: 0 } };
}

function fresh(
  flow: Flow,
  platform: "telegram" | "discord" = "telegram",
  proxy?: ConstructorParameters<typeof FlowSimulator>[1],
) {
  const engine = new FlowSimulator(platform, { delayScale: 0, ...proxy });
  engine.restart(flow);
  return engine;
}

const notes = (engine: FlowSimulator) => engine.getSnapshot().feed.filter((f) => f.kind === "note");
const bots = (engine: FlowSimulator) => engine.getSnapshot().feed.filter((f) => f.kind === "bot");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("simulator wiring", () => {
  it("uses defaults and forwards journal events", () => {
    const events: unknown[] = [];
    const engine = new FlowSimulator("telegram", { onEvent: (e) => events.push(e) });
    engine.restart(makeFlow([]));
    expect(engine.delayScale).toBe(1);
    expect(events.length).toBeGreaterThan(0);

    const silent = new FlowSimulator("telegram");
    silent.restart(makeFlow([]));
    expect(silent.getSnapshot().feed).toEqual([]);
  });

  it("ignores actions on items of the wrong kind", async () => {
    const flow = makeFlow([cmd("msg", "command", [{ id: bid(), type: "message", text: "hi" }])]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/msg");
    const user = engine.getSnapshot().feed.find((f) => f.kind === "user")!;
    const bot = bots(engine).at(-1)!;
    engine.votePoll(user.id, 0);
    engine.pressSelect(bot.id, 0);
    engine.pressInline(flow, user.id, 0);
    await engine.payInvoice(flow, user.id);
    expect(bots(engine).length).toBe(1);
  });

  it("sends a delete-user note when a callback handler has no user message", async () => {
    const flow = makeFlow([
      cmd("cb", "callback", [{ id: bid(), type: "delete_message", target: "user" }]),
      cmd("btn", "command", [
        { id: bid(), type: "delete_message", target: "user" },
        {
          id: bid(),
          type: "buttons",
          text: "go",
          buttons: [{ label: "Go", kind: "callback", value: "cb" }],
        },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/btn");
    const item = bots(engine).at(-1)!;
    await engine.pressInline(flow, item.id, 0);
    expect(notes(engine).at(-1)!.tone).toBe("warn");
  });

  it("uses custom localized messages", async () => {
    const custom = { ...ru.simulator, initStart: "CUSTOM INIT" };
    const engine = new FlowSimulator("telegram", { delayScale: 0, messages: custom });
    engine.restart(makeFlow([], [{ id: "i", type: "admin", admins: [] }]));
    expect(engine.getSnapshot().feed[0]).toMatchObject({ kind: "note", text: "CUSTOM INIT" });
  });
});

describe("simulator interactions", () => {
  it("ignores inline presses on missing/malformed messages", async () => {
    const flow = makeFlow([
      cmd("start", "message", [
        { id: bid(), type: "message", text: "no buttons" },
        {
          id: bid(),
          type: "buttons",
          text: "go",
          buttons: [
            { label: "Docs", kind: "url", value: "https://x" },
            { label: "Ping", kind: "callback", value: "ping" },
          ],
        },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.pressInline(flow, "missing", 0);
    await engine.sendText(flow, "start");
    const plain = engine
      .getSnapshot()
      .feed.find((f) => f.kind === "bot" && f.text === "no buttons")!;
    const withButtons = engine.getSnapshot().feed.find((f) => f.kind === "bot" && f.buttons)!;

    await engine.pressInline(flow, plain.id, 0);
    await engine.pressInline(flow, withButtons.id, 9);
    await engine.pressInline(flow, withButtons.id, 0); // url buttons never dispatch
    await engine.pressInline(flow, withButtons.id, 1); // callback without a handler
    const last = notes(engine).at(-1)!;
    expect(last.text).toContain("Ping");
  });

  it("validates select-menu presses", async () => {
    const flow = makeFlow([
      cmd("menu", "command", [
        {
          id: bid(),
          type: "select_menu",
          text: "pick",
          placeholder: "",
          options: ["a", "b"],
          variable: "choice",
        },
      ]),
    ]);
    const engine = fresh(flow, "discord");
    await engine.pressSelect("missing", 0);
    await engine.sendText(flow, "/menu");
    const item = bots(engine).at(-1)!;
    await engine.pressSelect(item.id, 9);
    await engine.pressSelect(item.id, 1);
    expect(engine.getSnapshot().vars["choice"]).toBe("b");

    const noVarFlow = makeFlow([
      cmd("menu2", "command", [
        {
          id: bid(),
          type: "select_menu",
          text: "",
          placeholder: "",
          options: ["a"],
          variable: "",
        },
      ]),
    ]);
    const noVar = fresh(noVarFlow, "discord");
    await noVar.sendText(noVarFlow, "/menu2");
    const plain = bots(noVar).at(-1)!;
    await noVar.pressSelect(plain.id, 0);
    expect(notes(noVar).at(-1)!.text.length).toBeGreaterThan(0);
  });

  it("records poll votes once and explains quiz answers", async () => {
    const flow = makeFlow([
      cmd("poll", "command", [{ id: bid(), type: "poll", question: "Q", options: ["a", "b"] }]),
      cmd("quiz", "command", [
        {
          id: bid(),
          type: "quiz",
          question: "Q",
          options: ["a", "b"],
          correct: 1,
          explanation: "",
        },
      ]),
      cmd("quiz2", "command", [
        {
          id: bid(),
          type: "quiz",
          question: "Q",
          options: ["a", "b"],
          correct: 0,
          explanation: "because",
        },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.votePoll("missing", 0);
    await engine.sendText(flow, "/poll");
    const poll = bots(engine).at(-1)!;
    await engine.votePoll(poll.id, 0);
    const before = notes(engine).length;
    await engine.votePoll(poll.id, 1);
    expect(notes(engine).length).toBe(before);

    await engine.sendText(flow, "/quiz");
    const quiz = bots(engine).at(-1)!;
    await engine.votePoll(quiz.id, 0);
    expect(notes(engine).at(-1)!.tone).toBe("warn");

    await engine.sendText(flow, "/quiz2");
    const quiz2 = bots(engine).at(-1)!;
    await engine.votePoll(quiz2.id, 0);
    expect(notes(engine).at(-1)!.tone).toBe("ok");
  });

  it("ignores payments on invalid invoices and reports missing handlers", async () => {
    const noHandler = makeFlow([
      cmd("pay", "command", [
        { id: bid(), type: "stars_invoice", title: "T", description: "", payload: "", amount: 5 },
      ]),
    ]);
    const engine = fresh(noHandler);
    await engine.payInvoice(noHandler, "missing");
    await engine.sendText(noHandler, "/pay");
    const invoice = bots(engine).at(-1)!;
    await engine.payInvoice(noHandler, invoice.id);
    expect(notes(engine).at(-1)!.text.length).toBeGreaterThan(0);
    await engine.payInvoice(noHandler, invoice.id); // already paid

    const noInvoice = makeFlow([
      cmd("msg", "command", [{ id: bid(), type: "message", text: "hi" }]),
    ]);
    const e2 = fresh(noInvoice);
    await e2.sendText(noInvoice, "/msg");
    await e2.payInvoice(noInvoice, bots(e2).at(-1)!.id);

    const wrongKind = fresh(noHandler);
    await wrongKind.sendText(noHandler, "unhandled");
    await wrongKind.payInvoice(noHandler, wrongKind.getSnapshot().feed[0]!.id);
  });

  it("dispatches commands by slash name with bot suffix and case", async () => {
    const flow = makeFlow([
      cmd("start", "command", [{ id: bid(), type: "message", text: "hi" }]),
      cmd("exact text", "message", [{ id: bid(), type: "message", text: "exact" }]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "   ");
    await engine.sendText(flow, "/START@MyBot");
    await engine.sendText(flow, "exact text");
    await engine.sendText(flow, "/unknown");
    expect(bots(engine).map((x) => x.text)).toEqual(["hi", "exact"]);
    expect(notes(engine).length).toBeGreaterThan(0);
  });

  it("clears a one-time reply keyboard on the next message", async () => {
    const flow = makeFlow([
      cmd("kb", "command", [
        {
          id: bid(),
          type: "reply_keyboard",
          text: "",
          rows: [["a"]],
          resize: true,
          oneTime: true,
          placeholder: "",
        },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/kb");
    expect(engine.getSnapshot().replyKeyboard).not.toBeNull();
    await engine.sendText(flow, "hello");
    expect(engine.getSnapshot().replyKeyboard).toBeNull();
  });
});

describe("simulator init blocks", () => {
  it("handles menu picks, dead entries and empty menus", async () => {
    const flow = makeFlow(
      [
        cmd("start", "command", []) as CommandBlock,
        { id: "c_other", trigger: "message", name: "other", description: "", blocks: [] },
      ],
      [
        { id: "i1", type: "commands_menu", all: false, commands: ["c_start", "dead"] },
        { id: "i2", type: "commands_menu", all: true, commands: [] },
        { id: "i3", type: "commands_menu", all: false, commands: [] },
      ],
    );
    const engine = fresh(flow);
    const texts = notes(engine)
      .map((n) => n.text)
      .join("\n");
    expect(texts).toContain("/start");
    expect(texts).toContain("/start");

    const discord = fresh(flow, "discord");
    expect(notes(discord).some((n) => n.text.length > 0)).toBe(true);
  });

  it("creates valid DB tables and skips empty ones", async () => {
    const flow = makeFlow(
      [],
      [
        {
          id: "i1",
          type: "db_init",
          tables: [
            {
              name: "users",
              columns: [
                { name: "id", type: "integer" },
                { name: "name", type: "text" },
              ],
            },
            { name: "", columns: [{ name: "id", type: "text" }] },
            { name: "empty", columns: [] },
          ],
        },
        { id: "i2", type: "db_init", tables: [{ name: "", columns: [] }] },
        { id: "i3", type: "admin", admins: [{ userId: " ", permissions: [] }] },
      ],
    );
    const engine = fresh(flow);
    const texts = notes(engine)
      .map((n) => n.text)
      .join("\n");
    expect(texts).toContain("users");
    expect(texts).toContain("0");
  });

  it("runs with no init blocks", () => {
    const engine = fresh(makeFlow([]));
    expect(engine.getSnapshot().feed).toEqual([]);
  });
});

describe("simulator DB and HTTP edges", () => {
  const dbFlow = (blocks: Block[]) =>
    makeFlow(
      [cmd("db", "command", blocks)],
      [
        {
          id: "i1",
          type: "db_init",
          tables: [{ name: "users", columns: [{ name: "name", type: "text" }] }],
        },
      ],
    );

  it("handles missing tables, empty rows and blank columns", async () => {
    const flow = dbFlow([
      { id: bid(), type: "db_get", table: "missing", column: "", conditions: [], variable: "v" },
      { id: bid(), type: "db_insert", table: "missing", values: [] },
      { id: bid(), type: "db_update", table: "missing", values: [], conditions: [] },
      { id: bid(), type: "db_delete", table: "missing", conditions: [] },
      { id: bid(), type: "db_insert", table: "users", values: [{ column: " ", value: "x" }] },
      { id: bid(), type: "db_update", table: "users", values: [], conditions: [] },
      { id: bid(), type: "db_insert", table: "users", values: [{ column: "name", value: "Ada" }] },
      {
        id: bid(),
        type: "db_get",
        table: "users",
        column: " ",
        conditions: [{ column: " ", value: "x" }],
        variable: "found",
      },
      {
        id: bid(),
        type: "db_get",
        table: "users",
        column: "missing",
        conditions: [{ column: "name", value: "Nobody" }],
        variable: "none",
      },
      { id: bid(), type: "db_insert", table: "users", values: [{ column: "name", value: "42" }] },
      {
        id: bid(),
        type: "db_update",
        table: "users",
        values: [{ column: "name", value: "3.5" }],
        conditions: [{ column: "name", value: "42" }],
      },
      {
        id: bid(),
        type: "db_delete",
        table: "users",
        conditions: [{ column: "name", value: "3.5" }],
      },
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/db");
    expect(engine.getSnapshot().vars["found"]).toBe("Ada");
    expect(engine.getSnapshot().vars["none"]).toBe("");
    expect(notes(engine).length).toBeGreaterThanOrEqual(5);
  });

  it("renders non-proxy HTTP responses, long previews and failures", async () => {
    const longBody = "z".repeat(200);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(longBody, { status: 500 })),
    );
    const flow = makeFlow([
      cmd("http", "command", [
        {
          id: bid(),
          type: "http_request",
          method: "GET",
          url: "https://x",
          body: "ignored",
          variable: "",
        },
        {
          id: bid(),
          type: "http_request",
          method: "POST",
          url: "https://y",
          body: "b",
          variable: "r",
        },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/http");
    expect(notes(engine)[0]!.text).toContain("…");
    expect(engine.getSnapshot().vars["r"]).toBe(longBody);

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw "plain failure";
      }),
    );
    const failFlow = makeFlow([
      cmd("fail", "command", [
        {
          id: bid(),
          type: "http_request",
          method: "GET",
          url: "https://x",
          body: "",
          variable: "",
        },
      ]),
    ]);
    const failing = fresh(failFlow);
    await failing.sendText(failFlow, "/fail");
    expect(notes(failing).at(-1)!.tone).toBe("error");
  });

  it("reports proxy errors, including blocked hosts and exceptions", async () => {
    const blocked = vi.fn(async () => ({
      status: 0,
      ok: false,
      body: "",
      error: "httpBlockedHost",
    }));
    const flow = makeFlow([
      cmd("http", "command", [
        {
          id: bid(),
          type: "http_request",
          method: "GET",
          url: "https://x/{secret:TOKEN}",
          body: "",
          variable: "r",
        },
      ]),
    ]);
    const engine = fresh(flow, "telegram", { httpProxy: blocked });
    await engine.sendText(flow, "/http");
    expect(engine.getSnapshot().vars["r"]).toBe("");
    expect(notes(engine).at(-1)!.tone).toBe("error");

    const other = vi.fn(async () => ({ status: 0, ok: false, body: "", error: "custom" }));
    const e2 = fresh(flow, "telegram", { httpProxy: other });
    await e2.sendText(flow, "/http");
    expect(notes(e2).at(-1)!.text).toContain("custom");

    const throws = vi.fn(async () => {
      throw "boom";
    });
    const e3 = fresh(flow, "telegram", { httpProxy: throws });
    await e3.sendText(flow, "/http");
    expect(notes(e3).at(-1)!.tone).toBe("error");
  });
});

describe("simulator platform-specific edges", () => {
  it("warns for Telegram-only/Discord-only blocks", async () => {
    const flow = makeFlow([
      cmd("blocks", "message", [
        {
          id: bid(),
          type: "select_menu",
          text: "pick",
          placeholder: "",
          options: [],
          variable: "",
        },
        {
          id: bid(),
          type: "select_menu",
          text: "shown",
          placeholder: "",
          options: [" "],
          variable: "",
        },
        { id: bid(), type: "embed", title: "t", description: "d", color: "" },
        { id: bid(), type: "set_role", action: "give", roleId: "" },
        { id: bid(), type: "stars_invoice", title: "T", description: "", payload: "", amount: 1 },
        { id: bid(), type: "stars_refund", chargeVariable: "", payerVariable: "" },
      ]),
    ]);
    const telegram = fresh(flow);
    await telegram.sendText(flow, "blocks");
    expect(notes(telegram).length).toBeGreaterThan(0);

    const discord = fresh(flow, "discord");
    await discord.sendText(flow, "blocks");
    expect(notes(discord).length).toBeGreaterThan(0);
    expect(bots(discord).some((b) => b.kind === "bot" && b.text === "shown")).toBe(true);
  });

  it("handles missing role ids and FSM blocks on Discord", async () => {
    const flow = makeFlow([
      cmd("role", "command", [{ id: bid(), type: "set_role", action: "remove", roleId: " " }]),
    ]);
    const engine = fresh(flow, "discord");
    await engine.sendText(flow, "/role");
    expect(notes(engine).at(-1)!.tone).toBe("warn");

    const fsm = makeFlow([
      cmd("fsm", "command", [
        { id: bid(), type: "fsm_set", step: "s" },
        { id: bid(), type: "fsm_reset" },
        { id: bid(), type: "fsm_if", step: "s", blocks: [] },
        { id: bid(), type: "fsm_listen", step: "s", variable: "", blocks: [] },
      ]),
    ]);
    const d = fresh(fsm, "discord");
    await d.sendText(fsm, "/fsm");
    expect(notes(d).length).toBeGreaterThanOrEqual(3);
  });

  it("defaults admin_if permission and skips empty steps", async () => {
    const flow = makeFlow([
      cmd("guarded", "command", [
        {
          id: bid(),
          type: "admin_if",
          blocks: [{ id: bid(), type: "message", text: "secret" }],
        } as Block,
        { id: bid(), type: "fsm_set", step: " " },
        { id: bid(), type: "fsm_if", step: " ", blocks: [] },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/guarded");
    expect(notes(engine).length).toBeGreaterThanOrEqual(2);
    expect(bots(engine).some((b) => b.kind === "bot" && b.text === "secret")).toBe(false);
  });

  it("reports a refund that has no matching invoice", async () => {
    const flow = makeFlow([
      cmd("refund", "command", [
        { id: bid(), type: "set_variable", variable: "payer", value: "42" },
        { id: bid(), type: "set_variable", variable: "charge", value: "ch_1" },
        { id: bid(), type: "stars_refund", chargeVariable: "charge", payerVariable: "payer" },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/refund");
    expect(notes(engine).at(-1)!.tone).toBe("ok");
  });

  it("subscribes, unsubscribes and ignores stale runs after restart", async () => {
    const flow = makeFlow([
      cmd("slow", "command", [
        { id: bid(), type: "delay", seconds: 5 },
        { id: bid(), type: "message", text: "too late" },
      ]),
    ]);
    const engine = fresh(flow);
    const listener = vi.fn();
    const unsubscribe = engine.subscribe(listener);
    const run = engine.sendText(flow, "/slow");
    engine.restart(flow);
    await run;
    expect(bots(engine).some((b) => b.kind === "bot" && b.text === "too late")).toBe(false);
    unsubscribe();
    expect(listener).toHaveBeenCalled();
  });
});

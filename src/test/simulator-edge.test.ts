import { afterEach, describe, expect, it, vi } from "vitest";

import type { Block, CommandBlock, Flow, TriggerKind } from "@/lib/flow";
import { FlowSimulator } from "@/lib/simulator/engine";

let seq = 0;
const bid = () => `s${++seq}`;

function cmd(name: string, trigger: TriggerKind, blocks: Block[]): CommandBlock {
  return { id: `c_${name}`, trigger, name, description: "", blocks };
}

function makeFlow(commands: CommandBlock[], init: Flow["init"] = []): Flow {
  return { commands, init, layout: {}, initPos: { c: 0, r: 0 } };
}

function fresh(
  flow: Flow,
  platform: "telegram" | "discord" = "telegram",
  opts: ConstructorParameters<typeof FlowSimulator>[1] = {},
) {
  const engine = new FlowSimulator(platform, { delayScale: 0, ...opts });
  engine.restart(flow);
  return engine;
}

const notes = (engine: FlowSimulator) => engine.getSnapshot().feed.filter((f) => f.kind === "note");
const bots = (engine: FlowSimulator) => engine.getSnapshot().feed.filter((f) => f.kind === "bot");
const textOf = (items: { kind: string; text?: string }[]) =>
  items.map((x) => x.text ?? "").join("\n");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("simulator edge: init and database", () => {
  it("handles empty/invalid init declarations and database branch fallbacks", async () => {
    const flow = makeFlow(
      [
        cmd("run", "command", [
          {
            id: bid(),
            type: "db_insert",
            table: "members",
            values: [{ column: "name", value: "Ann" }],
          },
          {
            id: bid(),
            type: "db_insert",
            table: "explicit",
            values: [{ column: "name", value: "Bob" }],
          },
          { id: bid(), type: "db_insert", table: "", values: [{ column: "name", value: "x" }] },
          {
            id: bid(),
            type: "db_insert",
            table: "typed",
            values: [
              { column: "id", value: "abc" },
              { column: "score", value: "5" },
              { column: "unknown", value: "u" },
            ],
          },
          {
            id: bid(),
            type: "db_get",
            table: "members",
            column: "",
            conditions: [],
            variable: "first",
          },
          {
            id: bid(),
            type: "db_get",
            table: "members",
            column: "",
            conditions: [],
            variable: "",
          },
          {
            id: bid(),
            type: "db_get",
            table: "explicit",
            column: "",
            conditions: [],
            variable: "explicitFirst",
          },
          {
            id: bid(),
            type: "db_get",
            table: "typed",
            column: "",
            conditions: [{ column: "score", value: "abc" }],
            variable: "typedScore",
          },
          {
            id: bid(),
            type: "db_update",
            table: "typed",
            values: [{ column: "score", value: "abc" }],
            conditions: [],
          },
        ]),
      ],
      [
        { id: bid(), type: "admin", admins: [{ userId: "  ", permissions: [] }] },
        { id: bid(), type: "commands_menu", all: false, commands: [] },
        {
          id: bid(),
          type: "db_init",
          tables: [
            { name: "", columns: [{ name: "a", type: "text" }] },
            { name: "emptycols", columns: [{ name: "  ", type: "text" }] },
            { name: "members", columns: [{ name: "name", type: "text" }] },
            {
              name: "explicit",
              columns: [
                { name: "name", type: "text" },
                { name: "id", type: "integer" },
              ],
            },
            {
              name: "typed",
              columns: [
                { name: "id", type: "integer" },
                { name: "score", type: "integer" },
              ],
            },
          ],
        },
      ],
    );
    const engine = fresh(flow);
    await engine.sendText(flow, "/run");
    expect(engine.getSnapshot().vars["first"]).toBe("1");
    expect(engine.getSnapshot().vars["explicitFirst"]).toBe("Bob");
    expect(engine.getSnapshot().vars["typedScore"]).toBe("");
  });

  it("handles empty db_init declarations without tables", () => {
    const flow = makeFlow([], [{ id: bid(), type: "db_init", tables: [] }]);
    const engine = fresh(flow);
    const texts = textOf(notes(engine));
    expect(texts.length).toBeGreaterThan(0);
  });

  it("checks missing tables for update and delete with empty variable", async () => {
    const flow = makeFlow([
      cmd("db", "command", [
        { id: bid(), type: "db_get", table: "", column: "", conditions: [], variable: "" },
        { id: bid(), type: "db_delete", table: "", conditions: [] },
        { id: bid(), type: "db_update", table: "", values: [], conditions: [] },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/db");
    expect(notes(engine).length).toBeGreaterThanOrEqual(3);
  });
});

describe("simulator edge: messages and interactions", () => {
  it("uses the label when a callback button has an empty value", async () => {
    const flow = makeFlow([
      cmd("cb", "callback", [{ id: bid(), type: "message", text: "cb handled" }]),
      cmd("btn", "command", [
        {
          id: bid(),
          type: "buttons",
          text: "pick",
          buttons: [{ label: "cb", kind: "callback", value: "" }],
        },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/btn");
    const item = bots(engine).at(-1)!;
    await engine.pressInline(flow, item.id, 0);
    expect(textOf(bots(engine))).toContain("cb handled");
  });

  it("shows quiz explanation, fallback question, and quiz wrong branch", async () => {
    const flow = makeFlow([
      cmd("q", "command", [
        {
          id: bid(),
          type: "quiz",
          question: "",
          options: ["A", "B"],
          correct: 0,
          explanation: "because",
        },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/q");
    const quiz = bots(engine).at(-1)!;
    engine.votePoll(quiz.id, 1);
    expect(textOf(notes(engine))).toContain("because");
  });

  it("covers empty keyboards, select menus, set_variable and buttons", async () => {
    const flow = makeFlow([
      cmd("m", "command", [
        { id: bid(), type: "message", text: "before" },
        { id: bid(), type: "buttons", text: "no buttons", buttons: [] },
        {
          id: bid(),
          type: "reply_keyboard",
          text: "",
          rows: [],
          resize: false,
          oneTime: true,
          placeholder: "",
        },
        { id: bid(), type: "remove_keyboard", text: "" },
        { id: bid(), type: "set_variable", variable: "", value: "x" },
        { id: bid(), type: "set_variable", variable: "v", value: "ok" },
        {
          id: bid(),
          type: "select_menu",
          text: "text with no options",
          placeholder: "",
          options: [],
          variable: "",
        },
        {
          id: bid(),
          type: "edit_message",
          text: "edited",
          media: {
            kind: "photo",
            source: "url",
            url: "https://x/p.png",
            fileId: "",
            file: "",
            name: "",
          },
        },
      ]),
    ]);
    const engine = fresh(flow, "discord");
    await engine.sendText(flow, "/m");
    const last = bots(engine).at(-1)!;
    expect(last.kind === "bot" && last.media?.url).toBe("https://x/p.png");
    expect(engine.getSnapshot().vars["v"]).toBe("ok");
  });

  it("edits without media and warns when editing an empty feed", async () => {
    const flow = makeFlow([
      cmd("empty", "command", [{ id: bid(), type: "edit_message", text: "nothing" }]),
      cmd("plain", "command", [
        { id: bid(), type: "message", text: "first" },
        { id: bid(), type: "edit_message", text: "second" },
        { id: bid(), type: "goto", command: "" },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/empty");
    expect(notes(engine).length).toBe(1);
    await engine.sendText(flow, "/plain");
    expect(bots(engine).at(-1)!.text).toBe("second");
  });

  it("handles weekly schedule with invalid weekday and broadcast defaults", async () => {
    const flow = makeFlow(
      [
        cmd("ins", "command", [
          {
            id: bid(),
            type: "db_insert",
            table: "users",
            values: [{ column: "name", value: "A" }],
          },
        ]),
        cmd("sched", "command", [
          {
            id: bid(),
            type: "message",
            text: "weekly",
            schedule: { kind: "weekly", weekday: 9, time: "10:00" },
          },
        ]),
        cmd("broadcast", "command", [
          {
            id: bid(),
            type: "message",
            text: "all",
            recipients: "all",
            broadcastTable: "users",
            media: {
              kind: "photo",
              source: "url",
              url: "https://x/p.png",
              fileId: "",
              file: "",
              name: "",
            },
          },
        ]),
      ],
      [
        {
          id: bid(),
          type: "db_init",
          tables: [{ name: "users", columns: [{ name: "name", type: "text" }] }],
        },
      ],
    );
    const engine = fresh(flow);
    await engine.sendText(flow, "/sched");
    await engine.sendText(flow, "/ins");
    await engine.sendText(flow, "/broadcast");
    const broadcast = bots(engine).at(-1)!;
    expect(broadcast.kind === "bot" && broadcast.media?.url).toBe("https://x/p.png");
  });

  it("ignores empty-step listeners and handles empty ask variables", async () => {
    const flow = makeFlow([
      cmd("start", "command", [{ id: bid(), type: "fsm_set", step: "s1" }]),
      cmd("listen", "message", [
        { id: bid(), type: "fsm_listen", step: " ", variable: "", blocks: [] },
        {
          id: bid(),
          type: "fsm_if",
          step: "s1",
          blocks: [
            {
              id: bid(),
              type: "fsm_listen",
              step: "s1",
              variable: "",
              blocks: [{ id: bid(), type: "message", text: "caught" }],
            },
          ],
        },
      ]),
      cmd("ask", "command", [{ id: bid(), type: "ask", text: "?", variable: "" }]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/start");
    await engine.sendText(flow, "/ask");
    await engine.sendText(flow, "answer");
    await engine.sendText(flow, "trigger");
    expect(textOf(bots(engine))).toContain("caught");
  });

  it("handles slash with no command name", async () => {
    const flow = makeFlow([]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/");
    expect(notes(engine).length).toBe(1);
  });
});

describe("simulator edge: http blocks", () => {
  it("reports blocked hosts and long proxy responses without a variable", async () => {
    const proxy = vi
      .fn()
      .mockResolvedValueOnce({ status: 0, ok: false, body: "", error: "httpBlockedHost" })
      .mockResolvedValueOnce({ status: 0, ok: false, body: "", error: "customError" })
      .mockResolvedValueOnce({ status: 200, ok: false, body: "x".repeat(150) })
      .mockResolvedValueOnce({ status: 200, ok: true, body: "" })
      .mockRejectedValueOnce("string failure");
    const flow = makeFlow([
      cmd("secret", "command", [
        {
          id: bid(),
          type: "http_request",
          method: "POST",
          url: "https://example.test/{secret:TOKEN}",
          body: "{}",
          variable: "",
        },
      ]),
    ]);
    const engine = fresh(flow, "telegram", { httpProxy: proxy as never });
    await engine.sendText(flow, "/secret");
    await engine.sendText(flow, "/secret");
    await engine.sendText(flow, "/secret");
    await engine.sendText(flow, "/secret");
    await engine.sendText(flow, "/secret");
    expect(notes(engine).length).toBe(5);
    expect(proxy).toHaveBeenCalledTimes(5);
  });

  it("warns when a secret request has no proxy and empty variable", async () => {
    const flow = makeFlow([
      cmd("secret", "command", [
        {
          id: bid(),
          type: "http_request",
          method: "GET",
          url: "https://example.test/{secret:A}",
          body: "",
          variable: "",
        },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/secret");
    expect(textOf(notes(engine)).length).toBeGreaterThan(0);
  });

  it("handles long and empty direct responses, POST bodies and string errors", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("y".repeat(150), { status: 200 }))
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockRejectedValueOnce("bad");
    vi.stubGlobal("fetch", fetchMock);
    const flow = makeFlow([
      cmd("http", "command", [
        {
          id: bid(),
          type: "http_request",
          method: "POST",
          url: "https://example.test/a",
          body: "{}",
          variable: "",
        },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/http");
    await engine.sendText(flow, "/http");
    await engine.sendText(flow, "/http");
    const texts = textOf(notes(engine));
    expect(texts).toContain("…");
    expect(texts).not.toContain("undefined");
  });
});

describe("simulator edge: extra branches", () => {
  it("stores an ask answer into the named variable", async () => {
    const flow = makeFlow([
      cmd("ask", "command", [
        { id: bid(), type: "ask", text: "Name?", variable: "name" },
        { id: bid(), type: "message", text: "Hi {name}" },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/ask");
    await engine.sendText(flow, "Bob");
    expect(engine.getSnapshot().vars["name"]).toBe("Bob");
  });

  it("warns for a broadcast table that does not exist", async () => {
    const flow = makeFlow([
      cmd("broadcast", "command", [
        {
          id: bid(),
          type: "message",
          text: "all",
          recipients: "all",
          broadcastTable: "missing",
        },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/broadcast");
    expect(textOf(notes(engine)).length).toBeGreaterThan(0);
  });

  it("skips text when a select menu has no options and no text", async () => {
    const flow = makeFlow([
      cmd("menu", "command", [
        {
          id: bid(),
          type: "select_menu",
          text: "",
          placeholder: "",
          options: [],
          variable: "",
        },
      ]),
    ]);
    const engine = fresh(flow);
    await engine.sendText(flow, "/menu");
    expect(bots(engine).length).toBe(0);
  });

  it("reads the first declared column when the table has no auto id", async () => {
    const flow = makeFlow(
      [
        cmd("ins", "command", [
          {
            id: bid(),
            type: "db_insert",
            table: "t",
            values: [{ column: "name", value: "Ann" }],
          },
        ]),
        cmd("get", "command", [
          {
            id: bid(),
            type: "db_get",
            table: "t",
            column: "",
            conditions: [{ column: "name", value: "Ann" }],
            variable: "first",
          },
        ]),
      ],
      [
        {
          id: bid(),
          type: "db_init",
          tables: [
            {
              name: "t",
              autoId: false,
              columns: [{ name: "name", type: "text" }],
            } as never,
          ],
        },
      ],
    );
    const engine = fresh(flow);
    await engine.sendText(flow, "/ins");
    await engine.sendText(flow, "/get");
    expect(engine.getSnapshot().vars["first"]).toBeTruthy();
  });

  it("warns when set_role has no role on Discord", async () => {
    const flow = makeFlow([
      cmd("role", "command", [{ id: bid(), type: "set_role", action: "give", roleId: "  " }]),
    ]);
    const engine = fresh(flow, "discord");
    await engine.sendText(flow, "/role");
    expect(textOf(notes(engine)).length).toBeGreaterThan(0);
  });
});

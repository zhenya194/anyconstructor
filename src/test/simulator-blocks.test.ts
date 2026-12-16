import { afterEach, describe, expect, it, vi } from "vitest";

import type { Block, CommandBlock, Flow, TriggerKind } from "@/lib/flow";
import { FlowSimulator } from "@/lib/simulator/engine";

let seq = 0;
const bid = () => `b${++seq}`;

function cmd(name: string, trigger: TriggerKind, blocks: Block[]): CommandBlock {
  return { id: `c_${name}`, trigger, name, description: "", blocks };
}

function makeFlow(commands: CommandBlock[], init: Flow["init"] = []): Flow {
  return { commands, init, layout: {}, initPos: { c: 0, r: 0 } };
}

function freshEngine(flow: Flow, platform: "telegram" | "discord" = "telegram") {
  const engine = new FlowSimulator(platform, { delayScale: 0 });
  engine.restart(flow);
  return engine;
}

const notes = (engine: FlowSimulator) => engine.getSnapshot().feed.filter((f) => f.kind === "note");

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("simulator message decorations", () => {
  it("records a reaction note", async () => {
    const flow = makeFlow([
      cmd("react", "command", [{ id: bid(), type: "reaction", emoji: "🔥", big: true }]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/react");
    expect(notes(engine)).toHaveLength(1);
    expect(notes(engine)[0]).toMatchObject({ kind: "note" });
  });

  it("pins the last bot message and reports an empty feed", async () => {
    const flow = makeFlow([
      cmd("pin", "command", [
        { id: bid(), type: "message", text: "pin me" },
        { id: bid(), type: "pin_message" },
      ]),
      cmd("pin-empty", "command", [{ id: bid(), type: "pin_message" }]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/pin");
    const pinned = engine.getSnapshot().feed.find((f) => f.kind === "bot" && f.pinned);
    expect(pinned).toBeDefined();

    const empty = new FlowSimulator("telegram", { delayScale: 0 });
    empty.restart(flow);
    await empty.sendText(flow, "/pin-empty");
    expect(notes(empty)).toHaveLength(1);
  });

  it("deletes the last bot or user message and warns when there is none", async () => {
    const flow = makeFlow([
      cmd("del", "command", [
        { id: bid(), type: "message", text: "remove me" },
        { id: bid(), type: "delete_message", target: "bot_last" },
        { id: bid(), type: "delete_message", target: "user" },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/del");
    const feed = engine.getSnapshot().feed;
    expect(feed.some((f) => f.kind === "bot")).toBe(false);
    expect(feed.some((f) => f.kind === "user")).toBe(false);
  });

  it("shows and removes a reply keyboard", async () => {
    const flow = makeFlow([
      cmd("kb", "command", [
        {
          id: bid(),
          type: "reply_keyboard",
          text: "Choose",
          rows: [["A", "B"]],
          resize: true,
          oneTime: true,
          placeholder: "Pick",
        },
        { id: bid(), type: "remove_keyboard", text: "Gone" },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/kb");
    expect(engine.getSnapshot().replyKeyboard).toBeNull();
  });

  it("renders polls with a fallback question and skips quizzes on Discord", async () => {
    const flow = makeFlow([
      cmd("poll", "command", [
        { id: bid(), type: "poll", question: "", options: ["A", "B"] },
        {
          id: bid(),
          type: "quiz",
          question: "Q",
          options: ["A", "B"],
          correct: 0,
          explanation: "",
        },
      ]),
    ]);
    const telegram = freshEngine(flow);
    await telegram.sendText(flow, "/poll");
    const poll = telegram.getSnapshot().feed.find((f) => f.kind === "bot" && f.poll);
    expect(poll?.kind === "bot" && poll.poll?.question.length).toBeGreaterThan(0);

    const discord = freshEngine(flow, "discord");
    await discord.sendText(flow, "/poll");
    const quiz = discord.getSnapshot().feed.find((f) => f.kind === "bot" && f.poll?.isQuiz);
    expect(quiz).toBeUndefined();
    expect(notes(discord).length).toBeGreaterThan(0);
  });
});

describe("simulator http_request", () => {
  it("warns when the URL is empty", async () => {
    const flow = makeFlow([
      cmd("http", "command", [
        { id: bid(), type: "http_request", method: "GET", url: "  ", body: "", variable: "r" },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/http");
    expect(notes(engine)).toHaveLength(1);
    expect(engine.getSnapshot().vars["r"]).toBeUndefined();
  });

  it("stores a successful response body", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("hello", { status: 200 })),
    );
    const flow = makeFlow([
      cmd("http", "command", [
        {
          id: bid(),
          type: "http_request",
          method: "POST",
          url: "https://api.example.com",
          body: '{"a":1}',
          variable: "r",
        },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/http");
    expect(engine.getSnapshot().vars["r"]).toBe("hello");
    expect(fetch).toHaveBeenCalledWith(
      "https://api.example.com",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("clears the variable when the request fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      }),
    );
    const flow = makeFlow([
      cmd("http", "command", [
        {
          id: bid(),
          type: "http_request",
          method: "GET",
          url: "https://api.example.com",
          body: "",
          variable: "r",
        },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/http");
    expect(engine.getSnapshot().vars["r"]).toBe("");
  });

  it("refuses secret-bearing requests without a server proxy", async () => {
    const flow = makeFlow([
      cmd("http", "command", [
        {
          id: bid(),
          type: "http_request",
          method: "GET",
          url: "https://api.example.com/{secret:TOKEN}",
          body: "",
          variable: "r",
        },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/http");
    expect(engine.getSnapshot().vars["r"]).toBe("");
    expect(notes(engine)[0]).toMatchObject({ kind: "note" });
  });

  it("uses the proxy for secret-bearing requests", async () => {
    const httpProxy = vi.fn(async () => ({
      status: 200,
      ok: true,
      body: "proxied",
    }));
    const flow = makeFlow([
      cmd("http", "command", [
        {
          id: bid(),
          type: "http_request",
          method: "POST",
          url: "https://api.example.com/{secret:TOKEN}",
          body: "",
          variable: "r",
        },
      ]),
    ]);
    const engine = new FlowSimulator("telegram", { delayScale: 0, httpProxy });
    engine.restart(flow);
    await engine.sendText(flow, "/http");
    expect(httpProxy).toHaveBeenCalled();
    expect(engine.getSnapshot().vars["r"]).toBe("proxied");
  });
});

describe("simulator control flow", () => {
  it("warns when goto points at a missing command", async () => {
    const flow = makeFlow([cmd("go", "command", [{ id: bid(), type: "goto", command: "nope" }])]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/go");
    expect(notes(engine)).toHaveLength(1);
  });

  it("runs delay blocks and toggles typing", async () => {
    const flow = makeFlow([cmd("wait", "command", [{ id: bid(), type: "delay", seconds: 3 }])]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/wait");
    expect(engine.getSnapshot().typing).toBe(false);
  });

  it("runs fsm_if branches only on the expected step", async () => {
    const flow = makeFlow([
      cmd("start", "command", [
        { id: bid(), type: "fsm_set", step: "" },
        {
          id: bid(),
          type: "fsm_if",
          step: "",
          blocks: [{ id: bid(), type: "message", text: "no step branch" }],
        },
        {
          id: bid(),
          type: "fsm_if",
          step: "waiting",
          blocks: [{ id: bid(), type: "message", text: "never" }],
        },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/start");
    const texts = engine
      .getSnapshot()
      .feed.filter((f) => f.kind === "bot")
      .map((f) => (f.kind === "bot" ? f.text : ""));
    expect(texts).not.toContain("no step branch");
    expect(texts).not.toContain("never");
    expect(notes(engine).length).toBeGreaterThan(0); // empty step + missing step warnings
  });

  it("skips fsm_reset on Discord", async () => {
    const flow = makeFlow([cmd("reset", "command", [{ id: bid(), type: "fsm_reset" }])]);
    const engine = freshEngine(flow, "discord");
    await engine.sendText(flow, "/reset");
    expect(notes(engine)).toHaveLength(1);
  });

  it("runs admin_if blocks only for an admin with the permission", async () => {
    const flow = makeFlow(
      [
        cmd("admin", "command", [
          {
            id: bid(),
            type: "admin_if",
            permission: "stats",
            blocks: [{ id: bid(), type: "message", text: "secret stats" }],
          },
        ]),
      ],
      [
        {
          id: bid(),
          type: "admin",
          admins: [{ userId: "42", permissions: ["stats"] }],
        },
      ],
    );

    const anonymous = freshEngine(flow);
    await anonymous.sendText(flow, "/admin");
    expect(anonymous.getSnapshot().feed.some((f) => f.kind === "bot")).toBe(false);

    const admin = freshEngine(flow);
    admin.testerId = "42";
    await admin.sendText(flow, "/admin");
    expect(
      admin.getSnapshot().feed.some((f) => f.kind === "bot" && f.text === "secret stats"),
    ).toBe(true);
  });
});

describe("simulator database blocks", () => {
  function dbFlow(blocks: Block[]): Flow {
    return makeFlow(
      [cmd("run", "command", blocks)],
      [
        {
          id: bid(),
          type: "db_init",
          tables: [{ name: "items", columns: [{ name: "name", type: "text" }] }],
        },
      ],
    );
  }

  it("reports a missing table and empty insert columns", async () => {
    const flow = makeFlow([
      cmd("run", "command", [
        {
          id: bid(),
          type: "db_insert",
          table: "missing",
          values: [{ column: "name", value: "x" }],
        },
        { id: bid(), type: "db_insert", table: "items", values: [] },
        {
          id: bid(),
          type: "db_get",
          table: "missing",
          column: "",
          conditions: [],
          variable: "got",
        },
        { id: bid(), type: "db_update", table: "missing", values: [], conditions: [] },
        { id: bid(), type: "db_delete", table: "missing", conditions: [] },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/run");
    expect(notes(engine).length).toBeGreaterThanOrEqual(5);
    expect(engine.getSnapshot().vars["got"]).toBe("");
  });

  it("updates and deletes matching rows", async () => {
    const flow = dbFlow([
      {
        id: bid(),
        type: "db_insert",
        table: "items",
        values: [{ column: "name", value: "old" }],
      },
      {
        id: bid(),
        type: "db_update",
        table: "items",
        values: [{ column: "name", value: "new" }],
        conditions: [],
      },
      {
        id: bid(),
        type: "db_get",
        table: "items",
        column: "name",
        conditions: [],
        variable: "updated",
      },
      { id: bid(), type: "db_delete", table: "items", conditions: [] },
      {
        id: bid(),
        type: "db_get",
        table: "items",
        column: "name",
        conditions: [],
        variable: "deleted",
      },
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/run");
    expect(engine.getSnapshot().vars["updated"]).toBe("new");
    expect(engine.getSnapshot().vars["deleted"]).toBe("");
  });

  it("applies SQLite column affinity instead of coercing every value", async () => {
    const flow = makeFlow(
      [
        cmd("run", "command", [
          {
            id: bid(),
            type: "db_insert",
            table: "items",
            values: [{ column: "code", value: "0123" }],
          },
          {
            id: bid(),
            type: "db_insert",
            table: "items",
            values: [{ column: "score", value: "07" }],
          },
          {
            id: bid(),
            type: "db_get",
            table: "items",
            column: "code",
            conditions: [{ column: "code", value: "0123" }],
            variable: "code",
          },
          {
            id: bid(),
            type: "db_get",
            table: "items",
            column: "score",
            // The generated SQL compares the text parameter under INTEGER
            // affinity, so "07" matches the stored 7.
            conditions: [{ column: "score", value: "07" }],
            variable: "score",
          },
        ]),
      ],
      [
        {
          id: bid(),
          type: "db_init",
          tables: [
            {
              name: "items",
              columns: [
                { name: "code", type: "text" },
                { name: "score", type: "integer" },
              ],
            },
          ],
        },
      ],
    );
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/run");
    expect(engine.getSnapshot().vars["code"]).toBe("0123");
    expect(engine.getSnapshot().vars["score"]).toBe("7");
  });

  it("reads the implicit id column by default and never reuses ids", async () => {
    const flow = dbFlow([
      {
        id: bid(),
        type: "db_insert",
        table: "items",
        values: [{ column: "name", value: "first" }],
      },
      { id: bid(), type: "db_delete", table: "items", conditions: [{ column: "id", value: "1" }] },
      {
        id: bid(),
        type: "db_insert",
        table: "items",
        values: [{ column: "name", value: "second" }],
      },
      {
        id: bid(),
        type: "db_get",
        table: "items",
        column: "",
        conditions: [{ column: "name", value: "second" }],
        variable: "id",
      },
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/run");
    // AUTOINCREMENT keeps counting after a delete, and `SELECT *` reads id first.
    expect(engine.getSnapshot().vars["id"]).toBe("2");
  });

  it("matches table, column and id names case-insensitively", async () => {
    const flow = makeFlow(
      [
        cmd("run", "command", [
          {
            id: bid(),
            type: "db_insert",
            table: "ITEMS",
            values: [{ column: "Name", value: "first" }],
          },
          {
            id: bid(),
            type: "db_get",
            table: "Items",
            column: "NAME",
            conditions: [],
            variable: "got",
          },
        ]),
      ],
      [
        {
          id: bid(),
          type: "db_init",
          tables: [
            {
              name: "Items",
              columns: [
                { name: "ID", type: "integer" },
                { name: "Name", type: "text" },
              ],
            },
          ],
        },
      ],
    );
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/run");
    expect(engine.getSnapshot().vars["got"]).toBe("first");
  });
});

describe("simulator platform-specific blocks", () => {
  it("warns for Discord-only blocks on Telegram", async () => {
    const flow = makeFlow([
      cmd("tg", "command", [
        {
          id: bid(),
          type: "embed",
          title: "T",
          description: "D",
          color: "#ffffff",
        },
        { id: bid(), type: "set_role", action: "give", roleId: "1" },
        {
          id: bid(),
          type: "select_menu",
          text: "pick",
          placeholder: "",
          options: ["A"],
          variable: "v",
        },
      ]),
    ]);
    const engine = freshEngine(flow);
    await engine.sendText(flow, "/tg");
    expect(notes(engine).length).toBe(3);
  });

  it("renders embeds and role changes on Discord", async () => {
    const flow = makeFlow([
      cmd("dc", "command", [
        { id: bid(), type: "embed", title: "T", description: "D", color: "" },
        { id: bid(), type: "set_role", action: "remove", roleId: "" },
      ]),
    ]);
    const engine = freshEngine(flow, "discord");
    await engine.sendText(flow, "/dc");
    expect(engine.getSnapshot().feed.some((f) => f.kind === "bot" && f.embed)).toBe(true);
    expect(notes(engine).length).toBe(1);
  });
});

import { describe, expect, it, vi } from "vitest";

import {
  blockContainsId,
  blockSupportedOn,
  canonicalCommandName,
  clampQuizCorrect,
  extractBlockDeep,
  filterFlowForPlatform,
  findBlockDeep,
  getCommandBlocks,
  initBlockSupportedOn,
  isInitBlock,
  isInitBlockType,
  normalizeDbName,
  normalizeHexColor,
  normalizeStepName,
  normalizeUserId,
  normalizeVariableName,
  parseFlow,
  triggerSupportedOn,
  type Block,
  type CommandBlock,
  type Flow,
} from "@/lib/flow";

const message = (id: string, text = "hi"): Block => ({ id, type: "message", text });

const block = (raw: Record<string, unknown>) =>
  (parseFlow({ commands: [{ id: "c1", trigger: "message", name: "x", blocks: [raw] }] })
    .commands[0]!.blocks[0] ?? null) as Record<string, unknown> | null;

const initBlock = (raw: Record<string, unknown>) =>
  (parseFlow({ init: [raw] }).init[0] ?? null) as Record<string, unknown> | null;

const command = (id: string, blocks: Block[], name = "start"): CommandBlock => ({
  id,
  trigger: "command",
  name,
  description: "",
  blocks,
});

const flowOf = (commands: CommandBlock[], extra: Partial<Flow> = {}): Flow => ({
  commands,
  init: [],
  layout: {},
  initPos: { c: 0, r: 0 },
  ...extra,
});

describe("normalize helpers", () => {
  it("classifies init blocks and payloads", () => {
    expect(isInitBlock({ id: "i", type: "admin", admins: [] })).toBe(true);
    expect(isInitBlock({ id: "b", type: "message", text: "" })).toBe(false);
    expect(isInitBlockType("db_init")).toBe(true);
    expect(isInitBlockType("message")).toBe(false);
  });

  it("walks and removes nested blocks", () => {
    const inner = message("inner");
    const nested: Block = { id: "n", type: "fsm_if", step: "s", blocks: [inner] };
    const outer: Block = { id: "o", type: "admin_if", permission: "settings", blocks: [nested] };
    const list = [message("top"), outer];

    expect(findBlockDeep(list, "inner")).toBe(inner);
    expect(findBlockDeep(list, "missing")).toBeUndefined();
    expect(blockContainsId(outer, "o")).toBe(true);
    expect(blockContainsId(outer, "inner")).toBe(true);
    expect(blockContainsId(outer, "top")).toBe(false);

    const extracted = extractBlockDeep(list, "inner");
    expect(extracted?.block).toBe(inner);
    expect((nested as { blocks: Block[] }).blocks).toHaveLength(0);
    expect(extractBlockDeep(list, "nothing")).toBeNull();
  });

  it("normalizes small user-facing strings", () => {
    expect(normalizeUserId("id 12-34")).toBe("1234");
    expect(normalizeUserId("9".repeat(30))).toHaveLength(20);
    expect(normalizeVariableName("a b-c$d")).toBe("abcd");
    expect(normalizeStepName("  two   words  ")).toBe("two words");
    expect(normalizeHexColor("ABCDEF")).toBe("#abcdef");
    expect(normalizeHexColor("#123456")).toBe("#123456");
    expect(normalizeHexColor("#12345")).toBe("");
    expect(normalizeHexColor("red")).toBe("");
    expect(normalizeDbName("1table")).toBe("_1table");
    expect(canonicalCommandName(" /START ")).toBe("start");
  });

  it("clamps quiz indexes", () => {
    expect(clampQuizCorrect(Number.NaN, 3)).toBe(0);
    expect(clampQuizCorrect(-4, 3)).toBe(0);
    expect(clampQuizCorrect(9, 3)).toBe(2);
    expect(clampQuizCorrect(1.6, 3)).toBe(2);
    expect(clampQuizCorrect(0, 0)).toBe(0);
  });

  it("gates triggers and blocks per platform", () => {
    expect(triggerSupportedOn("callback", "telegram")).toBe(true);
    expect(triggerSupportedOn("callback", "discord")).toBe(false);
    expect(triggerSupportedOn("payment", "discord")).toBe(false);
    expect(triggerSupportedOn("command", "discord")).toBe(true);

    expect(blockSupportedOn("embed", "telegram")).toBe(false);
    expect(blockSupportedOn("set_role", "telegram")).toBe(false);
    expect(blockSupportedOn("select_menu", "telegram")).toBe(false);
    expect(blockSupportedOn("message", "telegram")).toBe(true);

    expect(blockSupportedOn("reply_keyboard", "discord")).toBe(false);
    expect(blockSupportedOn("remove_keyboard", "discord")).toBe(false);
    expect(blockSupportedOn("quiz", "discord")).toBe(false);
    expect(blockSupportedOn("stars_invoice", "discord")).toBe(false);
    expect(blockSupportedOn("stars_refund", "discord")).toBe(false);
    expect(blockSupportedOn("fsm_set", "discord")).toBe(false);
    expect(blockSupportedOn("fsm_listen", "discord")).toBe(false);
    expect(blockSupportedOn("message", "discord")).toBe(true);

    expect(initBlockSupportedOn("commands_menu", "discord")).toBe(false);
    expect(initBlockSupportedOn("db_init", "discord")).toBe(true);
    expect(initBlockSupportedOn("commands_menu", "telegram")).toBe(true);
  });
});

describe("normalizeBlock defaults", () => {
  it("returns an empty flow for junk input", () => {
    expect(parseFlow(null).commands).toEqual([]);
    expect(parseFlow({}).init).toEqual([]);
  });

  it("keeps message text default", () => {
    expect(block({ type: "message" })).toMatchObject({ text: "" });
    expect(block({ type: "message", text: "ok" })).toMatchObject({ text: "ok" });
  });

  it("normalizes inline buttons", () => {
    expect(block({ type: "buttons" })).toMatchObject({ text: "", buttons: [expect.any(Object)] });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const legacy = block({
      type: "buttons",
      text: "t",
      buttons: ["  Legacy  ", "", 42],
    }) as { buttons: Array<{ label: string; kind: string }> };
    expect(legacy.buttons).toHaveLength(1);
    expect(legacy.buttons[0]).toMatchObject({ label: "Legacy", kind: "callback" });

    const typed = block({
      type: "buttons",
      buttons: [
        { label: "Go", kind: "url", value: " https://example.com " },
        { label: "Bad", kind: "url", value: "javascript:alert(1)" },
        { label: "CB", kind: "callback", value: "data" },
        { label: "Empty", kind: "callback", value: "" },
        { label: "", kind: "callback", value: "x" },
        "str-btn",
      ],
    }) as { buttons: Array<{ label: string; kind: string; value: string }> };
    expect(typed.buttons.map((b) => b.label)).toEqual(["Go", "CB", "str-btn"]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("normalizes reply keyboard rows", () => {
    expect(block({ type: "reply_keyboard" })).toMatchObject({ rows: [expect.any(Array)] });
    expect(block({ type: "reply_keyboard", rows: [[], ["a", 2], "nope", []] })).toMatchObject({
      rows: [["a"]],
    });
    expect(block({ type: "reply_keyboard", resize: false, oneTime: true })).toMatchObject({
      resize: false,
      oneTime: true,
    });
  });

  it("normalizes select menus", () => {
    expect(block({ type: "select_menu" })).toMatchObject({
      options: expect.any(Array),
      variable: "",
    });
    expect(
      block({ type: "select_menu", variable: "bad name", placeholder: "p".repeat(200) }),
    ).toMatchObject({ variable: "" });
    expect(block({ type: "select_menu", variable: "good_name" })).toMatchObject({
      variable: "good_name",
    });
  });

  it("normalizes polls, padding, clamping and dropping blanks", () => {
    const poll = block({ type: "poll", question: "q", options: ["", " a ", 5] }) as {
      options: string[];
    };
    expect(poll.options).toEqual(["a", expect.any(String)]);

    const many = block({
      type: "poll",
      options: Array.from({ length: 14 }, (_, i) => `o${i}`),
    }) as {
      options: string[];
    };
    expect(many.options).toHaveLength(10);
    const long = block({ type: "poll", options: ["x".repeat(120), "y"] }) as { options: string[] };
    expect(long.options[0]).toHaveLength(100);
  });

  it("reindexes the quiz answer over surviving options", () => {
    const reindexed = block({
      type: "quiz",
      options: ["", "right", "wrong"],
      correct: 1,
    }) as { correct: number };
    expect(reindexed.correct).toBe(0);

    const missing = block({ type: "quiz", options: ["a", "b"], correct: 5 }) as { correct: number };
    expect(missing.correct).toBe(1);
  });

  it("normalizes reactions and message targets", () => {
    expect(block({ type: "reaction", emoji: "not-an-emoji" })).toMatchObject({
      emoji: expect.any(String),
    });
    expect(block({ type: "reaction", emoji: "👍", big: true })).toMatchObject({ big: true });
    expect(block({ type: "delete_message", target: "user" })).toMatchObject({ target: "user" });
    expect(block({ type: "delete_message" })).toMatchObject({ target: "bot_last" });
  });

  it("normalizes variables, http requests and stars blocks", () => {
    expect(block({ type: "ask", variable: "my var" })).toMatchObject({ variable: "myvar" });
    expect(block({ type: "set_variable", variable: "v", value: 4 })).toMatchObject({ value: "" });
    expect(block({ type: "http_request", method: "POST", variable: "res" })).toMatchObject({
      method: "POST",
      variable: "res",
    });
    expect(block({ type: "http_request", method: "PUT" })).toMatchObject({ method: "GET" });
    expect(block({ type: "stars_invoice", amount: 0, title: "t", description: "d" })).toMatchObject(
      {
        title: "t",
        description: "d",
      },
    );
    expect(
      block({ type: "stars_refund", chargeVariable: "a b", payerVariable: "p" }),
    ).toMatchObject({ chargeVariable: "ab", payerVariable: "p" });
    expect(block({ type: "delay", seconds: "x" })).toMatchObject({ seconds: 1 });
    expect(block({ type: "goto", command: " /Help " })).toMatchObject({ command: "help" });
    expect(block({ type: "fsm_set", step: 1 })).toMatchObject({ step: "" });
    expect(block({ type: "fsm_reset" })).toMatchObject({ type: "fsm_reset" });
    expect(
      block({
        type: "fsm_listen",
        step: " wait ",
        variable: "my var",
        blocks: [{ id: "x", type: "message", text: "ok" }],
      }),
    ).toMatchObject({ step: "wait", variable: "myvar", blocks: [{ id: "x" }] });
    expect(block({ type: "pin_message" })).toMatchObject({ type: "pin_message" });
    expect(block({ type: "remove_keyboard" })).toMatchObject({ text: "" });
  });

  it("normalizes admin blocks and permissions", () => {
    expect(initBlock({ type: "admin" })).toMatchObject({ admins: [expect.any(Object)] });
    const admins = initBlock({
      type: "admin",
      admins: [{ userId: 123, permissions: ["stats", "stats", "nope"] }, null, { userId: "ab" }],
    }) as { admins: Array<{ userId: string; permissions: string[] }> };
    expect(admins.admins).toEqual([
      { userId: "123", permissions: ["stats"] },
      { userId: "", permissions: [] },
      { userId: "", permissions: [] },
    ]);
    const tooMany = initBlock({
      type: "admin",
      admins: Array.from({ length: 60 }, (_, i) => ({ userId: String(i) })),
    }) as { admins: unknown[] };
    expect(tooMany.admins).toHaveLength(10);

    expect(block({ type: "admin_if", permission: "nope" })).toMatchObject({
      permission: "settings",
    });
    expect(block({ type: "admin_if", permission: "broadcast" })).toMatchObject({
      permission: "broadcast",
    });
  });

  it("normalizes commands menus and resolves entries", () => {
    expect(initBlock({ type: "commands_menu" })).toMatchObject({ all: false, commands: [] });
    const parsed = parseFlow({
      init: [
        {
          id: "i1",
          type: "commands_menu",
          all: false,
          commands: ["/Start", "start", 5, "", "ghost"],
        },
      ],
      commands: [{ id: "c1", trigger: "command", name: "start", blocks: [] }],
    });
    expect(parsed.init[0]).toMatchObject({ commands: ["c1", "ghost"] });
  });

  it("normalizes db blocks and tables", () => {
    expect(initBlock({ type: "db_init" })).toMatchObject({ tables: [] });
    const dbInit = initBlock({
      type: "db_init",
      tables: [
        {
          name: "1users",
          columns: [
            { name: "id", type: "integer" },
            { name: "x", type: "nope" },
          ],
        },
        { name: "empty" },
        null,
      ],
    }) as { tables: Array<{ name: string; columns: Array<{ name: string; type: string }> }> };
    expect(dbInit.tables).toHaveLength(3);
    expect(dbInit.tables[0]).toMatchObject({ name: "_1users" });
    expect(dbInit.tables[0]!.columns).toEqual([
      { name: "id", type: "integer" },
      { name: "x", type: "text" },
    ]);
    expect(dbInit.tables[1]).toMatchObject({
      name: "empty",
      columns: [{ name: "", type: "text" }],
    });

    expect(
      block({ type: "db_insert", table: "t", values: [{ column: "c", value: 1 }, null] }),
    ).toMatchObject({
      values: [
        { column: "c", value: "" },
        { column: "", value: "" },
      ],
    });
    expect(block({ type: "db_get", table: "t", column: "c", variable: "v" })).toMatchObject({
      variable: "v",
      conditions: [],
    });
    expect(block({ type: "db_update", table: "t" })).toMatchObject({ values: [], conditions: [] });
    expect(block({ type: "db_delete", table: "t" })).toMatchObject({ conditions: [] });
  });

  it("normalizes embeds and roles", () => {
    expect(block({ type: "embed", title: "T", description: "D", color: "abc" })).toMatchObject({
      color: "",
      title: "T",
    });
    expect(block({ type: "set_role", action: "remove", roleId: "42x" })).toMatchObject({
      action: "remove",
      roleId: "42",
    });
    expect(block({ type: "set_role" })).toMatchObject({ action: "give" });
  });

  it("drops unknown and too-deep blocks", () => {
    expect(block({ type: "image", url: "x" })).toBeNull();
    let deepest: Record<string, unknown> = { id: "leaf", type: "message", text: "x" };
    for (let i = 0; i < 55; i++) {
      deepest = { id: `n${i}`, type: "fsm_if", step: "s", blocks: [deepest] };
    }
    const parsed = parseFlow({
      commands: [{ id: "c1", trigger: "message", name: "x", blocks: [deepest] }],
    });
    expect(parsed.commands[0]!.blocks).toHaveLength(1);
    expect(findBlockDeep(parsed.commands[0]!.blocks, "leaf")).toBeUndefined();
  });
});

describe("parseFlow structure", () => {
  it("rejects oversized structures", () => {
    expect(() =>
      parseFlow({
        init: Array.from({ length: 101 }, (_, i) => ({ type: "fsm_reset", id: `i${i}` })),
      }),
    ).toThrow(/flowTooLarge/);
    expect(() =>
      parseFlow({
        commands: Array.from({ length: 301 }, (_, i) => ({ trigger: "message", name: `m${i}` })),
      }),
    ).toThrow(/flowTooLarge/);
    expect(() =>
      parseFlow({
        standaloneBlocks: Array.from({ length: 301 }, (_, i) => ({ type: "message", id: `s${i}` })),
      }),
    ).toThrow(/flowTooLarge/);
    expect(() =>
      parseFlow({ connections: Array.from({ length: 1001 }, () => ({})) }),
    ).not.toThrow();
    const many = Array.from({ length: 1001 }, (_, i) => ({
      fromId: "a",
      toId: "b",
      id: `e${i}`,
    }));
    expect(() =>
      parseFlow({
        standaloneBlocks: [
          { id: "a", type: "message", text: "" },
          { id: "b", type: "message", text: "" },
        ],
        connections: many,
      }),
    ).toThrow(/flowTooLarge/);
  });

  it("rejects init blocks moved out of commands above the cap", () => {
    expect(() =>
      parseFlow({
        commands: Array.from({ length: 101 }, (_, i) => ({
          id: `c${i}`,
          trigger: "message",
          name: `m${i}`,
          blocks: [{ id: `i${i}`, type: "admin", admins: [] }],
        })),
      }),
    ).toThrow(/flowTooLarge/);
  });

  it("counts nested blocks toward the total limit", () => {
    const nested = (n: number): Record<string, unknown> => ({
      id: `n${n}`,
      type: "fsm_if",
      step: "s",
      blocks: n > 0 ? [nested(n - 1)] : [],
    });
    expect(() =>
      parseFlow({
        commands: Array.from({ length: 300 }, (_, i) => ({
          id: `c${i}`,
          trigger: "message",
          name: `m${i}`,
          blocks: [nested(10)],
        })),
      }),
    ).toThrow(/flowTooLarge/);
  });

  it("moves init blocks out of commands and filters init from standalone", () => {
    const parsed = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          blocks: [
            { id: "i1", type: "admin", admins: [] },
            { id: "b1", type: "message", text: "" },
          ],
        },
      ],
      standaloneBlocks: [
        { id: "i2", type: "db_init", tables: [] },
        { id: "s1", type: "message", text: "" },
      ],
    });
    expect(parsed.init.map((b) => b.id)).toEqual(["i1"]);
    expect(parsed.commands[0]!.blocks.map((b) => b.id)).toEqual(["b1"]);
    expect(parsed.standaloneBlocks?.map((b) => b.id)).toEqual(["s1"]);
  });

  it("validates command names and normalizes free-form triggers", () => {
    expect(() => parseFlow({ commands: [{ trigger: "command", name: "Bad Name!" }] })).toThrow(
      /invalidCommandName/,
    );
    expect(() => parseFlow({ commands: [{ trigger: "command", name: "" }] })).toThrow(
      /invalidCommandName/,
    );

    const parsed = parseFlow({
      commands: [
        { id: "c1", trigger: "message", name: "  line\r\nbreak  " },
        { id: "c2", trigger: "callback", name: "/data" },
        { id: "c3", trigger: "payment", name: "paid" },
        { id: "c4", trigger: "weird", name: "/OK " },
      ],
    });
    expect(parsed.commands.map((c) => [c.trigger, c.name])).toEqual([
      ["message", "line break"],
      ["callback", "/data"],
      ["payment", "paid"],
      ["command", "ok"],
    ]);
  });

  it("keeps valid connections and drops dangling or malformed ones", () => {
    const parsed = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          blocks: [{ id: "b1", type: "message", text: "" }],
        },
      ],
      standaloneBlocks: [{ id: "s1", type: "message", text: "" }],
      connections: [
        { fromId: "c1", toId: "s1" },
        { id: "e2", fromId: "b1", toId: "s1", fromPort: "out", toPort: 5 },
        { fromId: "c1", toId: "missing" },
        null,
        "junk",
        { fromId: 1, toId: 2 },
      ],
    });
    expect(parsed.connections).toEqual([
      { id: expect.any(String), fromId: "c1", toId: "s1", fromPort: undefined, toPort: undefined },
      { id: "e2", fromId: "b1", toId: "s1", fromPort: "out", toPort: undefined },
    ]);
  });

  it("drops stale layout ids and keeps saved cells", () => {
    const parsed = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          blocks: [{ id: "b1", type: "message", text: "" }],
        },
      ],
      layout: {
        c1: { c: 3, r: 4 },
        b1: { c: 1, r: 2 },
        stale: { c: 9, r: 9 },
        bad: { c: "x", r: 2 },
        infinite: { c: Infinity, r: 0 },
        notCell: "nope",
        huge: { c: 5000, r: -5 },
      },
      initPos: { c: 1.23456, r: 7 },
    });
    expect(parsed.layout["c1"]).toEqual({ c: 3, r: 4 });
    expect(parsed.layout["stale"]).toBeUndefined();
    expect(parsed.layout["bad"]).toBeUndefined();
    expect(parsed.initPos).toEqual({ c: 1.235, r: 7 });
    expect(parseFlow({ initPos: "bad" }).initPos).toEqual({ c: 0, r: 0 });
  });
});

describe("filterFlowForPlatform and getCommandBlocks", () => {
  it("drops unsupported blocks and triggers for Discord", () => {
    const flow = parseFlow({
      init: [
        { id: "i1", type: "commands_menu", all: true, commands: [] },
        { id: "i2", type: "admin", admins: [] },
      ],
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          blocks: [
            { id: "b1", type: "embed", title: "t", description: "", color: "" },
            {
              id: "b2",
              type: "quiz",
              question: "q",
              options: ["a", "b"],
              correct: 0,
              explanation: "",
            },
            {
              id: "b3",
              type: "admin_if",
              permission: "settings",
              blocks: [{ id: "b4", type: "message", text: "nested" }],
            },
          ],
        },
        { id: "c2", trigger: "callback", name: "cb", blocks: [] },
        { id: "c3", trigger: "payment", name: "pay", blocks: [] },
      ],
    });
    const discord = filterFlowForPlatform(flow, "discord");
    expect(discord.commands.map((c) => c.id)).toEqual(["c1"]);
    expect(discord.commands[0]!.blocks.map((b) => b.id)).toEqual(["b1", "b3"]);
    expect(discord.init.map((b) => b.id)).toEqual(["i2"]);

    const telegram = filterFlowForPlatform(flow, "telegram");
    expect(telegram.commands).toHaveLength(3);
  });

  it("follows standalone chains with ports and stops on cycles", () => {
    const base = flowOf([command("c1", [message("b1")])], {
      standaloneBlocks: [message("s1"), message("s2")],
    });
    expect(getCommandBlocks(base.commands[0]!, base)).toBe(base.commands[0]!.blocks);

    const chain: Flow = {
      ...base,
      connections: [
        { id: "e1", fromId: "b1", toId: "s1", fromPort: "out", toPort: "in" },
        { id: "e2", fromId: "s1", toId: "s2" },
        { id: "e3", fromId: "s2", toId: "s1" },
      ],
    };
    expect(getCommandBlocks(chain.commands[0]!, chain).map((b) => b.id)).toEqual([
      "b1",
      "s1",
      "s2",
    ]);

    const fromCommand: Flow = {
      ...base,
      commands: [command("c2", [])],
      connections: [{ id: "e1", fromId: "c2", toId: "s1" }],
    };
    expect(getCommandBlocks(fromCommand.commands[0]!, fromCommand).map((b) => b.id)).toEqual([
      "s1",
    ]);

    const unknownTarget: Flow = {
      ...base,
      connections: [{ id: "e1", fromId: "b1", toId: "c1" }],
    };
    expect(getCommandBlocks(unknownTarget.commands[0]!, unknownTarget).map((b) => b.id)).toEqual([
      "b1",
    ]);
  });

  it("follows a chain that starts at any command block, not only the last one", () => {
    const flow = flowOf([command("c1", [message("b1"), message("b2")])], {
      standaloneBlocks: [message("s1"), message("s2")],
      connections: [
        { id: "e1", fromId: "b1", toId: "s1", fromPort: "out", toPort: "in" },
        { id: "e2", fromId: "s1", toId: "s2" },
      ],
    });
    expect(getCommandBlocks(flow.commands[0]!, flow).map((b) => b.id)).toEqual([
      "b1",
      "b2",
      "s1",
      "s2",
    ]);
  });

  it("runs a standalone block linked into a command block before it", () => {
    const flow = flowOf([command("c1", [message("b1"), message("b2")])], {
      standaloneBlocks: [message("s1")],
      connections: [{ id: "e1", fromId: "s1", toId: "b2", fromPort: "out", toPort: "in" }],
    });
    expect(getCommandBlocks(flow.commands[0]!, flow).map((b) => b.id)).toEqual(["b1", "s1", "b2"]);
  });

  it("reorders command blocks when their strips point the other way", () => {
    const flow = flowOf([command("c1", [message("b1"), message("b2")])], {
      connections: [{ id: "e1", fromId: "b2", toId: "b1", fromPort: "out", toPort: "in" }],
    });
    expect(getCommandBlocks(flow.commands[0]!, flow).map((b) => b.id)).toEqual(["b2", "b1"]);
  });

  it("starts from the command card when it has no blocks of its own", () => {
    const flow = flowOf([command("c1", [])], {
      standaloneBlocks: [message("s1"), message("s2")],
      connections: [
        { id: "e1", fromId: "c1", toId: "s1", fromPort: "out", toPort: "in" },
        { id: "e2", fromId: "s1", toId: "s2" },
      ],
    });
    expect(getCommandBlocks(flow.commands[0]!, flow).map((b) => b.id)).toEqual(["s1", "s2"]);
  });

  it("does not leak another command's blocks into a handler through a strip", () => {
    const flow = flowOf([command("c1", [message("b1")]), command("c2", [message("b2")])], {
      connections: [{ id: "e1", fromId: "b1", toId: "b2" }],
    });
    expect(getCommandBlocks(flow.commands[0]!, flow).map((b) => b.id)).toEqual(["b1"]);
    expect(getCommandBlocks(flow.commands[1]!, flow).map((b) => b.id)).toEqual(["b2"]);
  });
});

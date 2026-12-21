import { describe, expect, it } from "vitest";

import {
  ADMIN_IF_FOOTER_H,
  ADMIN_IF_HEADER_H,
  ADMIN_IF_SETTINGS_H,
  appendCell,
  blockPixelSize,
  blockSupportedOn,
  CARD_PAD,
  clampCell,
  clampDelay,
  clampPlaneCell,
  clampPollOptionCount,
  clampQuizCorrect,
  findDropCell,
  findFreeCell,
  firstFreeCell,
  gridBounds,
  initBlockSupportedOn,
  isFreeCell,
  MAX_STEP_NAME,
  newBlock,
  newInitBlock,
  NODE_GAP,
  normalizeCommand,
  normalizeHexColor,
  normalizeStepName,
  normalizeVariableName,
  parseFlow,
  stackedBlocks,
  stackedPixelSize,
  TILE_GAP,
  TILE_H,
  TILE_W,
  type PlacedItem,
} from "@/lib/flow";

describe("parseFlow", () => {
  it("returns an empty flow for garbage input", () => {
    expect(parseFlow(null)).toEqual({
      commands: [],
      init: [],
      layout: {},
      initPos: { c: 0, r: 0 },
      standaloneBlocks: [],
      connections: [],
    });
    expect(parseFlow({ commands: "nope" })).toEqual({
      commands: [],
      init: [],
      layout: {},
      initPos: { c: 0, r: 0 },
      standaloneBlocks: [],
      connections: [],
    });
  });

  it("drops removed block kinds and keeps the rest", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [
            { id: "b1", type: "image", url: "https://x/i.png", caption: "hi" },
            { id: "b2", type: "media", kind: "photo", url: "", caption: "" },
            { id: "b3", type: "location", latitude: "1", longitude: "2", label: "" },
            { id: "b4", type: "contact", phone: "", firstName: "", lastName: "" },
            { id: "b5", type: "chat_action", kind: "typing", seconds: 3 },
            { id: "b6", type: "message", text: "ok" },
          ],
        },
      ],
    });
    expect(flow.commands[0]!.blocks).toEqual([{ id: "b6", type: "message", text: "ok" }]);
    expect(flow.commands[0]!.trigger).toBe("command");
  });

  it("keeps message triggers and trims their text", () => {
    const flow = parseFlow({
      commands: [{ id: "c1", trigger: "message", name: "  привет  ", description: "", blocks: [] }],
    });
    expect(flow.commands[0]).toMatchObject({ trigger: "message", name: "привет" });
  });

  it("migrates legacy string buttons to typed buttons", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [{ id: "b1", type: "buttons", text: "hi", buttons: ["Кнопка 1"] }],
        },
      ],
    });
    expect(flow.commands[0]!.blocks[0]).toEqual({
      id: "b1",
      type: "buttons",
      text: "hi",
      buttons: [{ label: "Кнопка 1", kind: "callback", value: "" }],
    });
  });

  it("repairs malformed reply keyboards", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [
            {
              id: "b1",
              type: "reply_keyboard",
              rows: ["nope", [], [1, "ok"]],
              resize: "yes",
              oneTime: 1,
            },
          ],
        },
      ],
    });
    expect(flow.commands[0]!.blocks[0]).toEqual({
      id: "b1",
      type: "reply_keyboard",
      text: "",
      rows: [["ok"]],
      resize: true,
      oneTime: false,
      placeholder: "",
    });
  });

  it("normalizes quiz, reaction, ask, http and goto blocks", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [
            {
              id: "b1",
              type: "quiz",
              question: "q",
              options: ["a", "b"],
              correct: 9,
              explanation: "why",
            },
            { id: "b2", type: "reaction", emoji: "🔥", big: 1 },
            { id: "b3", type: "reaction", emoji: "nope", big: false },
            { id: "b4", type: "ask", text: "name?", variable: "my var-1" },
            {
              id: "b5",
              type: "http_request",
              method: "POST",
              url: "https://x",
              body: "{}",
              variable: "r",
            },
            { id: "b6", type: "goto", command: "/Other Cmd!" },
          ],
        },
      ],
    });
    const blocks = flow.commands[0]!.blocks;
    expect(blocks[0]).toEqual({
      id: "b1",
      type: "quiz",
      question: "q",
      options: ["a", "b"],
      correct: 1,
      explanation: "why",
    });
    expect(blocks[1]).toEqual({ id: "b2", type: "reaction", emoji: "🔥", big: false });
    expect(blocks[2]!).toMatchObject({ type: "reaction", emoji: "👍" });
    expect(blocks[3]).toEqual({ id: "b4", type: "ask", text: "name?", variable: "myvar1" });
    expect(blocks[4]).toEqual({
      id: "b5",
      type: "http_request",
      method: "POST",
      url: "https://x",
      body: "{}",
      variable: "r",
    });
    expect(blocks[5]).toEqual({ id: "b6", type: "goto", command: "other cmd!" });
  });

  it("normalizes set_variable, pin and delete blocks", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [
            { id: "b1", type: "set_variable", variable: "my var!", value: "hi {name}" },
            { id: "b2", type: "pin_message" },
            { id: "b3", type: "delete_message", target: "user" },
            { id: "b4", type: "delete_message", target: "nope" },
          ],
        },
      ],
    });
    const blocks = flow.commands[0]!.blocks;
    expect(blocks[0]).toEqual({
      id: "b1",
      type: "set_variable",
      variable: "myvar",
      value: "hi {name}",
    });
    expect(blocks[1]).toEqual({ id: "b2", type: "pin_message" });
    expect(blocks[2]).toEqual({ id: "b3", type: "delete_message", target: "user" });
    expect(blocks[3]).toEqual({ id: "b4", type: "delete_message", target: "bot_last" });
  });

  it("lifts admin blocks from commands into init and normalizes them", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [
            {
              id: "b1",
              type: "admin",
              admins: [
                { userId: " 123-45abc ", permissions: ["broadcast", "nope", "stats"] },
                { userId: 987654321, permissions: "all" },
                "garbage",
              ],
            },
            { id: "b2", type: "admin", admins: [] },
            { id: "b3", type: "message", text: "ok" },
          ],
        },
      ],
    });
    expect(flow.commands[0]!.blocks).toEqual([{ id: "b3", type: "message", text: "ok" }]);
    expect(flow.init).toEqual([
      {
        id: "b1",
        type: "admin",
        admins: [
          { userId: "12345", permissions: ["broadcast", "stats"] },
          { userId: "987654321", permissions: [] },
          { userId: "", permissions: [] },
        ],
      },
      {
        id: "b2",
        type: "admin",
        admins: [{ userId: "", permissions: [] }],
      },
    ]);
  });

  it("normalizes SQLite DB blocks and lifts a legacy db_init out of a command", () => {
    const flow = parseFlow({
      init: [
        {
          id: "d1",
          type: "db_init",
          tables: [
            {
              name: "Users!",
              columns: [
                { name: "1id", type: "bogus" },
                { name: "age", type: "integer" },
                "garbage",
              ],
            },
            "garbage",
          ],
        },
      ],
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [
            { id: "b0", type: "db_init", tables: [] },
            {
              id: "b1",
              type: "db_insert",
              table: "9users",
              values: [{ column: "Na me", value: "x" }, "garbage"],
            },
            {
              id: "b2",
              type: "db_get",
              table: "users",
              column: "Nick name",
              conditions: [{ column: "id", value: "1" }],
              variable: "found-name",
            },
            { id: "b3", type: "db_delete", table: "old", conditions: "garbage" },
          ],
        },
      ],
    });
    // A db_init saved inside a command is an init block: parseFlow lifts it like admin blocks.
    expect(flow.init.map((b) => b.id)).toEqual(["d1", "b0"]);
    expect(flow.init[0]).toEqual({
      id: "d1",
      type: "db_init",
      tables: [
        {
          name: "Users",
          columns: [
            { name: "_1id", type: "text" },
            { name: "age", type: "integer" },
            { name: "", type: "text" },
          ],
        },
        { name: "", columns: [{ name: "", type: "text" }] },
      ],
    });
    expect(flow.commands[0]!.blocks).toEqual([
      {
        id: "b1",
        type: "db_insert",
        table: "_9users",
        values: [
          { column: "Name", value: "x" },
          { column: "", value: "" },
        ],
      },
      {
        id: "b2",
        type: "db_get",
        table: "users",
        column: "Nickname",
        conditions: [{ column: "id", value: "1" }],
        variable: "foundname",
      },
      { id: "b3", type: "db_delete", table: "old", conditions: [] },
    ]);
  });

  it("normalizes init blocks: commands_menu picks and admin ids", () => {
    const flow = parseFlow({
      init: [
        { id: "i1", type: "commands_menu", all: true, commands: ["Start", "/help!", ""] },
        { id: "i2", type: "commands_menu", all: "yes", commands: [123, "news"] },
        { id: "i3", type: "message", text: "not an init block" },
        {
          id: "i4",
          type: "admin",
          admins: [{ userId: "abc123", permissions: ["stats", "stats"] }],
        },
      ],
    });
    // With no commands in the flow every entry stays a (canonically cleaned) dead name.
    expect(flow.init).toEqual([
      { id: "i1", type: "commands_menu", all: true, commands: ["start", "help!"] },
      { id: "i2", type: "commands_menu", all: false, commands: ["news"] },
      {
        id: "i4",
        type: "admin",
        admins: [{ userId: "123", permissions: ["stats"] }],
      },
    ]);
  });

  it("validates command-trigger names and canonicalizes them", () => {
    expect(() =>
      parseFlow({
        commands: [{ id: "c1", trigger: "command", name: "Привет", description: "", blocks: [] }],
      }),
    ).toThrow(/appError:invalidCommandName/);
    expect(() =>
      parseFlow({
        commands: [{ id: "c1", trigger: "command", name: "", description: "", blocks: [] }],
      }),
    ).toThrow(/appError:invalidCommandName/);
    expect(() =>
      parseFlow({
        commands: [
          { id: "c1", trigger: "command", name: "a".repeat(33), description: "", blocks: [] },
        ],
      }),
    ).toThrow(/appError:invalidCommandName/);
    // A leading slash and upper case are accepted and canonicalized.
    const ok = parseFlow({
      commands: [{ id: "c1", trigger: "command", name: " /Start ", description: "", blocks: [] }],
    });
    expect(ok.commands[0]!.name).toBe("start");
    // Message triggers stay free-form; line breaks are collapsed onto one line.
    const msgFlow = parseFlow({
      commands: [
        { id: "c1", trigger: "message", name: "Привет\nмир", description: "", blocks: [] },
      ],
    });
    expect(msgFlow.commands[0]!.name).toBe("Привет мир");
    // Callback triggers behave like message triggers (free-form, one line).
    const cbFlow = parseFlow({
      commands: [
        { id: "c1", trigger: "callback", name: "  pay\nnow  ", description: "", blocks: [] },
      ],
    });
    expect(cbFlow.commands[0]).toMatchObject({ trigger: "callback", name: "pay now" });
    // Long trigger texts are capped like the editor input does (256 chars).
    const longFlow = parseFlow({
      commands: [
        { id: "c1", trigger: "message", name: "x".repeat(400), description: "", blocks: [] },
        {
          id: "c2",
          trigger: "callback",
          name: `  ${"y".repeat(400)}  `,
          description: "",
          blocks: [],
        },
      ],
    });
    expect(longFlow.commands[0]!.name).toHaveLength(256);
    expect(longFlow.commands[1]!.name).toHaveLength(256);
  });

  it("resolves commands_menu entries to command ids and keeps dead ones", () => {
    const flow = parseFlow({
      commands: [
        { id: "c-start", trigger: "command", name: "start", description: "", blocks: [] },
        { id: "c-help", trigger: "command", name: "help", description: "", blocks: [] },
      ],
      init: [
        {
          id: "menu",
          type: "commands_menu",
          all: false,
          commands: ["start", "/HELP", "c-start", "gone"],
        },
      ],
    });
    const menu = flow.init.find((b) => b.type === "commands_menu");
    expect(menu).toMatchObject({ commands: ["c-start", "c-help", "gone"] });
  });

  it("clamps poll/quiz/buttons/select fields to the platform limits", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [
            {
              id: "p",
              type: "poll",
              question: "Я".repeat(400),
              options: ["", "  ", "a".repeat(150), "ok1", "ok2", "ok3"],
            },
            {
              id: "q",
              type: "quiz",
              question: "Q",
              options: ["a", "", "c"],
              correct: 2,
              explanation: "E".repeat(300),
            },
            {
              id: "b",
              type: "buttons",
              text: "t",
              buttons: [
                { label: "L".repeat(100), kind: "url", value: "javascript:alert(1)" },
                { label: "Good", kind: "url", value: "https://x.com" },
                { label: "NoData", kind: "callback", value: "  " },
                { label: "Cb", kind: "callback", value: "v" },
              ],
            },
            {
              id: "s",
              type: "select_menu",
              text: "",
              placeholder: "P".repeat(200),
              options: ["a", "b"],
              variable: "1bad",
            },
          ],
        },
      ],
    });
    const blocks = flow.commands[0]!.blocks;
    const poll = blocks[0]!;
    if (poll.type !== "poll") throw new Error("expected poll");
    expect(poll.question).toBe("Я".repeat(300));
    expect(poll.options).toEqual(["a".repeat(100), "ok1", "ok2", "ok3"]);
    const quiz = blocks[1]!;
    if (quiz.type !== "quiz") throw new Error("expected quiz");
    expect(quiz.options).toEqual(["a", "c"]);
    // The correct answer followed its option through the drop of the blank middle one.
    expect(quiz.correct).toBe(1);
    expect(quiz.explanation).toBe("E".repeat(200));
    const buttons = blocks[2]!;
    if (buttons.type !== "buttons") throw new Error("expected buttons");
    expect(buttons.buttons).toEqual([
      { label: "Good", kind: "url", value: "https://x.com" },
      { label: "Cb", kind: "callback", value: "v" },
    ]);
    const select = blocks[3]!;
    if (select.type !== "select_menu") throw new Error("expected select_menu");
    expect(select.placeholder).toBe("P".repeat(150));
    expect(select.variable).toBe("");
  });

  it("normalizes nested admin_if blocks and drops stray init blocks inside", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "admin",
          description: "",
          blocks: [
            {
              id: "b1",
              type: "admin_if",
              blocks: [
                { id: "b2", type: "message", text: "привет, админ" },
                { id: "b3", type: "admin", admins: [] },
                {
                  id: "b4",
                  type: "admin_if",
                  blocks: [{ id: "b5", type: "goto", command: "/Panel" }],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(flow.commands[0]!.blocks[0]).toEqual({
      id: "b1",
      type: "admin_if",
      permission: "settings",
      blocks: [
        { id: "b2", type: "message", text: "привет, админ" },
        {
          id: "b4",
          type: "admin_if",
          permission: "settings",
          blocks: [{ id: "b5", type: "goto", command: "panel" }],
        },
      ],
    });
  });

  it("auto-lays out legacy flows and sorts lists by their cells", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [
            { id: "m1", type: "message", text: "a" },
            { id: "m2", type: "message", text: "b" },
          ],
        },
        {
          id: "c2",
          name: "help",
          description: "",
          blocks: [{ id: "m3", type: "message", text: "c" }],
        },
      ],
    });
    // Every item got a cell, and the command cards do not share a cell.
    expect(flow.layout["c1"]).toBeDefined();
    expect(flow.layout["c2"]).toBeDefined();
    expect(flow.layout["m1"]).toBeDefined();
    expect(flow.layout["m2"]).toBeDefined();
    expect(flow.layout["c1"]).not.toEqual(flow.layout["c2"]);
    // Blocks of one command fill its grid in reading order.
    const l1 = flow.layout["m1"]!;
    const l2 = flow.layout["m2"]!;
    expect(l1).toEqual({ c: 0, r: 0 });
    expect(l2).toEqual({ c: 1, r: 0 });
  });

  it("keeps sub-cell drop positions across a save", () => {
    const flow = parseFlow({
      layout: { c1: { c: 3.25, r: 1.4 } },
      commands: [{ id: "c1", name: "start", description: "", blocks: [] }],
    });
    expect(flow.layout["c1"]).toEqual({ c: 3.25, r: 1.4 });
  });

  it("keeps the exact free-placement cells of command blocks across a save", () => {
    const flow = parseFlow({
      initPos: { c: 20, r: 20 },
      layout: { b1: { c: 0.5, r: 0.25 }, b2: { c: 0.7, r: 0.4 } },
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [
            { id: "b1", type: "message", text: "a" },
            { id: "b2", type: "message", text: "b" },
          ],
        },
      ],
    });
    // Free placement: the blocks were released under the pointer and may overlap, so
    // loading the flow must not slide them to another cell.
    expect(flow.layout["b1"]).toEqual({ c: 0.5, r: 0.25 });
    expect(flow.layout["b2"]).toEqual({ c: 0.7, r: 0.4 });
  });

  it("keeps the drop cells of standalone blocks on the plane across a save", () => {
    const flow = parseFlow({
      initPos: { c: 0, r: 0 },
      layout: { s1: { c: 6.5, r: 3.2 } },
      standaloneBlocks: [{ id: "s1", type: "message", text: "hi" }],
    });
    expect(flow.standaloneBlocks?.[0]?.id).toBe("s1");
    expect(flow.layout["s1"]).toEqual({ c: 6.5, r: 3.2 });
  });

  it("keeps plane items placed left/above the origin across a save", () => {
    const flow = parseFlow({
      initPos: { c: -2.5, r: -1 },
      layout: { s1: { c: -4.25, r: -0.5 }, c1: { c: -1, r: -3 } },
      standaloneBlocks: [{ id: "s1", type: "message", text: "hi" }],
      commands: [{ id: "c1", name: "start", description: "", blocks: [] }],
    });
    expect(flow.initPos).toEqual({ c: -2.5, r: -1 });
    expect(flow.layout["s1"]).toEqual({ c: -4.25, r: -0.5 });
    expect(flow.layout["c1"]).toEqual({ c: -1, r: -3 });
  });

  it("clamps saved plane cells to the finite canvas and keeps grid cells non-negative", () => {
    const flow = parseFlow({
      initPos: { c: -5000, r: 5000 },
      layout: { b1: { c: -1.5, r: -2 } },
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [{ id: "b1", type: "message", text: "a" }],
        },
      ],
    });
    expect(flow.initPos).toEqual(clampPlaneCell({ c: -5000, r: 5000 }));
    expect(flow.layout["b1"]).toEqual({ c: 0, r: 0 });
  });

  it("keeps a saved card that only grazes a neighbour instead of snapping it", () => {
    const flow = parseFlow({
      initPos: { c: 20, r: 20 },
      layout: { c1: { c: 0, r: 0 }, c2: { c: 1.95, r: 0.05 } },
      commands: [
        { id: "c1", name: "start", description: "", blocks: [] },
        { id: "c2", name: "help", description: "", blocks: [] },
      ],
    });
    expect(flow.layout["c1"]).toEqual({ c: 0, r: 0 });
    expect(flow.layout["c2"]).toEqual({ c: 1.95, r: 0.05 });
  });

  it("keeps saved cells and pushes colliding items to the nearest free cell", () => {
    const flow = parseFlow({
      initPos: { c: 20, r: 20 },
      layout: {
        c1: { c: 1, r: 1 },
        c2: { c: 1, r: 1 },
        gone: { c: 9, r: 9 },
      },
      commands: [
        { id: "c1", name: "start", description: "", blocks: [] },
        { id: "c2", name: "help", description: "", blocks: [] },
      ],
    });
    expect(flow.layout["c1"]).toEqual({ c: 1, r: 1 });
    expect(flow.layout["c2"]).not.toEqual({ c: 1, r: 1 });
    expect(flow.layout["gone"]).toBeUndefined();
  });

  it("rejects flows past the structural safety caps", () => {
    const commands = Array.from({ length: 301 }, (_, i) => ({
      id: `c${i}`,
      name: `cmd${i}`,
      description: "",
      blocks: [],
    }));
    expect(() => parseFlow({ commands })).toThrow(/appError:flowTooLarge/);

    const manyBlocks = Array.from({ length: 2001 }, (_, i) => ({
      id: `b${i}`,
      type: "message",
      text: "x",
    }));
    expect(() =>
      parseFlow({ commands: [{ id: "c1", name: "start", description: "", blocks: manyBlocks }] }),
    ).toThrow(/appError:flowTooLarge/);

    // A realistically sized flow still parses.
    expect(parseFlow({ commands: commands.slice(0, 50) }).commands).toHaveLength(50);
  });

  it("keeps initPos and sorts commands by reading order", () => {
    const flow = parseFlow({
      initPos: { c: 2, r: 3 },
      layout: { c2: { c: 0, r: 0 }, c1: { c: 5, r: 0 } },
      commands: [
        { id: "c1", name: "one", description: "", blocks: [] },
        { id: "c2", name: "two", description: "", blocks: [] },
      ],
    });
    expect(flow.initPos).toEqual({ c: 2, r: 3 });
    expect(flow.commands.map((c) => c.id)).toEqual(["c2", "c1"]);
  });
});

describe("grid placement", () => {
  const at = (id: string, c: number, r: number, cw = 1, ch = 1): PlacedItem => ({
    id,
    pos: { c, r },
    size: { cw, ch },
  });

  it("firstFreeCell fills cells in reading order", () => {
    expect(firstFreeCell([], { cw: 1, ch: 1 })).toEqual({ c: 0, r: 0 });
    expect(firstFreeCell([at("a", 0, 0), at("b", 1, 0), at("c", 2, 0)], { cw: 1, ch: 1 })).toEqual({
      c: 3,
      r: 0,
    });
  });

  it("findFreeCell returns the wanted cell when it is free", () => {
    expect(findFreeCell([at("a", 0, 0)], { c: 4, r: 5 }, { cw: 1, ch: 1 })).toEqual({ c: 4, r: 5 });
  });

  it("findFreeCell moves an occupied drop to the nearest free cell", () => {
    const taken = [at("a", 0, 0), at("b", 1, 0), at("c", 2, 0), at("d", 0, 1)];
    // (1,1) is the closest free cell to the occupied (2,0) drop on a 2-wide block.
    expect(findFreeCell(taken, { c: 2, r: 0 }, { cw: 1, ch: 1 }, "c")).toEqual({ c: 2, r: 0 });
    expect(findFreeCell(taken, { c: 1, r: 0 }, { cw: 1, ch: 1 })).toEqual({ c: 1, r: 1 });
  });

  it("sees blocks parked between cells and keeps a dropped cell as is", () => {
    const taken = [at("a", 0.4, 0.4)];
    // A block dropped at a fraction of a cell still occupies the space it covers.
    expect(isFreeCell(taken, { c: 0.5, r: 0.5 }, { cw: 1, ch: 1 })).toBe(false);
    expect(isFreeCell(taken, { c: 1.5, r: 0.5 }, { cw: 1, ch: 1 })).toBe(true);
    expect(findFreeCell(taken, { c: 0.4, r: 0.4 }, { cw: 1, ch: 1 }, "a")).toEqual({
      c: 0.4,
      r: 0.4,
    });
  });

  it("findDropCell keeps a drop that only grazes a neighbour's cell", () => {
    const taken = [at("a", 0, 0), at("b", 1, 0)];
    // Tiles are narrower than the cell pitch, so releasing a block a few pixels into the
    // neighbour's cell must not move it a whole tile away.
    expect(findDropCell(taken, { c: 0.05, r: 0.9 }, { cw: 1, ch: 1 })).toEqual({
      c: 0.05,
      r: 0.9,
    });
  });

  it("findDropCell moves a drop that really covers another block", () => {
    const taken = [at("a", 0, 0)];
    expect(findDropCell(taken, { c: 0.2, r: 0.2 }, { cw: 1, ch: 1 })).not.toEqual({
      c: 0.2,
      r: 0.2,
    });
    // The plane covers negative cells, so a drop left/above the origin stays there.
    expect(findDropCell([], { c: -1, r: -1 }, { cw: 1, ch: 1 })).toEqual({ c: -1, r: -1 });
    // Only the finite canvas bounds clamp the drop.
    expect(findDropCell([], { c: -5000, r: 5000 }, { cw: 1, ch: 1 })).toEqual({
      c: -1024,
      r: 1024,
    });
  });

  it("findDropCell keeps a drop in the empty pixels beside a wide card", () => {
    // A command card's cell footprint rounds up to whole cells (2 cells = 672 px) while
    // its rendered width is only 368 px, so half of those cells look empty on screen.
    const card: PlacedItem = {
      id: "card",
      pos: { c: 0, r: 0 },
      size: { cw: 2, ch: 2 },
      px: { w: 368, h: 616 },
    };
    const dropPx = { w: TILE_W, h: TILE_H };
    // Released at 440 px: outside the card's rendered box, inside its cell footprint.
    expect(
      findDropCell([card], { c: 440 / 336, r: 100 / 396 }, { cw: 1, ch: 1 }, undefined, dropPx),
    ).toEqual({ c: 1.3095238095238095, r: 0.25252525252525254 });
  });

  it("findDropCell slides a covering drop to the card edge, not a whole card away", () => {
    const command: PlacedItem = {
      id: "cmd",
      pos: { c: 2, r: 0 },
      size: { cw: 3, ch: 2 },
      px: { w: 704, h: 640 },
    };
    const got = findDropCell([command], { c: 1.6, r: 0.25 }, { cw: 1, ch: 1 }, undefined, {
      w: TILE_W,
      h: TILE_H,
    });
    // The card starts at 672 px; the 320 px block sits flush to its left edge at 352 px.
    expect(got.r).toBe(0.25);
    expect(got.c * 336).toBeCloseTo(352, 0);
  });

  it("appendCell continues the sequence instead of filling a hole at the start", () => {
    expect(appendCell([], { cw: 1, ch: 1 })).toEqual({ c: 0, r: 0 });
    // The next block goes after the last one in reading order, not into the empty (0,0).
    expect(appendCell([at("a", 1, 0), at("b", 2, 0)], { cw: 1, ch: 1 })).toEqual({
      c: 3,
      r: 0,
    });
    // A vertical list appends to the right of its last block.
    expect(appendCell([at("a", 0, 0), at("b", 0, 1)], { cw: 1, ch: 1 })).toEqual({
      c: 1,
      r: 1,
    });
    // A wide last item is appended after its right edge, not inside its footprint.
    expect(
      appendCell([at("a", 0, 0), at("b", 1, 0), at("wide", 2, 0, 2, 1)], { cw: 1, ch: 1 }),
    ).toEqual({ c: 4, r: 0 });
  });

  it("falls back below everything when the whole lattice is taken", () => {
    const taken = Array.from({ length: 256 }, (_, r) => at(`row${r}`, 0, r, 256, 1));
    expect(firstFreeCell(taken, { cw: 1, ch: 1 })).toEqual({ c: 0, r: 256 });
  });

  it("clampCell keeps the exact drop position but never goes off the grid", () => {
    expect(clampCell({ c: 1.2345, r: 0.5 })).toEqual({ c: 1.235, r: 0.5 });
    expect(clampCell({ c: -2, r: -0.4 })).toEqual({ c: 0, r: 0 });
  });

  it("clampPlaneCell keeps negative cells and clamps only to the finite canvas", () => {
    expect(clampPlaneCell({ c: -2, r: -0.4 })).toEqual({ c: -2, r: -0.4 });
    expect(clampPlaneCell({ c: 1.2345, r: -3.4567 })).toEqual({ c: 1.235, r: -3.457 });
    expect(clampPlaneCell({ c: -5000, r: 5000 })).toEqual({ c: -1024, r: 1024 });
  });

  it("findFreeCell can use negative plane cells when allowed", () => {
    const taken: PlacedItem[] = [
      { id: "a", pos: { c: -1, r: -1 }, size: { cw: 1, ch: 1 }, px: { w: TILE_W, h: TILE_H } },
    ];
    expect(
      findFreeCell(taken, { c: -1, r: -1 }, { cw: 1, ch: 1 }, undefined, {
        allowNegative: true,
      }),
    ).not.toEqual({ c: -1, r: -1 });
    // Grid placement still never goes negative.
    expect(findFreeCell(taken, { c: -1, r: -1 }, { cw: 1, ch: 1 })).toEqual({ c: 0, r: 0 });
  });

  it("gridBounds includes negative plane items in the origin and size", () => {
    const bounds = gridBounds([
      { pos: { c: -2.5, r: -1.2 }, size: { cw: 1, ch: 1 } },
      { pos: { c: 1, r: 2 }, size: { cw: 2, ch: 1 } },
    ]);
    expect(bounds).toEqual({ minC: -3, minR: -2, cols: 6, rows: 5 });
  });

  it("findFreeCell respects multi-cell footprints and never leaves the lattice", () => {
    const taken = [at("a", 0, 0, 2, 2)]; // covers (0,0) (1,0) (0,1) (1,1)
    expect(findFreeCell(taken, { c: 1, r: 1 }, { cw: 1, ch: 1 })).toEqual({ c: 1, r: 2 });
    const cell = findFreeCell(taken, { c: -3, r: -3 }, { cw: 1, ch: 1 });
    expect(cell.c).toBeGreaterThanOrEqual(0);
    expect(cell.r).toBeGreaterThanOrEqual(0);
    expect(isFreeCell(taken, cell, { cw: 1, ch: 1 })).toBe(true);
  });
});

describe("newBlock", () => {
  it("creates a poll with two options", () => {
    const b = newBlock("poll");
    expect(b).toMatchObject({ type: "poll", question: "" });
    if (b.type === "poll") expect(b.options).toHaveLength(2);
  });

  it("creates keyboard and button blocks", () => {
    expect(newBlock("reply_keyboard")).toMatchObject({
      type: "reply_keyboard",
      rows: [["Кнопка 1"]],
      resize: true,
      oneTime: false,
    });
    expect(newBlock("remove_keyboard")).toMatchObject({ type: "remove_keyboard", text: "" });
    expect(newBlock("select_menu")).toMatchObject({
      type: "select_menu",
      text: "",
      placeholder: "",
      options: ["Вариант 1", "Вариант 2"],
      variable: "",
    });
    expect(newBlock("buttons")).toMatchObject({
      type: "buttons",
      buttons: [{ label: "Кнопка 1", kind: "callback", value: "" }],
    });
    expect(newBlock("message")).toMatchObject({ type: "message", text: "" });
    expect(newBlock("delay")).toMatchObject({ type: "delay", seconds: 1 });
  });

  it("creates the non-media action blocks", () => {
    expect(newBlock("quiz")).toMatchObject({
      type: "quiz",
      question: "",
      correct: 0,
      explanation: "",
    });
    expect(newBlock("reaction")).toMatchObject({ type: "reaction", emoji: "👍", big: false });
    expect(newBlock("ask")).toMatchObject({ type: "ask", text: "", variable: "" });
    expect(newBlock("set_variable")).toMatchObject({
      type: "set_variable",
      variable: "",
      value: "",
    });
    expect(newBlock("pin_message")).toMatchObject({ type: "pin_message" });
    expect(newBlock("delete_message")).toMatchObject({
      type: "delete_message",
      target: "bot_last",
    });
    expect(newBlock("http_request")).toMatchObject({
      type: "http_request",
      method: "GET",
      url: "",
      body: "",
      variable: "",
    });
    expect(newBlock("goto")).toMatchObject({ type: "goto", command: "" });
  });

  it("creates the conditional and init blocks", () => {
    expect(newBlock("admin_if")).toMatchObject({ type: "admin_if", blocks: [] });
    expect(newInitBlock("admin")).toMatchObject({
      type: "admin",
      admins: [{ userId: "", permissions: [] }],
    });
    expect(newInitBlock("commands_menu")).toMatchObject({
      type: "commands_menu",
      all: true,
      commands: [],
    });
  });

  it("creates the SQLite DB blocks", () => {
    expect(newBlock("db_insert")).toMatchObject({
      type: "db_insert",
      table: "",
      values: [{ column: "", value: "" }],
    });
    expect(newBlock("db_get")).toMatchObject({
      type: "db_get",
      table: "",
      column: "",
      variable: "",
      conditions: [{ column: "", value: "" }],
    });
    expect(newBlock("db_update")).toMatchObject({
      type: "db_update",
      table: "",
      values: [{ column: "", value: "" }],
      conditions: [{ column: "", value: "" }],
    });
    expect(newBlock("db_delete")).toMatchObject({
      type: "db_delete",
      table: "",
      conditions: [{ column: "", value: "" }],
    });
    expect(newInitBlock("db_init")).toMatchObject({
      type: "db_init",
      tables: [{ name: "", columns: [{ name: "", type: "text" }] }],
    });
  });
});

describe("clamps", () => {
  it("keeps delay in 1–60s", () => {
    expect(clampDelay(0)).toBe(1);
    expect(clampDelay(99)).toBe(60);
    expect(clampDelay(Number.NaN)).toBe(1);
  });

  it("keeps poll options in 2–10", () => {
    expect(clampPollOptionCount(0)).toBe(2);
    expect(clampPollOptionCount(50)).toBe(10);
  });

  it("keeps the quiz correct option inside the list", () => {
    expect(clampQuizCorrect(-2, 3)).toBe(0);
    expect(clampQuizCorrect(9, 3)).toBe(2);
    expect(clampQuizCorrect(Number.NaN, 3)).toBe(0);
    expect(clampQuizCorrect(1, 0)).toBe(0);
  });

  it("normalizes variable names", () => {
    expect(normalizeVariableName("user name-1!")).toBe("username1");
    expect(normalizeVariableName("a".repeat(50))).toHaveLength(32);
    expect(normalizeVariableName("Кириллица")).toBe("");
  });

  it("normalizes command names", () => {
    expect(normalizeCommand("/Start Name!")).toBe("startname");
    expect(normalizeCommand("!help")).toBe("help");
    expect(normalizeCommand("///ping")).toBe("ping");
  });

  it("normalizes hex colors", () => {
    expect(normalizeHexColor("#5865F2")).toBe("#5865f2");
    expect(normalizeHexColor("5865f2")).toBe("#5865f2");
    expect(normalizeHexColor("invalid")).toBe("");
    expect(normalizeHexColor("")).toBe("");
  });
});

describe("Discord support in flow", () => {
  it("parses embed and set_role blocks", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "info",
          description: "",
          blocks: [
            {
              id: "b1",
              type: "embed",
              title: "Hello",
              description: "World",
              color: "#5865F2",
            },
            {
              id: "b2",
              type: "set_role",
              action: "give",
              roleId: "123456789012345678",
            },
            {
              id: "b3",
              type: "select_menu",
              text: "Размер",
              placeholder: "Выберите",
              options: ["S", "M"],
              variable: "size",
            },
          ],
        },
      ],
    });
    expect(flow.commands[0]!.blocks).toEqual([
      {
        id: "b1",
        type: "embed",
        title: "Hello",
        description: "World",
        color: "#5865f2",
      },
      {
        id: "b2",
        type: "set_role",
        action: "give",
        roleId: "123456789012345678",
      },
      {
        id: "b3",
        type: "select_menu",
        text: "Размер",
        placeholder: "Выберите",
        options: ["S", "M"],
        variable: "size",
      },
    ]);
  });

  it("clamps select-menu options to the Discord limit of 25", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "menu",
          description: "",
          blocks: [
            {
              id: "b1",
              type: "select_menu",
              text: "",
              placeholder: "",
              options: Array.from({ length: 30 }, (_, i) => `Опция ${i + 1}`),
              variable: "choice",
            },
            {
              id: "b2",
              type: "select_menu",
              text: "",
              placeholder: "",
              options: [],
              variable: "choice",
            },
          ],
        },
      ],
    });
    const [big, empty] = flow.commands[0]!.blocks;
    expect(big?.type === "select_menu" && big.options).toHaveLength(25);
    expect(empty?.type === "select_menu" && empty.options).toEqual(["Вариант 1"]);
  });

  it("filters supported blocks by platform", () => {
    expect(blockSupportedOn("embed", "discord")).toBe(true);
    expect(blockSupportedOn("set_role", "discord")).toBe(true);
    expect(blockSupportedOn("select_menu", "discord")).toBe(true);
    expect(blockSupportedOn("message", "discord")).toBe(true);
    expect(blockSupportedOn("reply_keyboard", "discord")).toBe(false);
    expect(blockSupportedOn("remove_keyboard", "discord")).toBe(false);
    expect(blockSupportedOn("quiz", "discord")).toBe(false);

    expect(blockSupportedOn("embed", "telegram")).toBe(false);
    expect(blockSupportedOn("set_role", "telegram")).toBe(false);
    expect(blockSupportedOn("select_menu", "telegram")).toBe(false);
    expect(blockSupportedOn("reply_keyboard", "telegram")).toBe(true);
    expect(blockSupportedOn("quiz", "telegram")).toBe(true);
  });

  it("filters supported init blocks by platform", () => {
    expect(initBlockSupportedOn("admin", "discord")).toBe(true);
    expect(initBlockSupportedOn("db_init", "discord")).toBe(true);
    expect(initBlockSupportedOn("commands_menu", "discord")).toBe(false);

    expect(initBlockSupportedOn("commands_menu", "telegram")).toBe(true);
  });
});

describe("FSM/dialog steps in flow", () => {
  it("creates the FSM block defaults", () => {
    expect(newBlock("fsm_set")).toMatchObject({ type: "fsm_set", step: "" });
    expect(newBlock("fsm_reset")).toMatchObject({ type: "fsm_reset" });
    expect(newBlock("fsm_if")).toMatchObject({ type: "fsm_if", step: "", blocks: [] });
    expect(newBlock("fsm_listen")).toMatchObject({
      type: "fsm_listen",
      step: "",
      variable: "",
      blocks: [],
    });
  });

  it("normalizes step names", () => {
    expect(normalizeStepName("  шаг   вопрос  ")).toBe("шаг вопрос");
    expect(normalizeStepName("x".repeat(MAX_STEP_NAME + 10))).toHaveLength(MAX_STEP_NAME);
  });

  it("keeps only FSM blocks Telegram-only and normalizes them on parse", () => {
    expect(blockSupportedOn("fsm_set", "telegram")).toBe(true);
    expect(blockSupportedOn("fsm_listen", "telegram")).toBe(true);
    expect(blockSupportedOn("fsm_if", "telegram")).toBe(true);
    expect(blockSupportedOn("fsm_reset", "telegram")).toBe(true);

    expect(blockSupportedOn("fsm_set", "discord")).toBe(false);
    expect(blockSupportedOn("fsm_listen", "discord")).toBe(false);
    expect(blockSupportedOn("fsm_if", "discord")).toBe(false);
    expect(blockSupportedOn("fsm_reset", "discord")).toBe(false);

    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          name: "start",
          description: "",
          blocks: [
            { id: "b1", type: "fsm_set", step: "  ask\t name " },
            {
              id: "b2",
              type: "fsm_listen",
              step: "ask name",
              variable: "my var!",
              blocks: [{ id: "b3", type: "message", text: "hi" }],
            },
            {
              id: "b4",
              type: "fsm_if",
              step: "ask name",
              blocks: [{ id: "b5", type: "fsm_set", step: "done" }],
            },
            { id: "b6", type: "fsm_reset" },
            {
              id: "b7",
              type: "admin_if",
              blocks: [{ id: "b8", type: "fsm_set", step: "panel" }],
            },
          ],
        },
      ],
    });
    expect(flow.commands[0]!.blocks).toEqual([
      { id: "b1", type: "fsm_set", step: "ask name" },
      {
        id: "b2",
        type: "fsm_listen",
        step: "ask name",
        variable: "myvar",
        blocks: [{ id: "b3", type: "message", text: "hi" }],
      },
      {
        id: "b4",
        type: "fsm_if",
        step: "ask name",
        blocks: [{ id: "b5", type: "fsm_set", step: "done" }],
      },
      { id: "b6", type: "fsm_reset" },
      {
        id: "b7",
        type: "admin_if",
        permission: "settings",
        blocks: [{ id: "b8", type: "fsm_set", step: "panel" }],
      },
    ]);
  });
});

describe("auto-stacked container children", () => {
  const stackFlow = {
    commands: [
      {
        id: "c1",
        name: "start",
        description: "",
        blocks: [
          {
            id: "if1",
            type: "admin_if",
            blocks: [
              { id: "m1", type: "message", text: "a" },
              { id: "m2", type: "message", text: "b" },
            ],
          },
        ],
      },
    ],
  };

  it("stacks children in a single top-to-bottom column in array order", () => {
    const flow = parseFlow(stackFlow);
    const ifBlock = flow.commands[0]!.blocks[0]!;
    if (ifBlock.type !== "admin_if") throw new Error("expected admin_if");
    const placed = stackedBlocks(ifBlock.blocks, flow.layout);
    expect(placed.map((p) => p.id)).toEqual(["m1", "m2"]);
    expect(placed.every((p) => p.w === TILE_W && p.h === TILE_H)).toBe(true);
    expect(placed[0]!.top).toBe(0);
    expect(placed[1]!.top).toBe(TILE_H + TILE_GAP);
  });

  it("sizes a container from its stacked children", () => {
    const flow = parseFlow(stackFlow);
    const ifBlock = flow.commands[0]!.blocks[0]!;
    const size = blockPixelSize(ifBlock, flow.layout);
    expect(size.w).toBe(CARD_PAD * 2 + TILE_W);
    expect(size.h).toBe(
      ADMIN_IF_HEADER_H +
        ADMIN_IF_SETTINGS_H +
        ADMIN_IF_FOOTER_H +
        NODE_GAP +
        (2 * TILE_H + TILE_GAP),
    );
    expect(stackedPixelSize([], {})).toEqual({ w: TILE_W, h: TILE_H });
  });

  it("drops stale layout cells of nested children on parse", () => {
    const flow = parseFlow({
      ...stackFlow,
      layout: { m1: { c: 5, r: 5 }, m2: { c: 9, r: 9 }, if1: { c: 3, r: 2 } },
    });
    expect(flow.layout["if1"]).toEqual({ c: 3, r: 2 });
    expect(flow.layout["m1"]).toBeUndefined();
    expect(flow.layout["m2"]).toBeUndefined();
  });
});

describe("removed Telegram Stars support", () => {
  it("drops a saved Stars invoice block and keeps its handler", () => {
    const f = parseFlow({
      commands: [
        {
          id: "buy",
          trigger: "command",
          name: "buy",
          description: "",
          blocks: [
            {
              id: "inv",
              type: "stars_invoice",
              title: "Coffee",
              description: "",
              payload: "",
              amount: 5,
            },
            { id: "msg", type: "message", text: "Спасибо!" },
          ],
        },
      ],
    });
    expect(f.commands[0]!.blocks).toEqual([{ id: "msg", type: "message", text: "Спасибо!" }]);
  });

  it("turns a saved Stars payment trigger into a message handler", () => {
    const f = parseFlow({
      commands: [
        {
          id: "pay",
          trigger: "payment",
          name: "",
          description: "",
          blocks: [{ id: "r", type: "stars_refund", chargeVariable: "", payerVariable: "" }],
        },
      ],
    });
    expect(f.commands[0]!.trigger).toBe("message");
    expect(f.commands[0]!.blocks).toEqual([]);
  });
});

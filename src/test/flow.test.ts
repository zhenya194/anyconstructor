import { describe, expect, it } from "vitest";

import {
  clampDelay,
  clampPollOptionCount,
  clampQuizCorrect,
  newBlock,
  newInitBlock,
  normalizeCommand,
  normalizeVariableName,
  parseFlow,
} from "@/lib/flow";

describe("parseFlow", () => {
  it("returns an empty flow for garbage input", () => {
    expect(parseFlow(null)).toEqual({ commands: [], init: [] });
    expect(parseFlow({ commands: "nope" })).toEqual({ commands: [], init: [] });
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
    expect(blocks[5]).toEqual({ id: "b6", type: "goto", command: "othercmd" });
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
    expect(flow.init).toEqual([
      { id: "i1", type: "commands_menu", all: true, commands: ["start", "help"] },
      { id: "i2", type: "commands_menu", all: false, commands: ["news"] },
      {
        id: "i4",
        type: "admin",
        admins: [{ userId: "123", permissions: ["stats"] }],
      },
    ]);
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
      blocks: [
        { id: "b2", type: "message", text: "привет, админ" },
        { id: "b4", type: "admin_if", blocks: [{ id: "b5", type: "goto", command: "panel" }] },
      ],
    });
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
  });
});

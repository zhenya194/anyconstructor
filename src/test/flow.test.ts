import { describe, expect, it } from "vitest";

import {
  clampDelay,
  clampPollOptionCount,
  newBlock,
  normalizeCommand,
  parseFlow,
} from "@/lib/flow";

describe("parseFlow", () => {
  it("returns an empty flow for garbage input", () => {
    expect(parseFlow(null)).toEqual({ commands: [] });
    expect(parseFlow({ commands: "nope" })).toEqual({ commands: [] });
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

  it("normalizes command names", () => {
    expect(normalizeCommand("/Start Name!")).toBe("startname");
  });
});

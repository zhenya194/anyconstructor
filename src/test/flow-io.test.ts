import { describe, expect, it } from "vitest";

import { flowFileName, parseFlowFile, serializeFlowFile } from "@/lib/flow-io";
import {
  filterFlowForPlatform,
  parseFlow,
  type Block,
  type CommandBlock,
  type Flow,
} from "@/lib/flow";
import { templateFlow } from "@/lib/templates";

function types(blocks: Block[]): string[] {
  return blocks.map((b) => b.type);
}

describe("flow JSON export/import", () => {
  it("round-trips a flow together with its name, platform and layout", () => {
    const flow = parseFlow(templateFlow("support", "telegram"));
    const text = serializeFlowFile(flow, { name: "Support bot", platform: "telegram" });

    const parsed = parseFlowFile(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.name).toBe("Support bot");
    expect(parsed.platform).toBe("telegram");
    expect(parsed.flow.commands).toEqual(flow.commands);
    expect(parsed.flow.init).toEqual(flow.init);
    expect(parsed.flow.layout).toEqual(flow.layout);
    expect(parsed.flow.initPos).toEqual(flow.initPos);
  });

  it("accepts a bare flow object without the file envelope", () => {
    const flow = parseFlow(templateFlow("base", "discord"));
    const parsed = parseFlowFile(JSON.stringify(flow));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.name).toBeNull();
    expect(parsed.platform).toBeNull();
    expect(parsed.flow.commands).toHaveLength(1);
  });

  it("reports why a file cannot be imported", () => {
    expect(parseFlowFile("   ")).toEqual({ ok: false, error: "empty" });
    expect(parseFlowFile("{not json")).toEqual({ ok: false, error: "invalidJson" });
    expect(parseFlowFile("[]")).toEqual({ ok: false, error: "notFlow" });
    expect(parseFlowFile('{"hello":"world"}')).toEqual({ ok: false, error: "notFlow" });
    expect(parseFlowFile('{"flow":{"commands":"nope"}}')).toEqual({
      ok: false,
      error: "notFlow",
    });
    expect(parseFlowFile('{"commands":[],"init":[]}')).toEqual({
      ok: false,
      error: "noContent",
    });
  });

  it("builds a safe file name from the bot name", () => {
    expect(flowFileName("Support bot")).toBe("support-bot.anyconstructor.json");
    expect(flowFileName("Поддержка")).toBe("bot.anyconstructor.json");
  });
});

describe("filterFlowForPlatform", () => {
  const flow: Flow = {
    commands: [
      {
        id: "cmd",
        trigger: "command",
        name: "start",
        description: "",
        blocks: [
          { id: "msg", type: "message", text: "Hello" },
          { id: "embed", type: "embed", title: "T", description: "D", color: "#ffffff" },
          { id: "role", type: "set_role", action: "give", roleId: "123" },
          {
            id: "kb",
            type: "reply_keyboard",
            text: "",
            rows: [["A"]],
            resize: true,
            oneTime: false,
            placeholder: "",
          },
          {
            id: "quiz",
            type: "quiz",
            question: "Q",
            options: ["A", "B"],
            correct: 0,
            explanation: "",
          },
          {
            id: "admin",
            type: "admin_if",
            permission: "settings",
            blocks: [{ id: "inner", type: "embed", title: "", description: "", color: "" }],
          },
        ],
      } satisfies CommandBlock,
      {
        id: "cb",
        trigger: "callback",
        name: "pay",
        description: "",
        blocks: [{ id: "paid", type: "message", text: "Paid" }],
      } satisfies CommandBlock,
    ],
    init: [{ id: "menu", type: "commands_menu", all: true, commands: [] }],
    layout: {},
    initPos: { c: 0, r: 0 },
  };

  it("drops Discord-only blocks when moving a flow to Telegram", () => {
    const filtered = filterFlowForPlatform(flow, "telegram");
    const blocks = filtered.commands[0]!.blocks;
    expect(types(blocks)).toEqual(["message", "reply_keyboard", "quiz", "admin_if"]);
    expect(filtered.init.some((b) => b.type === "commands_menu")).toBe(true);
  });

  it("drops Telegram-only blocks when moving a flow to Discord", () => {
    const filtered = filterFlowForPlatform(flow, "discord");
    const blocks = filtered.commands[0]!.blocks;
    expect(types(blocks)).toEqual(["message", "embed", "set_role", "admin_if"]);
    // The nested embed inside «Если админ» is kept: Discord supports it.
    const admin = blocks.find((b) => b.type === "admin_if");
    expect(admin?.type === "admin_if" ? types(admin.blocks) : []).toEqual(["embed"]);
    expect(filtered.init.some((b) => b.type === "commands_menu")).toBe(false);
    // Callback triggers are Telegram-only and disappear with their card.
    expect(filtered.commands.some((c) => c.trigger === "callback")).toBe(false);
  });

  it("keeps callback triggers when moving a flow to Telegram", () => {
    const filtered = filterFlowForPlatform(flow, "telegram");
    expect(filtered.commands.some((c) => c.trigger === "callback")).toBe(true);
  });
});

describe("flow export metadata defaults", () => {
  it("serializes without any metadata and accepts invalid platform values", () => {
    const flow = parseFlow({
      commands: [{ id: "c1", trigger: "command", name: "start", blocks: [] }],
    });
    const text = serializeFlowFile(flow, {});
    expect(text).toContain("bot");
    const parsed = parseFlowFile(
      JSON.stringify({ format: "anyconstructor.flow", version: 1, flow, platform: "other" }),
    );
    expect(parsed.ok).toBe(true);
  });
});

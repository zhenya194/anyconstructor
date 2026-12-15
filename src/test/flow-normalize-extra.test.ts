import { describe, expect, it, vi } from "vitest";

import {
  getCommandBlocks,
  normalizeMediaAttachment,
  normalizeMessageSchedule,
  parseFlow,
  secondsUntilSchedule,
  type Block,
  type CommandBlock,
  type Flow,
} from "@/lib/flow";

function blockOf(raw: Record<string, unknown>) {
  const flow = parseFlow({
    commands: [{ id: "c1", trigger: "command", name: "start", blocks: [raw] }],
  });
  return flow.commands[0]!.blocks[0] as unknown as Record<string, unknown>;
}

describe("flow normalization extra branches", () => {
  it("fills missing block fields with defaults", () => {
    const blocks: Record<string, unknown>[] = [
      { type: "message", recipients: "all", broadcastTable: 7, broadcastColumn: 8 },
      { type: "buttons", buttons: [{ label: "bad", kind: "url", value: "ftp://x" }] },
      { type: "buttons", buttons: [{ label: "cb" }, { label: "ok", value: "v" }] },
      { type: "reply_keyboard", rows: [["a", 1], "not-row", []] },
      { type: "reply_keyboard", rows: [[1], []] },
      { type: "poll", options: "nope" },
      { type: "reaction", emoji: "nope" },
      { type: "ask", variable: 5 },
      { type: "set_variable", variable: 5, value: 5 },
      { type: "delete_message", target: "nope" },
      { type: "edit_message", media: { kind: "bad", source: "url", url: "x" } },
      { type: "http_request", url: 5, body: 5, variable: 5 },
      { type: "goto", command: 5 },
      { type: "fsm_set", step: 5 },
      { type: "fsm_if", step: 5, blocks: "nope" },
      { type: "fsm_listen", step: 5, variable: 5, blocks: "nope" },
      { type: "admin_if", permission: "nope", blocks: "nope" },
      { type: "commands_menu", commands: ["/Start", "start", "", 5, "start"] },
      {
        type: "db_init",
        tables: [
          { columns: "nope" },
          { name: "t", columns: [{ name: "c", type: "bad" }] },
          { columns: [null] },
          null,
        ],
      },
      { type: "db_insert", table: 5, values: [{ column: 5, value: 5 }] },
      { type: "db_get", table: 5, column: 5, variable: 5, conditions: "nope" },
      { type: "db_update", table: 5, values: "nope", conditions: [{ column: 5 }] },
      { type: "db_delete", table: 5, conditions: "nope" },
      { type: "embed", title: 5, description: 5, color: 5 },
      { type: "set_role", action: "nope", roleId: 5 },
      { type: "unknown" },
    ];
    for (const raw of blocks) {
      expect(blockOf(raw)).not.toBeNull();
    }
  });

  it("normalizes media attachments and schedule edge cases", () => {
    expect(normalizeMediaAttachment(null)).toBeUndefined();
    expect(normalizeMediaAttachment({ kind: "bad", source: "url", url: " " })).toBeUndefined();
    expect(
      normalizeMediaAttachment({ kind: "photo", source: "file", file: "bad space" }),
    ).toBeUndefined();
    expect(normalizeMediaAttachment({ kind: "photo", source: "file_id", fileId: "abc" })).toEqual(
      expect.objectContaining({ source: "file_id", fileId: "abc" }),
    );

    expect(normalizeMessageSchedule("x")).toBeUndefined();
    expect(normalizeMessageSchedule({ kind: "bad" })).toBeUndefined();
    expect(
      (normalizeMessageSchedule({ kind: "daily", time: "99:99" }) as { time?: string } | undefined)
        ?.time,
    ).toBe("09:00");
    expect(
      normalizeMessageSchedule({ kind: "interval", time: "bad", everyMinutes: "bad" }),
    ).toEqual({
      kind: "interval",
      everyMinutes: 1,
    });
    expect(
      normalizeMessageSchedule({
        kind: "weekly",
        time: "12:30",
        weekday: Number.POSITIVE_INFINITY,
      }),
    ).toEqual({ kind: "weekly", weekday: 0, time: "12:30" });

    expect(secondsUntilSchedule({ kind: "interval", everyMinutes: 5 })).toBeNull();
    expect(secondsUntilSchedule({ kind: "daily", time: "bad" })).toBeNull();
    const noon = new Date(2026, 0, 5, 12, 0, 0);
    expect(secondsUntilSchedule({ kind: "daily", time: "11:00" }, noon)).toBeGreaterThan(0);
    expect(
      secondsUntilSchedule({ kind: "weekly", weekday: 0, time: "12:00" }, noon),
    ).toBeGreaterThan(0);
  });

  it("normalizes command triggers, names and standalone entries", () => {
    const flow = parseFlow({
      init: [{ type: "commands_menu", commands: ["start", "start", "missing"] }],
      standaloneBlocks: [{ type: "admin" }, { type: "message", text: "hi" }, { type: "gone" }],
      connections: [
        null,
        "bad",
        { fromId: "c1", toId: "missing" },
        { fromId: "c1", toId: "c1", fromPort: "out", toPort: "in", id: "e1" },
      ],
      commands: [
        { trigger: "payment", blocks: [{}] },
        { trigger: "message", name: " hi\nthere ", blocks: "nope" },
        { trigger: "weird", name: "start" },
        { trigger: "command", name: "start", description: 5, blocks: [] },
      ],
    });
    expect(flow.init[0]).toEqual(expect.objectContaining({ type: "commands_menu" }));
    expect(flow.commands.map((c) => c.trigger)).toEqual([
      "message",
      "message",
      "command",
      "command",
    ]);
    expect(flow.commands[1]!.name).toBe("hi there");
    expect(flow.commands[2]!.blocks).toEqual([]);
  });

  it("orders connected blocks and covers cycle and self-loop branches", () => {
    const cmd: CommandBlock = {
      id: "c1",
      trigger: "command",
      name: "start",
      description: "",
      blocks: [
        { id: "b1", type: "message", text: "one" },
        { id: "b2", type: "message", text: "two" },
      ],
    };
    const standalone: Block = { id: "s1", type: "delay", seconds: 1 };
    const flow: Flow = {
      commands: [cmd],
      init: [],
      layout: {},
      initPos: { c: 0, r: 0 },
      standaloneBlocks: [standalone],
      connections: [
        { id: "x1", fromId: "c1", toId: "b1" },
        { id: "x2", fromId: "b1", toId: "b2" },
        { id: "x3", fromId: "c1", toId: "s1" },
        { id: "x4", fromId: "s1", toId: "c1" },
        { id: "x5", fromId: "b1", toId: "b1" },
        { id: "x6", fromId: "ghost", toId: "b1" },
        { id: "x7", fromId: "b1", toId: "b2" },
      ],
    };
    const ordered = getCommandBlocks(cmd, flow);
    expect(ordered.map((b) => b.id).sort()).toEqual(["b1", "b2", "s1"]);

    const cyclic: Flow = {
      ...flow,
      standaloneBlocks: [],
      connections: [
        { id: "c1", fromId: "b1", toId: "b2" },
        { id: "c2", fromId: "b2", toId: "b1" },
      ],
    };
    expect(getCommandBlocks(cmd, cyclic).map((b) => b.id)).toEqual(["b1", "b2"]);
  });
});

vi.mock("@/lib/logger", () => ({
  createLogger: () => ({ warn: vi.fn(), error: vi.fn(), info: vi.fn(), debug: vi.fn() }),
}));

describe("flow normalization: coverage branches", () => {
  it("drops null clients in http headers and keeps non-string names", () => {
    const withNull = blockOf({
      type: "http_request",
      headers: [null, { name: 5, value: 7 }, { name: "X-Ok", value: "1" }],
    }) as { headers?: Array<{ name: string; value: string }> };
    expect(withNull.headers).toEqual([
      { name: "", value: "" },
      { name: "", value: "" },
      { name: "X-Ok", value: "1" },
    ]);

    const empty = blockOf({ type: "http_request", headers: [] }) as {
      headers?: unknown;
    };
    expect(empty.headers).toBeUndefined();
  });

  it("returns undefined for invalid preset fields shapes", () => {
    for (const presetFields of [null, "bad", [], 5]) {
      const b = blockOf({
        type: "http_request",
        preset: "notion",
        presetFields,
      }) as { presetFields?: unknown; preset?: string };
      expect(b.presetFields).toBeUndefined();
      expect(b.preset).toBe("notion");
    }
    const nonStringValues = blockOf({
      type: "http_request",
      preset: "notion",
      presetFields: { pageId: 5, title: "ok" },
    }) as { presetFields?: Record<string, string> };
    expect(nonStringValues.presetFields).toEqual({ title: "ok" });

    const emptyFields = blockOf({
      type: "http_request",
      preset: "notion",
      presetFields: { pageId: 5, title: 7 },
    }) as { presetFields?: unknown };
    expect(emptyFields.presetFields).toBeUndefined();
  });

  it("keeps a connection with a string from port", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          blocks: [{ id: "b1", type: "message", text: "" }],
        },
      ],
      connections: [{ id: "e1", fromId: "c1", toId: "b1", fromPort: "out" }],
    });
    expect(flow.connections?.[0]).toMatchObject({ fromPort: "out", toPort: undefined });

    const withToPort = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          blocks: [{ id: "b1", type: "message", text: "" }],
        },
      ],
      connections: [{ id: "e1", fromId: "c1", toId: "b1", fromPort: "out", toPort: "in" }],
    });
    expect(withToPort.connections?.[0]).toMatchObject({ fromPort: "out", toPort: "in" });
  });
});

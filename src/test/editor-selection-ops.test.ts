import { describe, expect, it } from "vitest";
import { collectBlockIds, parseFlow, snapshotBlocks } from "@/lib/flow";
import {
  deleteFlowBlocks,
  duplicateFlowBlocks,
  insertClipboardItems,
  selectAllBlockIds,
} from "@/components/editor/editor-selection-ops";

const baseFlow = () =>
  parseFlow({
    commands: [
      {
        id: "c1",
        trigger: "command",
        name: "start",
        blocks: [
          { id: "m1", type: "message", text: "Hi" },
          {
            id: "a1",
            type: "admin_if",
            adminOnly: true,
            blocks: [{ id: "m2", type: "message", text: "Nested" }],
          },
        ],
      },
    ],
    init: [{ id: "i1", type: "db_init", tables: [] }],
    standaloneBlocks: [{ id: "s1", type: "delay", seconds: 1 }],
  });

describe("editor selection operations", () => {
  it("duplicates init, standalone, command and nested blocks into their lists", () => {
    const flow = baseFlow();
    const newIds = duplicateFlowBlocks(flow, ["i1", "s1", "m1", "m2"]);
    expect(newIds.length).toBe(4);
    expect(flow.init.length).toBe(2);
    expect(flow.standaloneBlocks?.length).toBe(2);
    expect(flow.commands[0]!.blocks.length).toBe(3);
    const parent = flow.commands[0]!.blocks.find((b) => b.id === "a1") as {
      blocks?: unknown[];
    };
    expect(parent.blocks?.length).toBe(2);
    expect(newIds.every((id) => collectBlockIds(flow).has(id))).toBe(true);
    // Unknown ids are ignored.
    expect(duplicateFlowBlocks(flow, ["missing"])).toEqual([]);
  });

  it("deletes blocks from every list and drops their layout and connections", () => {
    const flow = baseFlow();
    flow.layout["m1"] = { c: 1, r: 1 };
    flow.layout["s1"] = { c: 2, r: 2 };
    flow.connections = [
      { id: "k1", fromId: "m1", toId: "a1" },
      { id: "k2", fromId: "a1", toId: "m2" },
    ];
    deleteFlowBlocks(flow, ["i1", "s1", "m2"]);
    expect(flow.init).toEqual([]);
    expect(flow.standaloneBlocks).toEqual([]);
    expect(collectBlockIds(flow).has("m2")).toBe(false);
    expect(flow.layout["s1"]).toBeUndefined();
    expect(flow.connections).toEqual([{ id: "k1", fromId: "m1", toId: "a1" }]);
    deleteFlowBlocks(flow, ["m1"]);
    expect(flow.layout["m1"]).toBeUndefined();
    expect(flow.connections).toEqual([]);
    // Deleting an unknown id is a no-op.
    deleteFlowBlocks(flow, ["missing"]);
  });

  it("selects all blocks in the anchor's context", () => {
    const flow = baseFlow();
    expect(selectAllBlockIds(flow, "i1")).toEqual(["i1"]);
    expect(selectAllBlockIds(flow, "a1")).toEqual(["m1", "a1", "m2"]);
    expect(selectAllBlockIds(flow, "m1")).toEqual(["m1", "a1", "m2"]);
    expect(selectAllBlockIds(flow, "m2")).toEqual(["m2"]);
    expect(selectAllBlockIds(flow, "s1")).toEqual(["m1", "a1", "m2"]);
    expect(selectAllBlockIds(flow, null)).toEqual(["m1", "a1", "m2"]);
    const noCommands = parseFlow({ init: [{ id: "i1", type: "db_init", tables: [] }] });
    expect(selectAllBlockIds(noCommands, null)).toEqual(["i1"]);
  });

  it("pastes copied block and init items at the anchor", () => {
    const flow = baseFlow();
    const items = snapshotBlocks(flow, new Set(["m1", "i1"]));
    expect(items.length).toBe(2);
    const newIds = insertClipboardItems(flow, items, "m1");
    expect(newIds.length).toBe(2);
    expect(flow.init.length).toBe(2);
    expect(flow.commands[0]!.blocks.length).toBe(3);
    const nested = insertClipboardItems(flow, items, "m2");
    expect(nested.length).toBe(2);
    expect(flow.commands[0]!.blocks.length).toBe(3);
    // An init-only paste still lands in init when the anchor is missing.
    const initOnly = snapshotBlocks(flow, new Set(["i1"]));
    expect(insertClipboardItems(flow, initOnly, "missing").length).toBe(1);
    // A block paste without any command cannot be inserted.
    const blockOnly = snapshotBlocks(flow, new Set(["m1"]));
    expect(insertClipboardItems(parseFlow({}), blockOnly, null)).toEqual([]);
  });

  it("duplicates blocks that already have a saved layout cell", () => {
    const flow = baseFlow();
    flow.layout["i1"] = { c: 3, r: 4 };
    flow.layout["s1"] = { c: 5, r: 6 };
    flow.layout["m1"] = { c: 7, r: 8 };
    const newIds = duplicateFlowBlocks(flow, ["i1", "s1", "m1"]);
    expect(newIds.length).toBe(3);
    expect(flow.layout["i1"]).toEqual({ c: 3, r: 4 });
  });

  it("handles flows without standaloneBlocks or connections", () => {
    const makeRaw = (withStandalone = false) =>
      ({
        commands: [
          {
            id: "c1",
            trigger: "command",
            name: "start",
            description: "",
            blocks: [{ id: "m1", type: "message", text: "Hi" }],
          },
        ],
        init: [{ id: "i1", type: "db_init", tables: [] }],
        layout: {},
        ...(withStandalone ? { standaloneBlocks: [{ id: "s1", type: "delay", seconds: 1 }] } : {}),
      }) as never;

    const initOnly = makeRaw();
    deleteFlowBlocks(initOnly, ["i1"]);
    expect((initOnly as { init: unknown[] }).init).toEqual([]);

    const cmdOnly = makeRaw();
    deleteFlowBlocks(cmdOnly, ["m1"]);
    expect((cmdOnly as { commands: { blocks: unknown[] }[] }).commands[0]!.blocks).toEqual([]);

    const standalone = makeRaw(true);
    deleteFlowBlocks(standalone, ["s1"]);
    expect((standalone as { standaloneBlocks: unknown[] }).standaloneBlocks).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";

import {
  cloneBlockWithIds,
  collectBlockIds,
  collectBlocksDeep,
  findBlockLocation,
  type Flow,
  newBlock,
  parseFlow,
  snapshotBlocks,
} from "@/lib/flow";

describe("cloneBlockWithIds", () => {
  it("assigns fresh ids recursively, keeping content", () => {
    const original = newBlock("admin_if");
    if (original.type !== "admin_if") throw new Error("unexpected");
    original.blocks.push(newBlock("message"), newBlock("delay"));

    const clone = cloneBlockWithIds(original);
    expect(clone.id).not.toBe(original.id);
    expect(clone.type).toBe("admin_if");
    if (clone.type !== "admin_if") throw new Error("unexpected");
    expect(clone.blocks).toHaveLength(2);
    expect(clone.blocks.map((b) => b.id)).not.toContain(original.blocks[0]!.id);
    // Content is preserved.
    expect(clone.blocks.map((b) => b.type)).toEqual(["message", "delay"]);
  });

  it("does not share nested references with the source", () => {
    const original = newBlock("fsm_listen");
    if (original.type !== "fsm_listen") throw new Error("unexpected");
    original.blocks.push(newBlock("admin_if"));
    const clone = cloneBlockWithIds(original);
    expect(clone.blocks[0]).not.toBe(original.blocks[0]);
    expect(JSON.stringify(clone)).not.toContain(original.id);
  });
});

describe("findBlockLocation", () => {
  const flow = parseFlow({
    commands: [
      {
        id: "c1",
        trigger: "command",
        name: "start",
        description: "",
        blocks: [
          {
            id: "outer",
            type: "admin_if",
            blocks: [{ id: "inner", type: "message", text: "hi" }],
          },
          { id: "top", type: "message", text: "top" },
        ],
      },
    ],
    init: [{ id: "init1", type: "admin", admins: [{ userId: "1", permissions: [] }] }],
    layout: {},
    initPos: { c: 0, r: 0 },
  });

  it("locates init blocks", () => {
    expect(findBlockLocation(flow, "init1")).toEqual({ kind: "init" });
  });

  it("locates top-level command blocks", () => {
    expect(findBlockLocation(flow, "top")).toEqual({ kind: "cmd", cid: "c1", parentId: null });
  });

  it("locates blocks nested in a container", () => {
    expect(findBlockLocation(flow, "inner")).toEqual({
      kind: "cmd",
      cid: "c1",
      parentId: "outer",
    });
  });

  it("returns null for unknown ids", () => {
    expect(findBlockLocation(flow, "nope")).toBeNull();
  });
});

describe("snapshotBlocks / collectBlockIds / collectBlocksDeep", () => {
  const flow = parseFlow({
    commands: [
      {
        id: "c1",
        trigger: "command",
        name: "start",
        description: "",
        blocks: [{ id: "a", type: "admin_if", blocks: [{ id: "b", type: "message", text: "x" }] }],
      },
    ],
    init: [{ id: "i", type: "commands_menu", all: true, commands: [] }],
    layout: {},
    initPos: { c: 0, r: 0 },
  });

  it("collectBlockIds finds nested and init ids", () => {
    expect([...collectBlockIds(flow)].sort()).toEqual(["a", "b", "i"]);
  });

  it("collectBlocksDeep walks nested lists", () => {
    const cmd = flow.commands[0]!;
    expect(collectBlocksDeep(cmd.blocks).sort()).toEqual(["a", "b"]);
  });

  it("tolerates a flow without standaloneBlocks", () => {
    const sparse = flow as unknown as Record<string, unknown>;
    delete sparse["standaloneBlocks"];
    expect([...collectBlockIds(flow)].sort()).toEqual(["a", "b", "i"]);
    expect(findBlockLocation(flow, "nope")).toBeNull();
    expect(snapshotBlocks(flow, ["a"])).toHaveLength(1);
  });

  it("snapshotBlocks deep-copies selected blocks", () => {
    const items = snapshotBlocks(flow, ["a", "i"]);
    expect(items).toHaveLength(2);
    const block = items.find((x) => x.kind === "block")!;
    expect(block.block.id).toBe("a");
    // Mutating the snapshot must not corrupt the flow being edited.
    if (block.block.type !== "admin_if") throw new Error("unexpected");
    const inner = block.block.blocks[0]!;
    if (inner.type !== "message") throw new Error("unexpected");
    inner.text = "changed";
    expect(flow.commands[0]!.blocks[0]!.id).toBe("a");
    const source = flow.commands[0]!.blocks[0]!;
    if (source.type !== "admin_if") throw new Error("unexpected");
    const innerSource = source.blocks[0]!;
    if (innerSource.type !== "message") throw new Error("unexpected");
    expect(innerSource.text).toBe("x");
  });
});

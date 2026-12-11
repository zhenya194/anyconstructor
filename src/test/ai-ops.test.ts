import { describe, expect, it } from "vitest";
import { applyAiOperations } from "@/lib/ai";
import { findBlockDeep, parseFlow } from "@/lib/flow";
import type { AiOperation } from "@/lib/openrouter.server";

const emptyFlow = () => parseFlow({ commands: [], init: [], layout: {}, initPos: { c: 0, r: 0 } });

const op = (partial: Partial<AiOperation> & Pick<AiOperation, "op">): AiOperation => ({
  trigger: null,
  name: null,
  description: null,
  commandId: null,
  blockId: null,
  parentBlockId: null,
  initId: null,
  blockJson: null,
  patchJson: null,
  ...partial,
});

describe("applyAiOperations", () => {
  it("adds a command and a block to it in one batch", () => {
    const result = applyAiOperations(emptyFlow(), [
      op({ op: "add_command", trigger: "command", name: "Start", description: "Greet" }),
      op({
        op: "add_block",
        commandId: "start",
        blockJson: JSON.stringify({ type: "message", text: "Hello!" }),
      }),
    ]);
    expect(result.applied).toBe(2);
    expect(result.skipped).toBe(0);
    expect(result.flow.commands).toHaveLength(1);
    const cmd = result.flow.commands[0]!;
    expect(cmd.name).toBe("start");
    expect(cmd.blocks).toHaveLength(1);
    expect(cmd.blocks[0]).toMatchObject({ type: "message", text: "Hello!" });
    // parseFlow assigned a grid cell to the new command and its block.
    expect(result.flow.layout[cmd.id]).toBeDefined();
    expect(result.flow.layout[cmd.blocks[0]!.id]).toBeDefined();
  });

  it("rejects a command whose name does not fit the platform rules", () => {
    const result = applyAiOperations(emptyFlow(), [
      op({ op: "add_command", trigger: "command", name: "not a valid name!!" }),
    ]);
    expect(result.applied).toBe(0);
    expect(result.skipped).toBe(1);
    expect(result.flow.commands).toHaveLength(0);
  });

  it("update_block merges the patch but preserves id and type", () => {
    const base = applyAiOperations(emptyFlow(), [
      op({ op: "add_command", trigger: "command", name: "a" }),
      op({
        op: "add_block",
        commandId: "a",
        blockJson: JSON.stringify({ type: "message", text: "before" }),
      }),
    ]).flow;
    const blockId = base.commands[0]!.blocks[0]!.id;
    const result = applyAiOperations(base, [
      op({
        op: "update_block",
        blockId,
        patchJson: JSON.stringify({ text: "after", type: "poll", id: "forged" }),
      }),
    ]);
    expect(result.applied).toBe(1);
    const updated = findBlockDeep(result.flow.commands[0]!.blocks, blockId)!;
    expect(updated).toMatchObject({ id: blockId, type: "message", text: "after" });
  });

  it("update_block on a missing block is skipped, not fatal", () => {
    const result = applyAiOperations(emptyFlow(), [
      op({ op: "update_block", blockId: "nope", patchJson: JSON.stringify({ text: "x" }) }),
    ]);
    expect(result.applied).toBe(0);
    expect(result.skipped).toBe(1);
  });

  it("delete_command drops the command and its block cells", () => {
    const base = applyAiOperations(emptyFlow(), [
      op({ op: "add_command", trigger: "command", name: "doomed" }),
      op({
        op: "add_block",
        commandId: "doomed",
        blockJson: JSON.stringify({ type: "message", text: "hi" }),
      }),
    ]).flow;
    const blockId = base.commands[0]!.blocks[0]!.id;
    expect(base.layout[blockId]).toBeDefined();
    const result = applyAiOperations(base, [op({ op: "delete_command", commandId: "doomed" })]);
    expect(result.applied).toBe(1);
    expect(result.flow.commands).toHaveLength(0);
    expect(result.flow.layout[blockId]).toBeUndefined();
  });

  it("delete_command keeps the cells of unrelated standalone blocks", () => {
    const base = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "doomed",
          description: "",
          blocks: [{ id: "b1", type: "message", text: "hi" }],
        },
        { id: "c2", trigger: "command", name: "keeper", description: "", blocks: [] },
      ],
      init: [],
      standaloneBlocks: [{ id: "s1", type: "message", text: "canvas" }],
      layout: { s1: { c: 7, r: 3 } },
      initPos: { c: 0, r: 0 },
    });
    expect(base.layout["s1"]).toEqual({ c: 7, r: 3 });

    const result = applyAiOperations(base, [op({ op: "delete_command", commandId: "doomed" })]);

    expect(result.applied).toBe(1);
    expect(result.flow.commands.map((c) => c.name)).toEqual(["keeper"]);
    // The canvas block was not part of the deleted command: it must stay where the user dropped it.
    expect(result.flow.layout["s1"]).toEqual({ c: 7, r: 3 });
  });

  it("add_block can nest inside a container block", () => {
    const base = applyAiOperations(emptyFlow(), [
      op({ op: "add_command", trigger: "command", name: "fsm" }),
      op({
        op: "add_block",
        commandId: "fsm",
        blockJson: JSON.stringify({ type: "fsm_if", step: "ask" }),
      }),
    ]).flow;
    const containerId = base.commands[0]!.blocks[0]!.id;
    const result = applyAiOperations(base, [
      op({
        op: "add_block",
        commandId: "fsm",
        parentBlockId: containerId,
        blockJson: JSON.stringify({ type: "message", text: "nested" }),
      }),
    ]);
    expect(result.applied).toBe(1);
    const container = findBlockDeep(result.flow.commands[0]!.blocks, containerId)!;
    expect(container).toMatchObject({ type: "fsm_if" });
    expect((container as { blocks: { text: string }[] }).blocks[0]?.text).toBe("nested");
  });

  it("add_init only accepts init block types", () => {
    const ok = applyAiOperations(emptyFlow(), [
      op({
        op: "add_init",
        blockJson: JSON.stringify({
          type: "db_init",
          tables: [{ name: "users", columns: [{ name: "id", type: "integer" }] }],
        }),
      }),
    ]);
    expect(ok.applied).toBe(1);
    expect(ok.flow.init[0]).toMatchObject({ type: "db_init" });
    const bad = applyAiOperations(emptyFlow(), [
      op({ op: "add_init", blockJson: JSON.stringify({ type: "message", text: "hi" }) }),
    ]);
    expect(bad.applied).toBe(0);
    expect(bad.skipped).toBe(1);
  });

  it("resolves an unknown commandId by its canonical name", () => {
    const base = applyAiOperations(emptyFlow(), [
      op({ op: "add_command", trigger: "command", name: "start" }),
    ]).flow;
    const byId = applyAiOperations(base, [
      op({ op: "update_command", commandId: "/START", name: "help" }),
    ]);
    expect(byId.applied).toBe(1);
    expect(byId.flow.commands[0]?.name).toBe("help");

    const byName = applyAiOperations(base, [
      op({ op: "update_command", name: "/START", description: "renamed" }),
    ]);
    expect(byName.applied).toBe(1);
    expect(byName.flow.commands[0]?.description).toBe("renamed");
  });
});

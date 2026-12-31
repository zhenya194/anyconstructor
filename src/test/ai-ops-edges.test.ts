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

const addCommand = (name: string, trigger: "command" | "message" | "callback" = "command") =>
  op({ op: "add_command", trigger, name });

describe("applyAiOperations command edges", () => {
  it("skips duplicates, empty message names and keeps free-form ones", () => {
    const result = applyAiOperations(emptyFlow(), [
      addCommand("/start"),
      addCommand("start"),
      addCommand("", "message"),
      addCommand("line\r\nbreak", "message"),
      addCommand("callback", "callback"),
    ]);
    expect(result.flow.commands.map((c) => [c.trigger, c.name])).toEqual([
      ["command", "start"],
      ["message", "line break"],
      ["callback", "callback"],
    ]);
    expect(result.applied).toBe(3);
    expect(result.skipped).toBe(2);
  });

  it("resolves commands by id, canonical name and free-form name", () => {
    const base = applyAiOperations(emptyFlow(), [
      addCommand("start"),
      addCommand("hello", "message"),
    ]).flow;

    const byId = applyAiOperations(base, [
      op({ op: "update_command", commandId: base.commands[0]!.id, description: "  new  " }),
    ]);
    expect(byId.applied).toBe(1);
    expect(byId.flow.commands[0]!.description).toBe("new");

    const byCanonical = applyAiOperations(base, [
      op({ op: "update_command", commandId: "/START", description: "x" }),
    ]);
    expect(byCanonical.applied).toBe(1);

    const byName = applyAiOperations(base, [
      op({ op: "update_command", name: "hello", trigger: "callback" }),
    ]);
    expect(byName.applied).toBe(1);
    expect(byName.flow.commands[1]!.trigger).toBe("callback");

    const freeForm = applyAiOperations(
      applyAiOperations(base, [op({ op: "update_command", name: "hello", trigger: "message" })])
        .flow,
      [op({ op: "update_command", name: "hello", description: "d" })],
    );
    expect(freeForm.applied).toBe(1);
  });

  it("resolves a command by name when the given id is unknown", () => {
    const base = applyAiOperations(emptyFlow(), [addCommand("start")]).flow;
    const result = applyAiOperations(base, [
      op({
        op: "add_block",
        commandId: "start",
        blockJson: '{"type":"message","text":"hi"}',
      }),
    ]);
    expect(result.applied).toBe(1);
    expect(result.flow.commands[0]!.blocks).toHaveLength(1);
  });

  it("rejects invalid command updates and missing commands", () => {
    const base = applyAiOperations(emptyFlow(), [addCommand("start")]).flow;
    expect(
      applyAiOperations(base, [
        op({ op: "update_command", commandId: "start", name: "Bad Name!" }),
      ]),
    ).toMatchObject({ applied: 0, skipped: 1 });
    expect(
      applyAiOperations(base, [op({ op: "update_command", commandId: "nope" })]),
    ).toMatchObject({ applied: 0, skipped: 1 });

    const renamed = applyAiOperations(base, [
      op({ op: "update_command", commandId: "start", name: " /new_name " }),
    ]);
    expect(renamed.flow.commands[0]!.name).toBe("new_name");
  });

  it("skips deleting an unknown command", () => {
    expect(
      applyAiOperations(emptyFlow(), [op({ op: "delete_command", commandId: "ghost" })]),
    ).toMatchObject({ applied: 0, skipped: 1 });
  });

  it("rejects duplicate names on add and rename", () => {
    const base = applyAiOperations(emptyFlow(), [
      addCommand("start"),
      addCommand("hello", "message"),
    ]).flow;

    // A second message trigger with the same text would break saving.
    expect(applyAiOperations(base, [addCommand("hello", "message")])).toMatchObject({
      applied: 0,
      skipped: 1,
    });
    // An unknown commandId must not fall back to the new-name field and hit another command.
    expect(
      applyAiOperations(base, [op({ op: "update_command", commandId: "missing", name: "start" })]),
    ).toMatchObject({ applied: 0, skipped: 1 });

    const helloId = base.commands.find((c) => c.name === "hello")!.id;
    // Renaming onto another command's name is skipped too.
    expect(
      applyAiOperations(base, [op({ op: "update_command", commandId: helloId, name: "start" })]),
    ).toMatchObject({ applied: 0, skipped: 1 });
    expect(
      applyAiOperations(base, [
        op({ op: "update_command", commandId: helloId, trigger: "command", name: "/start" }),
      ]),
    ).toMatchObject({ applied: 0, skipped: 1 });
    // Keeping its own name is not a duplicate.
    expect(
      applyAiOperations(base, [
        op({ op: "update_command", commandId: helloId, description: "Hi" }),
      ]),
    ).toMatchObject({ applied: 1, skipped: 0 });
  });
});

describe("applyAiOperations block edges", () => {
  it("skips malformed block payloads", () => {
    const base = applyAiOperations(emptyFlow(), [addCommand("start")]).flow;
    const cases = [
      op({ op: "add_block", commandId: "missing", blockJson: '{"type":"message"}' }),
      op({ op: "add_block", commandId: "start", blockJson: "not json" }),
      op({ op: "add_block", commandId: "start", blockJson: "[1,2]" }),
      op({ op: "add_block", commandId: "start", blockJson: "null" }),
      op({ op: "add_block", commandId: "start", blockJson: '{"text":"no type"}' }),
      op({ op: "add_block", commandId: "start" }),
    ];
    for (const c of cases) {
      expect(applyAiOperations(base, [c])).toMatchObject({ applied: 0, skipped: 1 });
    }
  });

  it("rejects nesting under a missing or non-container block", () => {
    const base = applyAiOperations(emptyFlow(), [
      addCommand("start"),
      op({
        op: "add_block",
        commandId: "start",
        blockJson: JSON.stringify({ type: "message", text: "flat" }),
      }),
    ]).flow;
    const plainId = base.commands[0]!.blocks[0]!.id;

    expect(
      applyAiOperations(base, [
        op({
          op: "add_block",
          commandId: "start",
          parentBlockId: "missing",
          blockJson: JSON.stringify({ type: "message", text: "x" }),
        }),
      ]),
    ).toMatchObject({ applied: 0, skipped: 1 });

    expect(
      applyAiOperations(base, [
        op({
          op: "add_block",
          commandId: "start",
          parentBlockId: plainId,
          blockJson: JSON.stringify({ type: "message", text: "x" }),
        }),
      ]),
    ).toMatchObject({ applied: 0, skipped: 1 });
  });

  it("skips invalid update_block payloads", () => {
    const base = applyAiOperations(emptyFlow(), [
      addCommand("start"),
      op({
        op: "add_block",
        commandId: "start",
        blockJson: JSON.stringify({ type: "message", text: "hi" }),
      }),
    ]).flow;
    const id = base.commands[0]!.blocks[0]!.id;
    const cases = [
      op({ op: "update_block", patchJson: JSON.stringify({ text: "x" }) }),
      op({ op: "update_block", blockId: id }),
      op({ op: "update_block", blockId: id, patchJson: "bad" }),
    ];
    for (const c of cases) {
      expect(applyAiOperations(base, [c])).toMatchObject({ applied: 0, skipped: 1 });
    }
  });

  it("deletes top-level and nested blocks and skips unknown ids", () => {
    const base = applyAiOperations(emptyFlow(), [
      addCommand("start"),
      op({
        op: "add_block",
        commandId: "start",
        blockJson: JSON.stringify({ type: "fsm_if", step: "s" }),
      }),
    ]).flow;
    const parentId = base.commands[0]!.blocks[0]!.id;
    const withNested = applyAiOperations(base, [
      op({
        op: "add_block",
        commandId: "start",
        parentBlockId: parentId,
        blockJson: JSON.stringify({ type: "message", text: "nested" }),
      }),
    ]).flow;
    const nestedId = (
      findBlockDeep(withNested.commands[0]!.blocks, parentId) as {
        blocks: { id: string }[];
      }
    ).blocks[0]!.id;

    const deleted = applyAiOperations(withNested, [op({ op: "delete_block", blockId: nestedId })]);
    expect(deleted.applied).toBe(1);
    expect(findBlockDeep(deleted.flow.commands[0]!.blocks, nestedId)).toBeUndefined();

    expect(
      applyAiOperations(withNested, [op({ op: "delete_block", blockId: "ghost" })]),
    ).toMatchObject({ applied: 0, skipped: 1 });
    expect(applyAiOperations(withNested, [op({ op: "delete_block" })])).toMatchObject({
      applied: 0,
      skipped: 1,
    });
  });

  it("updates and deletes standalone canvas blocks", () => {
    const base = parseFlow({
      commands: [{ id: "c1", trigger: "command", name: "start", description: "", blocks: [] }],
      init: [],
      standaloneBlocks: [{ id: "s1", type: "message", text: "canvas" }],
      layout: { s1: { c: 4, r: 2 } },
      initPos: { c: 0, r: 0 },
    });

    const updated = applyAiOperations(base, [
      op({ op: "update_block", blockId: "s1", patchJson: JSON.stringify({ text: "changed" }) }),
    ]);
    expect(updated.applied).toBe(1);
    expect(updated.flow.standaloneBlocks?.[0]).toMatchObject({ id: "s1", text: "changed" });

    const deleted = applyAiOperations(base, [op({ op: "delete_block", blockId: "s1" })]);
    expect(deleted.applied).toBe(1);
    expect(deleted.flow.standaloneBlocks).toHaveLength(0);
    expect(deleted.flow.layout["s1"]).toBeUndefined();
  });
});

describe("applyAiOperations init edges", () => {
  it("rejects malformed init payloads", () => {
    for (const blockJson of [null, "bad", "[1]", "null", '{"type":"message"}']) {
      expect(applyAiOperations(emptyFlow(), [op({ op: "add_init", blockJson })])).toMatchObject({
        applied: 0,
        skipped: 1,
      });
    }
  });

  it("updates and deletes init blocks, skipping unknown ids", () => {
    const base = applyAiOperations(emptyFlow(), [
      op({
        op: "add_init",
        blockJson: JSON.stringify({ type: "admin", admins: [{ userId: "1", permissions: [] }] }),
      }),
    ]).flow;
    const initId = base.init[0]!.id;

    const updated = applyAiOperations(base, [
      op({
        op: "update_init",
        initId,
        patchJson: JSON.stringify({ id: "forged", type: "message", admins: [] }),
      }),
    ]);
    expect(updated.applied).toBe(1);
    expect(updated.flow.init[0]).toMatchObject({ id: initId, type: "admin" });

    expect(
      applyAiOperations(base, [op({ op: "update_init", initId: "ghost", patchJson: "{}" })]),
    ).toMatchObject({ applied: 0, skipped: 1 });
    expect(
      applyAiOperations(base, [op({ op: "update_init", initId, patchJson: "bad" })]),
    ).toMatchObject({ applied: 0, skipped: 1 });
    expect(applyAiOperations(base, [op({ op: "update_init", patchJson: "{}" })])).toMatchObject({
      applied: 0,
      skipped: 1,
    });

    const removed = applyAiOperations(base, [op({ op: "delete_init", initId })]);
    expect(removed.applied).toBe(1);
    expect(removed.flow.init).toHaveLength(0);

    expect(applyAiOperations(base, [op({ op: "delete_init", initId: "ghost" })])).toMatchObject({
      applied: 0,
      skipped: 1,
    });
  });
});

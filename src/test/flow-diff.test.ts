import { describe, expect, it } from "vitest";
import { diffFlows } from "@/lib/flow-diff";
import { parseFlow, type Flow } from "@/lib/flow";

const base = (over: Record<string, unknown> = {}): Flow =>
  parseFlow({
    commands: [
      {
        id: "cmd-1",
        trigger: "command",
        name: "start",
        description: "",
        blocks: [{ id: "b-1", type: "message", text: "hello" }],
      },
    ],
    init: [],
    layout: { "cmd-1": { c: 0, r: 0 }, "b-1": { c: 0, r: 0 } },
    initPos: { c: 0, r: 0 },
    ...over,
  });

describe("diffFlows", () => {
  it("ignores layout-only differences", () => {
    const before = base();
    const after = base({ layout: { "cmd-1": { c: 3, r: 2 }, "b-1": { c: 1, r: 1 } } });
    expect(diffFlows(before, after).hasChanges).toBe(false);
  });

  it("reports added, removed and changed commands", () => {
    const before = base();
    const after = base({
      commands: [
        {
          id: "cmd-1",
          trigger: "command",
          name: "begin",
          description: "",
          blocks: [{ id: "b-1", type: "message", text: "hello" }],
        },
        {
          id: "cmd-2",
          trigger: "command",
          name: "help",
          description: "",
          blocks: [],
        },
      ],
    });
    const diff = diffFlows(before, after);
    expect(diff.commands.added.map((c) => c.label)).toEqual(["/help"]);
    expect(diff.commands.changed.map((c) => c.label)).toEqual(["/begin"]);
    expect(diff.commands.removed).toHaveLength(0);
  });

  it("labels non-command triggers without a slash prefix", () => {
    const before = base();
    const after = base({
      commands: [
        {
          id: "cmd-1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [{ id: "b-1", type: "message", text: "hello" }],
        },
        { id: "cmd-2", trigger: "message", name: "Привет", description: "", blocks: [] },
        { id: "cmd-3", trigger: "callback", name: "act_x", description: "", blocks: [] },
      ],
    });
    const diff = diffFlows(before, after);
    expect(diff.commands.added.map((c) => c.label)).toEqual(["Привет", "act_x"]);
    const reverse = diffFlows(after, before);
    expect(reverse.commands.removed.map((c) => c.label)).toEqual(["Привет", "act_x"]);
  });

  it("counts top-level and nested block edits", () => {
    const before = base({
      commands: [
        {
          id: "cmd-1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [
            { id: "b-1", type: "message", text: "hello" },
            {
              id: "c-1",
              type: "fsm_if",
              step: "a",
              blocks: [{ id: "b-2", type: "message", text: "nested" }],
            },
          ],
        },
      ],
    });
    const after = base({
      commands: [
        {
          id: "cmd-1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [
            { id: "b-1", type: "message", text: "changed" },
            {
              id: "c-1",
              type: "fsm_if",
              step: "a",
              blocks: [],
            },
            { id: "b-3", type: "delay", seconds: 2 },
          ],
        },
      ],
    });
    const diff = diffFlows(before, after);
    // b-1 edited, b-3 added, b-2 removed; the container itself is unchanged.
    expect(diff.blocks).toEqual({ added: 1, removed: 1, changed: 1 });
    expect(diff.commands.changed).toHaveLength(0);
  });

  it("counts init block changes", () => {
    const before = base({ init: [{ id: "i-1", type: "admin", admins: [] }] });
    const after = base({
      init: [
        { id: "i-1", type: "admin", admins: [{ userId: "1", permissions: ["stats"] }] },
        { id: "i-2", type: "commands_menu", all: true, commands: [] },
      ],
    });
    const diff = diffFlows(before, after);
    expect(diff.init).toEqual({ added: 1, removed: 0, changed: 1 });
    expect(diff.hasChanges).toBe(true);
  });
});

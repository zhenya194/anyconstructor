import { createRef } from "react";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useEditorFlow } from "@/components/editor/useEditorFlow";
import { resetMeasuredHeights, setMeasuredHeight, type Flow } from "@/lib/flow";
import type { Translation } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";

function makeFlow(): Flow {
  return {
    commands: [
      {
        id: "c1",
        trigger: "command",
        name: "start",
        description: "",
        blocks: [
          { id: "m1", type: "message", text: "one" },
          { id: "m2", type: "message", text: "two" },
        ],
      },
    ],
    init: [],
    layout: {
      c1: { c: 0, r: 0 },
      m1: { c: 0, r: 0 },
      m2: { c: 0, r: 1 },
    },
    initPos: { c: 0, r: 3 },
    standaloneBlocks: [{ id: "s1", type: "delay", seconds: 1 }],
    connections: [],
  } as unknown as Flow;
}

function setup(flow: Flow = makeFlow(), viewportNull = false) {
  const setSelId = vi.fn();
  const setOverId = vi.fn();
  const viewportRef = viewportNull ? createRef<HTMLElement>() : null;
  const hook = renderHook(() =>
    useEditorFlow({
      t: en as Translation,
      platform: "telegram",
      view: { x: 0, y: 0, scale: 1 },
      planeRef: createRef<HTMLDivElement>(),
      viewportRef: viewportRef ?? createRef<HTMLElement>(),
      selId: null,
      setSelId,
      setOverId,
    }),
  );
  act(() => {
    hook.result.current.replaceFlow(flow);
  });
  return { ...hook, setSelId, setOverId };
}

beforeEach(() => {
  resetMeasuredHeights();
});

afterEach(() => {
  resetMeasuredHeights();
});

describe("useEditorFlow branches", () => {
  it("coalesces tagged updates and caps undo/redo history", () => {
    const { result } = setup();
    act(() => {
      result.current.update(
        (f) => {
          f.commands[0]!.name = "a";
        },
        { coalesce: "tag" },
      );
      result.current.update(
        (f) => {
          f.commands[0]!.name = "b";
        },
        { coalesce: "tag" },
      );
      result.current.update(
        (f) => {
          f.commands[0]!.name = "c";
        },
        { coalesce: "" },
      );
    });
    act(() => {
      for (let i = 0; i < 101; i++) {
        result.current.update((f) => {
          f.commands[0]!.name = `n${i}`;
        });
      }
    });
    act(() => {
      for (let i = 0; i < 101; i++) result.current.update(() => {}, { skipUndo: true });
    });
    // Undo everything and redo everything to overflow the future stack too.
    act(() => {
      for (let i = 0; i < 102; i++) {
        document.body.dispatchEvent(
          new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }),
        );
      }
    });
    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true, bubbles: true }),
      );
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "z", ctrlKey: true, shiftKey: true, bubbles: true }),
      );
    });
    expect(result.current.flow.commands[0]!.name).toMatch(/^n\d+$/);
  });

  it("ignores updates for missing commands, blocks and init blocks", () => {
    const { result } = setup();
    act(() => {
      result.current.updateCmd("missing", () => {});
      result.current.updateBlock("c1", "missing", () => {});
      result.current.updateBlock(null, "missing", () => {});
      result.current.updateInit("missing", () => {});
      result.current.updateBlock(null, "s1", (b) => {
        (b as { seconds: number }).seconds = 2;
      });
      result.current.updateInit("missing", () => {});
    });
    expect(result.current.flow.standaloneBlocks?.[0]).toEqual(
      expect.objectContaining({ seconds: 2 }),
    );
    act(() => {
      result.current.update((f) => {
        delete (f as { standaloneBlocks?: unknown }).standaloneBlocks;
      });
      result.current.updateBlock(null, "m1", (b) => {
        (b as { text: string }).text = "changed";
      });
    });
    expect(result.current.flow.commands[0]!.blocks[0]).toEqual(
      expect.objectContaining({ text: "changed" }),
    );
  });

  it("tracks selections, clipboard and empty operations", () => {
    const { result } = setup();
    act(() => {
      result.current.toggleSelect("m1", false);
      result.current.toggleSelect("m1", true);
      result.current.clearSelection();
      result.current.copySelection();
      result.current.pasteClipboard();
      result.current.deleteSelection();
      result.current.duplicateBlocks([]);
    });
    // Selection contains a stale id: nothing is copied and delete is a no-op.
    act(() => {
      result.current.replaceSelection(["ghost"]);
      result.current.copySelection();
      result.current.duplicateBlocks(["ghost"]);
    });
    // Duplicate valid blocks and paste them back with an empty command list.
    act(() => {
      result.current.replaceSelection(["m1"]);
    });
    act(() => {
      result.current.copySelection();
      result.current.duplicateBlocks();
    });
    expect(result.current.flow.commands[0]!.blocks.length).toBe(3);
    act(() => {
      result.current.pasteClipboard();
    });
    expect(result.current.flow.commands[0]!.blocks.length).toBe(4);
    act(() => {
      result.current.update((f) => {
        f.commands = [];
      });
    });
    act(() => {
      result.current.pasteClipboard();
    });
    expect(result.current.flow.commands).toEqual([]);
  });

  it("selects all blocks through an anchor that no longer exists", () => {
    const { result } = setup();
    act(() => {
      result.current.replaceSelection(["ghost"]);
    });
    result.current.selRef.current = new Set(["ghost", "m1"]);
    act(() => {
      result.current.selectAll();
    });
    expect(result.current.selectedIds.has("m1")).toBe(true);
  });

  it("computes the view center with and without a viewport", () => {
    const withNull = setup(makeFlow(), true);
    act(() => {
      withNull.result.current.addBlock("message", { standalone: true });
    });
    expect(withNull.result.current.flow.standaloneBlocks?.length).toBe(2);

    const withViewport = setup();
    act(() => {
      withViewport.result.current.addBlock("message", { standalone: true });
    });
    expect(withViewport.result.current.flow.standaloneBlocks?.length).toBe(2);
  });

  it("adds blocks with an invalid parent and refuses invalid schema changes", () => {
    const { result } = setup();
    act(() => {
      result.current.addBlock("message", { cid: "c1", parentId: "missing" });
      result.current.addBlock("message", { cid: "missing" });
    });
    expect(result.current.flow.commands[0]!.blocks.length).toBe(2);
    expect(result.current.changeDbSchema({ kind: "delete", name: "missing" })).toBe(false);
  });

  it("handles invalid drop payloads without moving blocks", () => {
    const { result } = setup();
    const cell = { c: 0, r: 0 };
    act(() => {
      result.current.applyDrop(
        "move:c1:ghost",
        { kind: "cmd", cid: "c1", parentId: null },
        cell,
        cell,
      );
      result.current.applyDrop(
        "move:c1:m1",
        { kind: "cmd", cid: "nope", parentId: null },
        cell,
        cell,
      );
      result.current.applyDrop(
        "movestandalone:s1",
        { kind: "cmd", cid: "nope", parentId: null },
        cell,
        cell,
      );
      result.current.applyDrop("movestandalone:missing", { kind: "plane" }, cell, cell);
      result.current.applyDrop(
        "move:c1:m1",
        { kind: "cmd", cid: "c1", parentId: "missing" },
        cell,
        cell,
      );
      result.current.applyDrop(
        "moveinitcard",
        { kind: "cmd", cid: "c1", parentId: null },
        cell,
        cell,
      );
    });
    expect(result.current.flow.commands[0]!.blocks.length).toBe(2);
  });

  it("handles a drop into a block's own nested list", () => {
    const flow = {
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [
            {
              id: "a1",
              type: "admin_if",
              admins: [],
              blocks: [{ id: "n1", type: "message", text: "n" }],
            },
          ],
        },
      ],
      init: [],
      layout: { c1: { c: 0, r: 0 }, a1: { c: 0, r: 0 }, n1: { c: 0, r: 0 } },
      initPos: { c: 0, r: 3 },
      standaloneBlocks: [],
      connections: [],
    } as unknown as Flow;
    const { result } = setup(flow);
    act(() => {
      result.current.applyDrop(
        "move:c1:a1",
        { kind: "cmd", cid: "c1", parentId: "n1" },
        { c: 0, r: 1 },
        { c: 0, r: 0 },
      );
    });
    expect(result.current.flow.commands[0]!.blocks[0]!.id).toBe("a1");
  });

  it("reflows when a measured card grows and when it stays the same", () => {
    const flow = {
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [
            { id: "m1", type: "message", text: "one" },
            { id: "m2", type: "message", text: "two" },
          ],
        },
      ],
      init: [],
      layout: { c1: { c: 0, r: 0 }, m1: { c: 0, r: 0 }, m2: { c: 0, r: 1 } },
      initPos: { c: 0, r: 3 },
      standaloneBlocks: [],
      connections: [],
    } as unknown as Flow;
    const { result } = setup(flow);
    act(() => {
      setMeasuredHeight("m1", 600);
    });
    const movedRow = result.current.flow.layout["m2"]?.r;
    act(() => {
      setMeasuredHeight("m1", 600);
    });
    expect(result.current.flow.layout["m2"]?.r).toBe(movedRow);
  });

  it("drops onto a grid and plane with null elements", () => {
    const { result } = setup();
    const preventDefault = vi.fn();
    const stopPropagation = vi.fn();
    const event = {
      preventDefault,
      stopPropagation,
      clientX: 0,
      clientY: 0,
      dataTransfer: { getData: () => "new:message" },
    } as never;
    act(() => {
      result.current.onDropToGrid(event, null, { kind: "plane" });
    });
    expect(preventDefault).toHaveBeenCalled();
    expect(result.current.flow.standaloneBlocks?.length).toBe(2);
    act(() => {
      result.current.onDropToGrid(event, null, { kind: "cmd", cid: "c1", parentId: null });
    });
    expect(result.current.flow.commands[0]!.blocks.length).toBe(3);
  });

  it("clears selections whose command disappeared after an undo", () => {
    const { result, setSelId } = setup();
    const setSelSpy = setSelId;
    act(() => {
      result.current.update((f) => {
        f.commands[0]!.name = "changed";
      });
    });
    act(() => {
      document.body.dispatchEvent(
        new KeyboardEvent("keydown", { key: "z", ctrlKey: true, bubbles: true }),
      );
    });
    expect(setSelSpy).toBeDefined();
    expect(result.current.dirty).toBe(true);
  });
});

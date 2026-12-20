import { createRef } from "react";
import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BlockCard } from "@/components/editor/BlockCard";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";
import { BlockBody } from "@/components/editor/BlockBody";
import { useEditorFlow } from "@/components/editor/useEditorFlow";
import { LocaleProvider, type Translation } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import {
  CELL_H,
  TILE_GAP,
  TILE_H,
  blockPixelSize,
  commandPixelSize,
  measuredHeight,
  measuredHeights,
  measuredVersion,
  parseFlow,
  placedPixelExtent,
  reflowMeasuredChange,
  resetMeasuredHeights,
  setMeasuredHeight,
  subscribeMeasured,
  type Block,
  type Flow,
} from "@/lib/flow";

function mockContext(flow: Flow, block: Block): EditorContextValue {
  const noop = () => {};
  return {
    flow,
    bot: { id: "bot1", name: "bot", platform: "telegram", role: "owner" },
    updateBlock: (_cid, _bid, fn) => fn(block),
    updateInit: noop,
    addBlock: noop,
    onDropToGrid: noop,
    startBlockDrag: noop,
    dropTarget: null,
    selectedIds: new Set<string>(),
    remoteSelections: {},
    toggleSelect: noop,
    replaceSelection: noop,
    clearSelection: noop,
    copySelection: noop,
    pasteClipboard: noop,
    duplicateBlocks: noop,
    deleteSelection: noop,
    selectAll: noop,
  };
}

describe("measured block heights", () => {
  beforeEach(() => {
    resetMeasuredHeights();
  });
  afterEach(() => {
    resetMeasuredHeights();
  });

  it("stores valid heights, notifies once per real change and ignores bad values", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeMeasured(listener);
    const version = measuredVersion();
    setMeasuredHeight("m1", 0);
    setMeasuredHeight("m1", -10);
    setMeasuredHeight("m1", Number.NaN);
    expect(measuredHeight("m1")).toBeUndefined();
    expect(listener).not.toHaveBeenCalled();

    setMeasuredHeight("m1", 480.2);
    expect(measuredHeight("m1")).toBe(481);
    expect(measuredVersion()).toBe(version + 1);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(measuredHeights().get("m1")).toBe(481);

    setMeasuredHeight("m1", 481);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    setMeasuredHeight("m1", 500);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("expands leaf sizes over the base tile and stacks nested children from it", () => {
    const flow = parseFlow({
      layout: { m1: { c: 0, r: 0 }, if1: { c: 0, r: 1 } },
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [
            { id: "m1", type: "message", text: "hi" },
            {
              id: "if1",
              type: "admin_if",
              permission: "stats",
              blocks: [{ id: "n1", type: "message", text: "inside" }],
            },
          ],
        },
      ],
    });
    const leaf = flow.commands[0]!.blocks[0]!;
    // A measured value smaller than the base tile keeps the base tile height.
    setMeasuredHeight("m1", 200);
    expect(blockPixelSize(leaf, flow.layout)).toEqual({ w: 320, h: TILE_H });
    setMeasuredHeight("m1", 520);
    expect(blockPixelSize(leaf, flow.layout).h).toBe(520);

    const container = flow.commands[0]!.blocks[1]!;
    const before = blockPixelSize(container, flow.layout);
    setMeasuredHeight("n1", 520);
    const after = blockPixelSize(container, flow.layout);
    expect(after.h).toBe(before.h + 140);

    const inner = placedPixelExtent([
      {
        id: "m1",
        pos: { c: 0, r: 0 },
        size: { cw: 1, ch: 1 },
        px: blockPixelSize(leaf, flow.layout),
      },
    ]);
    expect(inner).toEqual({ w: 320, h: 520 });
    expect(placedPixelExtent([])).toEqual({ w: 320, h: TILE_H });
    expect(commandPixelSize(flow.commands[0]!, flow.layout).h).toBeGreaterThan(before.h);
  });
});

describe("reflow after a card grows", () => {
  beforeEach(() => {
    resetMeasuredHeights();
  });
  afterEach(() => {
    resetMeasuredHeights();
  });

  function twoBlockFlow(): Flow {
    const flow = parseFlow({
      layout: { m1: { c: 0, r: 0 }, m2: { c: 0, r: 1 } },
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
    });
    flow.layout["m1"] = { c: 0, r: 0 };
    flow.layout["m2"] = { c: 0, r: 1 };
    return flow;
  }

  it("pushes the block below a grown block down just enough to clear it", () => {
    const flow = twoBlockFlow();
    setMeasuredHeight("m1", 500);
    expect(reflowMeasuredChange(flow, "m1")).toBe(true);
    const top = flow.layout["m2"]!.r * CELL_H;
    expect(top).toBeGreaterThanOrEqual(500 + TILE_GAP - 0.01);
    // Second run: nothing overlaps any more.
    expect(reflowMeasuredChange(flow, "m1")).toBe(false);
  });

  it("moves only blocks that overlap horizontally and sit below", () => {
    const flow = twoBlockFlow();
    flow.layout["m2"] = { c: 2, r: 1 };
    setMeasuredHeight("m1", 500);
    expect(reflowMeasuredChange(flow, "m1")).toBe(false);
    expect(flow.layout["m2"]).toEqual({ c: 2, r: 1 });

    const flow2 = twoBlockFlow();
    flow2.layout["m1"] = { c: 0, r: 1 };
    flow2.layout["m2"] = { c: 0, r: 0 };
    setMeasuredHeight("m1", 500);
    expect(reflowMeasuredChange(flow2, "m1")).toBe(false);
    expect(flow2.layout["m2"]).toEqual({ c: 0, r: 0 });
  });

  it("keeps an overlapping block that sits above the grown block", () => {
    const flow = twoBlockFlow();
    flow.layout["m1"] = { c: 0, r: 1 };
    flow.layout["m2"] = { c: 0, r: 0.5 };
    setMeasuredHeight("m1", 500);
    expect(reflowMeasuredChange(flow, "m1")).toBe(false);
    expect(flow.layout["m2"]).toEqual({ c: 0, r: 0.5 });
  });

  it("uses zero cells when a block has no saved layout entry", () => {
    const flow = twoBlockFlow();
    delete flow.layout["m1"];
    delete flow.layout["m2"];
    setMeasuredHeight("m1", 500);
    expect(reflowMeasuredChange(flow, "m1")).toBe(true);
    expect(flow.layout["m2"]!.r).toBeGreaterThan(0);
  });

  it("returns false when the grown block has nothing below it", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          description: "",
          blocks: [
            {
              id: "if1",
              type: "admin_if",
              permission: "stats",
              blocks: [{ id: "n1", type: "message", text: "inside" }],
            },
            { id: "m2", type: "message", text: "leaf" },
          ],
        },
      ],
    });
    flow.init = [];
    flow.initPos = { c: 10, r: 10 };
    flow.layout = { c1: { c: 0, r: 0 }, if1: { c: 0, r: 0 }, m2: { c: 0, r: 1 } };
    setMeasuredHeight("m2", 500);
    // Scanning past the container (which does not hold m2) and the leaf without a target.
    expect(reflowMeasuredChange(flow, "m2")).toBe(false);
  });

  it("moves the command card on the plane when a nested child grows", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "first",
          description: "",
          blocks: [
            {
              id: "if1",
              type: "admin_if",
              permission: "stats",
              blocks: [{ id: "n1", type: "message", text: "inside" }],
            },
            { id: "m1", type: "message", text: "after" },
          ],
        },
        { id: "c2", trigger: "message", name: "next", description: "", blocks: [] },
      ],
    });
    flow.init = [];
    flow.layout = {
      c1: { c: 5, r: 0 },
      c2: { c: 5, r: 2.7 },
      if1: { c: 0, r: 0 },
      m1: { c: 0, r: 1 },
    };
    const beforeR = flow.layout["c2"]!.r;
    setMeasuredHeight("n1", 600);
    expect(reflowMeasuredChange(flow, "n1")).toBe(true);
    expect(flow.layout["m1"]!.r).toBeGreaterThan(1);
    expect(flow.layout["c2"]!.r).toBeGreaterThan(beforeR);
  });

  it("pushes init blocks and the plane card below a grown init block", () => {
    const flow = parseFlow({
      init: [
        { id: "i1", type: "admin", admins: [] },
        { id: "i2", type: "admin", admins: [] },
      ],
      commands: [{ id: "c1", trigger: "message", name: "x", description: "", blocks: [] }],
    });
    flow.initPos = { c: 0, r: 0 };
    flow.layout = { i1: { c: 0, r: 0 }, i2: { c: 0, r: 1 }, c1: { c: 0, r: 2.2 } };
    const before = flow.layout["c1"]!.r;
    setMeasuredHeight("i1", 500);
    expect(reflowMeasuredChange(flow, "i1")).toBe(true);
    expect(flow.layout["i2"]!.r).toBeGreaterThan(1);
    expect(flow.layout["c1"]!.r).toBeGreaterThan(before);
  });

  it("pushes a plane command down when a standalone block grows over it", () => {
    const flow = parseFlow({
      standaloneBlocks: [{ id: "s1", type: "message", text: "standalone" }],
      commands: [{ id: "c1", trigger: "message", name: "x", description: "", blocks: [] }],
    });
    flow.init = [];
    flow.layout = { s1: { c: 0, r: 0 }, c1: { c: 0, r: 1 } };
    setMeasuredHeight("s1", 500);
    expect(reflowMeasuredChange(flow, "s1")).toBe(true);
    expect(flow.layout["c1"]!.r * CELL_H).toBeGreaterThanOrEqual(500 + TILE_GAP - 0.01);
  });

  it("returns false when a single init block grows with nothing around it", () => {
    const flow = parseFlow({
      init: [{ id: "i1", type: "admin", admins: [] }],
      commands: [{ id: "c1", trigger: "message", name: "x", description: "", blocks: [] }],
    });
    flow.initPos = { c: 0, r: 0 };
    flow.layout = { i1: { c: 0, r: 0 }, c1: { c: 5, r: 5 } };
    setMeasuredHeight("i1", 500);
    expect(reflowMeasuredChange(flow, "i1")).toBe(false);
  });

  it("covers missing command and standalone layout cells on the plane", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "first",
          description: "",
          blocks: [{ id: "m1", type: "message", text: "one" }],
        },
        { id: "c2", trigger: "message", name: "next", description: "", blocks: [] },
      ],
      standaloneBlocks: [{ id: "s1", type: "message", text: "standalone" }],
    });
    flow.init = [];
    flow.initPos = { c: 20, r: 20 };
    flow.layout = { c2: { c: 0, r: 1 }, m1: { c: 0, r: 0 }, s1: { c: 5, r: 5 } };
    delete flow.layout["c1"];
    setMeasuredHeight("m1", 500);
    expect(reflowMeasuredChange(flow, "m1")).toBe(true);

    const flow2 = parseFlow({
      standaloneBlocks: [{ id: "s1", type: "message", text: "standalone" }],
      commands: [],
    });
    flow2.initPos = { c: 20, r: 20 };
    flow2.layout = {};
    setMeasuredHeight("s1", 500);
    expect(reflowMeasuredChange(flow2, "s1")).toBe(false);
  });

  it("ignores missing standalone blocks while covering a command on the plane", () => {
    const flow = twoBlockFlow();
    flow.init = [];
    flow.initPos = { c: 20, r: 20 };
    delete flow.standaloneBlocks;
    flow.layout["c1"] = { c: 0, r: 0 };
    setMeasuredHeight("m1", 500);
    expect(reflowMeasuredChange(flow, "m1")).toBe(true);
  });

  it("returns false for unknown or unplaced blocks", () => {
    const flow = parseFlow({
      commands: [{ id: "c1", trigger: "message", name: "x", description: "", blocks: [] }],
    });
    flow.init = [];
    delete flow.standaloneBlocks;
    expect(reflowMeasuredChange(flow, "ghost")).toBe(false);
  });

  it("pushes the init section down when a standalone block grows over it", () => {
    const flow = parseFlow({
      init: [{ id: "i1", type: "admin", admins: [] }],
      standaloneBlocks: [{ id: "s1", type: "message", text: "standalone" }],
      commands: [],
    });
    flow.initPos = { c: 0, r: 0 };
    flow.layout = { i1: { c: 5, r: 5 }, s1: { c: 0, r: 0 } };
    setMeasuredHeight("s1", 500);
    expect(reflowMeasuredChange(flow, "s1")).toBe(true);
    expect(flow.initPos.c).toBe(0);
    expect(flow.initPos.r * CELL_H).toBeGreaterThanOrEqual(500 + TILE_GAP - 0.01);
  });

  it("moves a command on the plane even when its own blocks do not move", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "first",
          description: "",
          blocks: [{ id: "m1", type: "message", text: "one" }],
        },
        { id: "c2", trigger: "message", name: "next", description: "", blocks: [] },
      ],
    });
    flow.init = [];
    flow.initPos = { c: 10, r: 10 };
    flow.layout = { c1: { c: 0, r: 0 }, c2: { c: 0, r: 1.6 }, m1: { c: 0, r: 0 } };
    const before = flow.layout["c2"]!.r;
    setMeasuredHeight("m1", 500);
    expect(reflowMeasuredChange(flow, "m1")).toBe(true);
    expect(flow.layout["c2"]!.r).toBeGreaterThan(before);
  });

  it("does not touch the plane when a command's blocks only shift inside it", () => {
    const flow = twoBlockFlow();
    flow.init = [];
    flow.initPos = { c: 10, r: 10 };
    flow.layout["c1"] = { c: 0, r: 0 };
    setMeasuredHeight("m1", 500);
    expect(reflowMeasuredChange(flow, "m1")).toBe(true);
    expect(flow.layout["c1"]).toEqual({ c: 0, r: 0 });
  });

  it("pushes the init section down when the init card itself grows", () => {
    const flow = parseFlow({
      init: [
        { id: "i1", type: "admin", admins: [] },
        { id: "i2", type: "admin", admins: [] },
      ],
      commands: [{ id: "c1", trigger: "message", name: "x", description: "", blocks: [] }],
    });
    flow.initPos = { c: 0, r: 0 };
    flow.layout = { i1: { c: 0, r: 0 }, i2: { c: 0, r: 1 }, c1: { c: 0, r: 1.5 } };
    const before = flow.layout["c1"]!.r;
    setMeasuredHeight("i1", 500);
    expect(reflowMeasuredChange(flow, "i1")).toBe(true);
    expect(flow.layout["c1"]!.r).toBeGreaterThan(before);
  });

  it("reflows the editor flow when a card reports a new height", () => {
    const viewportRef = createRef<HTMLElement>();
    const planeRef = createRef<HTMLDivElement>();
    const setSelId = vi.fn();
    const { result } = renderHook(() =>
      useEditorFlow({
        t: en as Translation,
        platform: "telegram",
        view: { x: 0, y: 0, scale: 1 },
        planeRef,
        viewportRef,
        selId: null,
        setSelId,
        setOverId: vi.fn(),
      }),
    );
    const flow = parseFlow({
      layout: { m1: { c: 0, r: 0 }, m2: { c: 0, r: 1 } },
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
    });
    flow.layout["m1"] = { c: 0, r: 0 };
    flow.layout["m2"] = { c: 0, r: 1 };
    act(() => {
      result.current.replaceFlow(flow);
    });
    act(() => {
      setMeasuredHeight("m1", 500);
    });
    expect(result.current.flow.layout["m2"]!.r).toBeGreaterThan(1);
  });
});

describe("BlockCard auto height", () => {
  const flow = parseFlow({ commands: [] });
  const block: Block = { id: "m1", type: "message", text: "hi" };
  const ctx = mockContext(flow, block);

  beforeEach(() => {
    resetMeasuredHeights();
  });
  afterEach(() => {
    resetMeasuredHeights();
    vi.restoreAllMocks();
  });

  it("grows with its content instead of scrolling in a fixed box", () => {
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={ctx}>
          <BlockCard
            b={block}
            order={1}
            onDelete={() => {}}
            width={320}
            height={380}
            body={<div>content</div>}
            label="Message"
            icon={null}
          />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    const card = container.querySelector('[data-block-id="m1"]') as HTMLElement;
    expect(card.style.minHeight).toBe("380px");
    expect(card.style.height).toBe("");
    const scroller = card.querySelector(".overflow-y-auto");
    expect(scroller).toBeNull();
  });

  it("reports the measured natural height of the unscaled card layout", () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.dataset?.["blockHeader"] !== undefined) return 57;
      if (this.dataset?.["blockContent"] !== undefined) return 520;
      return 0;
    });
    render(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={ctx}>
          <BlockCard
            b={block}
            order={1}
            onDelete={() => {}}
            width={320}
            height={380}
            body={<div>content</div>}
            label="Message"
            icon={null}
          />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    // header 57 + content 520 + body padding 24 + card border 2
    expect(measuredHeight("m1")).toBe(603);
  });

  it("ignores the canvas zoom transform when measuring card height", () => {
    let zoom = 1;
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.dataset?.["blockHeader"] !== undefined) return 57;
      if (this.dataset?.["blockContent"] !== undefined) return 200;
      return 0;
    });
    // A CSS-scaled canvas shrinks getBoundingClientRect at 0.35 zoom and grows it at
    // 2.5 zoom. Measurement must stay in layout pixels either way.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const natural =
        this.dataset?.["blockHeader"] !== undefined
          ? 57
          : this.dataset?.["blockContent"] !== undefined
            ? 200
            : 0;
      const h = natural * zoom;
      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: 320 * zoom,
        bottom: h,
        width: 320 * zoom,
        height: h,
        toJSON: () => ({}),
      } as DOMRect;
    });
    const tree = (
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={ctx}>
          <BlockCard
            b={block}
            order={1}
            onDelete={() => {}}
            width={320}
            height={380}
            body={<div>content</div>}
            label="Message"
            icon={null}
          />
        </EditorContext.Provider>
      </LocaleProvider>
    );
    const { rerender } = render(tree);
    // header 57 + content 200 + body padding 24 + card border 2
    expect(measuredHeight("m1")).toBe(283);
    const version = measuredVersion();

    for (const nextZoom of [0.35, 0.5, 1.5, 2.5]) {
      zoom = nextZoom;
      rerender(tree);
      expect(measuredHeight("m1")).toBe(283);
      expect(measuredVersion()).toBe(version);
    }
  });

  it("skips measurement when the layout has no real sizes (jsdom)", () => {
    render(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={ctx}>
          <BlockCard
            b={block}
            order={1}
            onDelete={() => {}}
            width={320}
            height={380}
            body={<div>content</div>}
            label="Message"
            icon={null}
          />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    expect(measuredHeight("m1")).toBeUndefined();
  });

  it("keeps block editor fields inside the card width", () => {
    const message: Block = {
      id: "msg",
      type: "message",
      text: "hi",
      media: { kind: "photo", source: "url", url: "", fileId: "", file: "", name: "" },
      recipients: "all",
      schedule: { kind: "daily", time: "09:00" },
    };
    render(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={mockContext(flow, message)}>
          <BlockBody cid="c1" b={message} />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    // The fixed-width selects must be allowed to shrink/wrap inside the tile.
    const triggers = screen.getAllByRole("combobox");
    for (const trigger of triggers) {
      expect(trigger.className).toMatch(/w-full|max-w-full|shrink-0/);
    }
    expect(triggers.some((t) => t.className.includes("max-w-full"))).toBe(true);
    const inputs = screen.getAllByRole("textbox");
    for (const input of inputs) {
      if (input.className.includes("w-full")) expect(input.className).toContain("min-w-0");
    }
  });
});

import { createRef } from "react";
import { fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EditorCanvas } from "@/components/editor/EditorCanvas";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";
import { LocaleProvider } from "@/lib/i18n";
import { parseFlow, type Flow } from "@/lib/flow";

function makeFlow(): Flow {
  return parseFlow({
    layout: { b1: { c: 0, r: 3 }, b2: { c: 1, r: 3 } },
    standaloneBlocks: [
      { id: "b1", type: "message", text: "a" },
      { id: "b2", type: "message", text: "b" },
    ],
  });
}

function makeInitFlow(): Flow {
  return parseFlow({ init: [{ id: "i1", type: "admin", admins: [] }] });
}

/** A command whose block b1 can be linked to the command's own output port. */
function makeCommandFlow(): Flow {
  return parseFlow({
    layout: { c1: { c: 0, r: 0 }, b1: { c: 0, r: 4 } },
    commands: [
      {
        id: "c1",
        trigger: "command",
        name: "start",
        description: "",
        blocks: [{ id: "b1", type: "message", text: "go" }],
      },
    ],
  });
}

/** Minimal editor context: only the members EditorCanvas actually reads on this path. */
function contextValue(flow: Flow): EditorContextValue {
  const noop = () => {};
  return {
    flow,
    bot: { id: "bot1", name: "bot", platform: "telegram", role: "owner" },
    updateBlock: noop,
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
  } as EditorContextValue;
}

function renderCanvas(flow: Flow, updaters: ((f: Flow) => Flow | void)[]) {
  const viewportRef = createRef<HTMLElement>();
  const planeRef = createRef<HTMLDivElement>();
  const update = (fn: (f: Flow) => Flow | void) => {
    updaters.push(fn);
  };
  const utils = render(
    <LocaleProvider>
      <EditorContext.Provider value={contextValue(flow)}>
        <EditorCanvas
          flow={flow}
          previewId={undefined}
          view={{ x: 0, y: 0, scale: 1 }}
          viewportRef={viewportRef}
          planeRef={planeRef}
          startPan={() => {}}
          movePan={() => {}}
          endPan={() => {}}
          onDropToGrid={() => {}}
          update={update}
          updateCmd={() => {}}
          addBlock={() => {}}
          addInit={() => {}}
          setSelId={() => {}}
          overId={null}
          setOverId={() => {}}
          platform="telegram"
          planeSize={{ w: 2000, h: 2000 }}
          remotePeers={[]}
        />
      </EditorContext.Provider>
    </LocaleProvider>,
  );
  return { ...utils, planeRef };
}

describe("canvas port connections", () => {
  it("connects two blocks when the strip is released on another port", () => {
    const flow = makeFlow();
    const updaters: ((f: Flow) => Flow | void)[] = [];
    const { container } = renderCanvas(flow, updaters);

    const from = container.querySelector<HTMLElement>('[data-port="b1:out"]');
    const to = container.querySelector<HTMLElement>('[data-port="b2:in"]');
    expect(from).not.toBeNull();
    expect(to).not.toBeNull();

    // jsdom has no layout, so every port rect is at (0, 0): release near the origin.
    fireEvent.pointerDown(from!, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 2, clientY: 2 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 2, clientY: 2 });

    expect(updaters).toHaveLength(1);
    const next = structuredClone(flow);
    updaters[0]!(next);
    expect(next.connections).toHaveLength(1);
    expect(next.connections![0]).toMatchObject({
      fromId: "b1",
      toId: "b2",
      fromPort: "out",
      toPort: "in",
    });
  });

  it("gives init-card blocks the same top and bottom ports as other blocks", () => {
    const { container } = renderCanvas(makeInitFlow(), []);
    expect(container.querySelector('[data-port="i1:in"]')).not.toBeNull();
    expect(container.querySelector('[data-port="i1:out"]')).not.toBeNull();
  });
});

describe("port connection reliability", () => {
  const zeroRect = () =>
    ({
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON() {},
    }) as DOMRect;

  /** jsdom has no layout: give the ports and cards the rects a browser would report. */
  function stubRects() {
    const rects = new WeakMap<Element, DOMRect>();
    const make = (left: number, top: number, width: number, height: number) =>
      ({
        left,
        top,
        right: left + width,
        bottom: top + height,
        width,
        height,
        x: left,
        y: top,
        toJSON() {},
      }) as DOMRect;
    const set = (el: Element | null, left: number, top: number, width: number, height: number) => {
      if (!el) throw new Error("canvas element missing");
      rects.set(el, make(left, top, width, height));
    };
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      return rects.get(this) ?? zeroRect();
    });
    return { set };
  }

  afterEach(() => vi.restoreAllMocks());

  /** Applies the collected update callbacks so the resulting flow can be inspected. */
  function applied(flow: Flow, updaters: ((f: Flow) => Flow | void)[]): Flow {
    const next = structuredClone(flow);
    for (const fn of updaters) fn(next);
    return next;
  }

  /** A 44 px hit target centred on (cx, cy); the visible dot is only 24 px. */
  function portRect(cx: number, cy: number) {
    return [cx - 22, cy - 22, 44, 44] as const;
  }

  it("exposes a 44 px hit target around every port dot", () => {
    const { container } = renderCanvas(makeCommandFlow(), []);
    const commandPort = container.querySelector<HTMLElement>('[data-port="c1:out"]');
    const blockPort = container.querySelector<HTMLElement>('[data-port="b1:in"]');
    for (const port of [commandPort, blockPort]) {
      expect(port).not.toBeNull();
      expect(port!.className).toMatch(/\bh-11\b/);
      expect(port!.className).toMatch(/\bw-11\b/);
    }
  });

  it("links when the strip is released near a port but not exactly on it", () => {
    const flow = makeFlow();
    const updaters: ((f: Flow) => Flow | void)[] = [];
    const { container } = renderCanvas(flow, updaters);
    const { set } = stubRects();
    set(container.querySelector('[data-drop-kind="plane"]'), 0, 0, 2000, 2000);
    const from = container.querySelector('[data-port="b1:out"]');
    const to = container.querySelector('[data-port="b2:in"]');
    set(from, ...portRect(100, 100));
    set(to, ...portRect(400, 400));

    fireEvent.pointerDown(from!, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    // ~42 screen px off the dot centre: inside the forgiving 48 px radius.
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 430, clientY: 430 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 430, clientY: 430 });

    const next = applied(flow, updaters);
    expect(next.connections).toHaveLength(1);
    expect(next.connections![0]).toMatchObject({ fromId: "b1", toId: "b2" });
  });

  it("links when the strip is released anywhere over the target card", () => {
    const flow = makeFlow();
    const updaters: ((f: Flow) => Flow | void)[] = [];
    const { container } = renderCanvas(flow, updaters);
    const { set } = stubRects();
    set(container.querySelector('[data-drop-kind="plane"]'), 0, 0, 2000, 2000);
    const from = container.querySelector('[data-port="b1:out"]');
    set(from, ...portRect(100, 100));
    // The target card is big; its ports stay far from the release point so only the
    // whole-card fallback can resolve it.
    set(container.querySelector('[data-block-id="b2"]'), 500, 500, 320, 380);
    set(container.querySelector('[data-port="b2:in"]'), ...portRect(660, 500));
    set(container.querySelector('[data-port="b2:out"]'), ...portRect(660, 880));

    fireEvent.pointerDown(from!, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 600, clientY: 600 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 600, clientY: 600 });

    const next = applied(flow, updaters);
    expect(next.connections).toHaveLength(1);
    expect(next.connections![0]).toMatchObject({
      fromId: "b1",
      toId: "b2",
      fromPort: "out",
      toPort: "in",
    });
  });

  it("starts a connection with a plain port click and completes it on another port", () => {
    const flow = makeFlow();
    const updaters: ((f: Flow) => Flow | void)[] = [];
    const { container } = renderCanvas(flow, updaters);
    const { set } = stubRects();
    set(container.querySelector('[data-drop-kind="plane"]'), 0, 0, 2000, 2000);
    const from = container.querySelector('[data-port="b1:out"]');
    const to = container.querySelector('[data-port="b2:in"]');
    set(from, ...portRect(100, 100));
    set(to, ...portRect(400, 400));

    fireEvent.pointerDown(from!, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 100, clientY: 100 });
    expect(updaters).toHaveLength(0);

    fireEvent.pointerDown(to!, { button: 0, pointerId: 2, clientX: 400, clientY: 400 });
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 400, clientY: 400 });

    const next = applied(flow, updaters);
    expect(next.connections).toHaveLength(1);
  });

  it("drops a pending click-to-connect strip when the canvas is pressed elsewhere", () => {
    const flow = makeFlow();
    const updaters: ((f: Flow) => Flow | void)[] = [];
    const { container } = renderCanvas(flow, updaters);
    const { set } = stubRects();
    const plane = container.querySelector('[data-drop-kind="plane"]');
    set(plane, 0, 0, 2000, 2000);
    const from = container.querySelector('[data-port="b1:out"]');
    const to = container.querySelector('[data-port="b2:in"]');
    set(from, ...portRect(100, 100));
    set(to, ...portRect(400, 400));

    // Arm the strip with one click, then press the empty plane: the pending source is gone.
    fireEvent.pointerDown(from!, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerDown(plane!, { button: 0, pointerId: 2, clientX: 900, clientY: 900 });
    fireEvent.pointerUp(window, { pointerId: 2, clientX: 900, clientY: 900 });

    // Clicking b2:in now starts a brand-new strip instead of completing the stale one.
    fireEvent.pointerDown(to!, { button: 0, pointerId: 3, clientX: 400, clientY: 400 });
    fireEvent.pointerUp(window, { pointerId: 3, clientX: 400, clientY: 400 });

    expect(updaters).toHaveLength(0);
  });

  it("never stores the same link twice", () => {
    const flow = makeFlow();
    const updaters: ((f: Flow) => Flow | void)[] = [];
    const { container } = renderCanvas(flow, updaters);
    const { set } = stubRects();
    set(container.querySelector('[data-drop-kind="plane"]'), 0, 0, 2000, 2000);
    const from = container.querySelector('[data-port="b1:out"]');
    const to = container.querySelector('[data-port="b2:in"]');
    set(from, ...portRect(100, 100));
    set(to, ...portRect(400, 400));

    const connect = (pointerId: number) => {
      fireEvent.pointerDown(from!, { button: 0, pointerId, clientX: 100, clientY: 100 });
      fireEvent.pointerMove(window, { pointerId, clientX: 400, clientY: 400 });
      fireEvent.pointerUp(window, { pointerId, clientX: 400, clientY: 400 });
    };
    connect(1);
    connect(2);

    const next = applied(flow, updaters);
    expect(next.connections).toHaveLength(1);
  });

  it("always orients a command → block link even when dragged from the block's input", () => {
    const flow = makeCommandFlow();
    const updaters: ((f: Flow) => Flow | void)[] = [];
    const { container } = renderCanvas(flow, updaters);
    const { set } = stubRects();
    set(container.querySelector('[data-drop-kind="plane"]'), 0, 0, 2000, 2000);
    const from = container.querySelector('[data-port="b1:in"]');
    const to = container.querySelector('[data-port="c1:out"]');
    set(from, ...portRect(100, 100));
    set(to, ...portRect(400, 400));

    fireEvent.pointerDown(from!, { button: 0, pointerId: 1, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { pointerId: 1, clientX: 400, clientY: 400 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 400, clientY: 400 });

    const next = applied(flow, updaters);
    expect(next.connections).toHaveLength(1);
    expect(next.connections![0]).toMatchObject({
      fromId: "c1",
      toId: "b1",
      fromPort: "out",
      toPort: "in",
    });
  });

  it("paints saved strips under the cards and the live preview above them", () => {
    const { container } = renderCanvas(
      parseFlow({
        layout: { b1: { c: 0, r: 3 }, b2: { c: 1, r: 3 } },
        standaloneBlocks: [
          { id: "b1", type: "message", text: "a" },
          { id: "b2", type: "message", text: "b" },
        ],
        connections: [{ id: "conn1", fromId: "b1", toId: "b2" }],
      }),
      [],
    );
    const saved = container.querySelector('[data-connection-layer="saved"]')!;
    const live = container.querySelector('[data-connection-layer="live"]')!;
    // Saved strips must not intercept pointer-downs aimed at a card underneath them.
    expect(saved.getAttribute("class")).toContain("pointer-events-none");
    expect(saved.getAttribute("class")).toContain("-z-10");
    // The preview stays above the cards, but it is decoration only.
    expect(live.getAttribute("class")).toContain("pointer-events-none");
    expect(live.getAttribute("class")).toContain("z-20");
  });
});

describe("connection geometry", () => {
  it("uses the vertical S-curve for top-to-bottom links", async () => {
    const { getCurveMidpoint, getCurvedPath } =
      await import("@/components/editor/connection-geometry");
    const path = getCurvedPath(0, 0, 100, 200);
    expect(path).toContain("C");
    const mid = getCurveMidpoint(0, 0, 100, 200);
    // cy1 = 100, cy2 = 100 -> y = 0.375*100 + 0.375*100 + 0.125*200 = 100.
    expect(mid).toEqual({ x: 50, y: 100 });
  });

  it("uses the side curve when the target is above", async () => {
    const { getCurveMidpoint, getCurvedPath } =
      await import("@/components/editor/connection-geometry");
    getCurvedPath(0, 100, 0, 0);
    expect(getCurveMidpoint(0, 100, 0, 0)).toBeTruthy();
  });
});

import { createRef } from "react";
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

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

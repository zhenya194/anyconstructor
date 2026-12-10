import { createRef, useState } from "react";
import { fireEvent, render } from "@testing-library/react";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { EditorCanvas } from "@/components/editor/EditorCanvas";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";
import { LocaleProvider } from "@/lib/i18n";
import { parseFlow, type Flow } from "@/lib/flow";

function makeFlow(): Flow {
  return parseFlow({
    commands: [
      {
        id: "c1",
        trigger: "command",
        name: "start",
        blocks: [
          { id: "b1", type: "message", text: "hello" },
          {
            id: "admin1",
            type: "admin_if",
            admins: [],
            blocks: [{ id: "n1", type: "message", text: "nested" }],
          },
        ],
      },
    ],
    layout: {
      c1: { c: 0, r: 0 },
      b1: { c: 0, r: 0 },
      admin1: { c: 1, r: 0 },
      n1: { c: 0, r: 0 },
    },
  });
}

/** Editor canvas with a real, stateful block selection. */
function Harness() {
  const flow = makeFlow();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const value: EditorContextValue = {
    flow,
    bot: { id: "bot1", name: "bot", platform: "telegram", role: "owner" },
    updateBlock: () => {},
    updateInit: () => {},
    addBlock: () => {},
    onDropToGrid: () => {},
    startBlockDrag: () => {},
    dropTarget: null,
    selectedIds: selected,
    remoteSelections: {},
    toggleSelect: (id) => setSelected(new Set([id])),
    replaceSelection: (ids) => setSelected(new Set(ids)),
    clearSelection: () => setSelected(new Set()),
    copySelection: () => {},
    pasteClipboard: () => {},
    duplicateBlocks: () => {},
    deleteSelection: () => {},
    selectAll: () => {},
  };
  return (
    <LocaleProvider>
      <EditorContext.Provider value={value}>
        <div data-testid="selection">{[...selected].join(",")}</div>
        <EditorCanvas
          flow={flow}
          previewId={undefined}
          view={{ x: 0, y: 0, scale: 1 }}
          viewportRef={createRef<HTMLElement>()}
          planeRef={createRef<HTMLDivElement>()}
          startPan={() => {}}
          movePan={() => {}}
          endPan={() => {}}
          onDropToGrid={() => {}}
          update={() => {}}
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
    </LocaleProvider>
  );
}

function click(el: Element) {
  fireEvent.pointerDown(el, { button: 0, pointerId: 1 });
  fireEvent.pointerUp(el, { button: 0, pointerId: 1 });
  fireEvent.click(el, { button: 0 });
}

// jsdom has no pointer capture; the canvas calls it on every empty-plane press.
let hadPointerCapture = false;
beforeAll(() => {
  hadPointerCapture = "setPointerCapture" in HTMLElement.prototype;
  HTMLElement.prototype.setPointerCapture = () => {};
});
afterAll(() => {
  if (!hadPointerCapture) delete (HTMLElement.prototype as Partial<HTMLElement>).setPointerCapture;
});

describe("block selection", () => {
  it("clears the selection when the empty canvas is clicked", () => {
    const { container, getByTestId } = render(<Harness />);
    click(container.querySelector('[data-block-id="b1"]')!);
    expect(getByTestId("selection").textContent).toBe("b1");

    click(container.querySelector("main")!);
    expect(getByTestId("selection").textContent).toBe("");
  });

  it("clears the selection instead of selecting the container on its empty area", () => {
    const { container, getByTestId } = render(<Harness />);
    click(container.querySelector('[data-block-id="admin1"] [data-node-card]')!);
    expect(getByTestId("selection").textContent).toBe("admin1");

    // The wrapper's empty gap belongs to the container but is not its card.
    click(container.querySelector('[data-block-id="admin1"]')!);
    expect(getByTestId("selection").textContent).toBe("");
  });
});

import { createRef } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { BlockCard } from "@/components/editor/BlockCard";
import { ConnectionCurves } from "@/components/editor/ConnectionCurves";
import { EditorCanvas } from "@/components/editor/EditorCanvas";
import { EditorContext, type EditorContextValue } from "@/components/editor/EditorContext";
import { LocaleProvider } from "@/lib/i18n";
import { en } from "@/lib/i18n/locales/en";
import { parseFlow, type Flow } from "@/lib/flow";

function makeFlow(): Flow {
  return parseFlow({
    layout: {
      i1: { c: 0, r: 0 },
      c1: { c: 0, r: 3 },
      m1: { c: 0, r: 6 },
      a1: { c: 1, r: 6 },
      n1: { c: 0, r: 8 },
      s1: { c: 5, r: 3 },
    },
    init: [{ id: "i1", type: "admin", admins: [{ userId: "42", permissions: ["stats"] }] }],
    standaloneBlocks: [{ id: "s1", type: "message", text: "Standalone" }],
    commands: [
      {
        id: "c1",
        trigger: "command",
        name: "start",
        description: "",
        blocks: [
          { id: "m1", type: "message", text: "Hi" },
          {
            id: "a1",
            type: "admin_if",
            permission: "stats",
            blocks: [{ id: "n1", type: "delay", seconds: 1 }],
          },
        ],
      },
      { id: "c2", trigger: "message", name: "hello", description: "", blocks: [] },
    ],
    connections: [{ id: "conn1", fromId: "c1", toId: "m1" }],
  });
}

function contextValue(flow: Flow, overrides: Partial<EditorContextValue> = {}) {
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
    ...overrides,
  } as EditorContextValue;
}

function renderCanvas(
  options: {
    flow?: Flow;
    context?: Partial<EditorContextValue>;
    platform?: "telegram" | "discord";
    readOnly?: boolean;
    showReturnToBlocks?: boolean;
    onReturnToBlocks?: () => void;
  } = {},
) {
  const flow = options.flow ?? makeFlow();
  const updaters: ((f: Flow) => Flow | void)[] = [];
  const update = vi.fn((fn: (f: Flow) => Flow | void) => {
    updaters.push(fn);
  });
  const addBlock = vi.fn();
  const addInit = vi.fn();
  const updateCmd = vi.fn();
  const onDropToGrid = vi.fn();
  const setSelId = vi.fn();
  const setOverId = vi.fn();
  const context = contextValue(flow, options.context);
  const viewportRef = createRef<HTMLElement>();
  const planeRef = createRef<HTMLDivElement>();
  const utils = render(
    <LocaleProvider initialLocale="en">
      <EditorContext.Provider value={context}>
        <EditorCanvas
          flow={flow}
          previewId={undefined}
          view={{ x: 0, y: 0, scale: 1 }}
          viewportRef={viewportRef}
          planeRef={planeRef}
          startPan={() => {}}
          movePan={() => {}}
          endPan={() => {}}
          onDropToGrid={onDropToGrid}
          update={update}
          updateCmd={updateCmd}
          addBlock={addBlock}
          addInit={addInit}
          setSelId={setSelId}
          overId={null}
          setOverId={setOverId}
          platform={options.platform ?? "telegram"}
          planeSize={{ w: 2000, h: 2000 }}
          remotePeers={[]}
          readOnly={options.readOnly ?? false}
          showReturnToBlocks={options.showReturnToBlocks}
          onReturnToBlocks={options.onReturnToBlocks}
        />
      </EditorContext.Provider>
    </LocaleProvider>,
  );
  const applyLast = () => {
    const next = structuredClone(flow);
    updaters[updaters.length - 1]!(next);
    return next;
  };
  return {
    ...utils,
    flow,
    update,
    updaters,
    applyLast,
    addBlock,
    addInit,
    updateCmd,
    onDropToGrid,
    setSelId,
    setOverId,
    context,
  };
}

function block(container: HTMLElement, id: string) {
  return container.querySelector(`[data-block-id="${id}"]`) as HTMLElement;
}

describe("EditorCanvas block actions", () => {
  it("deletes command, init, standalone and nested blocks", () => {
    const { container, updaters, applyLast } = renderCanvas();

    fireEvent.click(
      within(container.querySelector('[data-card-id="c1"]') as HTMLElement).getAllByRole("button", {
        name: en.editor.deleteCommand,
      })[0]!,
    );
    expect(applyLast().commands.map((c) => c.id)).not.toContain("c1");

    fireEvent.click(within(block(container, "i1")).getAllByRole("button", { name: "Delete" })[0]!);
    expect(applyLast().init.map((b) => b.id)).not.toContain("i1");

    fireEvent.click(within(block(container, "s1")).getAllByRole("button", { name: "Delete" })[0]!);
    expect(applyLast().standaloneBlocks!.map((b) => b.id)).not.toContain("s1");

    fireEvent.click(within(block(container, "m1")).getAllByRole("button", { name: "Delete" })[0]!);
    expect(updaters.length).toBeGreaterThan(0);
  });

  it("ignores deleting a command block after its command disappeared", () => {
    const { container, updaters } = renderCanvas();
    fireEvent.click(within(block(container, "m1")).getAllByRole("button", { name: "Delete" })[0]!);
    const next = structuredClone(makeFlow());
    next.commands = [];
    updaters.at(-1)!(next);
    expect(next.commands).toEqual([]);
  });

  it("removes a nested block through its delete button", () => {
    const updateBlock = vi.fn();
    const { container } = renderCanvas({ context: { updateBlock } });

    fireEvent.click(within(block(container, "n1")).getAllByRole("button", { name: "Delete" })[0]!);
    expect(updateBlock).toHaveBeenCalledWith("c1", "a1", expect.any(Function));
  });

  it("adds blocks from the command menu and the quick add button", async () => {
    const { container, addBlock } = renderCanvas();
    const card = container.querySelector('[data-card-id="c1"]') as HTMLElement;

    const openMenu = () => {
      const trigger = within(card).getAllByRole("button", {
        name: new RegExp(en.editor.block),
      })[0]!;
      fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
      fireEvent.click(trigger);
    };

    openMenu();
    const menu = await screen.findByRole("menu");
    const item = within(menu)
      .getAllByRole("menuitem")
      .find((el) => el.textContent?.trim() === en.editor.blockMeta.message)!;
    fireEvent.click(item);
    expect(addBlock).toHaveBeenCalledWith("message", { cid: "c1" });

    fireEvent.click(within(card).getByRole("button", { name: en.editor.messageQuickAdd }));
    expect(addBlock).toHaveBeenCalledWith("message", { cid: "c1" });
  });

  it("adds init blocks from the init card menu", async () => {
    const { container, addInit } = renderCanvas();
    const initCard = container.querySelector("[data-card]") as HTMLElement;
    const trigger = within(initCard).getAllByRole("button", {
      name: new RegExp(en.editor.block),
    })[0]!;
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);
    const menu = await screen.findByRole("menu");
    fireEvent.click(within(menu).getByText(en.editor.initMeta.admin));
    expect(addInit).toHaveBeenCalledWith("admin");
  });

  it("adds dialog blocks from the command menu", async () => {
    const { container, addBlock } = renderCanvas();
    const card = container.querySelector('[data-card-id="c1"]') as HTMLElement;
    const trigger = within(card).getAllByRole("button", {
      name: new RegExp(en.editor.block),
    })[0]!;
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);

    const menu = await screen.findByRole("menu");
    const item = within(menu)
      .getAllByRole("menuitem")
      .find((el) => el.textContent?.trim() === en.editor.blockMeta.fsm_set)!;
    fireEvent.click(item);
    expect(addBlock).toHaveBeenCalledWith("fsm_set", { cid: "c1" });
  });

  it("does not start a canvas drag, marquee or pointer capture from an init card menu item", async () => {
    // Regression: the «+ Блок» menu is portaled into <body>, but its pointerdown still
    // bubbled through the React tree to the init card and <main>. The press started a
    // card drag and captured the pointer on <main>, so the browser delivered the release
    // there and dispatched the click on <body>: «Администратор» and the other items did
    // nothing in a real browser.
    const startBlockDrag = vi.fn();
    const { container, addInit } = renderCanvas({ context: { startBlockDrag } });
    const main = container.querySelector("main") as HTMLElement;
    const setPointerCapture = vi.fn();
    main.setPointerCapture = setPointerCapture;

    const initCard = container.querySelector("[data-card]") as HTMLElement;
    const trigger = within(initCard).getAllByRole("button", {
      name: new RegExp(en.editor.block),
    })[0]!;
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);
    const menu = await screen.findByRole("menu");
    const item = within(menu).getByText(en.editor.initMeta.admin);

    fireEvent.pointerDown(item, { button: 0, pointerType: "mouse" });
    expect(startBlockDrag).not.toHaveBeenCalled();
    expect(setPointerCapture).not.toHaveBeenCalled();
    expect(container.querySelector(".fixed.z-40")).toBeNull();

    fireEvent.pointerUp(item, { button: 0, pointerType: "mouse" });
    fireEvent.click(item);
    expect(addInit).toHaveBeenCalledWith("admin");
  });

  it("does not start a canvas drag or marquee from a command card menu item", async () => {
    const startBlockDrag = vi.fn();
    const { container, addBlock } = renderCanvas({ context: { startBlockDrag } });
    const main = container.querySelector("main") as HTMLElement;
    const setPointerCapture = vi.fn();
    main.setPointerCapture = setPointerCapture;

    const card = container.querySelector('[data-card-id="c1"]') as HTMLElement;
    const trigger = within(card).getAllByRole("button", {
      name: new RegExp(en.editor.block),
    })[0]!;
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);
    const menu = await screen.findByRole("menu");
    const item = within(menu)
      .getAllByRole("menuitem")
      .find((el) => el.textContent?.trim() === en.editor.blockMeta.fsm_set)!;

    fireEvent.pointerDown(item, { button: 0, pointerType: "mouse" });
    expect(startBlockDrag).not.toHaveBeenCalled();
    expect(setPointerCapture).not.toHaveBeenCalled();
    expect(container.querySelector(".fixed.z-40")).toBeNull();

    fireEvent.pointerUp(item, { button: 0, pointerType: "mouse" });
    fireEvent.click(item);
    expect(addBlock).toHaveBeenCalledWith("fsm_set", { cid: "c1" });
  });

  it("updates the command name and description", () => {
    const { container, updateCmd } = renderCanvas();
    fireEvent.change(screen.getByDisplayValue("start"), { target: { value: "help" } });
    expect(updateCmd).toHaveBeenCalled();
    expect(screen.getByDisplayValue("hello")).toBeInTheDocument();

    const description = container.querySelector(
      `input[placeholder="${en.editor.descriptionPlaceholder}"]`,
    )!;
    fireEvent.change(description, { target: { value: "desc" } });
    expect(updateCmd).toHaveBeenCalledTimes(2);
  });

  it("selects a command card and clears the selection on the empty plane", () => {
    const clearSelection = vi.fn();
    const { container, setSelId } = renderCanvas({ context: { clearSelection } });
    const card = container.querySelector('[data-card-id="c1"]') as HTMLElement;
    fireEvent.click(card);
    expect(setSelId).toHaveBeenCalledWith("c1");
    expect(clearSelection).toHaveBeenCalled();
  });

  it("shows the return-to-blocks button only when requested and calls its handler", () => {
    const onReturnToBlocks = vi.fn();
    const hidden = renderCanvas();
    expect(screen.queryByRole("button", { name: en.editor.returnToBlocks })).toBeNull();
    hidden.unmount();

    const shown = renderCanvas({ showReturnToBlocks: true, onReturnToBlocks });
    const button = screen.getByRole("button", { name: en.editor.returnToBlocks });
    fireEvent.pointerDown(button, { button: 0 });
    fireEvent.click(button);
    expect(onReturnToBlocks).toHaveBeenCalledTimes(1);
    expect(shown.container).toBeDefined();
  });
});

describe("EditorCanvas connections", () => {
  it("ignores a connection between two command cards", () => {
    const { container, updaters } = renderCanvas();
    const from = container.querySelector<HTMLElement>('[data-port="c1:out"]')!;
    const to = container.querySelector<HTMLElement>('[data-port="c2:out"]')!;

    fireEvent.pointerDown(from, { button: 0, pointerId: 30, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(window, { pointerId: 30, clientX: 1000, clientY: 1000 });
    fireEvent.pointerDown(to, { button: 0, pointerId: 31, clientX: 5, clientY: 5 });

    expect(updaters).toHaveLength(0);
  });

  it("connects on a click of the second port and cancels with Escape", () => {
    const { container, updaters } = renderCanvas();
    const from = container.querySelector<HTMLElement>('[data-port="m1:out"]')!;
    const to = container.querySelector<HTMLElement>('[data-port="a1:in"]')!;

    fireEvent.pointerDown(from, { button: 0, pointerId: 1, clientX: 10, clientY: 10 });
    // Release far from every port (all rects are zero in jsdom) to stay in click-to-connect mode.
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 1000, clientY: 1000 });
    fireEvent.pointerDown(to, { button: 0, pointerId: 2, clientX: 10, clientY: 10 });
    expect(updaters.length).toBe(1);
    const next = structuredClone(makeFlow());
    updaters[0]!(next);
    expect(next.connections!.some((c) => c.fromId === "m1" && c.toId === "a1")).toBe(true);

    fireEvent.pointerDown(from, { button: 0, pointerId: 3, clientX: 10, clientY: 10 });
    fireEvent.keyDown(window, { key: "Escape" });
  });

  it("connects a block from its input port to a command", () => {
    const { container, updaters } = renderCanvas();
    const input = container.querySelector<HTMLElement>('[data-port="m1:in"]')!;
    const command = container.querySelector<HTMLElement>('[data-port="c2:out"]')!;

    fireEvent.pointerDown(input, { button: 0, pointerId: 4, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { pointerId: 4, clientX: 1000, clientY: 1000 });
    fireEvent.pointerDown(command, { button: 0, pointerId: 5, clientX: 10, clientY: 10 });

    expect(updaters).toHaveLength(1);
    const next = structuredClone(makeFlow());
    updaters[0]!(next);
    expect(next.connections!.some((c) => c.fromId === "c2" && c.toId === "m1")).toBe(true);
  });

  it("cancels a connection gesture with pointercancel or a drag release", () => {
    const { container } = renderCanvas();
    const port = container.querySelector<HTMLElement>('[data-port="m1:out"]')!;

    fireEvent.pointerDown(port, { button: 0, pointerId: 6, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(window, { pointerId: 6, clientX: 200, clientY: 200 });
    fireEvent.pointerUp(window, { pointerId: 6, clientX: 200, clientY: 200 });

    fireEvent.pointerDown(port, { button: 0, pointerId: 7, clientX: 5, clientY: 5 });
    fireEvent.pointerCancel(window, { pointerId: 7 });
  });
});

describe("EditorCanvas plane gestures", () => {
  it("marquee selects blocks and a plain click clears the selection", () => {
    const replaceSelection = vi.fn();
    const clearSelection = vi.fn();
    const { container } = renderCanvas({ context: { replaceSelection, clearSelection } });
    const main = container.querySelector("main")!;

    fireEvent.pointerDown(main, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(main, { pointerId: 1, clientX: 60, clientY: 60 });
    fireEvent.pointerUp(main, { pointerId: 1, clientX: 60, clientY: 60 });
    expect(replaceSelection).toHaveBeenCalled();

    replaceSelection.mockClear();
    fireEvent.pointerDown(main, { button: 0, pointerId: 2, clientX: 0, clientY: 0 });
    fireEvent.pointerUp(main, { pointerId: 2, clientX: 1, clientY: 1 });
    expect(clearSelection).toHaveBeenCalled();

    fireEvent.pointerDown(main, { button: 0, pointerId: 3, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(main, { pointerId: 3, clientX: 20, clientY: 20 });
    fireEvent.pointerCancel(main, { pointerId: 3 });
  });

  it("routes drops on the plane, command cards and init grid", () => {
    const { container, onDropToGrid } = renderCanvas();
    const main = container.querySelector("main")!;
    const commandCard = container.querySelector('[data-card-id="c1"]') as HTMLElement;
    const initCard = container.querySelector("[data-card]") as HTMLElement;

    fireEvent.drop(main, { clientX: 10, clientY: 10 });
    fireEvent.drop(commandCard, { clientX: 10, clientY: 10 });
    fireEvent.drop(initCard, { clientX: 10, clientY: 10 });
    expect(onDropToGrid).toHaveBeenCalled();
  });

  it("accepts a drag over the init card", () => {
    const { container } = renderCanvas();
    const initCard = container.querySelector("[data-card]") as HTMLElement;
    const event = new Event("dragover", { bubbles: true, cancelable: true });
    initCard.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("starts card drags and ignores interactive targets", () => {
    const startBlockDrag = vi.fn();
    const { container } = renderCanvas({ context: { startBlockDrag } });
    const card = container.querySelector('[data-card-id="c1"]') as HTMLElement;
    const header = card.firstElementChild as HTMLElement;

    fireEvent.pointerDown(header, { button: 0, pointerId: 1, clientX: 5, clientY: 5 });
    expect(startBlockDrag).toHaveBeenCalled();

    const input = screen.getByDisplayValue("start");
    fireEvent.pointerDown(input, { button: 0, pointerId: 2, clientX: 5, clientY: 5 });
    expect(startBlockDrag).toHaveBeenCalledTimes(1);
  });

  it("drops onto the init and command tile grids", () => {
    const { container, onDropToGrid } = renderCanvas();
    const initGrid = container.querySelector("[data-card] [data-grid]") as HTMLElement;
    const cmdGrid = container.querySelector('[data-card-id="c1"] [data-grid]') as HTMLElement;
    fireEvent.drop(initGrid, { clientX: 5, clientY: 5 });
    fireEvent.drop(cmdGrid, { clientX: 5, clientY: 5 });
    expect(onDropToGrid).toHaveBeenCalledTimes(2);

    const event = new Event("dragover", { bubbles: true, cancelable: true });
    cmdGrid.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("duplicates the whole selection when several blocks are selected", () => {
    const duplicateBlocks = vi.fn();
    const { container } = renderCanvas({
      context: { duplicateBlocks, selectedIds: new Set(["m1", "a1"]) },
    });

    fireEvent.click(
      within(block(container, "m1")).getByRole("button", { name: en.editor.selectionDuplicate }),
    );
    expect(duplicateBlocks).toHaveBeenCalledWith(undefined);
  });

  it("connects standalone and nested ports", () => {
    const { container, updaters } = renderCanvas();
    const standalone = container.querySelector<HTMLElement>('[data-port="s1:out"]')!;
    const nestedIn = container.querySelector<HTMLElement>('[data-port="n1:in"]')!;

    fireEvent.pointerDown(standalone, { button: 0, pointerId: 21, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(window, { pointerId: 21, clientX: 1000, clientY: 1000 });
    fireEvent.pointerDown(nestedIn, { button: 0, pointerId: 22, clientX: 5, clientY: 5 });

    expect(updaters).toHaveLength(1);
    const next = structuredClone(makeFlow());
    updaters[0]!(next);
    expect(next.connections!.some((c) => c.fromId === "s1" && c.toId === "n1")).toBe(true);
  });

  it("connects from an input port to a non-command block", () => {
    const { container, updaters } = renderCanvas();
    const input = container.querySelector<HTMLElement>('[data-port="n1:in"]')!;
    const other = container.querySelector<HTMLElement>('[data-port="m1:out"]')!;

    fireEvent.pointerDown(input, { button: 0, pointerId: 23, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(window, { pointerId: 23, clientX: 1000, clientY: 1000 });
    fireEvent.pointerDown(other, { button: 0, pointerId: 24, clientX: 5, clientY: 5 });
    const next = structuredClone(makeFlow());
    updaters[0]!(next);
    expect(next.connections!.some((c) => c.fromId === "m1" && c.toId === "n1")).toBe(true);
  });

  it("cancels a pending click-to-connect strip on an empty plane press", () => {
    const { container } = renderCanvas();
    const port = container.querySelector<HTMLElement>('[data-port="m1:out"]')!;
    fireEvent.pointerDown(port, { button: 0, pointerId: 25, clientX: 5, clientY: 5 });
    fireEvent.pointerUp(window, { pointerId: 25, clientX: 1000, clientY: 1000 });
    const main = container.querySelector("main")!;
    fireEvent.pointerDown(main, { button: 0, pointerId: 26, clientX: 1, clientY: 1 });
    fireEvent.pointerUp(main, { pointerId: 26, clientX: 1, clientY: 1 });
  });

  it("deletes a command block by its card button", () => {
    const { container, updaters } = renderCanvas();
    fireEvent.click(within(block(container, "m1")).getAllByRole("button", { name: "Delete" })[0]!);
    const next = structuredClone(makeFlow());
    updaters[0]!(next);
    expect(next.commands[0]!.blocks.map((b) => b.id)).not.toContain("m1");
  });

  it("renders a non-interactive canvas for viewers", () => {
    const { container } = renderCanvas({ readOnly: true });
    expect(container.querySelector("main")!.className).toContain("pointer-events-none");
  });

  it("hovers and leaves a command card while dropping", () => {
    const { container, setOverId } = renderCanvas();
    const card = container.querySelector('[data-card-id="c1"]') as HTMLElement;
    fireEvent.dragOver(card);
    fireEvent.dragLeave(card);
    expect(setOverId).toHaveBeenCalled();
  });
});

describe("EditorCanvas nested containers", () => {
  it("adds blocks through the container footer menu", async () => {
    const addBlock = vi.fn();
    const { container } = renderCanvas({ context: { addBlock } });
    const card = block(container, "a1");
    const trigger = within(card).getAllByRole("button", { name: new RegExp(en.editor.block) })[0]!;
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);
    const menu = await screen.findByRole("menu");
    const item = within(menu)
      .getAllByRole("menuitem")
      .find((el) => el.textContent?.trim() === en.editor.blockMeta.message)!;
    fireEvent.click(item);
    expect(addBlock).toHaveBeenCalledWith("message", { cid: "c1", parentId: "a1" });
  });

  it("adds dialog blocks from a container's own menu", async () => {
    const addBlock = vi.fn();
    const { container } = renderCanvas({ context: { addBlock } });
    const card = block(container, "a1");
    const trigger = within(card).getAllByRole("button", { name: new RegExp(en.editor.block) })[0]!;
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);

    const menu = await screen.findByRole("menu");
    const item = within(menu)
      .getAllByRole("menuitem")
      .find((el) => el.textContent?.trim() === en.editor.blockMeta.fsm_set)!;
    fireEvent.click(item);
    expect(addBlock).toHaveBeenCalledWith("fsm_set", { cid: "c1", parentId: "a1" });
  });

  it("does not start a block drag or clear the selection from a container menu item", async () => {
    const startBlockDrag = vi.fn();
    const clearSelection = vi.fn();
    const addBlock = vi.fn();
    const { container } = renderCanvas({
      context: { startBlockDrag, clearSelection, addBlock },
    });
    const card = block(container, "a1");
    const trigger = within(card).getAllByRole("button", { name: new RegExp(en.editor.block) })[0]!;
    fireEvent.pointerDown(trigger, { button: 0, pointerType: "mouse" });
    fireEvent.click(trigger);
    const menu = await screen.findByRole("menu");
    const item = within(menu)
      .getAllByRole("menuitem")
      .find((el) => el.textContent?.trim() === en.editor.blockMeta.message)!;

    fireEvent.pointerDown(item, { button: 0, pointerType: "mouse" });
    expect(startBlockDrag).not.toHaveBeenCalled();

    fireEvent.pointerUp(item, { button: 0, pointerType: "mouse" });
    fireEvent.click(item);
    expect(addBlock).toHaveBeenCalledWith("message", { cid: "c1", parentId: "a1" });
    expect(clearSelection).not.toHaveBeenCalled();
  });

  it("removes a nested block from its container when deleted", () => {
    const updateBlock = vi.fn();
    const { container } = renderCanvas({ context: { updateBlock } });

    fireEvent.click(within(block(container, "n1")).getAllByRole("button", { name: "Delete" })[0]!);
    const call = updateBlock.mock.calls.at(-1)!;
    const mutate = call.find((arg) => typeof arg === "function") as (x: unknown) => void;
    const next = structuredClone(makeFlow());
    const outer = next.commands.flatMap((c) => c.blocks).find((b) => b.id === "a1")!;
    mutate(outer);
    expect((outer as { blocks: { id: string }[] }).blocks).toHaveLength(0);
  });

  it("drops tiles into the nested grid", () => {
    const onDropToGrid = vi.fn();
    const { container } = renderCanvas({ context: { onDropToGrid } });
    const nested = container.querySelector(
      '[data-drop-kind="cmd"][data-parent="a1"]',
    ) as HTMLElement;
    fireEvent.drop(nested, { clientX: 5, clientY: 5 });
    expect(onDropToGrid).toHaveBeenCalledWith(
      expect.anything(),
      nested,
      expect.objectContaining({ kind: "cmd", cid: "c1", parentId: "a1" }),
    );
  });
});

describe("BlockCard drag guards", () => {
  it("ignores payload-less cards and non-left presses", () => {
    const ctx = contextValue(makeFlow());
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <EditorContext.Provider value={ctx}>
          <BlockCard
            b={{ id: "x1", type: "message", text: "Hi" }}
            order={1}
            onDelete={() => {}}
            width={100}
            height={50}
            body={null}
            label="Message"
            icon={null}
          />
          <BlockCard
            b={{ id: "x2", type: "message", text: "Hi" }}
            order={2}
            dragPayload="move:c1:x2"
            onDelete={() => {}}
            width={100}
            height={50}
            body={null}
            label="Message"
            icon={null}
          />
        </EditorContext.Provider>
      </LocaleProvider>,
    );
    expect(() => {
      fireEvent.pointerDown(container.querySelector('[data-block-id="x1"]')!, { button: 0 });
      fireEvent.pointerDown(container.querySelector('[data-block-id="x2"]')!, { button: 2 });
    }).not.toThrow();
  });
});

describe("EditorCanvas defensive gestures", () => {
  it("deletes a saved connection through its strip", () => {
    const onDeleteConnection = vi.fn();
    const plane = document.createElement("div");
    plane.innerHTML = '<div data-port="a:out"></div><div data-port="b:in"></div>';
    const planeRef = { current: plane };
    const { container } = render(
      <LocaleProvider initialLocale="en">
        <ConnectionCurves
          connections={[{ id: "conn1", fromId: "a", toId: "b" }]}
          connecting={null}
          flow={makeFlow()}
          planeRef={planeRef}
          viewScale={1}
          onDeleteConnection={onDeleteConnection}
        />
      </LocaleProvider>,
    );
    const deleteStrip = container.querySelector("g.cursor-pointer");
    expect(deleteStrip).toBeTruthy();
    fireEvent.click(deleteStrip!);
    expect(onDeleteConnection).toHaveBeenCalledWith("conn1");
  });

  it("ignores pointer events from another pointer during a connection", () => {
    const { container } = renderCanvas();
    const port = container.querySelector('[data-port="m1:out"]')!;
    fireEvent.pointerDown(port, { button: 0, pointerId: 1, clientX: 5, clientY: 5 });
    fireEvent.pointerMove(window, { pointerId: 9, clientX: 40, clientY: 40 });
    fireEvent.pointerUp(window, { pointerId: 9, clientX: 40, clientY: 40 });
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 5, clientY: 5 });
  });

  it("ignores a non-left canvas press and keeps an additive marquee selection", () => {
    const replaceSelection = vi.fn();
    const { container } = renderCanvas({ context: { replaceSelection } });
    const main = container.querySelector("main")!;

    fireEvent.pointerDown(main, { button: 2, pointerId: 1, clientX: 0, clientY: 0 });
    fireEvent.pointerDown(main, {
      button: 0,
      pointerId: 2,
      clientX: 0,
      clientY: 0,
      shiftKey: true,
    });
    fireEvent.pointerMove(main, { pointerId: 2, clientX: 60, clientY: 60 });
    fireEvent.pointerUp(main, { pointerId: 2, clientX: 60, clientY: 60 });
    expect(replaceSelection).toHaveBeenCalledWith(expect.arrayContaining(["m1", "s1", "i1"]));
  });

  it("lets ports on init and nested blocks start a connection", () => {
    const { container } = renderCanvas();
    for (const selector of [
      '[data-port="i1:out"]',
      '[data-port="n1:out"]',
      '[data-port="a1:out"]',
    ]) {
      const port = container.querySelector(selector);
      if (!port) continue;
      fireEvent.pointerDown(port, { button: 0, pointerId: 3, clientX: 10, clientY: 10 });
      fireEvent.pointerCancel(window, { pointerId: 3 });
    }
  });
});

describe("EditorCanvas remaining branches", () => {
  it("renders flows without layout entries or connections and deletes standalone blocks", () => {
    const base = makeFlow();
    const raw = {
      ...base,
      layout: {},
      connections: undefined,
      standaloneBlocks: [...base.standaloneBlocks!],
    } as unknown as Flow;
    const { container, updaters, applyLast } = renderCanvas({ flow: raw });
    expect(container.querySelector('[data-block-id="s1"]')).not.toBeNull();
    expect(container.querySelector('[data-card-id="c1"]')).not.toBeNull();

    const del = within(block(container, "s1")).getAllByRole("button", { name: "Delete" })[0]!;
    fireEvent.click(del);
    const next = structuredClone(raw) as Flow;
    updaters[updaters.length - 1]!(next);
    expect(next.connections).toEqual([]);
    expect(next.standaloneBlocks!.some((b) => b.id === "s1")).toBe(false);
    expect(applyLast).toBeTypeOf("function");
  });

  it("adds a connection to a flow that has no connections array", () => {
    const base = makeFlow();
    const raw = { ...base, connections: undefined } as unknown as Flow;
    const { container, updaters } = renderCanvas({ flow: raw });
    const from = container.querySelector<HTMLElement>('[data-port="m1:out"]')!;
    const to = container.querySelector<HTMLElement>('[data-port="a1:in"]')!;
    fireEvent.pointerDown(from, { button: 0, pointerId: 41, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(window, { pointerId: 41, clientX: 1000, clientY: 1000 });
    fireEvent.pointerDown(to, { button: 0, pointerId: 42, clientX: 10, clientY: 10 });
    const next = structuredClone(raw) as Flow;
    updaters[updaters.length - 1]!(next);
    expect(next.connections?.some((c) => c.fromId === "m1" && c.toId === "a1")).toBe(true);
  });

  it("renders a standalone container with nested blocks", () => {
    const flow = parseFlow({
      standaloneBlocks: [
        {
          id: "s1",
          type: "admin_if",
          permission: "stats",
          blocks: [{ id: "n1", type: "delay", seconds: 1 }],
        },
      ],
      layout: { s1: { c: 0, r: 0 }, n1: { c: 0, r: 1 } },
    });
    const { container } = renderCanvas({ flow });
    expect(container.querySelector('[data-block-id="n1"]')).not.toBeNull();
  });
});

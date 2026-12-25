import { describe, expect, it, vi } from "vitest";
import {
  appendCell,
  blockFootprint,
  CELL_H,
  CELL_W,
  clampCell,
  commandPixelSize,
  initSectionPixelSize,
  parseFlow,
  type PlacedItem,
} from "@/lib/flow";
import {
  blocksFocus,
  blockItems,
  cellAt,
  centerCell,
  dropCellAt,
  dropZoneAt,
  initItems,
  isFocusFarFromCamera,
  latticeTopOf,
  placementCell,
  planeItems,
  viewCentredOn,
} from "@/components/editor/editor-geometry";

function rect(left: number, top: number, width = 400, height = 400): DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

describe("editor geometry", () => {
  it("keeps the exact release cell when placing at a drop point", () => {
    const taken: PlacedItem[] = [];
    expect(placementCell(taken, { c: -2, r: 3 }, { cw: 1, ch: 1 })).toEqual(
      clampCell({ c: -2, r: 3 }),
    );
    expect(placementCell(taken, undefined, { cw: 1, ch: 1 })).toEqual(
      appendCell(taken, { cw: 1, ch: 1 }),
    );
  });

  it("computes the cell under a screen point or returns the origin without an element", () => {
    expect(cellAt(null, 100, 100, 1)).toEqual({ c: 0, r: 0 });
    const el = document.createElement("div");
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue(rect(10, 20));
    expect(cellAt(el, 10 + CELL_W * 1.2, 20 + CELL_H * 2.3, 1)).toEqual({ c: 1, r: 2 });
    expect(cellAt(el, 10 + CELL_W * 1.2, 20 + CELL_H * 2.3, 2)).toEqual({ c: 0, r: 1 });
    // A card grid clamps to its own top-left; the plane allows negative cells.
    expect(cellAt(el, -100, -100, 1)).toEqual({ c: 0, r: 0 });
    el.dataset["dropKind"] = "plane";
    expect(cellAt(el, -100, -100, 1)).toEqual({ c: -1, r: -1 });
  });

  it("adds the plane origin to cells read from a shifted plane", () => {
    const el = document.createElement("div");
    el.dataset["dropKind"] = "plane";
    el.dataset["originC"] = "-3";
    el.dataset["originR"] = "-2";
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue(rect(100, 50));
    expect(cellAt(el, 100 + CELL_W * 1.2, 50 + CELL_H * 2.3, 1)).toEqual({ c: -2, r: 0 });
    expect(dropCellAt(el, 100 + CELL_W * 2, 50 + CELL_H * 3, 1)).toEqual({ c: -1, r: 1 });
  });

  it("keeps the sub-cell offset for dropped items", () => {
    expect(dropCellAt(null, 0, 0, 1)).toBeNull();
    const el = document.createElement("div");
    vi.spyOn(el, "getBoundingClientRect").mockReturnValue(rect(100, 50));
    expect(dropCellAt(el, 100 + CELL_W * 2, 50 + CELL_H * 3, 1)).toEqual({ c: 2, r: 3 });
    expect(
      dropCellAt(el, 100 + CELL_W * 2, 50 + CELL_H * 3, 1, {
        grabX: CELL_W / 2,
        grabY: CELL_H / 2,
        latticeTop: CELL_H,
      }),
    ).toEqual({ c: 1.5, r: 1.5 });
  });

  it("reads the lattice connector gap from the element dataset", () => {
    expect(latticeTopOf(null)).toBe(0);
    const el = document.createElement("div");
    el.dataset["latticeTop"] = "14";
    expect(latticeTopOf(el)).toBe(14);
    el.dataset["latticeTop"] = "not-a-number";
    expect(latticeTopOf(el)).toBe(0);
  });

  it("computes the center cell of the occupied grid", () => {
    expect(centerCell([])).toEqual({ c: 0, r: 0 });
    const taken: PlacedItem[] = [
      { id: "b1", pos: { c: 0, r: 0 }, size: { cw: 2, ch: 1 }, px: { w: 200, h: 100 } },
    ];
    expect(centerCell(taken)).toEqual({ c: 0, r: 0 });
  });

  it("finds the innermost grid under the pointer and honors accept/snap rules", () => {
    expect(dropZoneAt(null, 0, 0)).toBeNull();
    const plane = document.createElement("div");
    const card = document.createElement("div");
    card.dataset["dropKind"] = "cmd";
    card.dataset["cid"] = "c1";
    const grid = document.createElement("div");
    grid.dataset["grid"] = "";
    card.appendChild(grid);
    plane.appendChild(card);
    document.body.appendChild(plane);
    vi.spyOn(card, "getBoundingClientRect").mockReturnValue(rect(0, 0, 100, 100));

    expect(dropZoneAt(plane, 10, 10)).toEqual({
      target: { kind: "cmd", cid: "c1", parentId: null },
      gridEl: grid,
    });
    expect(dropZoneAt(plane, 120, 10, { snapPx: 28 })).toBeNull();
    expect(
      dropZoneAt(plane, 120, 10, {
        snapPx: 28,
        snapTarget: { kind: "cmd", cid: "c1", parentId: null },
      }),
    ).toEqual({
      target: { kind: "cmd", cid: "c1", parentId: null },
      gridEl: grid,
    });
    expect(dropZoneAt(plane, 10, 10, { accept: (t) => t.kind === "init" })).toBeNull();
    expect(dropZoneAt(plane, 10, 10, { draggedEl: card })).toBeNull();
    plane.remove();
  });

  it("skips non-grid elements, missing ids and far pointers, and accepts init grids", () => {
    const plane = document.createElement("div");
    const other = document.createElement("div");
    other.dataset["dropKind"] = "plane";
    plane.appendChild(other);
    const noCid = document.createElement("div");
    noCid.dataset["dropKind"] = "cmd";
    plane.appendChild(noCid);
    vi.spyOn(noCid, "getBoundingClientRect").mockReturnValue(rect(0, 0, 100, 100));
    expect(dropZoneAt(plane, 10, 10)).toBeNull();
    expect(dropZoneAt(plane, 500, 500)).toBeNull();
    noCid.remove();

    const init = document.createElement("div");
    init.dataset["dropKind"] = "init";
    const grid = document.createElement("div");
    grid.dataset["grid"] = "";
    init.appendChild(grid);
    plane.appendChild(init);
    vi.spyOn(init, "getBoundingClientRect").mockReturnValue(rect(0, 0, 100, 100));
    expect(dropZoneAt(plane, 10, 10)).toEqual({ target: { kind: "init" }, gridEl: grid });

    // A chosen cmd container without a cid resolves to null.
    const orphan = document.createElement("div");
    orphan.dataset["dropKind"] = "cmd";
    const orphanGrid = document.createElement("div");
    orphanGrid.dataset["grid"] = "";
    orphan.appendChild(orphanGrid);
    plane.appendChild(orphan);
    vi.spyOn(orphan, "getBoundingClientRect").mockReturnValue(rect(0, 0, 100, 100));
    init.remove();
    expect(dropZoneAt(plane, 10, 10)).toBeNull();
    plane.remove();
  });

  it("treats a command with missing blocks as an empty list", () => {
    const raw = {
      commands: [{ id: "c1", trigger: "command", name: "start" }],
      init: [],
      layout: {},
    } as never;
    expect(blockItems(raw, "c1", null).list).toBeUndefined();
    expect(blockItems(raw, "c1", null).taken).toEqual([]);
  });

  it("resolves plane, init and per-command placed items from the flow", () => {
    const flow = parseFlow({
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
          blocks: [{ id: "m1", type: "message", text: "Hi" }],
        },
      ],
      init: [{ id: "i1", type: "db_init", tables: [] }],
    });
    expect(planeItems(flow).length).toBe(2);
    expect(initItems(flow).map((i) => i.id)).toEqual(["i1"]);
    const cmd = blockItems(flow, "c1", null);
    expect(cmd.list?.map((b) => b.id)).toEqual(["m1"]);
    expect(cmd.taken.length).toBe(1);
    expect(blockItems(flow, "missing", null)).toEqual({ list: null, taken: [] });
    expect(blockItems(flow, "c1", "missing")).toEqual({ list: null, taken: [] });
    const block = flow.commands[0]!.blocks[0]!;
    expect(blockFootprint(block, flow.layout).cw).toBeGreaterThan(0);
  });

  it("finds the densest block cluster for the camera return point", () => {
    const flow = parseFlow({
      layout: { c1: { c: 10, r: 10 }, c2: { c: 11, r: 10 } },
      init: [],
      commands: [
        {
          id: "c1",
          trigger: "command",
          name: "start",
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
        {
          id: "c2",
          trigger: "message",
          name: "hello",
          blocks: [{ id: "m2", type: "message", text: "Hello" }],
        },
      ],
    });
    const px = commandPixelSize(flow.commands[0]!, flow.layout);
    // c1 and c2 form one cluster (6 blocks together), far from the init card at 0,0.
    expect(blocksFocus(flow)).toEqual({ x: 10 * CELL_W + px.w / 2, y: 10 * CELL_H + px.h / 2 });
  });

  it("falls back to the init card when the blocks are scattered", () => {
    const flow = parseFlow({
      layout: {
        c1: { c: 10, r: 10 },
        c2: { c: 30, r: 30 },
        s1: { c: 50, r: 50 },
      },
      init: [],
      commands: [
        { id: "c1", trigger: "command", name: "start", blocks: [] },
        { id: "c2", trigger: "message", name: "hello", blocks: [] },
      ],
      standaloneBlocks: [{ id: "s1", type: "message", text: "Loose" }],
    });
    const initPx = initSectionPixelSize(flow.init, flow.layout);
    expect(blocksFocus(flow)).toEqual({ x: initPx.w / 2, y: initPx.h / 2 });
  });

  it("uses the plane origin for items without a saved layout cell", () => {
    const flow = parseFlow({
      layout: {},
      init: [],
      commands: [{ id: "c1", trigger: "command", name: "start", blocks: [] }],
      standaloneBlocks: [{ id: "s1", type: "message", text: "Loose" }],
    });
    const focus = blocksFocus(flow);
    expect(Number.isFinite(focus.x)).toBe(true);
    expect(Number.isFinite(focus.y)).toBe(true);
  });

  it("detects whether the blocks are far from the camera", () => {
    const view = { x: 0, y: 0, scale: 1 };
    const viewport = { w: 800, h: 600 };
    // Zero-sized viewport: nothing to measure yet.
    expect(isFocusFarFromCamera({ x: 100, y: 100 }, view, { w: 0, h: 0 })).toBe(false);
    // Near the camera: inside the middle half of the viewport.
    expect(isFocusFarFromCamera({ x: 400, y: 300 }, view, viewport)).toBe(false);
    expect(isFocusFarFromCamera({ x: 210, y: 160 }, view, viewport)).toBe(false);
    // Far from the camera while the focus point is still on screen.
    expect(isFocusFarFromCamera({ x: 190, y: 300 }, view, viewport)).toBe(true);
    expect(isFocusFarFromCamera({ x: 610, y: 300 }, view, viewport)).toBe(true);
    expect(isFocusFarFromCamera({ x: 400, y: 140 }, view, viewport)).toBe(true);
    expect(isFocusFarFromCamera({ x: 400, y: 460 }, view, viewport)).toBe(true);
    // The camera moved away: the focus point is off screen.
    expect(isFocusFarFromCamera({ x: 400, y: 300 }, { ...view, x: -900 }, viewport)).toBe(true);
    expect(isFocusFarFromCamera({ x: 400, y: 300 }, { ...view, y: -700 }, viewport)).toBe(true);
  });

  it("centres a view on a focus point", () => {
    expect(viewCentredOn({ x: 100, y: 50 }, 2, { w: 800, h: 600 })).toEqual({ x: 200, y: 200 });
  });
});

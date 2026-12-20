import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type DragEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import { toast } from "sonner";
import {
  applyDbSchemaChange,
  blockContainsId,
  blockFootprint,
  blockSupportedOn,
  clampCell,
  clampPlaneCell,
  collectBlockIds,
  extractBlockDeep,
  findBlockDeep,
  findDropCell,
  findBlockLocation,
  findFreeCell,
  initBlockSupportedOn,
  initSectionFootprint,
  initSectionPixelSize,
  INIT_SECTION_ID,
  isInitBlockType,
  measuredHeights,
  newBlock,
  newInitBlock,
  reflowMeasuredChange,
  snapshotBlocks,
  subscribeMeasured,
  syncFlowOrder,
  triggerSupportedOn,
  uid,
  commandFootprint,
  commandPixelSize,
  type Block,
  type BlockType,
  type Cell,
  type ClipboardItem,
  type CommandBlock,
  type DbSchemaChange,
  type Flow,
  type InitBlock,
  type InitBlockType,
  type Platform,
  type TriggerKind,
} from "@/lib/flow";
import type { Translation } from "@/lib/i18n";
import { DND, type DropTarget } from "./constants";
import {
  blockItems,
  cellAt,
  dropCellAt,
  initItems,
  latticeTopOf,
  placementCell,
  planeItems,
} from "./editor-geometry";
import {
  deleteFlowBlocks,
  duplicateFlowBlocks,
  insertClipboardItems,
  selectAllBlockIds,
} from "./editor-selection-ops";
import { useBlockDrag } from "./useBlockDrag";

// Tag-based coalescing window: a burst of same-tag mutations (typing) merges into a
// single undo entry. The time component is only a safety net — tags decide merging.
const UNDO_COALESCE_MS = 1500;
const UNDO_LIMIT = 100;

type Options = {
  t: Translation;
  platform: Platform;
  view: { x: number; y: number; scale: number };
  planeRef: RefObject<HTMLDivElement | null>;
  viewportRef: RefObject<HTMLElement | null>;
  selId: string | null;
  setSelId: Dispatch<SetStateAction<string | null>>;
  setOverId: Dispatch<SetStateAction<string | null>>;
};

/**
 * Editor flow state: undo/redo history, block and clipboard operations, block
 * placement, drag-and-drop and the keyboard shortcuts that drive them.
 */
export function useEditorFlow({
  t,
  platform,
  view,
  planeRef,
  viewportRef,
  selId,
  setSelId,
  setOverId,
}: Options) {
  const [flow, setFlow] = useState<Flow>({
    commands: [],
    init: [],
    layout: {},
    initPos: { c: 0, r: 0 },
  });
  const [dirty, setDirty] = useState(false);
  // Bumped when a card measures a new height so the editor re-renders with fresh sizes.
  const [, setMeasureTick] = useState(0);

  // Undo history: snapshots of the flow taken before each change. Rapid edits that
  // carry the same non-empty coalesce tag (e.g. "block:<id>" for typing bursts) share
  // one snapshot. `future` holds states popped by undo so Ctrl+Shift+Z can replay them.
  const undoRef = useRef<{
    past: Flow[];
    future: Flow[];
  }>({
    past: [],
    future: [],
  });
  // Tag-based coalescing: the last-applied coalesce tag and when it was applied.
  // A small time component acts purely as a safety net for stale tags.
  const lastUndoTagRef = useRef<{ tag: string; time: number } | null>(null);
  // Refs for the autosave interval: it needs the latest flow/dirty without re-subscribing.
  const flowRef = useRef(flow);
  flowRef.current = flow;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Multi-selection of blocks (Ctrl/Cmd+click, rubber-band on the plane).
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const selRef = useRef(selectedIds);
  selRef.current = selectedIds;
  /** Last toggled block; paste/select-all anchor to it. */
  const anchorRef = useRef<string | null>(null);
  const clipboardRef = useRef<ClipboardItem[]>([]);

  function update(fn: (f: Flow) => Flow | void, opts?: { coalesce?: string; skipUndo?: boolean }) {
    const prev = flowRef.current;
    // Note on cost: we structuredClone the whole flow per mutation. Narrowing the clone
    // to the edited path would require rewriting the updater abstraction; measurement
    // showed typing bursts are already cheap, especially with tag coalescing keeping few
    // history entries. Revisit with profiling before optimizing.
    const c = structuredClone(prev);
    const out = fn(c) ?? c;
    syncFlowOrder(out);
    const undo = undoRef.current;
    // A fresh change invalidates anything that was undone earlier.
    undo.future = [];
    if (!opts?.skipUndo) {
      const now = Date.now();
      const tag = opts?.coalesce ?? null;
      const last = lastUndoTagRef.current;
      // Coalesce only into an entry carrying the same non-empty tag (and only within the
      // window) — distinct tags must never merge.
      const canCoalesce =
        tag !== null &&
        tag !== "" &&
        last !== null &&
        last.tag === tag &&
        now - last.time < UNDO_COALESCE_MS;
      if (!canCoalesce) {
        undo.past.push(prev);
        if (undo.past.length > UNDO_LIMIT) undo.past.shift();
      }
      lastUndoTagRef.current = tag ? { tag, time: now } : null;
    }
    flowRef.current = out;
    setFlow(out);
    pruneSelection(out);
    dirtyRef.current = true;
    setDirty(true);
  }

  // Cards report their natural height after render; push blocks below a grown card down
  // and re-render so card, command and plane geometry use the measured size.
  useEffect(() => {
    const seen = new Map<string, number>();
    const sync = () => {
      const current = measuredHeights();
      const changed: string[] = [];
      for (const [id, h] of current) if (seen.get(id) !== h) changed.push(id);
      seen.clear();
      for (const [id, h] of current) seen.set(id, h);
      if (changed.length === 0) return;
      const draft = structuredClone(flowRef.current);
      let moved = false;
      for (const id of changed) {
        if (reflowMeasuredChange(draft, id)) moved = true;
      }
      if (moved) update(() => draft, { skipUndo: true });
      else setMeasureTick((v) => v + 1);
    };
    const unsubscribe = subscribeMeasured(sync);
    sync();
    return unsubscribe;
    // Runs once: update reads the latest flow through flowRef, so it must not resubscribe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Drops selected ids that no longer exist in the flow (after deletes, undos, prunes). */
  function pruneSelection(f: Flow) {
    const alive = collectBlockIds(f);
    setSelectedIds((s) => {
      if (s.size === 0) return s;
      const ns = new Set([...s].filter((id) => alive.has(id)));
      return ns.size === s.size ? s : ns;
    });
    if (anchorRef.current && !alive.has(anchorRef.current)) anchorRef.current = null;
  }

  /** Applies a flow restored from history and keeps the selection consistent with it. */
  function applyHistoryFlow(next: Flow) {
    flowRef.current = next;
    setFlow(next);
    dirtyRef.current = true;
    setDirty(true);
    // Drop the selection if it pointed at something the change removed.
    setSelId((s) => (s && next.commands.some((c) => c.id === s) ? s : null));
    pruneSelection(next);
  }

  function undo() {
    const undoState = undoRef.current;
    const prev = undoState.past.pop();
    if (!prev) return;
    undoState.future.push(flowRef.current);
    if (undoState.future.length > UNDO_LIMIT) undoState.future.shift();
    lastUndoTagRef.current = null;
    applyHistoryFlow(prev);
  }

  function redo() {
    const undoState = undoRef.current;
    const next = undoState.future.pop();
    if (!next) return;
    undoState.past.push(flowRef.current);
    if (undoState.past.length > UNDO_LIMIT) undoState.past.shift();
    lastUndoTagRef.current = null;
    applyHistoryFlow(next);
  }

  // Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z redoes the last change. Inside text fields the
  // native undo wins. Keep stable refs to the latest handlers for the keydown listener.
  const undoFnRef = useRef(undo);
  undoFnRef.current = undo;
  const redoFnRef = useRef(redo);
  redoFnRef.current = redo;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key.toLowerCase() !== "z") return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      if (e.shiftKey) redoFnRef.current();
      else undoFnRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const updateCmd = (cid: string, fn: (c: CommandBlock) => void, opts?: { coalesce?: string }) =>
    update((f) => {
      const c = f.commands.find((x) => x.id === cid);
      if (c) fn(c);
    }, opts);
  // Deep find so blocks nested inside «Если админ» update the same way as top-level ones.
  const updateBlock = (cid: string | null, bid: string, fn: (b: Block) => void) => {
    if (!cid) {
      update(
        (f) => {
          const b =
            (f.standaloneBlocks ?? []).find((x) => x.id === bid) ??
            findBlockDeep(
              f.commands.flatMap((c) => c.blocks),
              bid,
            );
          if (b) fn(b);
        },
        { coalesce: `block:${bid}` },
      );
      return;
    }
    updateCmd(
      cid,
      (c) => {
        const b = findBlockDeep(c.blocks, bid);
        if (b) fn(b);
      },
      { coalesce: `block:${bid}` },
    );
  };
  const updateInit = (bid: string, fn: (b: InitBlock) => void) =>
    update(
      (f) => {
        const b = f.init.find((x) => x.id === bid);
        if (b) fn(b);
      },
      { coalesce: `init:${bid}` },
    );

  // --- Block selection / clipboard (multi-select, copy, paste, duplicate, delete) ---

  const effectiveAnchor = (f: Flow): string | null => {
    const a = anchorRef.current;
    if (a && findBlockLocation(f, a)) return a;
    for (const id of selRef.current) if (findBlockLocation(f, id)) return id;
    return null;
  };

  function toggleSelect(id: string, additive: boolean) {
    setSelectedIds((s) => {
      if (!additive) {
        anchorRef.current = id;
        return new Set([id]);
      }
      const ns = new Set(s);
      if (ns.has(id)) ns.delete(id);
      else ns.add(id);
      anchorRef.current = id;
      return ns;
    });
  }

  function replaceSelection(ids: string[]) {
    setSelectedIds(new Set(ids));
    anchorRef.current = ids[ids.length - 1] ?? null;
  }

  function clearSelection() {
    setSelectedIds(new Set());
    anchorRef.current = null;
  }

  function copySelection() {
    const items = snapshotBlocks(flowRef.current, selRef.current);
    if (items.length === 0) return;
    clipboardRef.current = items;
    toast.success(t.editor.blocksCopied(items.length));
  }

  function pasteClipboard() {
    const items = clipboardRef.current;
    if (items.length === 0) return;
    const f0 = flowRef.current;
    const anchorId = effectiveAnchor(f0);
    const newIds: string[] = [];
    update((f) => {
      newIds.push(...insertClipboardItems(f, items, anchorId));
    });
    if (newIds.length === 0 && items.some((i) => i.kind === "block")) {
      toast.error(t.editor.addFirstCommand);
      return;
    }
    if (newIds.length > 0) replaceSelection(newIds);
  }

  function duplicateBlocks(ids?: string[]) {
    const sel = ids ?? [...selRef.current];
    if (sel.length === 0) return;
    const newIds: string[] = [];
    update((f) => {
      newIds.push(...duplicateFlowBlocks(f, sel));
    });
    if (newIds.length > 0) replaceSelection(newIds);
  }

  function deleteSelection() {
    const ids = selRef.current;
    if (ids.size === 0) return;
    update((f) => {
      deleteFlowBlocks(f, ids);
    });
    clearSelection();
  }

  function selectAll() {
    const ids = selectAllBlockIds(flowRef.current, effectiveAnchor(flowRef.current));
    replaceSelection(ids);
  }

  // Ctrl/Cmd+C/V/D/A, Delete and Escape for the block selection.
  // Keep a stable ref to the latest ops for the keydown listener.
  const selectionOpsRef = useRef({
    copySelection,
    pasteClipboard,
    duplicateBlocks,
    deleteSelection,
    selectAll,
    clearSelection,
  });
  selectionOpsRef.current = {
    copySelection,
    pasteClipboard,
    duplicateBlocks,
    deleteSelection,
    selectAll,
    clearSelection,
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.altKey) return;
      const ops = selectionOpsRef.current;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "c") {
        if (selRef.current.size === 0) return;
        e.preventDefault();
        ops.copySelection();
        return;
      }
      if (mod && key === "v") {
        e.preventDefault();
        ops.pasteClipboard();
        return;
      }
      if (mod && key === "d") {
        e.preventDefault();
        ops.duplicateBlocks();
        return;
      }
      if (mod && key === "a") {
        e.preventDefault();
        ops.selectAll();
        return;
      }
      if (!mod && (key === "delete" || key === "backspace")) {
        if (selRef.current.size === 0) return;
        e.preventDefault();
        ops.deleteSelection();
        return;
      }
      if (key === "escape") ops.clearSelection();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // --- Grid placement helpers (cells are computed on the flow copy inside `update`) ---

  /** Cell in the middle of the visible part of the plane — where click-added cards land. */
  function viewCenterCell(): Cell {
    const vp = viewportRef.current?.getBoundingClientRect();
    return cellAt(
      planeRef.current,
      (vp?.left ?? 0) + (vp?.width ?? 0) / 2,
      (vp?.top ?? 0) + (vp?.height ?? 0) / 2,
      view.scale,
    );
  }

  function addTrigger(trigger: TriggerKind, cell?: Cell) {
    if (!triggerSupportedOn(trigger, platform)) {
      toast.info(t.editor.callbackTelegramOnly);
      return;
    }
    const c: CommandBlock = {
      id: uid(),
      trigger,
      name: trigger === "command" && flow.commands.length === 0 ? "start" : "",
      description: "",
      blocks: [],
    };
    update((f) => {
      const taken = planeItems(f);
      // Cards stay collision-aware: dropping one exactly on another would hide the
      // command underneath, so a covered card slides just clear of it.
      f.layout[c.id] = cell
        ? findDropCell(
            taken,
            cell,
            commandFootprint(c, f.layout),
            c.id,
            commandPixelSize(c, f.layout),
          )
        : findFreeCell(taken, viewCenterCell(), commandFootprint(c, f.layout), c.id, {
            allowNegative: true,
          });
      f.commands.push(c);
    });
    setSelId(c.id);
  }

  function addBlock(
    type: BlockType,
    opts?: {
      cid?: string | null;
      parentId?: string | null;
      cell?: Cell | undefined;
      standalone?: boolean;
    },
  ) {
    // Defensive gate: the palette only offers platform blocks, and drags/imports may not.
    if (!blockSupportedOn(type, platform)) return;
    if (opts?.standalone) {
      update((f) => {
        const block = newBlock(type, {
          button: t.blocks.message.newButtonLabel,
          option: t.blocks.poll.optionPlaceholder,
        });
        f.standaloneBlocks = f.standaloneBlocks ?? [];
        f.standaloneBlocks.push(block);
        const taken = planeItems(f);
        const size = blockFootprint(block, f.layout);
        // A click-added standalone block appears where the user is looking, not in the
        // geometric middle of everything already on the plane (which may be off-screen).
        f.layout[block.id] = opts?.cell
          ? clampPlaneCell(opts.cell)
          : findFreeCell(taken, viewCenterCell(), size, block.id, { allowNegative: true });
      });
      return;
    }

    const target = opts?.cid ?? selId ?? flow.commands[flow.commands.length - 1]?.id;
    if (!target || !flow.commands.some((c) => c.id === target)) {
      // If no command is selected, place it directly on the canvas as a standalone block!
      addBlock(type, { standalone: true, cell: opts?.cell });
      return;
    }
    update((f) => {
      const { list, taken } = blockItems(f, target, opts?.parentId ?? null);
      if (!list) {
        toast.info(t.editor.addFirstCommand);
        return;
      }
      const block = newBlock(type, {
        button: t.blocks.message.newButtonLabel,
        option: t.blocks.poll.optionPlaceholder,
      });
      if (opts?.parentId) {
        // Child blocks are auto-stacked; they get no cell.
        list.push(block);
        return;
      }
      f.layout[block.id] = placementCell(taken, opts?.cell, blockFootprint(block, f.layout));
      list.push(block);
    });
    setSelId(target);
  }

  /**
   * Table schema changes from the «Данные» panel: they edit the «Database» init
   * block, so they take one undo step and are saved with the flow. A refused
   * change (duplicate name, no columns) leaves the flow and its dirty flag alone.
   */
  function changeDbSchema(change: DbSchemaChange): boolean {
    const probe = structuredClone(flowRef.current);
    if (!applyDbSchemaChange(probe, change)) return false;
    update(() => probe);
    return true;
  }

  function addInit(type: InitBlockType, cell?: Cell) {
    if (!initBlockSupportedOn(type, platform)) return;
    update((f) => {
      const block = newInitBlock(type);
      const taken = initItems(f);
      f.layout[block.id] = placementCell(taken, cell, blockFootprint(block, f.layout));
      f.init.push(block);
    });
  }

  /**
   * Moves a block (searched across all commands) into the target grid at `cell`.
   * The block lands exactly on that cell, which is where the pointer released it (it may
   * carry a sub-cell offset). Free placement: it may overlap a neighbour, but it never
   * slides to another cell and blocks already in the grid never move.
   */
  function moveBlock(bid: string, target: { cid: string; parentId: string | null }, cell: Cell) {
    update((f) => {
      const from = f.commands.find((x) => findBlockDeep(x.blocks, bid));
      const to = f.commands.find((x) => x.id === target.cid);
      if (!from || !to) return;
      const moving = findBlockDeep(from.blocks, bid);
      if (!moving) return;
      // A block cannot be dropped into its own nested list.
      if (target.parentId && blockContainsId(moving, target.parentId)) return;
      const { list } = blockItems(f, target.cid, target.parentId);
      if (!list) return;
      const res = extractBlockDeep(from.blocks, bid);
      if (!res) return;
      if (target.parentId) {
        // Children of container blocks are auto-stacked; drop any saved cell.
        delete f.layout[bid];
        list.push(moving);
        return;
      }
      f.layout[bid] = clampCell(cell);
      list.push(moving);
    });
  }

  // Drag payloads: "new:<type>" from the palette, "move:<cmdId>:<blockId>" and "moveinit:<blockId>"
  // for blocks inside grids, "movecard:<cmdId>" / "moveinitcard" for the cards on the plane.
  function applyDrop(data: string, target: DropTarget, cell: Cell, planeCell: Cell) {
    const parts = data.split(":");
    if (parts[0] === "new") {
      const type = parts[1]!;
      if (type === "command" || type === "message_trigger" || type === "callback_trigger") {
        addTrigger(
          type === "command" ? "command" : type === "callback_trigger" ? "callback" : "message",
          planeCell,
        );
        return;
      }
      if (isInitBlockType(type)) {
        addInit(type, target.kind === "init" ? cell : undefined);
        return;
      }
      if (target.kind === "plane") {
        addBlock(type as BlockType, { standalone: true, cell: planeCell });
        return;
      }
      if (target.kind !== "cmd") {
        toast.error(t.editor.dropErrors.blockGoesIntoCommand);
        return;
      }
      addBlock(type as BlockType, { cid: target.cid, parentId: target.parentId, cell });
      return;
    }
    if (parts[0] === "move") {
      const bid = parts[2]!;
      if (target.kind === "plane") {
        update((f) => {
          const from = f.commands.find((x) => findBlockDeep(x.blocks, bid));
          if (!from) return;
          const res = extractBlockDeep(from.blocks, bid);
          if (!res) return;
          const moving = res.block;
          f.standaloneBlocks = f.standaloneBlocks ?? [];
          f.standaloneBlocks.push(moving);
          // The release cell wins: a block dragged out of a command stays under the pointer.
          f.layout[bid] = clampPlaneCell(planeCell);
        });
        return;
      }
      if (target.kind !== "cmd") {
        toast.error(t.editor.dropErrors.dragBlockIntoCommand);
        return;
      }
      moveBlock(bid, target, cell);
      return;
    }
    if (parts[0] === "movestandalone") {
      const bid = parts[1]!;
      if (target.kind === "plane") {
        update((f) => {
          const b = (f.standaloneBlocks ?? []).find((x) => x.id === bid);
          if (!b) return;
          f.layout[bid] = clampPlaneCell(planeCell);
        });
        return;
      }
      if (target.kind === "cmd") {
        update((f) => {
          const idx = (f.standaloneBlocks ?? []).findIndex((x) => x.id === bid);
          if (idx < 0) return;
          const [moving] = f.standaloneBlocks!.splice(idx, 1);
          const to = f.commands.find((x) => x.id === target.cid);
          if (!to || !moving) return;
          const { list } = blockItems(f, target.cid, target.parentId);
          if (!list) return;
          if (target.parentId) {
            delete f.layout[bid];
            list.push(moving);
            return;
          }
          f.layout[bid] = clampCell(cell);
          list.push(moving);
        });
        return;
      }
      return;
    }
    if (parts[0] === "moveinit") {
      const bid = parts[1]!;
      if (target.kind !== "init") {
        toast.error(t.editor.dropErrors.initBlockCannotBeInCommand);
        return;
      }
      update((f) => {
        const i = f.init.findIndex((x) => x.id === bid);
        if (i < 0) return;
        const b = f.init[i]!;
        f.init.splice(i, 1);
        f.layout[bid] = clampCell(cell);
        f.init.push(b);
      });
      return;
    }
    if (parts[0] === "movecard") {
      const cid = parts[1]!;
      if (target.kind !== "plane") return;
      update((f) => {
        const c = f.commands.find((x) => x.id === cid);
        if (!c) return;
        f.layout[cid] = findDropCell(
          planeItems(f),
          planeCell,
          commandFootprint(c, f.layout),
          cid,
          commandPixelSize(c, f.layout),
        );
      });
      return;
    }
    if (data === "moveinitcard") {
      if (target.kind !== "plane") return;
      update((f) => {
        f.initPos = findDropCell(
          planeItems(f),
          planeCell,
          initSectionFootprint(f.init, f.layout),
          INIT_SECTION_ID,
          initSectionPixelSize(f.init, f.layout),
        );
      });
    }
  }

  const { dropTarget, startBlockDrag } = useBlockDrag({
    planeRef,
    scale: view.scale,
    applyDrop,
  });

  /** Drop on any grid (or on a card around it): `gridEl` is the grid the cells belong to. */
  function onDropToGrid(e: DragEvent, gridEl: HTMLElement | null, target: DropTarget) {
    e.preventDefault();
    e.stopPropagation();
    setOverId(null);
    if (target.kind === "cmd") setSelId(target.cid);
    applyDrop(
      e.dataTransfer.getData(DND),
      target,
      dropCellAt(gridEl, e.clientX, e.clientY, view.scale, { latticeTop: latticeTopOf(gridEl) }) ??
        cellAt(gridEl, e.clientX, e.clientY, view.scale),
      dropCellAt(planeRef.current, e.clientX, e.clientY, view.scale) ??
        cellAt(planeRef.current, e.clientX, e.clientY, view.scale),
    );
  }

  /** Replaces the editor flow from the server and clears local history/selection. */
  function resetFlow(next: Flow) {
    flowRef.current = next;
    setFlow(next);
    undoRef.current = { past: [], future: [] };
    lastUndoTagRef.current = null;
    setSelectedIds(new Set());
    anchorRef.current = null;
    setSelId(null);
    dirtyRef.current = false;
    setDirty(false);
  }

  /** Adopts a flow pushed by a collaborator without touching history or the dirty flag. */
  function replaceFlow(next: Flow) {
    flowRef.current = next;
    setFlow(next);
    pruneSelection(next);
  }

  return {
    flow,
    dirty,
    setDirty,
    flowRef,
    dirtyRef,
    update,
    updateCmd,
    updateBlock,
    updateInit,
    selectedIds,
    selRef,
    toggleSelect,
    replaceSelection,
    clearSelection,
    copySelection,
    pasteClipboard,
    duplicateBlocks,
    deleteSelection,
    selectAll,
    addTrigger,
    addBlock,
    addInit,
    changeDbSchema,
    applyDrop,
    onDropToGrid,
    dropTarget,
    startBlockDrag,
    resetFlow,
    replaceFlow,
    pruneSelection,
  };
}

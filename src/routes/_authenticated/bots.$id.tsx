import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { downloadBotCode, getBot, saveBotFlow, type CodeStyle } from "@/lib/bots";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MailButton } from "@/components/MailButton";
import { useTranslation } from "@/lib/i18n";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  blockContainsId,
  blockFootprint,
  blockPixelSize,
  blockSupportedOn,
  CARD_FOOTER_H,
  CARD_HEADER_H,
  CELL_H,
  CELL_W,
  commandFootprint,
  commandPixelSize,
  extractBlockDeep,
  findBlockDeep,
  findFreeCell,
  isContainerBlock,
  gridExtent,
  gridPixelSize,
  INIT_HEADER_H,
  initBlockSupportedOn,
  initSectionFootprint,
  initSectionPixelSize,
  isInitBlockType,
  MAX_TRIGGER_TEXT,
  nestedBlocks,
  newBlock,
  newInitBlock,
  normalizeCommand,
  parseFlow,
  placedItems,
  syncFlowOrder,
  uid,
  type Block,
  type BlockType,
  type Cell,
  type CommandBlock,
  type Flow,
  type InitBlock,
  type InitBlockType,
  type PlacedItem,
  type Platform,
  type TriggerKind,
} from "@/lib/flow";
import { DND, MAX_ZOOM, MIN_ZOOM, type DropTarget } from "@/components/editor/constants";
import {
  flowProblem,
  getBlockGroupLabels,
  getBlockMeta,
  getInitMeta,
  getTriggerMeta,
  type BlockGroup,
} from "@/components/editor/meta";
import {
  EditorContext,
  type EditorBot,
  type EditorContextValue,
} from "@/components/editor/EditorContext";
import { EditorCanvas } from "@/components/editor/EditorCanvas";
import { EditorPalette } from "@/components/editor/EditorPalette";
import { EditorSidebar } from "@/components/editor/EditorSidebar";

export const Route = createFileRoute("/_authenticated/bots/$id")({
  head: () => ({
    meta: [
      { title: "BotForge" },
      { property: "og:title", content: "BotForge" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Editor,
});

function Editor() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const { t } = useTranslation();
  const INIT_META = getInitMeta(t);
  const BLOCK_META = getBlockMeta(t);
  const BLOCK_GROUP_LABELS = getBlockGroupLabels(t);
  const TRIGGER_META = getTriggerMeta(t);
  const blockMeta = (b: Block | InitBlock) =>
    BLOCK_META.find((m) => m.type === b.type) ?? INIT_META.find((m) => m.type === b.type)!;
  const triggerMeta = (tr: TriggerKind) => TRIGGER_META.find((m) => m.trigger === tr)!;
  const bot = useQuery({
    queryKey: ["bot", id],
    queryFn: () => getBot({ data: { id } }),
  });

  const [flow, setFlow] = useState<Flow>({
    commands: [],
    init: [],
    layout: {},
    initPos: { c: 0, r: 0 },
  });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // Undo history: snapshots of the flow taken before each change. Rapid edits of the
  // same block (typing) share one snapshot via a coalesce key + time window.
  const undoRef = useRef<{ past: Flow[]; lastKey: string | null; lastTime: number }>({
    past: [],
    lastKey: null,
    lastTime: 0,
  });
  // Refs for the autosave interval: it needs the latest flow/dirty without re-subscribing.
  const flowRef = useRef(flow);
  flowRef.current = flow;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const autoSavingRef = useRef(false);
  const lastAutoErrorRef = useRef<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  // Canvas camera: wheel zooms toward the cursor, holding the wheel (middle-drag) pans.
  const viewportRef = useRef<HTMLElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ id: number; fromX: number; fromY: number; x: number; y: number } | null>(
    null,
  );
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });

  // Re-runs when the editor canvas mounts (it renders only after the bot loads).
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      setView((v) => {
        const scale = Math.min(
          MAX_ZOOM,
          Math.max(MIN_ZOOM, v.scale * Math.exp(-e.deltaY * 0.0015)),
        );
        return {
          scale,
          x: mx - ((mx - v.x) / v.scale) * scale,
          y: my - ((my - v.y) / v.scale) * scale,
        };
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [bot.data]);

  function startPan(e: ReactPointerEvent<HTMLElement>) {
    // Left button never moves the view; panning is done by holding the mouse wheel.
    if (e.button !== 1) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    panRef.current = { id: e.pointerId, fromX: e.clientX, fromY: e.clientY, x: view.x, y: view.y };
  }

  function movePan(e: ReactPointerEvent<HTMLElement>) {
    const p = panRef.current;
    if (!p || p.id !== e.pointerId) return;
    setView((v) => ({ ...v, x: p.x + e.clientX - p.fromX, y: p.y + e.clientY - p.fromY }));
  }

  function endPan(e: ReactPointerEvent<HTMLElement>) {
    if (panRef.current?.id === e.pointerId) panRef.current = null;
  }

  useEffect(() => {
    if (bot.data) {
      setFlow(parseFlow(bot.data.flow));
      undoRef.current = { past: [], lastKey: null, lastTime: 0 };
    }
  }, [bot.data]);

  const UNDO_COALESCE_MS = 800;
  const UNDO_LIMIT = 100;

  function update(fn: (f: Flow) => Flow | void, opts?: { coalesce?: string; skipUndo?: boolean }) {
    const prev = flowRef.current;
    const c = structuredClone(prev);
    const out = fn(c) ?? c;
    syncFlowOrder(out);
    const undo = undoRef.current;
    if (!opts?.skipUndo) {
      const now = Date.now();
      const key = opts?.coalesce ?? null;
      const canCoalesce =
        key !== null && key === undo.lastKey && now - undo.lastTime < UNDO_COALESCE_MS;
      if (!canCoalesce) {
        undo.past.push(prev);
        if (undo.past.length > UNDO_LIMIT) undo.past.shift();
      }
      undo.lastKey = key;
      undo.lastTime = now;
    }
    flowRef.current = out;
    setFlow(out);
    setDirty(true);
  }

  function undo() {
    const undoState = undoRef.current;
    const prev = undoState.past.pop();
    if (!prev) return;
    undoState.lastKey = null;
    undoState.lastTime = 0;
    flowRef.current = prev;
    setFlow(prev);
    setDirty(true);
    // Drop the selection if it pointed at something the undo removed.
    setSelId((s) => (s && prev.commands.some((c) => c.id === s) ? s : null));
  }

  // Ctrl/Cmd+Z undoes the last change. Inside text fields the native undo wins.
  // Keep a stable ref to the latest `undo` for the keydown listener.
  const undoFnRef = useRef(undo);
  undoFnRef.current = undo;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key.toLowerCase() !== "z" || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      undoFnRef.current();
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
  const updateBlock = (cid: string, bid: string, fn: (b: Block) => void) =>
    updateCmd(
      cid,
      (c) => {
        const b = findBlockDeep(c.blocks, bid);
        if (b) fn(b);
      },
      { coalesce: `block:${bid}` },
    );
  const updateInit = (bid: string, fn: (b: InitBlock) => void) =>
    update(
      (f) => {
        const b = f.init.find((x) => x.id === bid);
        if (b) fn(b);
      },
      { coalesce: `init:${bid}` },
    );

  // --- Grid placement helpers (cells are computed on the flow copy inside `update`) ---

  /** Cell under a screen point for the given grid element. */
  function cellAt(el: HTMLElement | null, clientX: number, clientY: number): Cell {
    if (!el) return { c: 0, r: 0 };
    const rect = el.getBoundingClientRect();
    return {
      c: Math.max(0, Math.round((clientX - rect.left) / view.scale / CELL_W - 0.5)),
      r: Math.max(0, Math.round((clientY - rect.top) / view.scale / CELL_H - 0.5)),
    };
  }

  /** Cell at the middle of a grid — where click-added blocks land (not in a row). */
  function centerCell(taken: PlacedItem[]): Cell {
    const { cols, rows } = gridExtent(taken);
    return { c: Math.floor((cols - 1) / 2), r: Math.floor((rows - 1) / 2) };
  }

  /** Cell in the middle of the visible part of the plane — where click-added cards land. */
  function viewCenterCell(): Cell {
    const vp = viewportRef.current?.getBoundingClientRect();
    return cellAt(
      planeRef.current,
      (vp?.left ?? 0) + (vp?.width ?? 0) / 2,
      (vp?.top ?? 0) + (vp?.height ?? 0) / 2,
    );
  }

  // --- Pointer-based drag (6-dot grip): the item follows the cursor, the grid under it highlights ---

  const [dragGhost, setDragGhost] = useState<{ x: number; y: number; label: string } | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  /** Innermost drop zone under the pointer; a card resolves to its inner grid for cell math. */
  function targetAt(
    clientX: number,
    clientY: number,
  ): { target: DropTarget; gridEl: HTMLElement | null } | null {
    const raw = document
      .elementFromPoint(clientX, clientY)
      ?.closest<HTMLElement>("[data-drop-kind]");
    if (!raw) return null;
    const gridEl = raw.hasAttribute("data-grid")
      ? raw
      : raw.querySelector<HTMLElement>("[data-grid]");
    const kind = raw.dataset.dropKind;
    if (kind === "plane") return { target: { kind: "plane" }, gridEl: planeRef.current };
    if (kind === "init") return { target: { kind: "init" }, gridEl };
    if (kind === "cmd") {
      const cid = raw.dataset.cid;
      if (!cid) return null;
      return {
        target: { kind: "cmd", cid, parentId: raw.dataset.parent || null },
        gridEl,
      };
    }
    return null;
  }

  /**
   * Live-drag detection: payloads that name a container block ("move:<cmdId>:<bid>" deep-found in
   * any command) move the block itself in real time instead of the usual drop-on-release ghost.
   */
  function liveContainerDrag(payload: string): { bid: string } | null {
    const parts = payload.split(":");
    if (parts[0] !== "move") return null;
    const bid = parts[2];
    if (!bid) return null;
    const b = findBlockAcross(flowRef.current, bid);
    return b && isContainerBlock(b) ? { bid } : null;
  }

  function startBlockDrag(e: ReactPointerEvent | PointerEvent, payload: string, label: string) {
    if (e.button !== 0) return;
    // Live drags push one undo snapshot up front; every move inside the gesture skips undo,
    // so Ctrl+Z reverts the whole drag at once. If the drop is not valid the snapshot is popped
    // and the pre-drag flow is restored.
    const live = liveContainerDrag(payload);
    const startFlow = flowRef.current;
    if (live) {
      undoRef.current.past.push(startFlow);
      if (undoRef.current.past.length > UNDO_LIMIT) undoRef.current.past.shift();
      undoRef.current.lastKey = null;
      undoRef.current.lastTime = 0;
    }
    let lastCellKey: string | null = null;
    const move = (ev: PointerEvent) => {
      const hit = targetAt(ev.clientX, ev.clientY);
      if (!live) {
        setDropTarget(hit?.target ?? null);
        setDragGhost({ x: ev.clientX, y: ev.clientY, label });
        return;
      }
      if (!hit || hit.target.kind !== "cmd") {
        setDropTarget(null);
        return;
      }
      const target = hit.target;
      // A container cannot be dropped into its own nested grid: no highlight there either.
      const moving = findBlockAcross(flowRef.current, live.bid);
      if (target.parentId && moving && blockContainsId(moving, target.parentId)) {
        setDropTarget(null);
        return;
      }
      setDropTarget(target);
      const cell = cellAt(hit.gridEl, ev.clientX, ev.clientY);
      const key = `${target.cid}:${target.parentId ?? ""}:${cell.c}:${cell.r}`;
      if (key === lastCellKey) return;
      moveBlock(live.bid, target, cell, { skipUndo: true });
      lastCellKey = key;
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      document.body.classList.remove("select-none");
      setDragGhost(null);
      setDropTarget(null);
      const hit = targetAt(ev.clientX, ev.clientY);
      if (live) {
        // The block already sits at the last valid cell; only a valid final target keeps it.
        const moving = hit ? findBlockAcross(flowRef.current, live.bid) : null;
        const ok =
          !!hit &&
          hit.target.kind === "cmd" &&
          !(hit.target.parentId && moving && blockContainsId(moving, hit.target.parentId));
        if (!ok) {
          flowRef.current = startFlow;
          setFlow(startFlow);
          undoRef.current.past.pop();
          if (hit && hit.target.kind !== "cmd") {
            toast.error(t.editor.dropErrors.dragBlockIntoCommand);
          }
        }
        return;
      }
      if (!hit) return;
      // Card payloads always travel on the plane; only grid payloads land in a grid.
      const isCard = payload === "moveinitcard" || payload.startsWith("movecard:");
      const target: DropTarget = isCard ? { kind: "plane" } : hit.target;
      applyDrop(
        payload,
        target,
        cellAt(hit.gridEl, ev.clientX, ev.clientY),
        cellAt(planeRef.current, ev.clientX, ev.clientY),
      );
    };
    const cancel = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      document.body.classList.remove("select-none");
      setDragGhost(null);
      setDropTarget(null);
      if (live) {
        flowRef.current = startFlow;
        setFlow(startFlow);
        undoRef.current.past.pop();
      }
    };
    document.body.classList.add("select-none");
    if (!live) setDragGhost({ x: e.clientX, y: e.clientY, label });
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  }

  /** The plane's placed items: the init section plus every command card. */
  function planeItems(f: Flow): PlacedItem[] {
    return [
      { id: "__init__", pos: f.initPos, size: initSectionFootprint(f.init, f.layout) },
      ...placedItems(f.commands, f.layout, (c) => commandFootprint(c, f.layout)),
    ];
  }

  /** The block list of a command (or of a nested «Если админ») in placed form; null when the target is gone. */
  function blockItems(
    f: Flow,
    cid: string,
    parentId: string | null,
  ): { list: Block[] | null; taken: PlacedItem[] } {
    const cmd = f.commands.find((x) => x.id === cid);
    if (!cmd) return { list: null, taken: [] };
    let list: Block[] | null = cmd.blocks;
    if (parentId) {
      const p = findBlockDeep(cmd.blocks, parentId);
      list = p ? nestedBlocks(p) : null;
      // Children of container blocks are auto-stacked; they occupy no cells.
      return { list, taken: [] };
    }
    return {
      list,
      taken: placedItems(list ?? [], f.layout, (x) => blockFootprint(x, f.layout)),
    };
  }

  function initItems(f: Flow): PlacedItem[] {
    return placedItems(f.init, f.layout, (x) => blockFootprint(x, f.layout));
  }

  function addTrigger(trigger: TriggerKind, cell?: Cell) {
    const c: CommandBlock = {
      id: uid(),
      trigger,
      name: trigger === "command" && flow.commands.length === 0 ? "start" : "",
      description: "",
      blocks: [],
    };
    update((f) => {
      f.layout[c.id] = findFreeCell(
        planeItems(f),
        cell ?? viewCenterCell(),
        commandFootprint(c, f.layout),
        c.id,
      );
      f.commands.push(c);
    });
    setSelId(c.id);
  }

  function addBlock(
    type: BlockType,
    opts?: { cid?: string | null; parentId?: string | null; cell?: Cell },
  ) {
    const target = opts?.cid ?? selId ?? flow.commands[flow.commands.length - 1]?.id;
    if (!target) {
      toast.error(t.editor.addFirstCommand);
      return;
    }
    update((f) => {
      const { list, taken } = blockItems(f, target, opts?.parentId ?? null);
      if (!list) return;
      const block = newBlock(type);
      if (opts?.parentId) {
        // Child blocks are auto-stacked; they get no cell.
        list.push(block);
        return;
      }
      f.layout[block.id] = findFreeCell(
        taken,
        opts?.cell ?? centerCell(taken),
        blockFootprint(block, f.layout),
        block.id,
      );
      list.push(block);
    });
    setSelId(target);
  }

  function addInit(type: InitBlockType, cell?: Cell) {
    update((f) => {
      const block = newInitBlock(type);
      const taken = initItems(f);
      f.layout[block.id] = findFreeCell(
        taken,
        cell ?? centerCell(taken),
        blockFootprint(block, f.layout),
        block.id,
      );
      f.init.push(block);
    });
  }

  /** Deep search for a block across every command's block tree; null when it is gone. */
  function findBlockAcross(f: Flow, bid: string): Block | undefined {
    for (const c of f.commands) {
      const b = findBlockDeep(c.blocks, bid);
      if (b) return b;
    }
    return undefined;
  }

  /**
   * Moves a block (searched across all commands) into the target grid at `cell`.
   * `opts.skipUndo` skips the undo snapshot so live drags can call this on every cell change.
   */
  function moveBlock(
    bid: string,
    target: { cid: string; parentId: string | null },
    cell: Cell,
    opts?: { skipUndo?: boolean },
  ) {
    update((f) => {
      const from = f.commands.find((x) => findBlockDeep(x.blocks, bid));
      const to = f.commands.find((x) => x.id === target.cid);
      if (!from || !to) return;
      const moving = findBlockDeep(from.blocks, bid);
      if (!moving) return;
      // A block cannot be dropped into its own nested list.
      if (target.parentId && blockContainsId(moving, target.parentId)) return;
      const { list, taken } = blockItems(f, target.cid, target.parentId);
      if (!list) return;
      const res = extractBlockDeep(from.blocks, bid);
      if (!res) return;
      if (target.parentId) {
        // Children of container blocks are auto-stacked; drop any saved cell.
        delete f.layout[bid];
        list.push(moving);
        return;
      }
      f.layout[bid] = findFreeCell(taken, cell, blockFootprint(moving, f.layout), bid);
      list.push(moving);
    }, opts);
  }

  // Drag payloads: "new:<type>" from the palette, "move:<cmdId>:<blockId>" and "moveinit:<blockId>"
  // for blocks inside grids, "movecard:<cmdId>" / "moveinitcard" for the cards on the plane.
  function applyDrop(data: string, target: DropTarget, cell: Cell, planeCell: Cell) {
    const parts = data.split(":");
    if (parts[0] === "new") {
      const type = parts[1]!;
      if (type === "command" || type === "message_trigger") {
        addTrigger(type === "command" ? "command" : "message", planeCell);
        return;
      }
      if (isInitBlockType(type)) {
        addInit(type, target.kind === "init" ? cell : undefined);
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
      if (target.kind !== "cmd") {
        toast.error(t.editor.dropErrors.dragBlockIntoCommand);
        return;
      }
      moveBlock(bid, target, cell);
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
        const [b] = f.init.splice(i, 1);
        f.layout[bid] = findFreeCell(initItems(f), cell, blockFootprint(b!, f.layout), bid);
        f.init.push(b!);
      });
      return;
    }
    if (parts[0] === "movecard") {
      const cid = parts[1]!;
      if (target.kind !== "plane") return;
      update((f) => {
        const c = f.commands.find((x) => x.id === cid);
        if (!c) return;
        f.layout[cid] = findFreeCell(planeItems(f), planeCell, commandFootprint(c, f.layout), cid);
      });
      return;
    }
    if (data === "moveinitcard") {
      if (target.kind !== "plane") return;
      update((f) => {
        f.initPos = findFreeCell(
          planeItems(f),
          planeCell,
          initSectionFootprint(f.init, f.layout),
          "__init__",
        );
      });
    }
  }

  /** Drop on any grid (or on a card around it): `gridEl` is the grid the cells belong to. */
  function onDropToGrid(e: DragEvent, gridEl: HTMLElement | null, target: DropTarget) {
    e.preventDefault();
    e.stopPropagation();
    setOverId(null);
    if (target.kind === "cmd") setSelId(target.cid);
    applyDrop(
      e.dataTransfer.getData(DND),
      target,
      cellAt(gridEl, e.clientX, e.clientY),
      cellAt(planeRef.current, e.clientX, e.clientY),
    );
  }

  // `auto` saves are silent (no toast on success) and skip invalid flows instead of nagging.
  async function persistFlow(auto: boolean) {
    const current = flowRef.current;
    const problem = flowProblem(current, t);
    if (problem) {
      if (!auto) toast.error(problem);
      return;
    }
    if (auto) {
      if (autoSavingRef.current || !dirtyRef.current) return;
      autoSavingRef.current = true;
    } else {
      setSaving(true);
    }
    try {
      await saveBotFlow({ data: { id, flow: current } });
      // Keep the dirty flag if the user edited while the save was in flight.
      if (flowRef.current === current) setDirty(false);
      lastAutoErrorRef.current = null;
      if (!auto) {
        toast.success(t.editor.saved);
        qc.invalidateQueries({ queryKey: ["bot", id] });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // Avoid spamming the same error toast every 15 seconds.
      if (!auto || lastAutoErrorRef.current !== msg) toast.error(msg);
      lastAutoErrorRef.current = msg;
    } finally {
      if (auto) autoSavingRef.current = false;
      else setSaving(false);
    }
  }

  async function save() {
    await persistFlow(false);
  }

  // Autosave every 15 seconds while there are unsaved changes.
  const persistFlowRef = useRef(persistFlow);
  persistFlowRef.current = persistFlow;
  useEffect(() => {
    const interval = setInterval(() => void persistFlowRef.current(true), 15_000);
    return () => clearInterval(interval);
  }, []);

  async function downloadCode(style: CodeStyle) {
    const problem = flowProblem(flow, t);
    if (problem) {
      toast.error(problem);
      return;
    }
    setDownloading(true);
    try {
      const { filename, content } = await downloadBotCode({ data: { id, flow, style } });
      const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setDownloading(false);
    }
  }

  if (bot.isLoading) return <p className="p-10 text-muted-foreground">Загрузка…</p>;
  if (bot.error || !bot.data)
    return (
      <div className="p-10">
        <p>Бот не найден.</p>
        <Link to="/dashboard" className="text-primary">
          ← К списку ботов
        </Link>
      </div>
    );

  const preview = flow.commands.find((c) => c.id === selId) ?? flow.commands[0];
  const botData = bot.data as { name?: string; platform?: string; role?: "owner" | "editor" };
  const botView: EditorBot = {
    name: botData.name ?? "",
    platform: botData.platform === "discord" ? "discord" : "telegram",
    role: botData.role ?? "owner",
  };
  const isDiscord = botView.platform === "discord";

  // Grid geometry of the plane and of the init card, straight from the flow (no DOM measuring).
  const initSize = initSectionPixelSize(flow.init, flow.layout);
  const initFp = initSectionFootprint(flow.init, flow.layout);
  const planeSize = gridPixelSize(gridExtent(planeItems(flow)));

  const editorContext: EditorContextValue = {
    flow,
    bot: botView,
    updateBlock,
    updateInit,
    addBlock,
    onDropToGrid,
    startBlockDrag,
    dropTarget,
  };

  return (
    <EditorContext.Provider value={editorContext}>
      <div className="flex min-h-screen flex-col lg:h-screen lg:overflow-hidden">
        <header className="border-b">
          <div className="flex items-center justify-between gap-4 px-6 py-3">
            <div className="flex items-center gap-4">
              <Link to="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
                {t.editor.backToBots}
              </Link>
              <div>
                <p className="font-semibold">{botView.name}</p>
                <p className="text-xs text-muted-foreground">
                  {isDiscord ? "Discord" : "Telegram"} · {t.editor.draft}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <MailButton />
              <ThemeToggle />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    disabled={downloading}
                    className="flex items-center gap-2 rounded-full border px-5 py-2 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    {downloading ? t.editor.downloading : t.editor.downloadCode}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>{t.editor.codeStyle}</DropdownMenuLabel>
                  <DropdownMenuItem onClick={() => downloadCode("single")}>
                    {t.editor.singleFile}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => downloadCode("multi")}>
                    {t.editor.multiFile}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <button
                onClick={save}
                disabled={saving || !dirty}
                className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                {saving ? t.editor.saving : dirty ? t.editor.save : t.editor.saved}
              </button>
            </div>
          </div>
        </header>

        <div className="grid flex-1 lg:min-h-0 lg:grid-cols-[240px_1fr_340px] lg:grid-rows-[minmax(0,1fr)]">
          <EditorPalette
            platform={botView.platform}
            addTrigger={addTrigger}
            addInit={addInit}
            addBlock={addBlock}
          />

          <EditorCanvas
            flow={flow}
            previewId={preview?.id}
            view={view}
            viewportRef={viewportRef}
            planeRef={planeRef}
            startPan={startPan}
            movePan={movePan}
            endPan={endPan}
            onDropToGrid={onDropToGrid}
            update={update}
            updateCmd={updateCmd}
            addBlock={addBlock}
            addInit={addInit}
            setSelId={setSelId}
            overId={overId}
            setOverId={setOverId}
            platform={botView.platform}
            planeSize={planeSize}
          />

          <EditorSidebar
            flow={flow}
            previewId={preview?.id}
            onSelect={setSelId}
            botName={botView.name}
            platform={botView.platform}
            botId={id}
            role={botView.role}
          />
        </div>

        {dragGhost && (
          <div
            className="pointer-events-none fixed z-50 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-background px-3.5 py-1.5 text-xs font-semibold shadow-lg"
            style={{ left: dragGhost.x, top: dragGhost.y - 32 }}
          >
            {dragGhost.label}
          </div>
        )}
      </div>
    </EditorContext.Provider>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { toast } from "sonner";
import {
  Check,
  Copy,
  CopyPlus,
  Download,
  Loader2,
  MoreHorizontal,
  Pencil,
  Rocket,
  Square,
  Trash2,
  X,
} from "lucide-react";
import {
  downloadBotCode,
  getBot,
  renameBot,
  saveBotFlow,
  type Bot,
  type CodeStyle,
} from "@/lib/bots";
import { getBotHosting, startBotHosting, stopBotHosting, type HostingState } from "@/lib/hosting";
import { flowFileName, parseFlowFile, serializeFlowFile } from "@/lib/flow-io";
import { downloadBlob } from "@/lib/download";
import { saveBotAsTemplate, type TemplateVisibility } from "@/lib/user-templates";
import { MAX_TEMPLATE_DESCRIPTION, templateOutline } from "@/lib/templates";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MailButton } from "@/components/MailButton";
import { localizeServerError, useTranslation } from "@/lib/i18n";
import { reviewCopy } from "@/lib/i18n/review-copy";
import { hostingCopy } from "@/lib/i18n/hosting-copy";
import { parseAppError } from "@/lib/errors";
import { effectivePermissions, type BotPermissions, type BotRole } from "@/lib/roles";
import { hashString } from "@/lib/utils";
import { publishPresence, subscribeRealtime } from "@/lib/realtime/client";
import type { PresenceUser, RealtimeEvent } from "@/lib/realtime/protocol";
import { mergeFlows } from "@/lib/flow/merge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  appendCell,
  applyDbSchemaChange,
  blockContainsId,
  blockFootprint,
  blockPixelSize,
  blockSupportedOn,
  CELL_H,
  CELL_W,
  clampCell,
  commandFootprint,
  commandPixelSize,
  extractBlockDeep,
  filterFlowForPlatform,
  findBlockDeep,
  cloneBlockWithIds,
  collectBlockIds,
  collectBlocksDeep,
  findBlockLocation,
  snapshotBlocks,
  findDropCell,
  findFreeCell,
  gridExtent,
  gridPixelSize,
  initBlockSupportedOn,
  initSectionFootprint,
  initSectionPixelSize,
  INIT_SECTION_ID,
  isInitBlockType,
  triggerSupportedOn,
  nestedBlocks,
  newBlock,
  newInitBlock,
  parseFlow,
  flowSecretRefs,
  placedItems,
  syncFlowOrder,
  uid,
  type Block,
  type BlockType,
  type Cell,
  type CommandBlock,
  type Flow,
  type InitBlock,
  type Footprint,
  type InitBlockType,
  type PlacedItem,
  type Platform,
  type TriggerKind,
  type ClipboardItem,
  type DbSchemaChange,
} from "@/lib/flow";
import {
  DND,
  MAX_ZOOM,
  MIN_ZOOM,
  sameDropTarget,
  type DropTarget,
} from "@/components/editor/constants";
import { flowProblem, getBlockMeta, getInitMeta, getTriggerMeta } from "@/components/editor/meta";
import {
  EditorContext,
  type EditorBot,
  type EditorContextValue,
} from "@/components/editor/EditorContext";
import { EditorCanvas } from "@/components/editor/EditorCanvas";
import { EditorPalette } from "@/components/editor/EditorPalette";
import { EditorSidebar } from "@/components/editor/EditorSidebar";
import type { VersionHostTarget } from "@/components/editor/VersionsPanel";

export const Route = createFileRoute("/_authenticated/bots/$id")({
  head: () => ({
    meta: [
      { title: "AnyConstructor" },
      { property: "og:title", content: "AnyConstructor" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Editor,
});

/**
 * Cell for a block that is being placed. A drop keeps the exact release cell (sub-cell
 * precision, free placement — it may overlap a neighbour, but it never jumps away from
 * the pointer), while a block added by a click has no release point and is appended
 * after the last block in reading order.
 */
function placementCell(taken: PlacedItem[], drop: Cell | undefined, size: Footprint): Cell {
  return drop ? clampCell(drop) : appendCell(taken, size);
}

function Editor() {
  const { id } = Route.useParams();
  const { user } = Route.useRouteContext() as {
    user: { id: string; display_name: string | null; email: string };
  };
  const qc = useQueryClient();
  const { t, locale } = useTranslation();
  const review = reviewCopy(locale);
  const hostingText = hostingCopy(locale);
  const INIT_META = getInitMeta(t);
  const BLOCK_META = getBlockMeta(t);
  const TRIGGER_META = getTriggerMeta(t);
  const triggerMeta = (tr: TriggerKind) => TRIGGER_META.find((m) => m.trigger === tr)!;
  const bot = useQuery({
    queryKey: ["bot", id],
    queryFn: () => getBot({ data: { id } }),
  });
  // Viewers cannot edit, so they neither publish a cursor nor receive merges.
  const canEditNow = (bot.data as Bot | null | undefined)?.role !== "viewer";
  /** Other editors of this bot currently connected to the realtime room. */
  const [peers, setPeers] = useState<PresenceUser[]>([]);
  const [hostingOpen, setHostingOpen] = useState(false);
  const hosting = useQuery({
    queryKey: ["hosting", id],
    queryFn: () => getBotHosting({ data: { botId: id } }),
    enabled: !!bot.data,
    // Poll while the dialog is open or process is starting/running so logs/crashes surface fast.
    refetchInterval: (query) => {
      if (hostingOpen) return 2000;
      const status = query.state.data?.status;
      return status === "starting" || status === "running" ? 3000 : false;
    },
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
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [downloadStyle, setDownloadStyle] = useState<CodeStyle>("single");
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [hostingToken, setHostingToken] = useState("");
  /** Snapshot chosen in «Версии»; null/absent means the live editor flow. */
  const [hostTarget, setHostTarget] = useState<VersionHostTarget | null>(null);
  /** Pending «Бот уже захостен» confirmation for a version host request. */
  const [hostConfirm, setHostConfirm] = useState<VersionHostTarget | null>(null);
  // When a token is already stored the input stays hidden; this toggle lets the
  // owner replace it on purpose instead of being asked for it on every start.
  const [tokenEditing, setTokenEditing] = useState(false);
  const [hostingBusy, setHostingBusy] = useState(false);
  const [hostingMode, setHostingMode] = useState<"polling" | "webhook">("polling");

  /** Opens the dialog with the mode that was used last time. */
  function openHosting() {
    setHostingMode((hosting.data as HostingState | undefined)?.mode ?? "polling");
    setHostingOpen(true);
  }

  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateDescription, setTemplateDescription] = useState("");
  const [templateFeatures, setTemplateFeatures] = useState("");
  const [templateVisibility, setTemplateVisibility] = useState<TemplateVisibility>("private");
  const [renaming, setRenaming] = useState(false);
  const [nameValue, setNameValue] = useState("");
  const [renamePending, setRenamePending] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);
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
  // What the editor has seeded from the server. Re-seeding happens only when the
  // snapshot is genuinely new/changed and there are no unsaved edits — otherwise a
  // background refetch (window focus, invalidation after save/rename) wipes them.
  const seededRef = useRef<{ id: string; signature: string } | null>(null);
  // Revision of the server snapshot the editor's local flow is based on.
  const revisionRef = useRef<string | null>(null);
  // Server flow the local edits are based on; the common ancestor of the
  // three-way merge applied when a collaborator saves concurrently.
  const baseFlowRef = useRef<Flow | null>(null);
  const autoSavingRef = useRef(false);
  const lastAutoErrorRef = useRef<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  // Right sidebar width: draggable via the grip on the panel's left edge; remembered across sessions.
  const SIDE_W_MIN = 280;
  const SIDE_W_MAX = 720;
  const [sideW, setSideW] = useState<number>(() => {
    try {
      const raw = localStorage.getItem("editorSideW");
      const saved = raw === null || raw.trim() === "" ? Number.NaN : Number(raw);
      return Number.isFinite(saved) ? Math.min(SIDE_W_MAX, Math.max(SIDE_W_MIN, saved)) : 340;
    } catch {
      // Storage may be unavailable (private mode); fall back to the default width.
      return 340;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem("editorSideW", String(sideW));
    } catch {
      // Persisting is best-effort: the panel still resizes for this session.
    }
  }, [sideW]);
  const startSideResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = sideW;
    const move = (ev: PointerEvent) => {
      // The panel sits on the right: dragging the left-edge grip left widens it.
      setSideW(Math.min(SIDE_W_MAX, Math.max(SIDE_W_MIN, startW - (ev.clientX - startX))));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.classList.remove("select-none", "cursor-col-resize");
    };
    document.body.classList.add("select-none", "cursor-col-resize");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };
  // Multi-selection of blocks (Ctrl/Cmd+click, rubber-band on the plane).
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const selRef = useRef(selectedIds);
  selRef.current = selectedIds;
  /** Last toggled block; paste/select-all anchor to it. */
  const anchorRef = useRef<string | null>(null);
  const clipboardRef = useRef<ClipboardItem[]>([]);

  // Canvas camera: wheel zooms toward the cursor, holding the wheel (middle-drag) pans.
  const viewportRef = useRef<HTMLElement>(null);
  const planeRef = useRef<HTMLDivElement>(null);
  const panRef = useRef<{ id: number; fromX: number; fromY: number; x: number; y: number } | null>(
    null,
  );
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 });
  // Latest camera and pointer, read by the cursor publisher without re-subscribing.
  const viewRef = useRef(view);
  viewRef.current = view;
  const pointerRef = useRef<{ x: number; y: number } | null>(null);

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
          Math.max(MIN_ZOOM, v.scale * Math.exp(-e.deltaY * 0.00075)),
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
    // `bot.data` degrades to {} at the type level (pre-existing server-fn
    // serialization quirk), so cast to the real shape here.
    const data = bot.data as Bot | null | undefined;
    if (!data) return;
    // The client Bot type carries no updatedAt, so use a cheap stable signature of the
    // server snapshot instead (id + creation time + content hash). A hash — not the
    // byte length — so an edit that keeps the size still re-seeds the editor.
    const signature = `${data.id}:${data.created_at}:${hashString(JSON.stringify(data.flow ?? null))}`;
    const seeded = seededRef.current;
    if (seeded && seeded.id === data.id) {
      // Same bot: keep the local flow when the snapshot is unchanged, or when the
      // user has unsaved edits (never re-seed over dirty state). The server
      // revision can still move (rename, hosting start) without a flow change, so
      // keep it current — otherwise every later save sends a stale baseUpdatedAt
      // and fails with flowConflict.
      revisionRef.current = data.updated_at;
      if (seeded.signature === signature || dirtyRef.current) return;
    }
    // A flow can carry blocks from the other platform (imported or legacy): drop them
    // so a Telegram bot never shows Discord-only blocks and vice versa.
    const platform: Platform = data.platform === "discord" ? "discord" : "telegram";
    const seededFlow = filterFlowForPlatform(parseFlow(data.flow), platform);
    setFlow(seededFlow);
    baseFlowRef.current = seededFlow;
    undoRef.current = { past: [], future: [] };
    lastUndoTagRef.current = null;
    setSelectedIds(new Set());
    anchorRef.current = null;
    setSelId(null);
    seededRef.current = { id: data.id, signature };
    revisionRef.current = data.updated_at;
    setDirty(false);
    dirtyRef.current = false;
  }, [bot.data]);

  // Keep selId pointing at an existing command: when the selected command was deleted
  // (or none is selected), fall back to the first remaining command (or null) so the
  // palette's addBlock path has a valid target instead of silently doing nothing.
  useEffect(() => {
    setSelId((s) => {
      if (s && flow.commands.some((c) => c.id === s)) return s;
      return flow.commands[0]?.id ?? null;
    });
  }, [flow.commands]);

  // Warn before closing/reloading the tab with unsaved changes. React-query refetches
  // don't unmount the page, so this only covers navigation away / refresh.
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  // Tag-based coalescing window: a burst of same-tag mutations (typing) merges into a
  // single undo entry. The time component is only a safety net — tags decide merging.
  const UNDO_COALESCE_MS = 1500;
  const UNDO_LIMIT = 100;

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

  /** Inserts `items` into the holder of `anchorId` (or the last command). Returns the new ids. */
  function insertItems(f: Flow, items: ClipboardItem[], anchorId: string | null): string[] {
    const newIds: string[] = [];
    const anchorLoc = anchorId ? findBlockLocation(f, anchorId) : null;
    const anchorCell = anchorId ? f.layout[anchorId] : undefined;
    const lastCmdId = f.commands[f.commands.length - 1]?.id ?? null;

    for (const item of items) {
      if (item.kind === "init") {
        const clone = cloneBlockWithIds(item.block);
        const taken = initItems(f);
        const want = anchorLoc?.kind === "init" && anchorCell ? anchorCell : centerCell(taken);
        f.layout[clone.id] = findFreeCell(taken, want, { cw: 1, ch: 1 }, clone.id);
        f.init.push(clone);
        newIds.push(clone.id);
        continue;
      }
      const cid = anchorLoc?.kind === "cmd" ? anchorLoc.cid : lastCmdId;
      if (!cid) continue;
      const cmd = f.commands.find((x) => x.id === cid);
      if (!cmd) continue;
      const clone = cloneBlockWithIds(item.block);
      const parentId = anchorLoc?.kind === "cmd" ? anchorLoc.parentId : null;
      if (parentId) {
        // Paste into the same container list the anchor lives in.
        const parent = findBlockDeep(cmd.blocks, parentId);
        const list = parent ? nestedBlocks(parent) : null;
        if (!list) continue;
        list.push(clone);
        newIds.push(clone.id);
        continue;
      }
      const { taken } = blockItems(f, cid, null);
      f.layout[clone.id] = findFreeCell(
        taken,
        anchorCell ?? centerCell(taken),
        blockFootprint(clone, f.layout),
        clone.id,
      );
      cmd.blocks.push(clone);
      newIds.push(clone.id);
    }
    return newIds;
  }

  function pasteClipboard() {
    const items = clipboardRef.current;
    if (items.length === 0) return;
    const f0 = flowRef.current;
    const anchorId = effectiveAnchor(f0);
    const newIds: string[] = [];
    update((f) => {
      newIds.push(...insertItems(f, items, anchorId));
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
      // Each block is cloned into the list it already lives in.
      for (const id of sel) {
        const loc = findBlockLocation(f, id);
        if (!loc) continue;
        if (loc.kind === "init") {
          const src = f.init.find((b) => b.id === id);
          if (!src) continue;
          const clone = cloneBlockWithIds(src);
          const taken = initItems(f);
          f.layout[clone.id] = findFreeCell(
            taken,
            f.layout[id] ?? centerCell(taken),
            { cw: 1, ch: 1 },
            clone.id,
          );
          f.init.push(clone);
          newIds.push(clone.id);
          continue;
        }
        if (loc.kind === "standalone") {
          const src = (f.standaloneBlocks ?? []).find((b) => b.id === id);
          if (!src) continue;
          const clone = cloneBlockWithIds(src);
          const taken = planeItems(f);
          f.layout[clone.id] = findFreeCell(
            taken,
            f.layout[id] ?? centerCell(taken),
            blockFootprint(clone, f.layout),
            clone.id,
          );
          f.standaloneBlocks!.push(clone);
          newIds.push(clone.id);
          continue;
        }
        const cmd = f.commands.find((x) => x.id === loc.cid);
        if (!cmd) continue;
        if (loc.parentId) {
          const parent = findBlockDeep(cmd.blocks, loc.parentId);
          const list = parent ? nestedBlocks(parent) : null;
          const src = findBlockDeep(cmd.blocks, id);
          if (!list || !src) continue;
          const clone = cloneBlockWithIds(src);
          // Nested children are auto-stacked: insert right after the source.
          list.splice(list.indexOf(src) + 1, 0, clone);
          newIds.push(clone.id);
          continue;
        }
        const src = cmd.blocks.find((x) => x.id === id);
        if (!src) continue;
        const clone = cloneBlockWithIds(src);
        const { taken } = blockItems(f, loc.cid, null);
        f.layout[clone.id] = findFreeCell(
          taken,
          f.layout[id] ?? centerCell(taken),
          blockFootprint(clone, f.layout),
          clone.id,
        );
        cmd.blocks.push(clone);
        newIds.push(clone.id);
      }
    });
    if (newIds.length > 0) replaceSelection(newIds);
  }

  function deleteSelection() {
    const ids = selRef.current;
    if (ids.size === 0) return;
    update((f) => {
      for (const id of ids) {
        if (f.standaloneBlocks) {
          const sIdx = f.standaloneBlocks.findIndex((b) => b.id === id);
          if (sIdx >= 0) {
            f.standaloneBlocks.splice(sIdx, 1);
            delete f.layout[id];
            f.connections = (f.connections ?? []).filter((c) => c.fromId !== id && c.toId !== id);
            continue;
          }
        }
        const i = f.init.findIndex((b) => b.id === id);
        if (i >= 0) {
          f.init.splice(i, 1);
          delete f.layout[id];
          f.connections = (f.connections ?? []).filter((c) => c.fromId !== id && c.toId !== id);
          continue;
        }
        for (const c of f.commands) {
          if (extractBlockDeep(c.blocks, id)) {
            delete f.layout[id];
            f.connections = (f.connections ?? []).filter(
              (conn) => conn.fromId !== id && conn.toId !== id,
            );
            break;
          }
        }
      }
    });
    clearSelection();
  }

  function selectAll() {
    const f = flowRef.current;
    const anchorId = effectiveAnchor(f);
    let ids: string[] = [];
    const loc = anchorId ? findBlockLocation(f, anchorId) : null;
    if (loc?.kind === "init") {
      ids = f.init.map((b) => b.id);
    } else if (loc?.kind === "cmd") {
      const cmd = f.commands.find((x) => x.id === loc.cid);
      if (cmd) {
        if (loc.parentId) {
          const parent = findBlockDeep(cmd.blocks, loc.parentId);
          const list = parent ? nestedBlocks(parent) : null;
          if (list) ids = collectBlocksDeep(list);
        } else {
          ids = collectBlocksDeep(cmd.blocks);
        }
      }
    } else {
      const last = f.commands[f.commands.length - 1];
      ids = last ? collectBlocksDeep(last.blocks) : f.init.map((b) => b.id);
    }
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

  /** Cell under a screen point for the given grid element. */
  function cellAt(el: HTMLElement | null, clientX: number, clientY: number): Cell {
    if (!el) return { c: 0, r: 0 };
    const rect = el.getBoundingClientRect();
    return {
      c: Math.max(0, Math.round((clientX - rect.left) / view.scale / CELL_W - 0.5)),
      r: Math.max(0, Math.round((clientY - rect.top) / view.scale / CELL_H - 0.5)),
    };
  }

  /**
   * Top-left cell of an item dropped at a screen point, keeping the sub-cell offset so
   * the item lands under the pointer instead of snapping to the cell's corner. `grab`
   * is the pointer offset inside the dragged item (0 for a new palette item) and
   * `latticeTop` is the connector gap a block grid reserves above its tiles.
   */
  function dropCellAt(
    el: HTMLElement | null,
    clientX: number,
    clientY: number,
    opts: { grabX?: number; grabY?: number; latticeTop?: number; scale?: number } = {},
  ): Cell | null {
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const scale = opts.scale ?? view.scale;
    const thousandth = (n: number) => Math.round(n * 1000) / 1000;
    // Client coordinates are screen px, the lattice offset is layout px: scale it too.
    const latticeTop = (opts.latticeTop ?? 0) / CELL_H;
    return {
      c: thousandth((clientX - (opts.grabX ?? 0) - rect.left) / scale / CELL_W),
      r: thousandth((clientY - (opts.grabY ?? 0) - rect.top) / scale / CELL_H - latticeTop),
    };
  }

  /** Connector gap a grid leaves above its tiles (0 for the plane and for empty grids). */
  function latticeTopOf(el: HTMLElement | null): number {
    const top = Number(el?.dataset["latticeTop"]);
    return Number.isFinite(top) ? top : 0;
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

  // Drag window listeners: registered on drag start, removed on pointerup/cancel,
  // and also mirrored into this ref so they get removed if the component unmounts
  // mid-gesture.
  const dragCleanupRef = useRef<(() => void) | null>(null);

  // --- Pointer-based drag: the whole block/card follows the cursor, the grid under it highlights ---

  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  /**
   * Innermost card grid under the pointer, resolved from the elements' DOM rects rather
   * than from `elementFromPoint`. The dragged card follows the cursor as a ghost, and
   * element hit-testing there is unreliable, so geometry keeps the drop target stable no
   * matter how fast or far the pointer moves.
   *
   * A release is rarely pixel-perfect: with the canvas zoomed out a card is only a few
   * dozen screen pixels wide and the pointer often lets go a little beside it. `snapPx`
   * therefore accepts the nearest grid within that screen distance, so a drop just off a
   * card still lands in that card instead of being thrown onto the plane. Only the card
   * the dragged item came from is a snap candidate (`snapTarget`): a release on the empty
   * plane must stay under the pointer instead of being pulled into a neighbour. `accept`
   * drops targets the dragged payload may not enter (an init block cannot go into a
   * command).
   */
  function dropZoneAt(
    clientX: number,
    clientY: number,
    opts: {
      draggedEl?: HTMLElement | null;
      snapPx?: number;
      /** The only target a release beside the grid may snap into (the item's own card). */
      snapTarget?: DropTarget | null;
      accept?: (target: DropTarget) => boolean;
    } = {},
  ): { target: DropTarget; gridEl: HTMLElement | null } | null {
    const plane = planeRef.current;
    if (!plane) return null;
    const snapPx = opts.snapPx ?? 0;
    let best: HTMLElement | null = null;
    let bestArea = Infinity;
    let nearest: HTMLElement | null = null;
    let nearestDist = Infinity;
    for (const el of Array.from(plane.querySelectorAll<HTMLElement>("[data-drop-kind]"))) {
      // A dragged container carries its own children grid: that grid moves with the
      // pointer, so it must never become the drop target of its own drag.
      if (opts.draggedEl?.contains(el)) continue;
      const kind = el.dataset["dropKind"];
      // Grids decide the drop; the plane itself always accepts the pointer as a fallback.
      if (kind !== "cmd" && kind !== "init") continue;
      const target: DropTarget | null =
        kind === "init"
          ? { kind: "init" }
          : el.dataset["cid"]
            ? { kind: "cmd", cid: el.dataset["cid"]!, parentId: el.dataset["parent"] || null }
            : null;
      if (!target) continue;
      if (opts.accept && !opts.accept(target)) continue;
      const r = el.getBoundingClientRect();
      const dx = clientX < r.left ? r.left - clientX : clientX > r.right ? clientX - r.right : 0;
      const dy = clientY < r.top ? r.top - clientY : clientY > r.bottom ? clientY - r.bottom : 0;
      if (dx === 0 && dy === 0) {
        const area = r.width * r.height;
        if (area < bestArea) {
          bestArea = area;
          best = el;
        }
        continue;
      }
      if (snapPx <= 0) continue;
      // A near-miss may only keep the item in the card it came from: snapping it into
      // any other card would drop it somewhere the user never released it.
      if (!opts.snapTarget || !sameDropTarget(target, opts.snapTarget)) continue;
      const dist = Math.hypot(dx, dy);
      if (dist <= snapPx && dist < nearestDist) {
        nearestDist = dist;
        nearest = el;
      }
    }
    const chosen = best ?? nearest;
    if (!chosen) return null;
    const gridEl = chosen.hasAttribute("data-grid")
      ? chosen
      : chosen.querySelector<HTMLElement>("[data-grid]");
    const kind = chosen.dataset["dropKind"];
    if (kind === "init") return { target: { kind: "init" }, gridEl };
    const cid = chosen.dataset["cid"];
    if (!cid) return null;
    return {
      target: { kind: "cmd", cid, parentId: chosen.dataset["parent"] || null },
      gridEl,
    };
  }

  /**
   * How close a release may land beside the card an item came from and still count as on
   * it, in layout px. The tolerance is scaled with the zoom where it is used: measured in
   * screen px it would cover several times as much of the canvas when zoomed out and pull
   * dropped blocks into cards the pointer was never over.
   */
  const DROP_SNAP_PX = 28;
  /** Pointer travel (screen px) before a press on a card turns into a drag. */
  const DRAG_THRESHOLD_PX = 5;

  /**
   * Whole-card drag: after a small movement threshold a ghost copy of the card follows the
   * cursor one-to-one, the grid under it is highlighted, and on release the card lands
   * exactly where the pointer let go of it — the drop cell carries the sub-cell offset, so
   * nothing snaps away.
   *
   * The card itself is never transformed or reparented: React owns it, and a live transform
   * on a re-rendered node can disappear mid-drag (that made dragged cards jump back to where
   * they started). A detached clone cannot be touched by a re-render, and it is removed on
   * release/cancel, so every drop either lands or leaves the card visibly in place.
   */
  function startBlockDrag(e: ReactPointerEvent | PointerEvent, payload: string) {
    if (e.button !== 0) return;
    // One gesture per pointer sequence: a second finger must not restart or hijack a drag.
    if (dragCleanupRef.current) return;
    // Keep the browser from starting a text selection or a native drag under the pointer:
    // both can swallow the gesture before the ghost appears.
    if (e.cancelable) e.preventDefault();
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const scale = view.scale;
    const sourceEl =
      (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-drag-root]") ?? null;
    const startRect = sourceEl?.getBoundingClientRect() ?? null;
    // Capture the pointer so every move/up is delivered to the card even when the cursor
    // leaves the window or flies over an iframe/scrollable element mid-drag.
    const previousTouchAction = sourceEl?.style.touchAction;
    if (sourceEl) {
      try {
        sourceEl.setPointerCapture(pointerId);
      } catch {
        // Best-effort: the window listeners below still track the pointer.
      }
      // `touch-action` must be set before the gesture starts on touch screens; setting it
      // here also keeps a long press from scrolling the canvas on the first move.
      sourceEl.style.touchAction = "none";
    }
    // Where the pointer grabbed the card: its corner, not the cursor, decides the drop cell.
    const grabX = startRect ? startX - startRect.left : 0;
    const grabY = startRect ? startY - startRect.top : 0;
    // What kind of thing travels: cards always stay on the plane, init blocks only move
    // inside the init card, command blocks may enter any command grid (or fall out onto
    // the plane). Everything else under the pointer is deliberately ignored.
    const isCard = payload === "moveinitcard" || payload.startsWith("movecard:");
    const isInitBlock = payload.startsWith("moveinit:");
    const accept = (target: DropTarget) => target.kind === (isInitBlock ? "init" : "cmd");
    // Grid the dragged item lives in: the only one a release just beside it may snap to.
    // Standalone blocks come from the plane, so they never snap into a card.
    const snapTarget: DropTarget | null = isInitBlock
      ? { kind: "init" }
      : payload.startsWith("move:")
        ? { kind: "cmd", cid: payload.split(":")[1]!, parentId: null }
        : null;
    const zoneAt = (clientX: number, clientY: number) =>
      isCard
        ? null
        : dropZoneAt(clientX, clientY, {
            draggedEl: sourceEl,
            snapPx: DROP_SNAP_PX * scale,
            snapTarget,
            accept,
          });
    let started = false;
    /** Clone that follows the pointer while the real card stays where React renders it. */
    let ghost: HTMLElement | null = null;
    /** Last highlighted target, so the ring does not flicker between identical zones. */
    let lastTarget: DropTarget | null = null;

    /**
     * Cell the grabbed corner lands on, with sub-cell precision so the card keeps its exact
     * pixel spot. `latticeTop` is the offset of the grid's tile lattice from its top edge
     * (block grids reserve the connector gap above their tiles).
     */
    const dropCell = (
      gridEl: HTMLElement | null,
      clientX: number,
      clientY: number,
      latticeTop: number,
    ): Cell | null => {
      if (!gridEl) return null;
      if (!startRect) return cellAt(gridEl, clientX, clientY);
      return dropCellAt(gridEl, clientX, clientY, { grabX, grabY, latticeTop, scale });
    };

    /** Ends the visual drag: the ghost goes away and the real card is shown again. */
    const resetSource = () => {
      ghost?.remove();
      ghost = null;
      if (!sourceEl) return;
      sourceEl.style.opacity = "";
      sourceEl.style.pointerEvents = "";
      sourceEl.style.touchAction = previousTouchAction ?? "";
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("blur", cancel);
      document.body.classList.remove("select-none");
      if (sourceEl) {
        try {
          if (sourceEl.hasPointerCapture?.(pointerId)) sourceEl.releasePointerCapture(pointerId);
        } catch {
          // The element may already be gone; releasing is best-effort.
        }
      }
      // Also runs when the editor unmounts mid-drag: never leave a ghost behind.
      resetSource();
    };

    /**
     * Detached copy of the card that follows the pointer. Its content is laid out at the
     * card's unscaled size and then scaled, so it looks exactly like the real card at the
     * current zoom. Drop-target attributes are stripped: the ghost is decoration only.
     */
    const makeGhost = (): HTMLElement | null => {
      if (!sourceEl || !startRect) return null;
      const clone = sourceEl.cloneNode(true) as HTMLElement;
      for (const node of [clone, ...Array.from(clone.querySelectorAll("*"))]) {
        for (const attr of [
          "id",
          "data-drag-root",
          "data-block-id",
          "data-port",
          "data-node-id",
          "data-drop-kind",
          "data-cid",
          "data-parent",
          "data-lattice-top",
        ])
          node.removeAttribute(attr);
      }
      clone.setAttribute("aria-hidden", "true");
      clone.setAttribute("data-drag-ghost", "");
      Object.assign(clone.style, {
        position: "fixed",
        left: `${startRect.left}px`,
        top: `${startRect.top}px`,
        width: `${startRect.width / scale}px`,
        height: `${startRect.height / scale}px`,
        margin: "0",
        pointerEvents: "none",
        opacity: "0.92",
        zIndex: "80",
        transition: "none",
        transformOrigin: "0 0",
        willChange: "transform",
        boxShadow: "0 12px 32px rgb(0 0 0 / 0.25)",
      });
      document.body.appendChild(clone);
      return clone;
    };

    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!started) {
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        started = true;
        document.body.classList.add("select-none");
        ghost = makeGhost();
        if (sourceEl) {
          // The real card fades out and stops intercepting the pointer while its ghost moves.
          sourceEl.style.opacity = "0.35";
          sourceEl.style.pointerEvents = "none";
        }
      }
      if (ghost) {
        ghost.style.transform = `translate(${dx}px, ${dy}px) scale(${scale})`;
      }
      const nextTarget = zoneAt(ev.clientX, ev.clientY)?.target ?? null;
      const same = nextTarget ? sameDropTarget(lastTarget, nextTarget) : lastTarget === null;
      if (!same) {
        lastTarget = nextTarget;
        setDropTarget(nextTarget);
      }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      dragCleanupRef.current = null;
      cleanup();
      setDropTarget(null);
      lastTarget = null;
      if (!started) return;
      // Resolve once more at the release point, with the same snapping the highlight used.
      const zone = zoneAt(ev.clientX, ev.clientY);
      // Init blocks live in the init card only: only a release far away from it keeps them.
      if (isInitBlock && !zone) return;
      // Everything not dropped on a card grid lands on the plane (also outside its bounds,
      // where the cell is simply clamped to >= 0 instead of cancelling the move).
      const target: DropTarget = zone?.target ?? { kind: "plane" };
      // Block grids put their tiles one connector gap below the grid's own top edge.
      const latticeTop = latticeTopOf(zone?.gridEl ?? null);
      applyDrop(
        payload,
        target,
        (zone?.gridEl ? dropCell(zone.gridEl, ev.clientX, ev.clientY, latticeTop) : null) ??
          cellAt(zone?.gridEl ?? planeRef.current, ev.clientX, ev.clientY),
        dropCell(planeRef.current, ev.clientX, ev.clientY, 0) ??
          cellAt(planeRef.current, ev.clientX, ev.clientY),
      );
    };
    const cancel = () => {
      dragCleanupRef.current = null;
      cleanup();
      setDropTarget(null);
      lastTarget = null;
      resetSource();
    };
    dragCleanupRef.current = cleanup;
    // Capture phase: a handler inside a card that stops propagation must not strand the drag.
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("blur", cancel);
  }

  // If the editor unmounts mid-drag, drop the window listeners so they never leak.
  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  /** The plane's placed items: the init section, standalone blocks plus every command card. */
  function planeItems(f: Flow): PlacedItem[] {
    return [
      {
        id: "__init__",
        pos: f.initPos,
        size: initSectionFootprint(f.init, f.layout),
        px: initSectionPixelSize(f.init, f.layout),
      },
      ...placedItems(
        f.commands,
        f.layout,
        (c) => commandFootprint(c, f.layout),
        (c) => commandPixelSize(c, f.layout),
      ),
      ...placedItems(
        f.standaloneBlocks ?? [],
        f.layout,
        (b) => blockFootprint(b, f.layout),
        (b) => blockPixelSize(b, f.layout),
      ),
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
      taken: placedItems(
        list ?? [],
        f.layout,
        (x) => blockFootprint(x, f.layout),
        (x) => blockPixelSize(x, f.layout),
      ),
    };
  }

  function initItems(f: Flow): PlacedItem[] {
    return placedItems(
      f.init,
      f.layout,
      (x) => blockFootprint(x, f.layout),
      (x) => blockPixelSize(x, f.layout),
    );
  }

  function currentPlatform(): Platform {
    return (bot.data as { platform?: string } | undefined)?.platform === "discord"
      ? "discord"
      : "telegram";
  }

  function addTrigger(trigger: TriggerKind, cell?: Cell) {
    const platform = currentPlatform();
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
        : findFreeCell(taken, viewCenterCell(), commandFootprint(c, f.layout), c.id);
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
    if (!blockSupportedOn(type, currentPlatform())) return;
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
          ? clampCell(opts.cell)
          : findFreeCell(taken, viewCenterCell(), size, block.id);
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
    if (!initBlockSupportedOn(type, currentPlatform())) return;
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
          f.layout[bid] = clampCell(planeCell);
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
          f.layout[bid] = clampCell(planeCell);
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

  /** Drop on any grid (or on a card around it): `gridEl` is the grid the cells belong to. */
  function onDropToGrid(e: DragEvent, gridEl: HTMLElement | null, target: DropTarget) {
    e.preventDefault();
    e.stopPropagation();
    setOverId(null);
    if (target.kind === "cmd") setSelId(target.cid);
    applyDrop(
      e.dataTransfer.getData(DND),
      target,
      dropCellAt(gridEl, e.clientX, e.clientY, { latticeTop: latticeTopOf(gridEl) }) ??
        cellAt(gridEl, e.clientX, e.clientY),
      dropCellAt(planeRef.current, e.clientX, e.clientY) ??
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
      const baseUpdatedAt = revisionRef.current;
      const result = await saveBotFlow({
        data: {
          id,
          flow: current,
          ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
        },
      });
      revisionRef.current = result.updatedAt;
      // What the server now holds is the common ancestor for the next merge.
      baseFlowRef.current = current;
      // Keep the dirty flag if the user edited while the save was in flight.
      if (flowRef.current === current) {
        dirtyRef.current = false;
        setDirty(false);
      }
      lastAutoErrorRef.current = null;
      if (!auto) {
        toast.success(t.editor.saved);
        qc.invalidateQueries({ queryKey: ["bot", id] });
      }
    } catch (err) {
      const msg = localizeServerError(err, t);
      // Another collaborator saved first: pull their revision so the user can
      // reapply their local edit on top of it instead of losing either change.
      if (parseAppError(err)?.code === "flowConflict")
        void qc.invalidateQueries({ queryKey: ["bot", id] });
      // Avoid spamming the same error toast every 15 seconds.
      if (!auto || lastAutoErrorRef.current !== msg) toast.error(msg);
      lastAutoErrorRef.current = msg;
    } finally {
      if (auto) autoSavingRef.current = false;
      else setSaving(false);
    }
  }

  async function save() {
    if (saving) return;
    await persistFlow(false);
  }

  /**
   * Applies the flow the AI assistant persisted server-side. Replaces the whole
   * flow as a single undoable step and marks the editor clean (the server already
   * has this exact state), updating the re-seed signature so the query refetch
   * does not wipe the undo entry.
   */
  function applyAiFlow(serverFlow: Flow, updatedAt: string) {
    const parsed = filterFlowForPlatform(parseFlow(serverFlow), currentPlatform());
    update((f) => {
      f.commands = parsed.commands;
      f.init = parsed.init;
      f.layout = parsed.layout;
      f.initPos = parsed.initPos;
      f.standaloneBlocks = parsed.standaloneBlocks ?? [];
      f.connections = parsed.connections ?? [];
    });
    dirtyRef.current = false;
    setDirty(false);
    baseFlowRef.current = parsed;
    // The AI save moved the server forward: the next save must build on that revision.
    revisionRef.current = updatedAt;
    const botData = bot.data as Bot | undefined;
    seededRef.current = {
      id,
      signature: `${id}:${botData?.created_at ?? ""}:${hashString(JSON.stringify(parsed))}`,
    };
    setSelId((s) =>
      s && parsed.commands.some((c) => c.id === s) ? s : (parsed.commands[0]?.id ?? null),
    );
  }

  /**
   * Restores a saved snapshot into the editor after the versions panel showed
   * its diff and the user confirmed. One undo step; nothing is saved until the
   * usual autosave / manual save picks the change up.
   */
  function restoreVersion(versionFlow: Flow) {
    const restored = filterFlowForPlatform(parseFlow(versionFlow), currentPlatform());
    update((f) => {
      f.commands = restored.commands;
      f.init = restored.init;
      f.layout = restored.layout;
      f.initPos = restored.initPos;
      f.standaloneBlocks = restored.standaloneBlocks ?? [];
      f.connections = restored.connections ?? [];
    });
    setSelId(restored.commands[0]?.id ?? null);
    clearSelection();
  }

  // Autosave every 15 seconds while there are unsaved changes.
  const persistFlowRef = useRef(persistFlow);
  persistFlowRef.current = persistFlow;
  // Saves pending editor changes so the AI assistant starts from what is on screen.
  const flushPendingChanges = () => persistFlowRef.current(true);
  useEffect(() => {
    const interval = setInterval(() => void persistFlowRef.current(true), 15_000);
    return () => clearInterval(interval);
  }, []);

  // -------------------------------------------------------------------------
  // Realtime collaboration: presence, remote cursors and live flow sync
  // -------------------------------------------------------------------------

  /** Applies a revision another collaborator just saved. */
  function applyRemoteFlow(event: Extract<RealtimeEvent, { type: "flow" }>) {
    // Our own save is echoed back into the room; local state is already at it.
    if (event.userId === user.id) return;
    const incoming = filterFlowForPlatform(parseFlow(event.flow), currentPlatform());
    const base = baseFlowRef.current ?? incoming;
    baseFlowRef.current = incoming;
    revisionRef.current = event.updatedAt;
    if (!dirtyRef.current) {
      // No local edits: adopt their flow live, without touching undo history.
      flowRef.current = incoming;
      setFlow(incoming);
      pruneSelection(incoming);
      seededRef.current = {
        id,
        signature: `${id}:${(bot.data as Bot | undefined)?.created_at ?? ""}:${hashString(JSON.stringify(incoming))}`,
      };
      return;
    }
    // Unsaved local edits: merge block-by-block over the common base, then push
    // the merged revision so both editors converge on the same flow.
    const { flow: merged, conflicts } = mergeFlows(base, flowRef.current, incoming);
    flowRef.current = merged;
    setFlow(merged);
    pruneSelection(merged);
    window.setTimeout(() => void persistFlowRef.current(true), 700);
    toast.success(
      conflicts > 0 ? t.realtime.merged(event.userName) : t.realtime.peerSaved(event.userName),
    );
  }

  // Latest handler, so the stream subscription is not recreated on every render.
  const realtimeHandlerRef = useRef<(event: RealtimeEvent) => void>(() => {});
  realtimeHandlerRef.current = (event) => {
    if (event.type === "hello" || event.type === "presence") {
      setPeers(event.peers.filter((p) => p.userId !== user.id));
      return;
    }
    if (event.type === "cursor") {
      if (event.peer.userId === user.id) return;
      setPeers((prev) => [...prev.filter((p) => p.id !== event.peer.id), event.peer]);
      return;
    }
    if (event.type === "flow") applyRemoteFlow(event);
  };

  useEffect(() => subscribeRealtime(id, (event) => realtimeHandlerRef.current(event)), [id]);

  // Publish this user's cursor and selection; the client throttles the requests.
  useEffect(() => {
    if (!canEditNow) return;
    let last = 0;
    const onMove = (e: PointerEvent) => {
      const plane = planeRef.current;
      if (!plane) return;
      const now = Date.now();
      if (now - last < 100) return;
      last = now;
      const rect = plane.getBoundingClientRect();
      const v = viewRef.current;
      pointerRef.current = {
        x: Math.round((e.clientX - rect.left) / v.scale),
        y: Math.round((e.clientY - rect.top) / v.scale),
      };
      publishPresence(id, { selection: [...selRef.current], pointer: pointerRef.current });
    };
    window.addEventListener("pointermove", onMove);
    return () => window.removeEventListener("pointermove", onMove);
  }, [id, canEditNow]);

  useEffect(() => {
    if (!canEditNow) return;
    publishPresence(id, { selection: [...selectedIds], pointer: pointerRef.current });
  }, [id, canEditNow, selectedIds]);

  async function downloadCode() {
    const problem = flowProblem(flow, t);
    if (problem) {
      toast.error(problem);
      return;
    }
    setDownloading(true);
    try {
      const { filename, content } = await downloadBotCode({
        data: { id, flow, style: downloadStyle, includeSecrets },
      });
      const bytes = Uint8Array.from(atob(content), (c) => c.charCodeAt(0));
      downloadBlob(new Blob([bytes], { type: "application/zip" }), filename);
      setDownloadOpen(false);
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setDownloading(false);
    }
  }

  async function hostBot() {
    const target = hostTarget;
    // A saved snapshot was validated when it was created; only the live flow can be incomplete.
    if (!target?.versionId) {
      const problem = flowProblem(flow, t);
      if (problem) {
        toast.error(problem);
        return;
      }
    }
    setHostingBusy(true);
    try {
      await startBotHosting({
        data: {
          botId: id,
          flow: target?.versionId ? undefined : flow,
          versionId: target?.versionId ?? undefined,
          token: hostingToken.trim() || undefined,
          mode: hostingMode,
        },
      });
      toast.success(t.editor.hosting.started);
      if (!target?.versionId) {
        setDirty(false);
        qc.invalidateQueries({ queryKey: ["bot", id] });
      }
      setHostingToken("");
      setTokenEditing(false);
      setHostingOpen(false);
      setHostTarget(null);
      qc.invalidateQueries({ queryKey: ["hosting", id] });
      // The entered token is stored as a regular secret — show it in «Secrets» right away.
      qc.invalidateQueries({ queryKey: ["secrets", id] });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setHostingBusy(false);
    }
  }

  /**
   * Host button of one version. When the bot is already hosted (running or
   * starting) the user must confirm replacing/restarting it first.
   */
  function requestHostVersion(target: VersionHostTarget) {
    const state = hosting.data as HostingState | undefined;
    const active = state?.status === "running" || state?.status === "starting";
    if (active) {
      setHostConfirm(target);
      return;
    }
    setHostTarget(target);
    openHosting();
  }

  function confirmHostVersion() {
    if (!hostConfirm) return;
    setHostTarget(hostConfirm);
    setHostConfirm(null);
    openHosting();
  }

  async function stopHostedBot() {
    setHostingBusy(true);
    try {
      await stopBotHosting({ data: { botId: id } });
      toast.success(t.editor.hosting.stoppedToast);
      qc.invalidateQueries({ queryKey: ["hosting", id] });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setHostingBusy(false);
    }
  }

  async function submitRename(e: FormEvent) {
    e.preventDefault();
    const next = nameValue.trim();
    const current = bot.data?.name ?? "";
    if (!next || next === current) {
      setRenaming(false);
      return;
    }
    setRenamePending(true);
    try {
      await renameBot({ data: { id, name: next } });
      toast.success(t.dashboard.botRenamed);
      setRenaming(false);
      qc.invalidateQueries({ queryKey: ["bot", id] });
      qc.invalidateQueries({ queryKey: ["bots"] });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setRenamePending(false);
    }
  }

  /** Bot name and platform from the loaded bot, for the exported file envelope. */
  function exportedMeta(): { name: string; platform: Platform } {
    const data = bot.data as { name?: string; platform?: string } | undefined;
    return {
      name: data?.name ?? "bot",
      platform: data?.platform === "discord" ? "discord" : "telegram",
    };
  }

  function exportFlow() {
    const meta = exportedMeta();
    const text = serializeFlowFile(flowRef.current, meta);
    downloadBlob(new Blob([text], { type: "application/json" }), flowFileName(meta.name));
  }

  const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

  async function importFlowFile(file: File) {
    try {
      if (file.size > MAX_IMPORT_BYTES) {
        toast.error(t.editor.importErrors.tooLarge);
        return;
      }
      const result = parseFlowFile(await file.text(), {
        button: t.blocks.message.newButtonLabel,
        option: t.blocks.poll.optionPlaceholder,
      });
      if (!result.ok) {
        toast.error(t.editor.importErrors[result.error]);
        return;
      }
      if (!window.confirm(t.editor.importConfirm)) return;
      // Keep only what this bot's platform can run — imported flows may come from the other one.
      const imported = filterFlowForPlatform(result.flow, currentPlatform());
      // Replaces the whole flow; one undo snapshot brings the previous one back.
      update((f) => {
        f.commands = imported.commands;
        f.init = imported.init;
        f.layout = imported.layout;
        f.initPos = imported.initPos;
        f.standaloneBlocks = imported.standaloneBlocks ?? [];
        f.connections = imported.connections ?? [];
      });
      setSelId(imported.commands[0]?.id ?? null);
      clearSelection();
      toast.success(t.editor.importDone(result.flow.commands.length));
    } catch (err) {
      // Unreadable file / invalid JSON / parse crashes: collapse to a generic server error.
      toast.error(localizeServerError(err, t));
    }
  }

  async function saveTemplate() {
    const name = templateName.trim();
    if (!name) return;
    const problem = flowProblem(flowRef.current, t);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSavingTemplate(true);
    try {
      const features = templateFeatures
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const saved = await saveBotAsTemplate({
        data: {
          botId: id,
          name,
          description: templateDescription.trim(),
          features,
          flow: flowRef.current,
          visibility: templateVisibility,
        },
      });
      toast.success(
        saved.visibility === "public" ? review.submittedForReview : t.editor.templateSaved,
      );
      setTemplateOpen(false);
      setTemplateName("");
      setTemplateDescription("");
      setTemplateFeatures("");
      qc.invalidateQueries({ queryKey: ["user-templates"] });
    } catch (err) {
      toast.error(localizeServerError(err, t));
    } finally {
      setSavingTemplate(false);
    }
  }

  function openTemplateDialog() {
    setTemplateName(exportedMeta().name);
    setTemplateDescription("");
    setTemplateFeatures("");
    setTemplateVisibility("private");
    setTemplateOpen(true);
  }

  if (bot.isLoading) return <p className="p-10 text-muted-foreground">{t.editor.loading}</p>;
  if (bot.error || !bot.data)
    return (
      <div className="p-10">
        <p>{t.editor.botNotFound}</p>
        <Link to="/dashboard" className="text-primary">
          {t.editor.backToBotsList}
        </Link>
      </div>
    );

  const preview = flow.commands.find((c) => c.id === selId) ?? flow.commands[0];
  const botData = bot.data as {
    name?: string;
    platform?: string;
    role?: BotRole;
    permissions?: BotPermissions;
  };
  const botView: EditorBot = {
    id,
    name: botData.name ?? "",
    platform: botData.platform === "discord" ? "discord" : "telegram",
    role: botData.role ?? "owner",
  };
  const isDiscord = botView.platform === "discord";
  const isOwner = botView.role === "owner";
  const permissions = effectivePermissions(botView.role, botData.permissions);
  const canEdit = botView.role !== "viewer";
  const canHost = isOwner || permissions.host;
  const canManageSecrets = isOwner || permissions.secrets;
  // The `publish` grant controls submitting a template to the marketplace.
  const canPublish = isOwner || permissions.publish;
  const flowSecretCount = flowSecretRefs(flow).length;
  const hostingState = hosting.data as HostingState | undefined;
  const hostingActive = hostingState?.status === "running" || hostingState?.status === "starting";
  // Ask for a token only when none is stored, or when the owner chose to replace it.
  const tokenInputVisible = !hostingState?.tokenConfigured || tokenEditing;
  const hostingStatusLabel = hostingState
    ? {
        stopped: t.editor.hosting.statusStopped,
        starting: t.editor.hosting.statusStarting,
        running: t.editor.hosting.statusRunning,
        error: t.editor.hosting.statusError,
      }[hostingState.status]
    : t.editor.hosting.statusStopped;

  // Grid geometry of the plane, straight from the flow (no DOM measuring).
  const planeSize = gridPixelSize(gridExtent(planeItems(flow)));

  const templatePreview = templateOutline(flow);

  // One avatar per collaborator even with several tabs open.
  const onlinePeers = [...new Map(peers.map((p) => [p.userId, p])).values()];
  // Block id → color of the first collaborator who has it selected.
  const remoteSelections: Record<string, string> = {};
  for (const peer of peers) {
    for (const blockId of peer.selection) {
      if (!(blockId in remoteSelections)) remoteSelections[blockId] = peer.color;
    }
  }

  const editorContext: EditorContextValue = {
    flow,
    bot: botView,
    updateBlock,
    updateInit,
    addBlock,
    onDropToGrid,
    startBlockDrag,
    dropTarget,
    selectedIds,
    toggleSelect,
    replaceSelection,
    clearSelection,
    copySelection,
    pasteClipboard,
    duplicateBlocks,
    deleteSelection,
    selectAll,
    remoteSelections,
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
                {renaming ? (
                  <form onSubmit={submitRename} className="flex items-center gap-1.5">
                    <input
                      autoFocus
                      value={nameValue}
                      onChange={(e) => setNameValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setRenaming(false);
                      }}
                      maxLength={80}
                      aria-label={t.dashboard.rename}
                      className="rounded-lg border bg-background px-3 py-1 text-sm outline-none focus:border-primary"
                    />
                    <button
                      type="submit"
                      disabled={renamePending || !nameValue.trim()}
                      title={t.dashboard.renameSave}
                      aria-label={t.dashboard.renameSave}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-primary hover:bg-secondary disabled:opacity-40"
                    >
                      <Check className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setRenaming(false)}
                      title={t.dashboard.renameCancel}
                      aria-label={t.dashboard.renameCancel}
                      className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </form>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <p className="font-semibold">{botView.name}</p>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          setNameValue(botView.name);
                          setRenaming(true);
                        }}
                        title={t.dashboard.rename}
                        aria-label={t.dashboard.rename}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
                <p className="text-xs text-muted-foreground">
                  {isDiscord ? "Discord" : "Telegram"} · {t.editor.draft}
                  {hostingActive ? (
                    <button
                      type="button"
                      onClick={() => canHost && openHosting()}
                      disabled={!canHost}
                      className="inline-flex items-center gap-1 font-medium text-emerald-600 hover:underline disabled:no-underline"
                    >
                      · {hostingStatusLabel}
                    </button>
                  ) : hostingState?.status === "error" ? (
                    <button
                      type="button"
                      onClick={() => canHost && openHosting()}
                      disabled={!canHost}
                      className="inline-flex items-center gap-1 font-medium text-destructive hover:underline disabled:no-underline"
                    >
                      · {hostingStatusLabel}
                    </button>
                  ) : null}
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
                    title={t.editor.flowMenu}
                    aria-label={t.editor.flowMenu}
                    className="flex h-9 w-9 items-center justify-center rounded-full border hover:bg-secondary"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuLabel>{t.editor.flowMenu}</DropdownMenuLabel>
                  <DropdownMenuItem onClick={exportFlow}>{t.editor.exportJson}</DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!canEdit}
                    onClick={() => importInputRef.current?.click()}
                  >
                    {t.editor.importJson}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={openTemplateDialog}>
                    {t.editor.saveAsTemplate}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <input
                ref={importInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  // Clear so picking the same file again still fires onChange.
                  e.target.value = "";
                  if (file) {
                    importFlowFile(file).catch((err: unknown) =>
                      toast.error(localizeServerError(err, t)),
                    );
                  }
                }}
              />
              {onlinePeers.length > 0 && (
                <div
                  className="flex items-center -space-x-2"
                  title={t.realtime.online(onlinePeers.length)}
                  aria-label={t.realtime.online(onlinePeers.length)}
                >
                  {onlinePeers.slice(0, 5).map((peer) => (
                    <span
                      key={peer.id}
                      title={peer.name}
                      className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-background text-xs font-bold text-white"
                      style={{ background: peer.color }}
                    >
                      {(peer.name[0] ?? "?").toUpperCase()}
                    </span>
                  ))}
                  {onlinePeers.length > 5 && (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-background bg-secondary text-xs font-semibold text-muted-foreground">
                      +{onlinePeers.length - 5}
                    </span>
                  )}
                </div>
              )}
              <button
                type="button"
                onClick={() => setDownloadOpen(true)}
                disabled={downloading}
                className="flex items-center gap-2 rounded-full border px-5 py-2 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {downloading ? t.editor.downloading : t.editor.downloadCode}
              </button>
              {canHost && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (hostingActive) void stopHostedBot();
                      else openHosting();
                    }}
                    disabled={hostingBusy}
                    title={hostingActive ? t.editor.hosting.stop : t.editor.hosting.button}
                    className={
                      hostingActive
                        ? "flex items-center gap-2 rounded-full border border-destructive/50 px-5 py-2 text-sm font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
                        : "flex items-center gap-2 rounded-full border px-5 py-2 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
                    }
                  >
                    {hostingBusy || hostingState?.status === "starting" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : hostingActive ? (
                      <Square className="h-4 w-4" />
                    ) : (
                      <Rocket className="h-4 w-4" />
                    )}
                    {hostingState?.status === "starting"
                      ? t.editor.hosting.starting
                      : hostingActive
                        ? t.editor.hosting.stop
                        : t.editor.hosting.button}
                  </button>
                  {hostingActive && (
                    <button
                      type="button"
                      onClick={() => setHostingOpen(true)}
                      title={t.editor.hosting.title}
                      aria-label={t.editor.hosting.title}
                      className="flex h-9 w-9 items-center justify-center rounded-full border hover:bg-secondary"
                    >
                      <Rocket className="h-4 w-4 text-emerald-600" />
                    </button>
                  )}
                </div>
              )}
              <button
                onClick={save}
                disabled={!canEdit || saving || !dirty}
                className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                {saving ? t.editor.saving : dirty ? t.editor.save : t.editor.saved}
              </button>
            </div>
          </div>
        </header>

        <div
          className="grid flex-1 lg:min-h-0 lg:grid-cols-[240px_minmax(0,1fr)_var(--side-w)] lg:grid-rows-[minmax(0,1fr)]"
          style={{ "--side-w": `${sideW}px` } as CSSProperties}
        >
          <EditorPalette
            platform={botView.platform}
            addTrigger={addTrigger}
            addInit={addInit}
            addBlock={addBlock}
            readOnly={!canEdit}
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
            remotePeers={peers}
            readOnly={!canEdit}
          />

          <EditorSidebar
            flow={flow}
            previewId={preview?.id}
            onSelect={setSelId}
            botName={botView.name}
            platform={botView.platform}
            botId={id}
            role={botView.role}
            permissions={permissions}
            hosting={hostingState}
            onResizeStart={startSideResize}
            onAiFlowApplied={applyAiFlow}
            flushPendingChanges={flushPendingChanges}
            onHostVersion={requestHostVersion}
            onRestoreVersion={restoreVersion}
            onSchemaChange={changeDbSchema}
          />
        </div>

        {selectedIds.size > 0 && (
          <div className="pointer-events-none fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full border bg-background px-4 py-2 text-sm shadow-lg">
            <span className="text-muted-foreground">
              {t.editor.selectedCount(selectedIds.size)}
            </span>
            <button
              type="button"
              className="pointer-events-auto flex items-center gap-1.5 rounded-full px-2 py-1 text-primary hover:bg-secondary"
              title={t.editor.selectionCopyTitle}
              onClick={copySelection}
            >
              <Copy className="h-4 w-4" /> {t.editor.selectionCopy}
            </button>
            <button
              type="button"
              className="pointer-events-auto flex items-center gap-1.5 rounded-full px-2 py-1 text-primary hover:bg-secondary"
              title={t.editor.selectionDuplicateTitle}
              onClick={() => duplicateBlocks()}
            >
              <CopyPlus className="h-4 w-4" /> {t.editor.selectionDuplicate}
            </button>
            <button
              type="button"
              className="pointer-events-auto flex items-center gap-1.5 rounded-full px-2 py-1 text-destructive hover:bg-destructive/10"
              title={t.editor.selectionDeleteTitle}
              onClick={deleteSelection}
            >
              <Trash2 className="h-4 w-4" /> {t.editor.selectionDelete}
            </button>
          </div>
        )}

        <Dialog open={templateOpen} onOpenChange={setTemplateOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t.editor.saveAsTemplate}</DialogTitle>
              <DialogDescription>{t.editor.templateNameHint}</DialogDescription>
            </DialogHeader>
            <label htmlFor="template-name" className="text-sm font-semibold">
              {t.editor.templateName}
            </label>
            <input
              id="template-name"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder={t.editor.templateNamePlaceholder}
              maxLength={80}
              autoFocus
              className="rounded-xl border bg-background px-4 py-2.5 text-sm outline-none focus:border-primary"
            />
            <div className="space-y-1.5">
              <label htmlFor="template-description" className="text-sm font-semibold">
                {t.editor.templateDescription}
              </label>
              <textarea
                id="template-description"
                value={templateDescription}
                onChange={(e) => setTemplateDescription(e.target.value)}
                placeholder={t.editor.templateDescriptionPlaceholder}
                maxLength={MAX_TEMPLATE_DESCRIPTION}
                rows={3}
                className="w-full resize-none rounded-xl border bg-background px-4 py-2.5 text-sm outline-none focus:border-primary"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="template-features" className="text-sm font-semibold">
                {t.editor.templateFeatures}
              </label>
              <textarea
                id="template-features"
                value={templateFeatures}
                onChange={(e) => setTemplateFeatures(e.target.value)}
                placeholder={t.editor.templateFeaturesPlaceholder}
                rows={3}
                className="w-full resize-none rounded-xl border bg-background px-4 py-2.5 text-sm outline-none focus:border-primary"
              />
            </div>
            <div className="space-y-2">
              <p className="text-sm font-semibold">{t.editor.templateVisibility}</p>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: "private", label: t.editor.templatePrivate },
                    ...(canPublish
                      ? [{ id: "public" as const, label: t.editor.templatePublic }]
                      : []),
                  ] as const
                ).map((option) => (
                  <button
                    type="button"
                    key={option.id}
                    onClick={() => setTemplateVisibility(option.id)}
                    aria-pressed={templateVisibility === option.id}
                    className={`rounded-xl border px-3 py-2 text-sm font-semibold transition-colors ${
                      templateVisibility === option.id
                        ? "border-primary bg-primary/5 text-primary"
                        : "bg-background text-muted-foreground hover:bg-secondary"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {templateVisibility === "public"
                  ? t.editor.templatePublicHint
                  : t.editor.templatePrivateHint}
              </p>
              {templateVisibility === "public" && (
                <p className="text-xs text-muted-foreground">{review.reviewNote}</p>
              )}
            </div>
            <div className="space-y-2">
              <div>
                <p className="text-sm font-semibold">{t.editor.templateAutoOutline}</p>
                <p className="text-xs text-muted-foreground">{t.editor.templateAutoOutlineHint}</p>
              </div>
              <div className="max-h-48 space-y-2 overflow-y-auto rounded-xl border bg-muted/40 p-3">
                {templatePreview.commands.length === 0 &&
                  templatePreview.init.length === 0 &&
                  templatePreview.standalone.length === 0 && (
                    <p className="text-xs text-muted-foreground">{t.marketplace.noBlocks}</p>
                  )}
                {templatePreview.commands.map((command, index) => (
                  <div key={index} className="text-xs">
                    <p className="font-semibold">
                      {triggerMeta(command.trigger).label}: {command.name || "—"}
                    </p>
                    <p className="mt-0.5 text-muted-foreground">
                      {command.blocks.length === 0
                        ? t.marketplace.noBlocks
                        : command.blocks
                            .map((type) => BLOCK_META.find((m) => m.type === type)?.label ?? type)
                            .join(" · ")}
                    </p>
                  </div>
                ))}
                {templatePreview.init.length > 0 && (
                  <div className="text-xs">
                    <p className="font-semibold">{t.marketplace.initTitle}</p>
                    <p className="mt-0.5 text-muted-foreground">
                      {templatePreview.init
                        .map((type) => INIT_META.find((m) => m.type === type)?.label ?? type)
                        .join(" · ")}
                    </p>
                  </div>
                )}
                {templatePreview.standalone.length > 0 && (
                  <div className="text-xs">
                    <p className="font-semibold">{t.marketplace.blocksTitle}</p>
                    <p className="mt-0.5 text-muted-foreground">
                      {templatePreview.standalone
                        .map((type) => BLOCK_META.find((m) => m.type === type)?.label ?? type)
                        .join(" · ")}
                    </p>
                  </div>
                )}
              </div>
            </div>
            <DialogFooter className="gap-2">
              <button
                type="button"
                onClick={() => setTemplateOpen(false)}
                className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
              >
                {t.editor.cancel}
              </button>
              <button
                type="button"
                onClick={saveTemplate}
                disabled={savingTemplate || !templateName.trim()}
                className="rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                {savingTemplate ? t.editor.saving : t.editor.saveTemplate}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog
          open={hostingOpen}
          onOpenChange={(open) => {
            setHostingOpen(open);
            if (!open) {
              // A discarded token edit or version choice must not leak into the next start.
              setTokenEditing(false);
              setHostingToken("");
              setHostTarget(null);
            }
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t.editor.hosting.title}</DialogTitle>
              <DialogDescription>{t.editor.hosting.hint}</DialogDescription>
            </DialogHeader>
            {hostTarget && (
              <p className="text-sm font-semibold text-primary">
                {t.editor.versions.hostingVersion(
                  hostTarget.versionId ? hostTarget.name : t.editor.versions.current,
                )}
              </p>
            )}
            {tokenInputVisible && (
              <label className="block text-sm font-semibold">
                {t.editor.hosting.tokenLabel}
                <input
                  type="password"
                  autoComplete="off"
                  value={hostingToken}
                  onChange={(e) => setHostingToken(e.target.value)}
                  placeholder={t.editor.hosting.tokenPlaceholder}
                  className="mt-1 w-full rounded-lg border bg-background px-3 py-2 text-sm font-normal outline-none focus:border-primary"
                />
              </label>
            )}
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {hostingState?.tokenConfigured
                  ? t.editor.hosting.tokenConfigured(hostingState.tokenName)
                  : t.editor.hosting.tokenRequired}
              </p>
              {hostingState?.tokenConfigured && (
                <button
                  type="button"
                  onClick={() => {
                    setTokenEditing((v) => !v);
                    setHostingToken("");
                  }}
                  className="shrink-0 rounded-full border px-3 py-1 text-xs font-semibold hover:bg-secondary"
                >
                  {tokenEditing ? t.editor.cancel : t.editor.hosting.changeToken}
                </button>
              )}
            </div>
            {!isDiscord && (
              <div className="rounded-xl border p-3 text-xs">
                <p className="font-semibold">{hostingText.modeLabel}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {(
                    [
                      ["polling", hostingText.modePolling],
                      ["webhook", hostingText.modeWebhook],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setHostingMode(value)}
                      className={`rounded-full border px-3 py-1 font-semibold ${
                        hostingMode === value
                          ? "border-primary bg-primary/10 text-primary"
                          : "hover:bg-secondary"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-muted-foreground">
                  {hostingMode === "webhook" ? hostingText.webhookHint : hostingText.pollingHint}
                </p>
              </div>
            )}
            {hostingState && (hostingState.status !== "stopped" || hostingState.lastError) && (
              <div className="rounded-xl border p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{hostingStatusLabel}</span>
                  {hostingState.pid ? (
                    <span className="text-muted-foreground">PID {hostingState.pid}</span>
                  ) : null}
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                  <span>
                    {hostingText.healthLabel}:{" "}
                    {hostingState.health.ok === null
                      ? hostingText.healthUnknown
                      : hostingState.health.ok
                        ? hostingText.healthOk
                        : hostingText.healthFailed}
                  </span>
                  <span>{hostingText.restarts(hostingState.restarts)}</span>
                  <span>· {hostingState.mode}</span>
                </div>
                {hostingState.health.error && (
                  <p className="mt-1 break-words text-destructive">{hostingState.health.error}</p>
                )}
                {hostingState.lastError && (
                  <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words text-destructive">
                    {hostingState.lastError}
                  </pre>
                )}
                <p className="mt-2 font-semibold">{hostingText.alertsTitle}</p>
                {hostingState.alerts.length === 0 ? (
                  <p className="mt-1 text-muted-foreground">{hostingText.noAlerts}</p>
                ) : (
                  <ul className="mt-1 max-h-28 space-y-1 overflow-auto text-muted-foreground">
                    {hostingState.alerts.slice(-5).map((alert) => (
                      <li key={alert.id} className="break-words">
                        <span className="font-medium text-foreground">
                          {hostingText.alertKinds[alert.kind] ?? alert.kind}
                        </span>{" "}
                        · {alert.message}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-2 font-semibold">{t.editor.hosting.logTitle}</p>
                <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words text-muted-foreground">
                  {hostingState.logTail || t.editor.hosting.noLog}
                </pre>
              </div>
            )}
            <DialogFooter className="gap-2">
              <button
                type="button"
                onClick={() => setHostingOpen(false)}
                className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
              >
                {t.editor.cancel}
              </button>
              {hostingActive && (
                <button
                  type="button"
                  onClick={() => void stopHostedBot()}
                  disabled={hostingBusy}
                  className="flex items-center gap-2 rounded-full border border-destructive/50 px-4 py-2 text-sm font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
                >
                  <Square className="h-4 w-4" />
                  {t.editor.hosting.stop}
                </button>
              )}
              <button
                type="button"
                onClick={() => void hostBot()}
                disabled={
                  !canHost ||
                  hostingBusy ||
                  !hostingState ||
                  (!hostingState.tokenConfigured && !hostingToken.trim())
                }
                className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                {hostingBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Rocket className="h-4 w-4" />
                )}
                {hostingBusy
                  ? t.editor.hosting.starting
                  : hostingActive
                    ? t.editor.hosting.restart
                    : t.editor.hosting.start}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog
          open={hostConfirm !== null}
          onOpenChange={(open) => {
            if (!open) setHostConfirm(null);
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t.editor.versions.confirmTitle}</DialogTitle>
              <DialogDescription>
                {hostConfirm &&
                  ((hostConfirm.versionId ?? null) === (hostingState?.versionId ?? null)
                    ? t.editor.versions.confirmRestart(hostConfirm.name)
                    : t.editor.versions.confirmSwitch(
                        hostingState?.versionName ?? t.editor.versions.current,
                        hostConfirm.name,
                      ))}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2">
              <button
                type="button"
                onClick={() => setHostConfirm(null)}
                className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
              >
                {t.editor.cancel}
              </button>
              <button
                type="button"
                onClick={confirmHostVersion}
                className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
              >
                <Rocket className="h-4 w-4" />
                {t.editor.versions.confirm}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={downloadOpen} onOpenChange={setDownloadOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t.editor.downloadTitle}</DialogTitle>
            </DialogHeader>
            <p className="text-sm font-semibold">{t.editor.codeStyle}</p>
            <div className="flex flex-wrap gap-2">
              {(["single", "multi"] as const).map((style) => (
                <button
                  key={style}
                  type="button"
                  onClick={() => setDownloadStyle(style)}
                  className={
                    downloadStyle === style
                      ? "rounded-full border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary"
                      : "rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
                  }
                >
                  {style === "single" ? t.editor.singleFile : t.editor.multiFile}
                </button>
              ))}
            </div>
            {flowSecretCount > 0 ? (
              canManageSecrets ? (
                <label className="flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-xs">
                  <input
                    type="checkbox"
                    className="accent-primary mt-0.5"
                    checked={includeSecrets}
                    onChange={(e) => setIncludeSecrets(e.target.checked)}
                  />
                  <span>
                    <span className="font-semibold">{t.editor.includeSecrets}</span>
                    <span className="mt-0.5 block leading-snug text-muted-foreground">
                      {t.editor.includeSecretsHint}
                    </span>
                  </span>
                </label>
              ) : (
                <p className="text-xs text-muted-foreground">{t.editor.secrets.ownerOnly}</p>
              )
            ) : (
              <p className="text-xs text-muted-foreground">{t.editor.noSecretsInFlow}</p>
            )}
            <DialogFooter className="gap-2">
              <button
                type="button"
                onClick={() => setDownloadOpen(false)}
                className="rounded-full border px-4 py-2 text-sm font-semibold hover:bg-secondary"
              >
                {t.editor.cancel}
              </button>
              <button
                type="button"
                onClick={() => void downloadCode()}
                disabled={downloading}
                className="flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {downloading ? t.editor.downloading : t.editor.downloadCode}
              </button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </EditorContext.Provider>
  );
}

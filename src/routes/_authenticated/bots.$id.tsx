import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import {
  ChevronDown,
  Clock,
  CornerDownRight,
  Database,
  Download,
  Eraser,
  Flag,
  GitBranch,
  GripVertical,
  Hourglass,
  Keyboard,
  KeyboardOff,
  LayoutGrid,
  Link2,
  ListPlus,
  Menu,
  MessageCircle,
  MessageCircleQuestion,
  MessageSquare,
  MessageSquareX,
  PanelTop,
  Pin,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  Slash,
  SmilePlus,
  SquarePen,
  Tag,
  Trash2,
  Trophy,
  UserCheck,
  Variable,
  Vote,
  Webhook,
  X,
} from "lucide-react";
import { downloadBotCode, getBot, saveBotFlow, type CodeStyle } from "@/lib/bots";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MailButton } from "@/components/MailButton";
import { CollaboratorsButton } from "@/components/CollaboratorsButton";
import { useTranslation, type Translation } from "@/lib/i18n";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ADMIN_IF_FOOTER_H,
  ADMIN_PERMISSIONS,
  blockContainsId,
  blockFootprint,
  blockPixelSize,
  blockSupportedOn,
  CARD_FOOTER_H,
  CARD_HEADER_H,
  CARD_PAD,
  CELL_H,
  CELL_W,
  clampDelay,
  clampPollOptionCount,
  clampQuizCorrect,
  commandFootprint,
  commandPixelSize,
  DB_COLUMN_TYPES,
  extractBlockDeep,
  findBlockDeep,
  findFreeCell,
  gridExtent,
  gridPixelSize,
  INIT_HEADER_H,
  initBlockSupportedOn,
  initSectionFootprint,
  initSectionPixelSize,
  isContainerBlock,
  isInitBlock,
  isInitBlockType,
  MAX_ADMINS,
  MAX_DB_COLUMNS,
  MAX_DB_PAIRS,
  MAX_DB_TABLES,
  MAX_KB_ROW_BUTTONS,
  MAX_KB_ROWS,
  MAX_POLL_OPTIONS,
  MAX_STEP_NAME,
  MAX_TRIGGER_TEXT,
  MIN_POLL_OPTIONS,
  nestedBlocks,
  newBlock,
  newInitBlock,
  normalizeCommand,
  normalizeDbName,
  normalizeHexColor,
  normalizeStepName,
  normalizeUserId,
  normalizeVariableName,
  parseFlow,
  placedItems,
  REACTION_EMOJIS,
  syncFlowOrder,
  TILE_H,
  TILE_W,
  uid,
  type Block,
  type BlockType,
  type Cell,
  type CommandBlock,
  type ContainerBlock,
  type DbColumnType,
  type Flow,
  type InitBlock,
  type InitBlockType,
  type InlineButtonKind,
  type Layout,
  type PlacedItem,
  type Platform,
  type TriggerKind,
} from "@/lib/flow";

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

type BlockGroup = "message" | "keyboard" | "db" | "dialog" | "more";

function getInitMeta(t: Translation): { type: InitBlockType; label: string; icon: ReactNode }[] {
  return [
    { type: "admin", label: t.editor.initMeta.admin, icon: <ShieldCheck className="h-4 w-4" /> },
    {
      type: "commands_menu",
      label: t.editor.initMeta.commands_menu,
      icon: <Menu className="h-4 w-4" />,
    },
    { type: "db_init", label: t.editor.initMeta.db_init, icon: <Database className="h-4 w-4" /> },
  ];
}

function getBlockMeta(
  t: Translation,
): { type: BlockType; label: string; icon: ReactNode; group: BlockGroup }[] {
  return [
    {
      type: "admin_if",
      label: t.editor.blockMeta.admin_if,
      icon: <UserCheck className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "set_role",
      label: t.editor.blockMeta.set_role,
      icon: <Tag className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "message",
      label: t.editor.blockMeta.message,
      icon: <MessageSquare className="h-4 w-4" />,
      group: "message",
    },
    {
      type: "buttons",
      label: t.editor.blockMeta.buttons,
      icon: <LayoutGrid className="h-4 w-4" />,
      group: "message",
    },
    {
      type: "embed",
      label: t.editor.blockMeta.embed,
      icon: <PanelTop className="h-4 w-4" />,
      group: "message",
    },
    {
      type: "reply_keyboard",
      label: t.editor.blockMeta.reply_keyboard,
      icon: <Keyboard className="h-4 w-4" />,
      group: "keyboard",
    },
    {
      type: "remove_keyboard",
      label: t.editor.blockMeta.remove_keyboard,
      icon: <KeyboardOff className="h-4 w-4" />,
      group: "keyboard",
    },
    {
      type: "poll",
      label: t.editor.blockMeta.poll,
      icon: <Vote className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "quiz",
      label: t.editor.blockMeta.quiz,
      icon: <Trophy className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "reaction",
      label: t.editor.blockMeta.reaction,
      icon: <SmilePlus className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "pin_message",
      label: t.editor.blockMeta.pin_message,
      icon: <Pin className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "delete_message",
      label: t.editor.blockMeta.delete_message,
      icon: <MessageSquareX className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "ask",
      label: t.editor.blockMeta.ask,
      icon: <MessageCircleQuestion className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "set_variable",
      label: t.editor.blockMeta.set_variable,
      icon: <Variable className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "http_request",
      label: t.editor.blockMeta.http_request,
      icon: <Webhook className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "db_insert",
      label: t.editor.blockMeta.db_insert,
      icon: <ListPlus className="h-4 w-4" />,
      group: "db",
    },
    {
      type: "db_get",
      label: t.editor.blockMeta.db_get,
      icon: <Search className="h-4 w-4" />,
      group: "db",
    },
    {
      type: "db_update",
      label: t.editor.blockMeta.db_update,
      icon: <SquarePen className="h-4 w-4" />,
      group: "db",
    },
    {
      type: "db_delete",
      label: t.editor.blockMeta.db_delete,
      icon: <Eraser className="h-4 w-4" />,
      group: "db",
    },
    {
      type: "goto",
      label: t.editor.blockMeta.goto,
      icon: <CornerDownRight className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "delay",
      label: t.editor.blockMeta.delay,
      icon: <Clock className="h-4 w-4" />,
      group: "more",
    },
    {
      type: "fsm_set",
      label: t.editor.blockMeta.fsm_set,
      icon: <Flag className="h-4 w-4" />,
      group: "dialog",
    },
    {
      type: "fsm_listen",
      label: t.editor.blockMeta.fsm_listen,
      icon: <Hourglass className="h-4 w-4" />,
      group: "dialog",
    },
    {
      type: "fsm_if",
      label: t.editor.blockMeta.fsm_if,
      icon: <GitBranch className="h-4 w-4" />,
      group: "dialog",
    },
    {
      type: "fsm_reset",
      label: t.editor.blockMeta.fsm_reset,
      icon: <RotateCcw className="h-4 w-4" />,
      group: "dialog",
    },
  ];
}

function getBlockGroupLabels(t: Translation): Record<BlockGroup, string> {
  return {
    message: t.editor.blockGroups.message,
    keyboard: t.editor.blockGroups.keyboard,
    db: t.editor.blockGroups.db,
    dialog: t.editor.blockGroups.dialog,
    more: t.editor.blockGroups.more,
  };
}

function getTriggerMeta(
  t: Translation,
): { trigger: TriggerKind; label: string; icon: ReactNode; hint: string }[] {
  return [
    {
      trigger: "command",
      label: t.editor.triggers.command,
      icon: <Slash className="h-4 w-4" />,
      hint: "start",
    },
    {
      trigger: "message",
      label: t.editor.triggers.message,
      icon: <MessageCircle className="h-4 w-4" />,
      hint: t.editor.triggers.message,
    },
  ];
}

const DND = "application/x-botforge";
const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2.5;

/** Tile accent: init blocks orange, DB command blocks yellow, dialog (FSM) blocks dark green. */
function blockTone(b: Block | InitBlock): "orange" | "yellow" | "green" | undefined {
  if (isInitBlock(b)) return "orange";
  if (b.type.startsWith("db_")) return "yellow";
  if (b.type.startsWith("fsm_")) return "green";
  return undefined;
}

/** Input classes of the yellow DB blocks (block-level fields). */
const dbField =
  "w-full rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:border-yellow-500";
/** Same, for two DB inputs side by side in a row. */
const dbFieldFlex =
  "min-w-0 flex-1 rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:border-yellow-500";
/** Column/value pair inputs inside the DB block bodies. */
const dbPairField =
  "min-w-0 flex-1 rounded-lg border bg-card px-2 py-1.5 text-xs outline-none focus:border-yellow-500";

/** Blocks save/download when a command is unnamed or names repeat. */
function flowProblem(flow: Flow, t: Translation): string | null {
  const names = flow.commands.map((c) => c.name.trim());
  if (names.some((n) => !n)) return t.editor.flowErrors.commandNeedsName;
  if (new Set(names).size !== names.length) return t.editor.flowErrors.duplicateNames;
  return null;
}

/** Where a dropped payload lands: the plane, a command's block grid, or the init grid. */
type DropTarget =
  { kind: "plane" } | { kind: "cmd"; cid: string; parentId: string | null } | { kind: "init" };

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
    if (bot.data) setFlow(parseFlow(bot.data.flow));
  }, [bot.data]);

  function update(fn: (f: Flow) => Flow | void) {
    setFlow((f) => {
      const c = structuredClone(f);
      const out = fn(c) ?? c;
      syncFlowOrder(out);
      return out;
    });
    setDirty(true);
  }
  const updateCmd = (cid: string, fn: (c: CommandBlock) => void) =>
    update((f) => {
      const c = f.commands.find((x) => x.id === cid);
      if (c) fn(c);
    });
  // Deep find so blocks nested inside «Если админ» update the same way as top-level ones.
  const updateBlock = (cid: string, bid: string, fn: (b: Block) => void) =>
    updateCmd(cid, (c) => {
      const b = findBlockDeep(c.blocks, bid);
      if (b) fn(b);
    });
  const updateInit = (bid: string, fn: (b: InitBlock) => void) =>
    update((f) => {
      const b = f.init.find((x) => x.id === bid);
      if (b) fn(b);
    });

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
      const fromCid = parts[1]!;
      const bid = parts[2]!;
      if (target.kind !== "cmd") {
        toast.error(t.editor.dropErrors.dragBlockIntoCommand);
        return;
      }
      update((f) => {
        const from = f.commands.find((x) => x.id === fromCid);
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
        f.layout[bid] = findFreeCell(taken, cell, blockFootprint(moving, f.layout), bid);
        list.push(moving);
      });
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

  async function save() {
    const problem = flowProblem(flow, t);
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      await saveBotFlow({ data: { id, flow } });
      setDirty(false);
      toast.success(t.editor.saved);
      qc.invalidateQueries({ queryKey: ["bot", id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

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
  const isDiscord = bot.data.platform === "discord";
  const field =
    "w-full rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:border-primary";

  // Grid geometry of the plane and of the init card, straight from the flow (no DOM measuring).
  const initSize = initSectionPixelSize(flow.init, flow.layout);
  const initFp = initSectionFootprint(flow.init, flow.layout);
  const planeSize = gridPixelSize(gridExtent(planeItems(flow)));

  // `cid` is null for init blocks; nested «Если админ» blocks share their command's cid.
  function renderBody(cid: string | null, b: Block | InitBlock) {
    const upd = (fn: (x: Block | InitBlock) => void) => {
      if (cid) updateBlock(cid, b.id, fn);
      else updateInit(b.id, fn);
    };
    const drop = (e: DragEvent, gridEl: HTMLElement | null, parentId: string | null) => {
      if (cid) onDropToGrid(e, gridEl, { kind: "cmd", cid, parentId });
      else onDropToGrid(e, gridEl, { kind: "init" });
    };
    // Shared nested-block grid used by the container blocks («Если админ», «Если шаг», «Любое сообщение»).
    function renderNestedBlocks(
      container: ContainerBlock,
      opts: { accent: "orange" | "green"; emptyText: string; footerNote: string },
    ) {
      const accentBorder =
        opts.accent === "orange" ? "border-orange-500/40" : "border-green-800/40";
      const accentBtn =
        opts.accent === "orange"
          ? "border-orange-500/50 text-orange-600 hover:bg-orange-500/10 dark:text-orange-400"
          : "border-green-800/50 text-green-800 hover:bg-green-800/10 dark:text-green-500";
      return (
        <div>
          <TileGrid
            items={container.blocks}
            layout={flow.layout}
            onDropCell={(e, el) => drop(e, el, container.id)}
            renderTile={(inner, bi) => {
              const size = blockPixelSize(inner, flow.layout);
              const meta = blockMeta(inner);
              return (
                <BlockCard
                  b={inner}
                  label={meta.label}
                  icon={meta.icon}
                  order={bi + 1}
                  dragPayload={`move:${cid ?? ""}:${inner.id}`}
                  onDelete={() =>
                    upd((x) => {
                      if (isContainerBlock(x)) x.blocks = x.blocks.filter((y) => y.id !== inner.id);
                    })
                  }
                  width={size.w}
                  height={size.h}
                  body={renderBody(cid, inner)}
                />
              );
            }}
            empty={
              <div
                className={`absolute inset-0 flex items-center justify-center rounded-xl border border-dashed ${accentBorder} p-3 text-center text-xs text-muted-foreground`}
              >
                {opts.emptyText}
              </div>
            }
          />
          <div className="mt-2 flex items-center gap-2" style={{ height: ADMIN_IF_FOOTER_H - 8 }}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${accentBtn}`}
                >
                  <Plus className="h-4 w-4" /> Блок{" "}
                  <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-96 w-60 overflow-y-auto">
                {(Object.keys(BLOCK_GROUP_LABELS) as BlockGroup[])
                  .filter((g) =>
                    BLOCK_META.some(
                      (m) =>
                        m.group === g && blockSupportedOn(m.type, bot.data.platform as Platform),
                    ),
                  )
                  .map((g, gi) => (
                    <div key={g}>
                      {gi > 0 && <DropdownMenuSeparator />}
                      <DropdownMenuLabel>{BLOCK_GROUP_LABELS[g]}</DropdownMenuLabel>
                      {BLOCK_META.filter(
                        (m) =>
                          m.group === g && blockSupportedOn(m.type, bot.data.platform as Platform),
                      ).map((m) => (
                        <DropdownMenuItem
                          key={m.type}
                          onClick={() => addBlock(m.type, { cid, parentId: container.id })}
                        >
                          {m.icon}
                          {m.label}
                        </DropdownMenuItem>
                      ))}
                    </div>
                  ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <p className="text-[10px] text-muted-foreground">{opts.footerNote}</p>
          </div>
        </div>
      );
    }
    switch (b.type) {
      case "admin":
        return (
          <div className="space-y-2">
            {b.admins.map((a, ai) => (
              <div
                key={ai}
                className="space-y-2 rounded-lg border border-orange-500/40 bg-orange-500/[0.06] p-2"
              >
                <div className="flex items-center gap-1">
                  <input
                    value={a.userId}
                    placeholder="ID пользователя, напр. 123456789"
                    inputMode="numeric"
                    className="w-full rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-orange-500"
                    onChange={(e) =>
                      upd((x) => {
                        if (x.type === "admin")
                          x.admins[ai]!.userId = normalizeUserId(e.target.value);
                      })
                    }
                  />
                  <IconBtn
                    label="Убрать администратора"
                    onClick={() =>
                      upd((x) => {
                        if (x.type === "admin") x.admins.splice(ai, 1);
                      })
                    }
                  >
                    <X className="h-3.5 w-3.5" />
                  </IconBtn>
                </div>
                <div className="flex flex-wrap gap-1">
                  {ADMIN_PERMISSIONS.map((p) => {
                    const on = a.permissions.includes(p.key);
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() =>
                          upd((x) => {
                            if (x.type !== "admin") return;
                            const cur = x.admins[ai]!;
                            cur.permissions = on
                              ? cur.permissions.filter((k) => k !== p.key)
                              : [...cur.permissions, p.key];
                          })
                        }
                        className={`rounded-full border px-2.5 py-1 text-xs transition ${
                          on
                            ? "border-orange-500 bg-orange-500/15 text-orange-600 dark:text-orange-400"
                            : "border-border text-muted-foreground hover:border-orange-500/50 hover:text-foreground"
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            {b.admins.length < MAX_ADMINS && (
              <button
                type="button"
                onClick={() =>
                  upd((x) => {
                    if (x.type === "admin") x.admins.push({ userId: "", permissions: [] });
                  })
                }
                className="rounded-lg border border-dashed border-orange-500/50 px-3 py-1.5 text-sm text-orange-600 dark:text-orange-400"
              >
                + Администратор
              </button>
            )}
            <p className="text-xs text-muted-foreground">
              Администраторы назначаются по ID пользователя — назначить можно до {MAX_ADMINS}.
            </p>
          </div>
        );
      case "admin_if":
        return renderNestedBlocks(b, {
          accent: "orange",
          emptyText: "Перетащите сюда блоки для администратора",
          footerNote: "Выполняется только для администраторов",
        });
      case "fsm_set":
        return (
          <div className="space-y-2">
            <input
              value={b.step}
              placeholder="напр. contact_phone"
              maxLength={MAX_STEP_NAME}
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "fsm_set") x.step = normalizeStepName(e.target.value);
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Запоминает, на каком шаге диалога остановился пользователь.
            </p>
          </div>
        );
      case "fsm_reset":
        return (
          <p className="text-xs text-muted-foreground">
            Стирает текущий шаг пользователя — следующие сообщения больше не будут обрабатываться
            как часть этого диалога.
          </p>
        );
      case "fsm_if":
        return (
          <div className="space-y-2">
            <input
              value={b.step}
              placeholder="напр. contact_phone"
              maxLength={MAX_STEP_NAME}
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "fsm_if") x.step = normalizeStepName(e.target.value);
                })
              }
            />
            {renderNestedBlocks(b, {
              accent: "green",
              emptyText: "Перетащите сюда блоки для этого шага",
              footerNote: "Выполняется, только если пользователь на этом шаге",
            })}
          </div>
        );
      case "fsm_listen":
        return (
          <div className="space-y-2">
            <input
              value={b.step}
              placeholder="напр. contact_phone"
              maxLength={MAX_STEP_NAME}
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "fsm_listen") x.step = normalizeStepName(e.target.value);
                })
              }
            />
            <label className="block space-y-1">
              <span className="text-xs font-medium text-muted-foreground">
                Переменная для текста сообщения
              </span>
              <input
                value={b.variable}
                placeholder="необязательно, напр. answer"
                maxLength={32}
                className={field}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "fsm_listen") x.variable = normalizeVariableName(e.target.value);
                  })
                }
              />
            </label>
            {renderNestedBlocks(b, {
              accent: "green",
              emptyText: "Перетащите сюда блоки — они выполнятся на любое сообщение пользователя",
              footerNote: "Срабатывает на любое сообщение на этом шаге",
            })}
          </div>
        );
      case "commands_menu": {
        const slash = flow.commands.filter((c) => c.trigger === "command");
        const chip = (on: boolean) =>
          `rounded-full border px-2.5 py-1 text-xs transition ${
            on
              ? "border-orange-500 bg-orange-500/15 text-orange-600 dark:text-orange-400"
              : "border-border text-muted-foreground hover:border-orange-500/50 hover:text-foreground"
          }`;
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() =>
                  upd((x) => {
                    if (x.type === "commands_menu") x.all = true;
                  })
                }
                className={chip(b.all)}
              >
                Все команды
              </button>
              {slash.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type !== "commands_menu") return;
                      x.all = false;
                      x.commands = x.commands.includes(c.name)
                        ? x.commands.filter((n) => n !== c.name)
                        : [...x.commands, c.name];
                    })
                  }
                  className={chip(!b.all && b.commands.includes(c.name))}
                >
                  /{c.name || "…"}
                </button>
              ))}
            </div>
            {slash.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Сначала добавьте команды — они появятся в этом списке.
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              {b.all
                ? "В меню Telegram будут показаны все команды."
                : "В меню Telegram будут показаны только выбранные команды."}{" "}
              Описание команды берётся из её поля «Описание».
            </p>
          </div>
        );
      }
      case "message":
        return (
          <textarea
            value={b.text}
            rows={2}
            placeholder="Текст сообщения"
            className={`${field} resize-y`}
            onChange={(e) =>
              upd((x) => {
                if (x.type === "message") x.text = e.target.value;
              })
            }
          />
        );
      case "buttons":
        return (
          <div className="space-y-2">
            <textarea
              value={b.text}
              rows={2}
              placeholder="Текст над кнопками"
              className={`${field} resize-y`}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "buttons") x.text = e.target.value;
                })
              }
            />
            <div className="space-y-2">
              {b.buttons.map((btn, i) => (
                <div key={i} className="space-y-1 rounded-lg border bg-card p-2">
                  <div className="flex items-center gap-1">
                    <input
                      value={btn.label}
                      placeholder="Текст кнопки"
                      className="w-full bg-transparent px-2 py-1.5 text-sm outline-none"
                      onChange={(e) =>
                        upd((x) => {
                          if (x.type === "buttons") x.buttons[i]!.label = e.target.value;
                        })
                      }
                    />
                    <IconBtn
                      label="Убрать кнопку"
                      onClick={() =>
                        upd((x) => {
                          if (x.type === "buttons") x.buttons.splice(i, 1);
                        })
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </IconBtn>
                  </div>
                  <div className="flex items-center gap-1">
                    <Select
                      value={btn.kind}
                      onValueChange={(v) =>
                        upd((x) => {
                          if (x.type === "buttons") x.buttons[i]!.kind = v as InlineButtonKind;
                        })
                      }
                    >
                      <SelectTrigger className="w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="callback">Ответ боту</SelectItem>
                        <SelectItem value="url">Ссылка</SelectItem>
                      </SelectContent>
                    </Select>
                    <input
                      value={btn.value}
                      placeholder={btn.kind === "url" ? "https://…" : "callback_data"}
                      className={`${field} text-xs`}
                      onChange={(e) =>
                        upd((x) => {
                          if (x.type === "buttons") x.buttons[i]!.value = e.target.value;
                        })
                      }
                    />
                  </div>
                </div>
              ))}
              {b.buttons.length < 8 && (
                <button
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "buttons")
                        x.buttons.push({
                          label: `Кнопка ${x.buttons.length + 1}`,
                          kind: "callback",
                          value: "",
                        });
                    })
                  }
                  className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
                >
                  + Кнопка
                </button>
              )}
            </div>
          </div>
        );
      case "reply_keyboard":
        return (
          <div className="space-y-2">
            <textarea
              value={b.text}
              rows={2}
              placeholder="Сообщение, которое придёт вместе с клавиатурой"
              className={`${field} resize-y`}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "reply_keyboard") x.text = e.target.value;
                })
              }
            />
            <div className="space-y-2">
              {b.rows.map((row, ri) => (
                <div key={ri} className="rounded-lg border bg-card p-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {row.map((label, bi) => (
                      <div
                        key={bi}
                        className="flex items-center rounded-md border bg-background pr-1 focus-within:border-primary"
                      >
                        <input
                          value={label}
                          placeholder={`Кнопка ${bi + 1}`}
                          className="w-24 bg-transparent px-2 py-1.5 text-xs outline-none"
                          onChange={(e) =>
                            upd((x) => {
                              if (x.type === "reply_keyboard") x.rows[ri]![bi] = e.target.value;
                            })
                          }
                        />
                        <IconBtn
                          label="Убрать кнопку"
                          onClick={() =>
                            upd((x) => {
                              if (x.type === "reply_keyboard") x.rows[ri]!.splice(bi, 1);
                            })
                          }
                        >
                          <X className="h-3 w-3" />
                        </IconBtn>
                      </div>
                    ))}
                    {row.length < MAX_KB_ROW_BUTTONS && (
                      <button
                        type="button"
                        onClick={() =>
                          upd((x) => {
                            if (x.type === "reply_keyboard")
                              x.rows[ri]!.push(`Кнопка ${x.rows[ri]!.length + 1}`);
                          })
                        }
                        className="rounded-md border border-dashed px-2 py-1 text-xs text-primary"
                      >
                        + Кнопка
                      </button>
                    )}
                    {b.rows.length > 1 && (
                      <IconBtn
                        label="Убрать ряд"
                        onClick={() =>
                          upd((x) => {
                            if (x.type === "reply_keyboard") x.rows.splice(ri, 1);
                          })
                        }
                      >
                        <Trash2 className="h-3 w-3" />
                      </IconBtn>
                    )}
                  </div>
                </div>
              ))}
              {b.rows.length < MAX_KB_ROWS && (
                <button
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "reply_keyboard") x.rows.push(["Кнопка 1"]);
                    })
                  }
                  className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
                >
                  + Ряд кнопок
                </button>
              )}
            </div>
            <input
              value={b.placeholder}
              placeholder="Подсказка в поле ввода (необязательно)"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "reply_keyboard") x.placeholder = e.target.value;
                })
              }
            />
            <div className="flex flex-wrap gap-4 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={b.resize}
                  className="accent-primary"
                  onChange={(e) =>
                    upd((x) => {
                      if (x.type === "reply_keyboard") x.resize = e.target.checked;
                    })
                  }
                />
                Подогнать размер
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={b.oneTime}
                  className="accent-primary"
                  onChange={(e) =>
                    upd((x) => {
                      if (x.type === "reply_keyboard") x.oneTime = e.target.checked;
                    })
                  }
                />
                Скрыть после нажатия
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              Кнопки закрепляются под полем ввода (ReplyKeyboardMarkup), до {MAX_KB_ROW_BUTTONS} в
              ряду.
            </p>
          </div>
        );
      case "remove_keyboard":
        return (
          <div className="space-y-2">
            <input
              value={b.text}
              placeholder="Текст сообщения (необязательно)"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "remove_keyboard") x.text = e.target.value;
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Скрывает закреплённую клавиатуру (ReplyKeyboardRemove).
            </p>
          </div>
        );
      case "poll":
        return (
          <div className="space-y-2">
            <input
              value={b.question}
              placeholder="Вопрос опроса"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "poll") x.question = e.target.value;
                })
              }
            />
            <div className="space-y-2">
              {b.options.map((opt, i) => (
                <div
                  key={i}
                  className="flex items-center rounded-lg border bg-card pr-1 focus-within:border-primary"
                >
                  <input
                    value={opt}
                    placeholder={`Вариант ${i + 1}`}
                    className="w-full bg-transparent px-3 py-1.5 text-sm outline-none"
                    onChange={(e) =>
                      upd((x) => {
                        if (x.type === "poll") x.options[i] = e.target.value;
                      })
                    }
                  />
                  {b.options.length > MIN_POLL_OPTIONS && (
                    <IconBtn
                      label="Убрать вариант"
                      onClick={() =>
                        upd((x) => {
                          if (x.type === "poll") x.options.splice(i, 1);
                        })
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </IconBtn>
                  )}
                </div>
              ))}
              {b.options.length < MAX_POLL_OPTIONS && (
                <button
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "poll")
                        x.options.push(`Вариант ${clampPollOptionCount(x.options.length + 1)}`);
                    })
                  }
                  className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
                >
                  + Вариант
                </button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              Telegram: от {MIN_POLL_OPTIONS} до {MAX_POLL_OPTIONS} вариантов ответа.
            </p>
          </div>
        );
      case "quiz":
        return (
          <div className="space-y-2">
            <input
              value={b.question}
              placeholder="Вопрос викторины"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "quiz") x.question = e.target.value;
                })
              }
            />
            <div className="space-y-2">
              {b.options.map((opt, i) => (
                <div
                  key={i}
                  className="flex items-center gap-1 rounded-lg border bg-card pr-1 focus-within:border-primary"
                >
                  <input
                    type="radio"
                    name={`quiz-correct-${b.id}`}
                    checked={b.correct === i}
                    className="ml-2 accent-primary"
                    title="Верный ответ"
                    onChange={() =>
                      upd((x) => {
                        if (x.type === "quiz") x.correct = i;
                      })
                    }
                  />
                  <input
                    value={opt}
                    placeholder={`Вариант ${i + 1}`}
                    className="w-full bg-transparent px-2 py-1.5 text-sm outline-none"
                    onChange={(e) =>
                      upd((x) => {
                        if (x.type === "quiz") x.options[i] = e.target.value;
                      })
                    }
                  />
                  {b.options.length > MIN_POLL_OPTIONS && (
                    <IconBtn
                      label="Убрать вариант"
                      onClick={() =>
                        upd((x) => {
                          if (x.type === "quiz") {
                            x.options.splice(i, 1);
                            x.correct = clampQuizCorrect(x.correct, x.options.length);
                          }
                        })
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </IconBtn>
                  )}
                </div>
              ))}
              {b.options.length < MAX_POLL_OPTIONS && (
                <button
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "quiz")
                        x.options.push(`Вариант ${clampPollOptionCount(x.options.length + 1)}`);
                    })
                  }
                  className="rounded-lg border border-dashed px-3 py-1.5 text-sm text-primary"
                >
                  + Вариант
                </button>
              )}
            </div>
            <input
              value={b.explanation}
              placeholder="Пояснение после ответа (необязательно)"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "quiz") x.explanation = e.target.value;
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Викторина Telegram: один верный вариант, отмечен точкой слева.
            </p>
          </div>
        );
      case "reaction":
        return (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1">
              {REACTION_EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  onClick={() =>
                    upd((x) => {
                      if (x.type === "reaction") x.emoji = e;
                    })
                  }
                  className={`h-9 w-9 rounded-lg border text-lg leading-none ${b.emoji === e ? "border-primary bg-primary/10" : "bg-card"}`}
                >
                  {e}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={b.big}
                className="accent-primary"
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "reaction") x.big = e.target.checked;
                  })
                }
              />
              Крупная реакция
            </label>
            <p className="text-xs text-muted-foreground">
              Поставит реакцию на сообщение пользователя (setMessageReaction).
            </p>
          </div>
        );
      case "ask":
        return (
          <div className="space-y-2">
            <textarea
              value={b.text}
              rows={2}
              placeholder="Вопрос пользователю"
              className={`${field} resize-y`}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "ask") x.text = e.target.value;
                })
              }
            />
            <input
              value={b.variable}
              placeholder="Имя переменной, напр. user_name"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "ask") x.variable = normalizeVariableName(e.target.value);
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Спросит у пользователя и сохранит ответ в переменную (латиница, цифры, «_»).
            </p>
          </div>
        );
      case "set_variable":
        return (
          <div className="space-y-2">
            <input
              value={b.variable}
              placeholder="Имя переменной, напр. user_name"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "set_variable") x.variable = normalizeVariableName(e.target.value);
                })
              }
            />
            <input
              value={b.value}
              placeholder="Значение, можно {другая_переменная}"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "set_variable") x.value = e.target.value;
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Запишет значение в переменную. В текстах сообщений её можно подставить как {"{имя}"}.
            </p>
          </div>
        );
      case "pin_message":
        return (
          <p className="text-xs text-muted-foreground">
            Закрепит последнее сообщение бота, отправленное выше по сценарию (pinChatMessage).
          </p>
        );
      case "delete_message":
        return (
          <div className="space-y-2">
            <Select
              value={b.target}
              onValueChange={(v) =>
                upd((x) => {
                  if (x.type === "delete_message") x.target = v === "user" ? "user" : "bot_last";
                })
              }
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="bot_last">Сообщение бота (последнее)</SelectItem>
                <SelectItem value="user">Сообщение пользователя</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              Удалит выбранное сообщение (deleteMessage). Свои сообщения бот удаляет в любом чате,
              сообщения пользователей — только в группах, где он админ.
            </p>
          </div>
        );
      case "http_request":
        return (
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Select
                value={b.method}
                onValueChange={(v) =>
                  upd((x) => {
                    if (x.type === "http_request") x.method = v === "POST" ? "POST" : "GET";
                  })
                }
              >
                <SelectTrigger className="w-24">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="GET">GET</SelectItem>
                  <SelectItem value="POST">POST</SelectItem>
                </SelectContent>
              </Select>
              <input
                value={b.url}
                placeholder="https://api.example.com/…"
                className={`${field} text-xs`}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "http_request") x.url = e.target.value;
                  })
                }
              />
            </div>
            {b.method === "POST" && (
              <textarea
                value={b.body}
                rows={2}
                placeholder="Тело запроса (JSON, необязательно)"
                className={`${field} resize-y text-xs`}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "http_request") x.body = e.target.value;
                  })
                }
              />
            )}
            <input
              value={b.variable}
              placeholder="Сохранить ответ в переменную (необязательно)"
              className={field}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "http_request") x.variable = normalizeVariableName(e.target.value);
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Вызов внешнего API: тело ответа можно записать в переменную.
            </p>
          </div>
        );
      case "goto":
        return (
          <div className="space-y-2">
            <div className="flex items-center rounded-lg border bg-background pl-3 focus-within:border-primary">
              <span className="text-muted-foreground">/</span>
              <input
                value={b.command}
                placeholder="имя_команды"
                maxLength={32}
                className="w-full bg-transparent px-1 py-2 text-sm outline-none"
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "goto") x.command = normalizeCommand(e.target.value);
                  })
                }
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Продолжит выполнение блоков указанной команды.
            </p>
          </div>
        );
      case "delay":
        return (
          <label className="flex items-center gap-2 text-sm">
            Подождать
            <input
              type="number"
              min={1}
              max={60}
              value={b.seconds}
              className="w-20 rounded-lg border bg-card px-2 py-1.5 outline-none focus:border-primary"
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "delay") x.seconds = clampDelay(Number(e.target.value));
                })
              }
            />
            сек.
          </label>
        );
      case "db_init":
        return (
          <div className="space-y-2">
            {b.tables.map((t, ti) => (
              <div
                key={ti}
                className="space-y-2 rounded-lg border border-orange-500/40 bg-orange-500/[0.06] p-2"
              >
                <div className="flex items-center gap-1">
                  <input
                    value={t.name}
                    placeholder="Имя таблицы, напр. users"
                    className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-orange-500"
                    onChange={(e) =>
                      upd((x) => {
                        if (x.type === "db_init")
                          x.tables[ti]!.name = normalizeDbName(e.target.value);
                      })
                    }
                  />
                  <IconBtn
                    label="Убрать таблицу"
                    onClick={() =>
                      upd((x) => {
                        if (x.type === "db_init") x.tables.splice(ti, 1);
                      })
                    }
                  >
                    <X className="h-3.5 w-3.5" />
                  </IconBtn>
                </div>
                {t.columns.map((c, ci) => (
                  <div key={ci} className="flex items-center gap-1">
                    <input
                      value={c.name}
                      placeholder="Столбец"
                      className="min-w-0 flex-1 rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus:border-orange-500"
                      onChange={(e) =>
                        upd((x) => {
                          if (x.type === "db_init")
                            x.tables[ti]!.columns[ci]!.name = normalizeDbName(e.target.value);
                        })
                      }
                    />
                    <Select
                      value={c.type}
                      onValueChange={(v) =>
                        upd((x) => {
                          if (
                            x.type === "db_init" &&
                            (DB_COLUMN_TYPES as readonly string[]).includes(v)
                          )
                            x.tables[ti]!.columns[ci]!.type = v as DbColumnType;
                        })
                      }
                    >
                      <SelectTrigger className="w-24 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="text">Текст</SelectItem>
                        <SelectItem value="integer">Число</SelectItem>
                        <SelectItem value="real">Дробное</SelectItem>
                      </SelectContent>
                    </Select>
                    <IconBtn
                      label="Убрать столбец"
                      onClick={() =>
                        upd((x) => {
                          if (x.type === "db_init") x.tables[ti]!.columns.splice(ci, 1);
                        })
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </IconBtn>
                  </div>
                ))}
                {t.columns.length < MAX_DB_COLUMNS && (
                  <button
                    type="button"
                    onClick={() =>
                      upd((x) => {
                        if (x.type === "db_init")
                          x.tables[ti]!.columns.push({ name: "", type: "text" });
                      })
                    }
                    className="rounded-lg border border-dashed border-orange-500/50 px-3 py-1 text-xs text-orange-600 dark:text-orange-400"
                  >
                    + Столбец
                  </button>
                )}
              </div>
            ))}
            {b.tables.length < MAX_DB_TABLES && (
              <button
                type="button"
                onClick={() =>
                  upd((x) => {
                    if (x.type === "db_init")
                      x.tables.push({ name: "", columns: [{ name: "", type: "text" }] });
                  })
                }
                className="rounded-lg border border-dashed border-orange-500/50 px-3 py-1.5 text-sm text-orange-600 dark:text-orange-400"
              >
                + Таблица
              </button>
            )}
            <p className="text-xs text-muted-foreground">
              Таблицы создаются при запуске бота (SQLite, CREATE TABLE). Столбец — текст, число или
              дробное; у каждой таблицы есть столбец id (авто), если не задан свой.
            </p>
          </div>
        );
      case "db_insert":
        return (
          <div className="space-y-2">
            <input
              value={b.table}
              placeholder="Таблица, напр. users"
              className={dbField}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "db_insert") x.table = normalizeDbName(e.target.value);
                })
              }
            />
            <DbPairs
              pairs={b.values}
              colPlaceholder="Столбец"
              valuePlaceholder="Значение, можно {переменную}"
              addLabel="+ Значение"
              max={MAX_DB_PAIRS}
              onPatch={(i, patch) =>
                upd((x) => {
                  if (x.type === "db_insert") Object.assign(x.values[i] ?? {}, patch);
                })
              }
              onAdd={() =>
                upd((x) => {
                  if (x.type === "db_insert") x.values.push({ column: "", value: "" });
                })
              }
              onRemove={(i) =>
                upd((x) => {
                  if (x.type === "db_insert") x.values.splice(i, 1);
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Добавит строку в таблицу. Таблица создаётся блоком «База данных» в Инициализации.
            </p>
          </div>
        );
      case "db_get":
        return (
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                value={b.table}
                placeholder="Таблица"
                className={dbFieldFlex}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "db_get") x.table = normalizeDbName(e.target.value);
                  })
                }
              />
              <input
                value={b.column}
                placeholder="Столбец (пусто = первый)"
                className={dbFieldFlex}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "db_get") x.column = normalizeDbName(e.target.value);
                  })
                }
              />
            </div>
            <input
              value={b.variable}
              placeholder="Сохранить в переменную, напр. user_name"
              className={dbField}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "db_get") x.variable = normalizeVariableName(e.target.value);
                })
              }
            />
            <DbPairs
              pairs={b.conditions}
              colPlaceholder="Столбец условия"
              valuePlaceholder="Значение"
              addLabel="+ Условие"
              max={MAX_DB_PAIRS}
              onPatch={(i, patch) =>
                upd((x) => {
                  if (x.type === "db_get") Object.assign(x.conditions[i] ?? {}, patch);
                })
              }
              onAdd={() =>
                upd((x) => {
                  if (x.type === "db_get") x.conditions.push({ column: "", value: "" });
                })
              }
              onRemove={(i) =>
                upd((x) => {
                  if (x.type === "db_get") x.conditions.splice(i, 1);
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Найдёт первую подходящую строку и запишет значение в переменную. Без условий — первая
              строка таблицы.
            </p>
          </div>
        );
      case "db_update":
        return (
          <div className="space-y-2">
            <input
              value={b.table}
              placeholder="Таблица"
              className={dbField}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "db_update") x.table = normalizeDbName(e.target.value);
                })
              }
            />
            <p className="text-[10px] font-semibold uppercase tracking-wider text-yellow-600 dark:text-yellow-400">
              Новые значения
            </p>
            <DbPairs
              pairs={b.values}
              colPlaceholder="Столбец"
              valuePlaceholder="Значение, можно {переменную}"
              addLabel="+ Значение"
              max={MAX_DB_PAIRS}
              onPatch={(i, patch) =>
                upd((x) => {
                  if (x.type === "db_update") Object.assign(x.values[i] ?? {}, patch);
                })
              }
              onAdd={() =>
                upd((x) => {
                  if (x.type === "db_update") x.values.push({ column: "", value: "" });
                })
              }
              onRemove={(i) =>
                upd((x) => {
                  if (x.type === "db_update") x.values.splice(i, 1);
                })
              }
            />
            <p className="text-[10px] font-semibold uppercase tracking-wider text-yellow-600 dark:text-yellow-400">
              Условия
            </p>
            <DbPairs
              pairs={b.conditions}
              colPlaceholder="Столбец условия"
              valuePlaceholder="Значение"
              addLabel="+ Условие"
              max={MAX_DB_PAIRS}
              onPatch={(i, patch) =>
                upd((x) => {
                  if (x.type === "db_update") Object.assign(x.conditions[i] ?? {}, patch);
                })
              }
              onAdd={() =>
                upd((x) => {
                  if (x.type === "db_update") x.conditions.push({ column: "", value: "" });
                })
              }
              onRemove={(i) =>
                upd((x) => {
                  if (x.type === "db_update") x.conditions.splice(i, 1);
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Изменит строки, подходящие под условия. Без условий — все строки таблицы.
            </p>
          </div>
        );
      case "db_delete":
        return (
          <div className="space-y-2">
            <input
              value={b.table}
              placeholder="Таблица"
              className={dbField}
              onChange={(e) =>
                upd((x) => {
                  if (x.type === "db_delete") x.table = normalizeDbName(e.target.value);
                })
              }
            />
            <DbPairs
              pairs={b.conditions}
              colPlaceholder="Столбец условия"
              valuePlaceholder="Значение"
              addLabel="+ Условие"
              max={MAX_DB_PAIRS}
              onPatch={(i, patch) =>
                upd((x) => {
                  if (x.type === "db_delete") Object.assign(x.conditions[i] ?? {}, patch);
                })
              }
              onAdd={() =>
                upd((x) => {
                  if (x.type === "db_delete") x.conditions.push({ column: "", value: "" });
                })
              }
              onRemove={(i) =>
                upd((x) => {
                  if (x.type === "db_delete") x.conditions.splice(i, 1);
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Удалит строки по условиям. Без условий — удалит все записи таблицы.
            </p>
          </div>
        );
      case "embed":
        return (
          <div className="space-y-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Заголовок</p>
              <input
                value={b.title}
                placeholder="Заголовок embed-сообщения"
                className={field}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "embed") x.title = e.target.value;
                  })
                }
              />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Описание</p>
              <textarea
                value={b.description}
                rows={3}
                placeholder="Текст embed (можно использовать {переменные})"
                className={`${field} resize-y`}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "embed") x.description = e.target.value;
                  })
                }
              />
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Цвет полоски (HEX)</p>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={b.color || "#5865f2"}
                  onChange={(e) =>
                    upd((x) => {
                      if (x.type === "embed") x.color = normalizeHexColor(e.target.value);
                    })
                  }
                  className="h-9 w-10 cursor-pointer rounded border bg-transparent p-0.5"
                />
                <input
                  value={b.color}
                  placeholder="#5865f2"
                  className={field}
                  onChange={(e) =>
                    upd((x) => {
                      if (x.type === "embed") x.color = normalizeHexColor(e.target.value);
                    })
                  }
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              Карточка с цветной полосой сбоку. Доступно только в Discord.
            </p>
          </div>
        );
      case "set_role":
        return (
          <div className="space-y-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Действие</p>
              <Select
                value={b.action}
                onValueChange={(v) =>
                  upd((x) => {
                    if (x.type === "set_role" && (v === "give" || v === "remove")) {
                      x.action = v;
                    }
                  })
                }
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="give">Выдать роль</SelectItem>
                  <SelectItem value="remove">Забрать роль</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <p className="text-xs font-medium text-muted-foreground">ID роли (Snowflake)</p>
              <input
                value={b.roleId}
                placeholder="ID роли, напр. 123456789012345678"
                inputMode="numeric"
                className={field}
                onChange={(e) =>
                  upd((x) => {
                    if (x.type === "set_role") x.roleId = normalizeUserId(e.target.value);
                  })
                }
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Выдаёт или забирает роль у пользователя. Бот должен иметь право «Управление ролями»
              (Manage Roles), а его роль на сервере должна быть выше выдаваемой.
            </p>
          </div>
        );
    }
  }

  return (
    <div className="flex min-h-screen flex-col lg:h-screen lg:overflow-hidden">
      <header className="border-b">
        <div className="flex items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-4">
            <Link to="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
              {t.editor.backToBots}
            </Link>
            <div>
              <p className="font-semibold">{bot.data.name}</p>
              <p className="text-xs text-muted-foreground">
                {isDiscord ? "Discord" : "Telegram"} · {t.editor.draft}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <CollaboratorsButton botId={id} role={bot.data.role ?? "owner"} />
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
        <aside className="min-h-0 overflow-y-auto border-b p-5 lg:border-r lg:border-b-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t.editor.blocksSidebar}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">{t.editor.dragHint}</p>
          <div className="mt-3 space-y-2">
            {TRIGGER_META.map((t) => (
              <PaletteItem
                key={t.trigger}
                payload={t.trigger === "command" ? "new:command" : "new:message_trigger"}
                icon={t.icon}
                label={t.label}
                primary
                onClick={() => addTrigger(t.trigger)}
              />
            ))}
            {INIT_META.filter((m) =>
              initBlockSupportedOn(m.type, bot.data.platform as Platform),
            ).map((m) => (
              <PaletteItem
                key={m.type}
                payload={`new:${m.type}`}
                icon={m.icon}
                label={m.label}
                tone="orange"
                onClick={() => addInit(m.type)}
              />
            ))}
            {(() => {
              const supported = BLOCK_META.filter((b) =>
                blockSupportedOn(b.type, bot.data.platform as Platform),
              );
              const regular = supported.filter((b) => b.group !== "dialog");
              const fsm = supported.filter((b) => b.group === "dialog");
              return (
                <>
                  {regular.map((b) => (
                    <PaletteItem
                      key={b.type}
                      payload={`new:${b.type}`}
                      icon={b.icon}
                      label={b.label}
                      tone={b.group === "db" ? "yellow" : undefined}
                      onClick={() => addBlock(b.type)}
                    />
                  ))}
                  {fsm.length > 0 && (
                    <>
                      <div className="border-t border-green-800/30 pt-3">
                        <p className="text-xs font-semibold uppercase tracking-wider text-green-800 dark:text-green-500">
                          {t.editor.fsmCategory}
                        </p>
                      </div>
                      {fsm.map((b) => (
                        <PaletteItem
                          key={b.type}
                          payload={`new:${b.type}`}
                          icon={b.icon}
                          label={b.label}
                          tone="green"
                          onClick={() => addBlock(b.type)}
                        />
                      ))}
                    </>
                  )}
                </>
              );
            })()}
          </div>
        </aside>

        <main
          ref={viewportRef}
          className="bg-glow relative min-h-[70vh] overflow-hidden lg:min-h-0"
          onPointerDown={startPan}
          onPointerMove={movePan}
          onPointerUp={endPan}
          onPointerCancel={endPan}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => onDropToGrid(e, planeRef.current, { kind: "plane" })}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              backgroundImage: "radial-gradient(circle, var(--color-border) 1px, transparent 1px)",
              backgroundPosition: `${view.x}px ${view.y}px`,
              backgroundSize: `${32 * view.scale}px ${32 * view.scale}px`,
            }}
          />
          <div
            className="absolute left-0 top-0"
            style={{
              transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
              transformOrigin: "0 0",
            }}
          >
            <div
              ref={planeRef}
              data-grid
              className="relative cursor-default"
              style={{ width: planeSize.w, height: planeSize.h }}
            >
              <section
                data-card
                draggable
                onDragStart={(e) => {
                  e.stopPropagation();
                  e.dataTransfer.setData(DND, "moveinitcard");
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) =>
                  onDropToGrid(e, (e.currentTarget as HTMLElement).querySelector("[data-grid]"), {
                    kind: "init",
                  })
                }
                className="absolute rounded-2xl border border-orange-500/40 bg-orange-500/[0.04] p-6 shadow-sm"
                style={{
                  left: flow.initPos.c * CELL_W,
                  top: flow.initPos.r * CELL_H,
                  width: initSize.w,
                }}
              >
                <div className="flex items-start gap-3" style={{ height: INIT_HEADER_H }}>
                  <div className="flex-1">
                    <p className="text-xs font-semibold uppercase tracking-wider text-orange-600 dark:text-orange-400">
                      {t.editor.initializationLabel}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">{t.editor.initSubtitle}</p>
                  </div>
                  <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-orange-500/60" />
                </div>
                <TileGrid
                  items={flow.init}
                  layout={flow.layout}
                  onDropCell={(e, el) => onDropToGrid(e, el, { kind: "init" })}
                  renderTile={(b, bi) => {
                    const size = blockPixelSize(b, flow.layout);
                    const meta = blockMeta(b);
                    return (
                      <BlockCard
                        b={b}
                        label={meta.label}
                        icon={meta.icon}
                        order={bi + 1}
                        dragPayload={`moveinit:${b.id}`}
                        onDelete={() =>
                          update((f) => {
                            f.init = f.init.filter((x) => x.id !== b.id);
                            delete f.layout[b.id];
                          })
                        }
                        width={size.w}
                        height={size.h}
                        body={renderBody(null, b)}
                      />
                    );
                  }}
                  empty={
                    <div className="absolute inset-0 flex items-center justify-center rounded-xl border border-dashed border-orange-500/40 p-4 text-center text-sm text-muted-foreground">
                      {t.editor.dragInitHint}
                    </div>
                  }
                />
                <div className="mt-2" style={{ height: CARD_FOOTER_H - 8 }}>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="flex items-center gap-2 rounded-lg border border-orange-500/50 px-3 py-1.5 text-sm text-orange-600 hover:bg-orange-500/10 dark:text-orange-400"
                      >
                        <Plus className="h-4 w-4" /> {t.editor.block}{" "}
                        <ChevronDown className="h-3.5 w-3.5 opacity-60" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-60">
                      {INIT_META.map((m) => (
                        <DropdownMenuItem key={m.type} onClick={() => addInit(m.type)}>
                          {m.icon}
                          {m.label}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </section>
              {flow.commands.length === 0 && (
                <div
                  data-card
                  className="absolute rounded-2xl border border-dashed p-10 text-center text-muted-foreground"
                  style={{
                    left: (flow.initPos.c + initFp.cw) * CELL_W,
                    top: flow.initPos.r * CELL_H,
                    width: 520,
                  }}
                >
                  {t.editor.dragCmdHint}
                </div>
              )}
              {flow.commands.map((c, ci) => {
                const cSize = commandPixelSize(c, flow.layout);
                const cPos = flow.layout[c.id] ?? { c: 0, r: 0 };
                return (
                  <div
                    data-card
                    key={c.id}
                    draggable
                    onDragStart={(e) => {
                      e.stopPropagation();
                      e.dataTransfer.setData(DND, `movecard:${c.id}`);
                    }}
                    onClick={() => setSelId(c.id)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setOverId(c.id);
                    }}
                    onDragLeave={() => setOverId((o) => (o === c.id ? null : o))}
                    onDrop={(e) =>
                      onDropToGrid(
                        e,
                        (e.currentTarget as HTMLElement).querySelector("[data-grid]"),
                        { kind: "cmd", cid: c.id, parentId: null },
                      )
                    }
                    className={`absolute rounded-2xl border bg-card p-6 shadow-sm transition ${preview?.id === c.id ? "border-primary" : ""} ${overId === c.id ? "ring-2 ring-primary" : ""}`}
                    style={{
                      left: cPos.c * CELL_W,
                      top: cPos.r * CELL_H,
                      width: cSize.w,
                    }}
                  >
                    <div className="flex flex-col gap-2" style={{ height: CARD_HEADER_H }}>
                      <div className="flex items-center gap-3">
                        <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" />
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                          {triggerMeta(c.trigger).icon}
                        </span>
                        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                          {triggerMeta(c.trigger).label}
                        </span>
                        <span className="flex h-6 min-w-6 items-center justify-center rounded-full border px-1.5 text-xs text-muted-foreground">
                          {ci + 1}
                        </span>
                        <div className="ml-auto flex gap-1">
                          <IconBtn
                            label="Удалить"
                            onClick={() =>
                              update((f) => {
                                f.commands = f.commands.filter((x) => x.id !== c.id);
                                delete f.layout[c.id];
                              })
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </IconBtn>
                        </div>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div className="flex items-center rounded-lg border bg-background pl-3 focus-within:border-primary">
                          {c.trigger === "command" && (
                            <span className="text-muted-foreground">/</span>
                          )}
                          <input
                            value={c.name}
                            placeholder={triggerMeta(c.trigger).hint}
                            maxLength={c.trigger === "command" ? 32 : MAX_TRIGGER_TEXT}
                            className="w-full bg-transparent px-1 py-2 text-sm outline-none"
                            onChange={(e) =>
                              updateCmd(c.id, (x) => {
                                x.name =
                                  x.trigger === "command"
                                    ? normalizeCommand(e.target.value)
                                    : e.target.value;
                              })
                            }
                          />
                        </div>
                        <input
                          value={c.description}
                          placeholder="Описание (необязательно)"
                          className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                          onChange={(e) =>
                            updateCmd(c.id, (x) => {
                              x.description = e.target.value;
                            })
                          }
                        />
                      </div>
                    </div>

                    <TileGrid
                      items={c.blocks}
                      layout={flow.layout}
                      onDropCell={(e, el) =>
                        onDropToGrid(e, el, { kind: "cmd", cid: c.id, parentId: null })
                      }
                      renderTile={(b, bi) => {
                        const size = blockPixelSize(b, flow.layout);
                        const meta = blockMeta(b);
                        return (
                          <BlockCard
                            b={b}
                            label={meta.label}
                            icon={meta.icon}
                            order={bi + 1}
                            dragPayload={`move:${c.id}:${b.id}`}
                            onDelete={() =>
                              update((f) => {
                                const cmd = f.commands.find((x) => x.id === c.id);
                                if (!cmd) return;
                                cmd.blocks = cmd.blocks.filter((y) => y.id !== b.id);
                                delete f.layout[b.id];
                              })
                            }
                            width={size.w}
                            height={size.h}
                            body={renderBody(c.id, b)}
                          />
                        );
                      }}
                      empty={
                        <div className="absolute inset-0 flex items-center justify-center rounded-xl border border-dashed p-4 text-center text-sm text-muted-foreground">
                          {t.editor.dragBlocksHint}
                        </div>
                      }
                    />
                    <div
                      className="mt-2 flex flex-wrap items-center gap-2"
                      style={{ height: CARD_FOOTER_H - 8 }}
                    >
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm hover:bg-secondary"
                          >
                            <Plus className="h-4 w-4" /> {t.editor.block}{" "}
                            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="start"
                          className="max-h-96 w-60 overflow-y-auto"
                        >
                          {(Object.keys(BLOCK_GROUP_LABELS) as BlockGroup[])
                            .filter((g) =>
                              BLOCK_META.some(
                                (m) =>
                                  m.group === g &&
                                  blockSupportedOn(m.type, bot.data.platform as Platform),
                              ),
                            )
                            .map((g, gi) => (
                              <div key={g}>
                                {gi > 0 && <DropdownMenuSeparator />}
                                <DropdownMenuLabel>{BLOCK_GROUP_LABELS[g]}</DropdownMenuLabel>
                                {BLOCK_META.filter(
                                  (m) =>
                                    m.group === g &&
                                    blockSupportedOn(m.type, bot.data.platform as Platform),
                                ).map((m) => (
                                  <DropdownMenuItem
                                    key={m.type}
                                    onClick={() => addBlock(m.type, { cid: c.id })}
                                  >
                                    {m.icon}
                                    {m.label}
                                  </DropdownMenuItem>
                                ))}
                              </div>
                            ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          addBlock("message", { cid: c.id });
                        }}
                        className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm text-primary hover:bg-secondary"
                      >
                        <Plus className="h-4 w-4" /> {t.editor.messageQuickAdd}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </main>

        <aside className="min-h-0 overflow-y-auto border-t p-5 lg:border-t-0 lg:border-l">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t.editor.preview}
          </p>
          {flow.init.length > 0 && (
            <div className="mt-3 space-y-2 rounded-2xl border border-orange-500/40 bg-orange-500/[0.04] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-orange-600 dark:text-orange-400">
                {t.editor.initializationLabel}
              </p>
              {flow.init.map((b) => (
                <PreviewBlock key={b.id} b={b} />
              ))}
            </div>
          )}
          <div className="mt-3 rounded-2xl border bg-card p-4">
            <div className="flex items-center gap-3 border-b pb-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary font-bold text-primary-foreground">
                {bot.data.name[0]?.toUpperCase()}
              </div>
              <div>
                <p className="text-sm font-semibold">{bot.data.name}</p>
                <p className="text-xs text-muted-foreground">{t.editor.botLabel}</p>
              </div>
            </div>
            <div className="min-h-48 space-y-2 py-4 text-sm">
              {!preview && (
                <p className="text-center text-muted-foreground">{t.editor.noCommands}</p>
              )}
              {preview && (
                <>
                  <p className="ml-auto w-fit max-w-[80%] rounded-2xl rounded-tr-sm bg-primary px-3 py-2 text-primary-foreground">
                    {preview.trigger === "command"
                      ? `/${preview.name || "…"}`
                      : preview.name || "…"}
                  </p>
                  {preview.blocks.map((b) => (
                    <PreviewBlock key={b.id} b={b} />
                  ))}
                </>
              )}
            </div>
          </div>
          {flow.commands.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {flow.commands.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelId(c.id)}
                  className={`rounded-full border px-3 py-1 text-xs ${preview?.id === c.id ? "border-primary text-primary" : "text-muted-foreground"}`}
                >
                  {c.trigger === "command" ? `/${c.name || "…"}` : `«${c.name || "…"}»`}
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function PreviewBlock({ b }: { b: Block | InitBlock }) {
  const bubble =
    "w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-tl-sm bg-bubble px-3 py-2";
  const empty = <span className="text-muted-foreground">Пустое сообщение</span>;
  switch (b.type) {
    case "admin":
      return (
        <div className="max-w-[85%] space-y-1.5 rounded-2xl rounded-tl-sm border border-orange-500/40 bg-orange-500/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <ShieldCheck className="h-3.5 w-3.5" /> Администраторы
          </p>
          {b.admins.map((a, i) => (
            <div key={i} className="text-xs">
              <p className="font-medium">{a.userId ? `ID ${a.userId}` : "ID не указан"}</p>
              <p className="text-[10px] text-muted-foreground">
                {a.permissions.length > 0
                  ? a.permissions
                      .map((k) => ADMIN_PERMISSIONS.find((p) => p.key === k)?.label)
                      .join(" · ")
                  : "права не выбраны"}
              </p>
            </div>
          ))}
        </div>
      );
    case "message":
      return <p className={bubble}>{b.text || empty}</p>;
    case "admin_if":
      return (
        <div className="max-w-[85%] space-y-1.5 rounded-2xl rounded-tl-sm border border-orange-500/40 bg-orange-500/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <UserCheck className="h-3.5 w-3.5" /> Если пользователь админ
          </p>
          <div className="space-y-2 border-l-2 border-dashed border-orange-500/40 pl-3">
            {b.blocks.length === 0 ? (
              <p className="text-[10px] text-muted-foreground">Нет блоков</p>
            ) : (
              b.blocks.map((x) => <PreviewBlock key={x.id} b={x} />)
            )}
          </div>
          <p className="text-[10px] text-muted-foreground">Не-админ пропускает блок</p>
        </div>
      );
    case "fsm_set":
      return (
        <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-green-800/40 bg-green-800/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-green-800 dark:text-green-500">
            <Flag className="h-3.5 w-3.5" /> Шаг: {b.step || "не указан"}
          </p>
        </div>
      );
    case "fsm_reset":
      return (
        <div className="max-w-[85%] rounded-2xl rounded-tl-sm border border-green-800/40 bg-green-800/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-green-800 dark:text-green-500">
            <RotateCcw className="h-3.5 w-3.5" /> Сброс шага
          </p>
        </div>
      );
    case "fsm_if":
      return (
        <div className="max-w-[85%] space-y-1.5 rounded-2xl rounded-tl-sm border border-green-800/40 bg-green-800/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-green-800 dark:text-green-500">
            <GitBranch className="h-3.5 w-3.5" /> Если шаг: {b.step || "не указан"}
          </p>
          <div className="space-y-2 border-l-2 border-dashed border-green-800/40 pl-3">
            {b.blocks.length === 0 ? (
              <p className="text-[10px] text-muted-foreground">Нет блоков</p>
            ) : (
              b.blocks.map((x) => <PreviewBlock key={x.id} b={x} />)
            )}
          </div>
        </div>
      );
    case "fsm_listen":
      return (
        <div className="max-w-[85%] space-y-1.5 rounded-2xl rounded-tl-sm border border-green-800/40 bg-green-800/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-green-800 dark:text-green-500">
            <Hourglass className="h-3.5 w-3.5" /> Любое сообщение на шаге: {b.step || "не указан"}
          </p>
          {b.variable && <p className="text-[10px] text-muted-foreground">Текст → {b.variable}</p>}
          <div className="space-y-2 border-l-2 border-dashed border-green-800/40 pl-3">
            {b.blocks.length === 0 ? (
              <p className="text-[10px] text-muted-foreground">Нет блоков</p>
            ) : (
              b.blocks.map((x) => <PreviewBlock key={x.id} b={x} />)
            )}
          </div>
        </div>
      );
    case "commands_menu":
      return (
        <div className="max-w-[85%] space-y-1 rounded-2xl rounded-tl-sm border border-orange-500/40 bg-orange-500/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <Menu className="h-3.5 w-3.5" /> Команды в меню
          </p>
          <p className="text-xs">
            {b.all
              ? "все команды"
              : b.commands.length > 0
                ? b.commands.map((n) => `/${n}`).join(" ")
                : "не выбраны"}
          </p>
        </div>
      );
    case "buttons":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.text || empty}</p>
          <div className="grid grid-cols-2 gap-1">
            {b.buttons.map((btn, i) => (
              <span
                key={i}
                className="flex items-center justify-center gap-1 truncate rounded-lg bg-secondary px-2 py-1.5 text-center text-xs text-primary"
              >
                {btn.kind === "url" && <Link2 className="h-3 w-3 shrink-0" />}
                {btn.label || "…"}
              </span>
            ))}
          </div>
        </div>
      );
    case "poll":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.question || "Опрос"}</p>
          <div className="space-y-1">
            {b.options.map((o, i) => (
              <div
                key={i}
                className="flex items-center gap-2 rounded-lg bg-secondary px-2 py-1.5 text-xs text-primary"
              >
                <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-primary" />
                <span className="truncate">{o || "…"}</span>
              </div>
            ))}
          </div>
        </div>
      );
    case "quiz":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.question || "Викторина"}</p>
          <div className="space-y-1">
            {b.options.map((o, i) => (
              <div
                key={i}
                className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${i === b.correct ? "bg-primary/15 text-foreground" : "bg-secondary text-primary"}`}
              >
                <span
                  className={`h-2.5 w-2.5 shrink-0 rounded-full border border-primary ${i === b.correct ? "bg-primary" : ""}`}
                />
                <span className="truncate">{o || "…"}</span>
              </div>
            ))}
          </div>
          {b.explanation && <p className="text-[10px] text-muted-foreground">{b.explanation}</p>}
        </div>
      );
    case "reaction":
      return (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className={b.big ? "text-2xl" : "text-base"}>{b.emoji}</span> реакция на сообщение
          пользователя
        </p>
      );
    case "ask":
      return (
        <div className="max-w-[85%] space-y-1">
          <p className={bubble}>{b.text || empty}</p>
          <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <MessageCircleQuestion className="h-3 w-3" /> сохранит ответ
            {b.variable ? ` в «${b.variable}»` : ""}
          </p>
        </div>
      );
    case "set_variable":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Variable className="h-3 w-3" /> {b.variable || "…"} = {b.value || "…"}
        </p>
      );
    case "pin_message":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Pin className="h-3 w-3" /> закрепит сообщение бота
        </p>
      );
    case "delete_message":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <MessageSquareX className="h-3 w-3" /> удалит{" "}
          {b.target === "user" ? "сообщение пользователя" : "сообщение бота"}
        </p>
      );
    case "http_request":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Webhook className="h-3 w-3" /> {b.method} {b.url || "…"}
          {b.variable ? ` → «${b.variable}»` : ""}
        </p>
      );
    case "goto":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <CornerDownRight className="h-3 w-3" /> переход к /{b.command || "…"}
        </p>
      );
    case "delay":
      return <p className="text-center text-xs text-muted-foreground">⏱ пауза {b.seconds} сек.</p>;
    case "reply_keyboard":
      return (
        <div className="max-w-[85%] space-y-1">
          {b.text && <p className={bubble}>{b.text}</p>}
          <div className="space-y-1 rounded-xl bg-secondary p-1.5">
            {b.rows.map((row, ri) => (
              <div key={ri} className="flex gap-1">
                {row.map((l, i) => (
                  <span
                    key={i}
                    className="flex-1 truncate rounded-lg bg-background px-2 py-1.5 text-center text-xs"
                  >
                    {l || "…"}
                  </span>
                ))}
              </div>
            ))}
            {b.placeholder && (
              <p className="px-2 pb-0.5 text-[10px] text-muted-foreground">{b.placeholder}</p>
            )}
          </div>
          <p className="text-[10px] text-muted-foreground">
            Клавиатура под полем ввода{b.oneTime ? ", скроется после нажатия" : ""}
          </p>
        </div>
      );
    case "remove_keyboard":
      return (
        <div className="max-w-[85%] space-y-1">
          {b.text && <p className={bubble}>{b.text}</p>}
          <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
            <KeyboardOff className="h-3 w-3" /> клавиатура скрыта
          </p>
        </div>
      );
    case "db_init":
      return (
        <div className="max-w-[85%] space-y-1 rounded-2xl rounded-tl-sm border border-orange-500/40 bg-orange-500/10 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400">
            <Database className="h-3.5 w-3.5" /> Таблицы БД
          </p>
          {b.tables.length === 0 && (
            <p className="text-[10px] text-muted-foreground">таблицы не заданы</p>
          )}
          {b.tables.map((t, i) => (
            <p key={i} className="truncate text-xs">
              <span className="font-medium">{t.name || "…"}</span>{" "}
              <span className="text-muted-foreground">
                {t.columns
                  .filter((c) => c.name)
                  .map((c) => `${c.name}:${c.type}`)
                  .join(", ") || "без столбцов"}
              </span>
            </p>
          ))}
        </div>
      );
    case "db_insert":
      return (
        <p className="flex items-center gap-1 text-[10px] text-yellow-600 dark:text-yellow-400">
          <ListPlus className="h-3 w-3" /> в {b.table || "…"}:{" "}
          {b.values
            .filter((v) => v.column)
            .map((v) => `${v.column}=${v.value || "…"}`)
            .join(", ") || "…"}
        </p>
      );
    case "db_get":
      return (
        <p className="flex items-center gap-1 text-[10px] text-yellow-600 dark:text-yellow-400">
          <Search className="h-3 w-3" /> из {b.table || "…"}.{b.column || "*"}
          {b.conditions.some((c) => c.column)
            ? ` (${b.conditions
                .filter((c) => c.column)
                .map((c) => `${c.column}=${c.value || "…"}`)
                .join(" и ")})`
            : ""}{" "}
          → «{b.variable || "…"}»
        </p>
      );
    case "db_update":
      return (
        <p className="flex items-center gap-1 text-[10px] text-yellow-600 dark:text-yellow-400">
          <SquarePen className="h-3 w-3" /> {b.table || "…"}:{" "}
          {b.values
            .filter((v) => v.column)
            .map((v) => `${v.column}=${v.value || "…"}`)
            .join(", ") || "…"}
          {b.conditions.some((c) => c.column)
            ? ` (${b.conditions
                .filter((c) => c.column)
                .map((c) => `${c.column}=${c.value || "…"}`)
                .join(" и ")})`
            : ""}
        </p>
      );
    case "db_delete":
      return (
        <p className="flex items-center gap-1 text-[10px] text-yellow-600 dark:text-yellow-400">
          <Eraser className="h-3 w-3" /> удалить из {b.table || "…"}
          {b.conditions.some((c) => c.column)
            ? ` (${b.conditions
                .filter((c) => c.column)
                .map((c) => `${c.column}=${c.value || "…"}`)
                .join(" и ")})`
            : " (все записи)"}
        </p>
      );
    case "embed":
      return (
        <div
          className="max-w-[85%] rounded-r-lg border-l-4 bg-muted/50 p-2 text-xs shadow-xs"
          style={{ borderLeftColor: b.color || "var(--color-primary)" }}
        >
          {b.title && <p className="truncate font-semibold">{b.title}</p>}
          {b.description && (
            <p className="line-clamp-2 whitespace-pre-wrap text-muted-foreground">
              {b.description}
            </p>
          )}
          {!b.title && !b.description && (
            <p className="italic text-muted-foreground">Embed-сообщение</p>
          )}
        </div>
      );
    case "set_role":
      return (
        <p className="flex items-center gap-1 text-[10px] text-muted-foreground">
          <Tag className="h-3 w-3" />
          {b.action === "give" ? "Выдать роль" : "Забрать роль"}: {b.roleId || "ID роли"}
        </p>
      );
  }
}

/** Grid of block tiles: a cell can hold one block, drops land on the nearest free cell. */
function TileGrid({
  items,
  layout,
  onDropCell,
  renderTile,
  empty,
}: {
  items: (Block | InitBlock)[];
  layout: Layout;
  onDropCell: (e: DragEvent, gridEl: HTMLElement) => void;
  renderTile: (item: Block | InitBlock, index: number) => ReactNode;
  empty?: ReactNode;
}) {
  const placed = placedItems(items, layout, (x) => blockFootprint(x, layout));
  const size = gridPixelSize(gridExtent(placed));
  return (
    <div
      data-grid
      className="relative"
      style={{ width: size.w, height: size.h }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onDropCell(e, e.currentTarget as HTMLElement);
      }}
    >
      {items.map((it, i) => {
        const pos = layout[it.id] ?? { c: 0, r: 0 };
        const box = blockPixelSize(it, layout);
        return (
          <div
            key={it.id}
            className="absolute"
            style={{ left: pos.c * CELL_W, top: pos.r * CELL_H, width: box.w, height: box.h }}
          >
            {renderTile(it, i)}
          </div>
        );
      })}
      {items.length === 0 && empty}
    </div>
  );
}

/** Shared tile chrome for blocks on a grid (command blocks, nested «Если админ» blocks, init blocks). */
function BlockCard({
  b,
  order,
  dragPayload,
  onDelete,
  width,
  height,
  body,
  label,
  icon,
}: {
  b: Block | InitBlock;
  order: number;
  dragPayload: string;
  onDelete: () => void;
  width: number;
  height: number;
  body: ReactNode;
  label: string;
  icon: ReactNode;
}) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.setData(DND, dragPayload);
      }}
      className="flex flex-col rounded-xl border bg-background"
      style={{ width, height }}
    >
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" />
        <span
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
            blockTone(b) === "orange"
              ? "bg-orange-500/15 text-orange-600 dark:text-orange-400"
              : blockTone(b) === "yellow"
                ? "bg-yellow-500/15 text-yellow-600 dark:text-yellow-400"
                : blockTone(b) === "green"
                  ? "bg-green-800/15 text-green-800 dark:text-green-500"
                  : "bg-accent text-accent-foreground"
          }`}
        >
          {icon}
        </span>
        <span className="truncate text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </span>
        <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full border px-1 text-[10px] text-muted-foreground">
          {order}
        </span>
        <IconBtn label="Удалить блок" onClick={onDelete}>
          <Trash2 className="h-3.5 w-3.5" />
        </IconBtn>
      </div>
      <div className="flex-1 overflow-y-auto p-3">{body}</div>
    </div>
  );
}

function PaletteItem({
  payload,
  icon,
  label,
  onClick,
  primary,
  tone,
}: {
  payload: string;
  icon: ReactNode;
  label: string;
  onClick: () => void;
  primary?: boolean;
  tone?: "orange" | "yellow" | "green" | undefined;
}) {
  const border =
    tone === "orange"
      ? "border-orange-500/40 hover:border-orange-500"
      : tone === "yellow"
        ? "border-yellow-500/40 hover:border-yellow-500"
        : tone === "green"
          ? "border-green-800/40 hover:border-green-700"
          : "hover:border-primary";
  const chip = primary
    ? "bg-primary text-primary-foreground"
    : tone === "orange"
      ? "bg-orange-500/15 text-orange-600 dark:text-orange-400"
      : tone === "yellow"
        ? "bg-yellow-500/15 text-yellow-600 dark:text-yellow-400"
        : tone === "green"
          ? "bg-green-800/15 text-green-800 dark:text-green-500"
          : "bg-accent text-accent-foreground";
  return (
    <button
      type="button"
      draggable
      onClick={onClick}
      onDragStart={(e) => e.dataTransfer.setData(DND, payload)}
      className={`flex w-full cursor-grab items-center gap-3 rounded-xl border bg-card p-3 text-left text-sm active:cursor-grabbing ${border}`}
    >
      <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${chip}`}>{icon}</span>
      {label}
    </button>
  );
}

/** Column/value pair rows shared by the insert/update/get/delete DB blocks (yellow accent). */
function DbPairs({
  pairs,
  colPlaceholder,
  valuePlaceholder,
  addLabel,
  max,
  onPatch,
  onAdd,
  onRemove,
}: {
  pairs: { column: string; value: string }[];
  colPlaceholder: string;
  valuePlaceholder: string;
  addLabel: string;
  max: number;
  onPatch: (i: number, patch: { column?: string; value?: string }) => void;
  onAdd: () => void;
  onRemove: (i: number) => void;
}) {
  return (
    <div className="space-y-1">
      {pairs.map((p, i) => (
        <div key={i} className="flex items-center gap-1">
          <input
            value={p.column}
            placeholder={colPlaceholder}
            className={dbPairField}
            onChange={(e) => onPatch(i, { column: normalizeDbName(e.target.value) })}
          />
          <input
            value={p.value}
            placeholder={valuePlaceholder}
            className={dbPairField}
            onChange={(e) => onPatch(i, { value: e.target.value })}
          />
          <IconBtn label="Убрать строку" onClick={() => onRemove(i)}>
            <X className="h-3.5 w-3.5" />
          </IconBtn>
        </div>
      ))}
      {pairs.length < max && (
        <button
          type="button"
          onClick={onAdd}
          className="rounded-lg border border-dashed border-yellow-500/50 px-3 py-1.5 text-sm text-yellow-600 dark:text-yellow-400"
        >
          {addLabel}
        </button>
      )}
    </div>
  );
}

function IconBtn({
  children,
  label,
  onClick,
  disabled,
}: {
  children: ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-30"
    >
      {children}
    </button>
  );
}

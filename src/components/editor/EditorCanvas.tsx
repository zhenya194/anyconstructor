import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type DragEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  type SetStateAction,
} from "react";
import { ChevronDown, Crosshair, Plus, Trash2 } from "lucide-react";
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
  blockPixelSize,
  blockSupportedOn,
  initBlockSupportedOn,
  CARD_FOOTER_H,
  CARD_HEADER_H,
  CELL_H,
  CELL_W,
  commandPixelSize,
  INIT_HEADER_H,
  initSectionFootprint,
  initSectionPixelSize,
  measuredVersion,
  MAX_TRIGGER_TEXT,
  subscribeMeasured,
  normalizeCommand,
  type Block,
  type BlockType,
  type Cell,
  type CommandBlock,
  type Flow,
  type InitBlock,
  type InitBlockType,
  type Platform,
  type TriggerKind,
  blockContainsId,
  findBlockDeep,
  isContainerBlock,
  uid,
} from "@/lib/flow";
import type { PresenceUser } from "@/lib/realtime/protocol";
import { ConnectionCurves } from "./ConnectionCurves";
import { dropTargetDataset, sameDropTarget, type DropTarget } from "./constants";
import { useEditor } from "./EditorContext";
import {
  getBlockGroupLabels,
  getBlockMeta,
  getInitMeta,
  getTriggerMeta,
  type BlockGroup,
} from "./meta";
import { BlockBody } from "./BlockBody";
import { BlockCard } from "./BlockCard";
import { PortHandle } from "./PortHandle";
import { IconBtn } from "./IconBtn";
import { TileGrid } from "./TileGrid";
import { NestedBlocks, NestedFooter } from "./blocks/NestedBlocks";
import { nestedOptions } from "./blocks/nested-options";

/** The infinite canvas: the В«РРЅРёС†РёР°Р»РёР·Р°С†РёСЏВ» card plus every command card, with pan/zoom. */
export function EditorCanvas({
  flow,
  previewId,
  view,
  viewportRef,
  planeRef,
  startPan,
  movePan,
  endPan,
  onDropToGrid,
  update,
  updateCmd,
  addBlock,
  addInit,
  setSelId,
  overId,
  setOverId,
  platform,
  planeSize,
  planeOrigin = { c: 0, r: 0 },
  remotePeers,
  readOnly = false,
  showReturnToBlocks = false,
  onReturnToBlocks,
}: {
  flow: Flow;
  previewId: string | undefined;
  view: { x: number; y: number; scale: number };
  viewportRef: RefObject<HTMLElement | null>;
  planeRef: RefObject<HTMLDivElement | null>;
  startPan: (e: ReactPointerEvent<HTMLElement>) => void;
  movePan: (e: ReactPointerEvent<HTMLElement>) => void;
  endPan: (e: ReactPointerEvent<HTMLElement>) => void;
  onDropToGrid: (e: DragEvent, gridEl: HTMLElement | null, target: DropTarget) => void;
  update: (fn: (f: Flow) => Flow | void) => void;
  updateCmd: (cid: string, fn: (c: CommandBlock) => void, opts?: { coalesce?: string }) => void;
  addBlock: (
    type: BlockType,
    opts?: { cid?: string | null; parentId?: string | null; cell?: Cell },
  ) => void;
  addInit: (type: InitBlockType) => void;
  setSelId: (id: string) => void;
  overId: string | null;
  setOverId: Dispatch<SetStateAction<string | null>>;
  platform: Platform;
  planeSize: { w: number; h: number };
  /** Top-left lattice cell covered by the plane (negative when items sit left/above 0,0). */
  planeOrigin?: { c: number; r: number };
  /** Collaborators in the room; their cursors are drawn on the plane. */
  remotePeers: PresenceUser[];
  /** Viewers get a non-interactive, dimmed canvas. */
  readOnly?: boolean;
  /** Show the floating «back to blocks» button (the camera is far from the blocks). */
  showReturnToBlocks?: boolean | undefined;
  onReturnToBlocks?: (() => void) | undefined;
}) {
  const { t } = useTranslation();
  const { dropTarget, selectedIds, clearSelection, replaceSelection, startBlockDrag } = useEditor();
  useSyncExternalStore(subscribeMeasured, measuredVersion);
  const INIT_META = getInitMeta(t);
  const BLOCK_META = getBlockMeta(t);
  const BLOCK_GROUP_LABELS = getBlockGroupLabels(t);
  const TRIGGER_META = getTriggerMeta(t);
  const blockMeta = (b: Block | InitBlock) =>
    BLOCK_META.find((m) => m.type === b.type) ?? INIT_META.find((m) => m.type === b.type)!;
  const triggerMeta = (tr: TriggerKind) => TRIGGER_META.find((m) => m.trigger === tr)!;

  // Rubber-band (marquee) selection: drag on the empty plane to select every block the box touches.
  const [marquee, setMarquee] = useState<{
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  } | null>(null);
  const marqueeRef = useRef<{ x0: number; y0: number; additive: boolean } | null>(null);

  // Connecting state: live drag or click-to-connect line between ports
  const [connecting, setConnecting] = useState<{
    fromId: string;
    fromPort: string;
    startPos: { x: number; y: number };
    currentPos: { x: number; y: number };
  } | null>(null);
  /** Port the dragged connection is currently snapped to (shown as attached before release). */
  const [connectTarget, setConnectTarget] = useState<{
    nodeId: string;
    pos: { x: number; y: number };
  } | null>(null);
  /** Window listeners of the in-flight connection gesture, cleared on release/cancel/unmount. */
  const connectCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        connectCleanupRef.current?.();
        setConnecting(null);
        setConnectTarget(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      connectCleanupRef.current?.();
    };
  }, []);

  // A pending «click another port» strip must not survive a press somewhere else:
  // otherwise the next port press would connect from a stale source.
  useEffect(() => {
    if (!connecting) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-port]")) return;
      connectCleanupRef.current?.();
      setConnecting(null);
      setConnectTarget(null);
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    return () => window.removeEventListener("pointerdown", onPointerDown, true);
  }, [connecting]);

  const addConnection = (fromId: string, toId: string, fromPort?: string, toPort?: string) => {
    if (fromId === toId) return;
    update((f) => {
      f.connections = f.connections ?? [];
      const exists = f.connections.some(
        (c) =>
          c.fromId === fromId && c.toId === toId && c.fromPort === fromPort && c.toPort === toPort,
      );
      if (!exists) {
        f.connections.push({ id: uid(), fromId, toId, fromPort, toPort });
      }
    });
  };

  /**
   * Connects two nodes with a strip that always runs out → in. A command (a trigger) is
   * always the source, whichever of the two ports the drag started from; every block
   * (standalone, nested or inside the init card) can be linked from top to bottom.
   */
  const connectNodes = (aId: string, aPort: string, bId: string) => {
    if (aId === bId) return;
    const isCommand = (id: string) => flow.commands.some((c) => c.id === id);
    let fromId = aId;
    let toId = bId;
    if (isCommand(aId)) {
      if (isCommand(bId)) return;
    } else if (isCommand(bId)) {
      fromId = bId;
      toId = aId;
    } else if (aPort === "in") {
      fromId = bId;
      toId = aId;
    }
    addConnection(fromId, toId, "out", "in");
  };

  const deleteConnection = (id: string) => {
    update((f) => {
      f.connections = (f.connections ?? []).filter((c) => c.id !== id);
    });
  };

  const deleteStandaloneBlock = (id: string) => {
    update((f) => {
      f.standaloneBlocks = (f.standaloneBlocks ?? []).filter((x) => x.id !== id);
      delete f.layout[id];
      f.connections = (f.connections ?? []).filter((c) => c.fromId !== id && c.toId !== id);
    });
  };

  /** Screen point → plane coordinates (undoing the canvas pan and zoom). */
  const toPlanePoint = (clientX: number, clientY: number) => {
    const plane = planeRef.current;
    if (!plane) return { x: 0, y: 0 };
    const pr = plane.getBoundingClientRect();
    return { x: (clientX - pr.left) / view.scale, y: (clientY - pr.top) / view.scale };
  };

  /** Centre of a port element in plane coordinates. */
  const portPlanePos = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return toPlanePoint(r.left + r.width / 2, r.top + r.height / 2);
  };

  /** How close (screen px) a released strip must land to a port to attach to it. */
  const CONNECT_SNAP_PX = 48;

  /**
   * Nearest connectable port to the pointer, measured from the DOM rects instead of
   * hit-testing: the strip snaps while the cursor is simply near a dot, so a slightly
   * imprecise release still attaches to the intended port.
   *
   * During a drag, releasing anywhere over another node card is accepted as that node's
   * natural port (input for a block, output for a command). Ports are small and a user
   * aiming at a card should not have to hit a 24 px dot exactly; click-to-connect keeps
   * the stricter port-only rule so a plain click never creates an accidental link.
   */
  const portAt = (
    clientX: number,
    clientY: number,
    fromId: string,
    opts: { fallbackToCard?: boolean } = {},
  ) => {
    const plane = planeRef.current;
    if (!plane) return null;
    const ports = Array.from(plane.querySelectorAll<HTMLElement>("[data-port]"));
    let best: { nodeId: string; pos: { x: number; y: number } } | null = null;
    let bestDist = Infinity;
    for (const el of ports) {
      const nodeId = el.dataset["nodeId"];
      if (!nodeId || nodeId === fromId) continue;
      const r = el.getBoundingClientRect();
      const dist = Math.hypot(clientX - (r.left + r.width / 2), clientY - (r.top + r.height / 2));
      if (dist < bestDist) {
        bestDist = dist;
        best = { nodeId, pos: portPlanePos(el) };
      }
    }
    if (best && bestDist <= CONNECT_SNAP_PX) return best;
    if (!opts.fallbackToCard) return null;

    // No dot in range: use the innermost node card under the pointer.
    let node: HTMLElement | null = null;
    let bestArea = Infinity;
    for (const el of Array.from(
      plane.querySelectorAll<HTMLElement>("[data-block-id], [data-card-id]"),
    )) {
      const nodeId = el.dataset["blockId"] ?? el.dataset["cardId"];
      if (!nodeId || nodeId === fromId) continue;
      const r = el.getBoundingClientRect();
      if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) continue;
      const area = r.width * r.height;
      if (area < bestArea) {
        bestArea = area;
        node = el;
      }
    }
    const blockId = node?.dataset["blockId"];
    const cardId = node?.dataset["cardId"];
    const nodeId = blockId ?? cardId;
    if (!nodeId) return null;
    const portType = blockId ? "in" : "out";
    const portEl = ports.find((el) => el.dataset["port"] === `${nodeId}:${portType}`) ?? null;
    return { nodeId, pos: portEl ? portPlanePos(portEl) : { x: clientX, y: clientY } };
  };

  /**
   * Starts a connection gesture from a port. The pointer is tracked on `window`, so the
   * strip keeps following the cursor even when it leaves the port/canvas, and a release
   * near any port completes the link. A plain click keeps the strip in
   * «click another port to connect» mode.
   */
  const beginConnect = (e: ReactPointerEvent, fromId: string, fromPort: string = "out") => {
    const plane = planeRef.current;
    if (!plane) return;
    // One gesture follows one pointer: a second finger must not complete or cancel it.
    const pointerId = e.pointerId;
    const startPos = portPlanePos(e.currentTarget as HTMLElement);
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    setConnecting({ fromId, fromPort, startPos, currentPos: startPos });
    setConnectTarget(null);
    document.body.classList.add("select-none");

    const cleanup = () => {
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("blur", cancel);
      document.body.classList.remove("select-none");
      if (connectCleanupRef.current === cleanup) connectCleanupRef.current = null;
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      if (!moved && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 4) moved = true;
      const hit = portAt(ev.clientX, ev.clientY, fromId, { fallbackToCard: true });
      setConnectTarget(hit ? { nodeId: hit.nodeId, pos: hit.pos } : null);
      setConnecting((prev) =>
        prev
          ? {
              ...prev,
              currentPos: hit ? hit.pos : toPlanePoint(ev.clientX, ev.clientY),
            }
          : null,
      );
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      // A deliberate drag may attach to a port or anywhere over the target card.
      // A plain click only completes on a dot, so clicking a port never links the
      // block it sits on by accident.
      const hit = portAt(ev.clientX, ev.clientY, fromId, { fallbackToCard: moved });
      if (hit) {
        cleanup();
        connectNodes(fromId, fromPort, hit.nodeId);
        setConnecting(null);
        setConnectTarget(null);
        return;
      }
      setConnectTarget(null);
      if (moved) {
        cleanup();
        setConnecting(null);
        return;
      }
      // Plain click: keep following the pointer until another port (or Escape) is hit.
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", cancel, true);
    };
    const cancel = () => {
      cleanup();
      setConnecting(null);
      setConnectTarget(null);
    };
    connectCleanupRef.current?.();
    connectCleanupRef.current = cleanup;
    // Capture phase: child handlers that stop propagation must not strand the gesture.
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", cancel, true);
    window.addEventListener("blur", cancel);
  };

  /** Every port is functional: press one to start a strip, or press another to complete it. */
  const handlePortPointerDown = (e: ReactPointerEvent, nodeId: string, portType: "in" | "out") => {
    if (connecting) {
      connectCleanupRef.current?.();
      if (connecting.fromId !== nodeId) {
        connectNodes(connecting.fromId, connecting.fromPort, nodeId);
      }
      setConnecting(null);
      setConnectTarget(null);
      return;
    }
    beginConnect(e, nodeId, portType);
  };

  /** Cards (commands, the init card) are dragged by any of their non-interactive parts. */
  const startCardDrag = (e: ReactPointerEvent<HTMLElement>, payload: string) => {
    if (e.button !== 0) return;
    // Card menus are portaled into <body> but bubble through the React tree: a press on
    // a menu item is not a press on the card and must not drag it.
    if (!e.currentTarget.contains(e.target as Node)) return;
    if (
      (e.target as HTMLElement).closest(
        'input, textarea, select, button, a, [contenteditable="true"], [data-port], [data-block-id]',
      )
    )
      return;
    startBlockDrag(e.nativeEvent, payload);
  };

  const isEmptyPlaneTarget = (target: EventTarget | null) =>
    !(target as HTMLElement | null)?.closest(
      '[data-card], [data-block-id], button, input, textarea, select, a, [contenteditable="true"]',
    );
  /** Interactive elements whose clicks must not clear the block selection. */
  const isInteractiveTarget = (target: EventTarget | null) =>
    !!(target as HTMLElement | null)?.closest(
      '[data-block-id], button, input, textarea, select, a, [contenteditable="true"]',
    );

  /** Drops ids that sit inside another selected block (a deleted container takes its children with it). */
  const pruneContained = (ids: string[]): string[] => {
    const located = ids.map((id) => {
      for (const c of flow.commands) {
        const b = findBlockDeep(c.blocks, id);
        if (b) return { id, block: b };
      }
      return { id, block: null };
    });
    return located
      .filter(
        (x) =>
          !x.block ||
          !located.some((o) => o.block && o.id !== x.id && blockContainsId(o.block, x.id)),
      )
      .map((x) => x.id);
  };

  const onMainPointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    // Portaled overlays (card menus, dialogs) bubble their events through the React tree
    // with a DOM node outside <main>. Capturing the pointer here for such a press would
    // retarget the release to <main>, so the browser would dispatch the click on <body>
    // and the overlay's own button would never react.
    if (!e.currentTarget.contains(e.target as Node)) return;
    startPan(e);
    if (e.button !== 0 || !isEmptyPlaneTarget(e.target)) return;
    // A press on the empty canvas drops any pending «click another port» strip.
    if (connecting) {
      connectCleanupRef.current?.();
      setConnecting(null);
      setConnectTarget(null);
    }
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    marqueeRef.current = { x0: e.clientX, y0: e.clientY, additive };
    setMarquee({ x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY });
    // Keep receiving move/up events even when the pointer leaves the canvas.
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    document.body.classList.add("select-none");
  };

  const onMainPointerMove = (e: ReactPointerEvent<HTMLElement>) => {
    movePan(e);
    const m = marqueeRef.current;
    if (m) setMarquee({ ...m, x1: e.clientX, y1: e.clientY });
  };

  const onMainPointerCancel = (e: ReactPointerEvent<HTMLElement>) => {
    endPan(e);
    connectCleanupRef.current?.();
    setConnecting(null);
    setConnectTarget(null);
    marqueeRef.current = null;
    setMarquee(null);
    document.body.classList.remove("select-none");
  };

  const onMainPointerUp = (e: ReactPointerEvent<HTMLElement>) => {
    endPan(e);
    const m = marqueeRef.current;
    if (!m) return;
    marqueeRef.current = null;
    setMarquee(null);
    document.body.classList.remove("select-none");
    const rect = {
      left: Math.min(m.x0, e.clientX),
      right: Math.max(m.x0, e.clientX),
      top: Math.min(m.y0, e.clientY),
      bottom: Math.max(m.y0, e.clientY),
    };
    if (rect.right - rect.left < 5 && rect.bottom - rect.top < 5) {
      // Plain click on the empty plane: clear the block selection.
      if (!m.additive) clearSelection();
      return;
    }
    const hits: string[] = [];
    planeRef.current?.querySelectorAll("[data-block-id]").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (
        r.right >= rect.left &&
        r.left <= rect.right &&
        r.bottom >= rect.top &&
        r.top <= rect.bottom
      ) {
        const id = (el as HTMLElement).dataset["blockId"];
        if (id) hits.push(id);
      }
    });
    const pruned = pruneContained(hits);
    if (m.additive) replaceSelection([...new Set([...selectedIds, ...pruned])]);
    else replaceSelection(pruned);
  };
  const initSize = initSectionPixelSize(flow.init, flow.layout);
  const initFp = initSectionFootprint(flow.init, flow.layout);

  return (
    <main
      ref={viewportRef}
      className={`bg-glow relative min-h-[70vh] overflow-hidden lg:min-h-0${connecting ? " cursor-crosshair" : ""}${readOnly ? " pointer-events-none opacity-60" : ""}`}
      onPointerDown={onMainPointerDown}
      onPointerMove={onMainPointerMove}
      onPointerUp={onMainPointerUp}
      onPointerCancel={onMainPointerCancel}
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
          data-origin-c={planeOrigin.c}
          data-origin-r={planeOrigin.r}
          {...dropTargetDataset({ kind: "plane" })}
          className="absolute cursor-default"
          style={{
            left: planeOrigin.c * CELL_W,
            top: planeOrigin.r * CELL_H,
            width: planeSize.w,
            height: planeSize.h,
          }}
        >
          {remotePeers
            .filter((p) => p.pointer)
            .map((p) => (
              <div
                key={p.id}
                aria-hidden
                className="pointer-events-none absolute z-50"
                style={{ left: p.pointer!.x, top: p.pointer!.y }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" style={{ color: p.color }}>
                  <path
                    fill="currentColor"
                    stroke="white"
                    strokeWidth="1"
                    d="M4 2.5 20 12l-7.3 1.6L9 21z"
                  />
                </svg>
                <span
                  className="ml-3 -mt-1 block w-max rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-tight text-white shadow"
                  style={{ background: p.color }}
                >
                  {p.name}
                </span>
              </div>
            ))}
          <section
            data-card
            data-drag-root=""
            onPointerDown={(e) => startCardDrag(e, "moveinitcard")}
            {...dropTargetDataset({ kind: "init" })}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) =>
              onDropToGrid(e, (e.currentTarget as HTMLElement).querySelector("[data-grid]"), {
                kind: "init",
              })
            }
            onClick={(e) => {
              if (!e.currentTarget.contains(e.target as Node)) return;
              if (!isInteractiveTarget(e.target)) clearSelection();
            }}
            className="absolute p-6"
            style={{
              left: (flow.initPos.c - planeOrigin.c) * CELL_W,
              top: (flow.initPos.r - planeOrigin.r) * CELL_H,
              width: initSize.w,
            }}
          >
            <div
              className={`rounded-2xl border border-orange-500/40 bg-orange-500/[0.04] p-4 shadow-sm ${
                dropTarget?.kind === "init" ? "ring-2 ring-primary" : ""
              }`}
            >
              <div className="flex items-start gap-3" style={{ height: INIT_HEADER_H - 32 }}>
                <div className="flex-1">
                  <p className="text-xs font-semibold uppercase tracking-wider text-orange-600 dark:text-orange-400">
                    {t.editor.initializationLabel}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{t.editor.initSubtitle}</p>
                </div>
              </div>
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
                    {INIT_META.filter((m) => initBlockSupportedOn(m.type, platform)).map((m) => (
                      <DropdownMenuItem key={m.type} onClick={() => addInit(m.type)}>
                        {m.icon}
                        {m.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            <TileGrid
              items={flow.init}
              layout={flow.layout}
              target={{ kind: "init" }}
              connectors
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
                    body={<BlockBody cid={null} b={b} />}
                    onPortPointerDown={(e, nodeId, portType) =>
                      handlePortPointerDown(e, nodeId, portType)
                    }
                    footer={
                      isContainerBlock(b) ? (
                        <NestedFooter cid={null} b={b} opts={nestedOptions(t, b)} />
                      ) : undefined
                    }
                    nested={
                      isContainerBlock(b) ? (
                        <NestedBlocks
                          cid={null}
                          b={b}
                          onPortPointerDown={(e, nodeId, portType) =>
                            handlePortPointerDown(e, nodeId, portType)
                          }
                        />
                      ) : undefined
                    }
                  />
                );
              }}
            />
          </section>
          {flow.commands.length === 0 && (
            <div
              data-card
              className="absolute rounded-2xl border border-dashed p-10 text-center text-muted-foreground"
              style={{
                left: (flow.initPos.c + initFp.cw - planeOrigin.c) * CELL_W,
                top: (flow.initPos.r - planeOrigin.r) * CELL_H,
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
                data-card-id={c.id}
                data-drag-root=""
                key={c.id}
                onPointerDown={(e) => startCardDrag(e, `movecard:${c.id}`)}
                {...dropTargetDataset({ kind: "cmd", cid: c.id, parentId: null })}
                onClick={(e) => {
                  if (!e.currentTarget.contains(e.target as Node)) return;
                  setSelId(c.id);
                  if (!isInteractiveTarget(e.target)) clearSelection();
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setOverId(c.id);
                }}
                onDragLeave={() => setOverId((o) => (o === c.id ? null : o))}
                onDrop={(e) =>
                  onDropToGrid(e, (e.currentTarget as HTMLElement).querySelector("[data-grid]"), {
                    kind: "cmd",
                    cid: c.id,
                    parentId: null,
                  })
                }
                className="absolute p-6"
                style={{
                  left: (cPos.c - planeOrigin.c) * CELL_W,
                  top: (cPos.r - planeOrigin.r) * CELL_H,
                  width: cSize.w,
                }}
              >
                <div
                  className={`relative rounded-2xl border bg-card p-4 shadow-sm transition ${previewId === c.id ? "border-primary" : ""} ${overId === c.id || sameDropTarget(dropTarget, { kind: "cmd", cid: c.id, parentId: null }) ? "ring-2 ring-primary" : ""}`}
                >
                  <div className="flex flex-col gap-2" style={{ height: CARD_HEADER_H - 32 }}>
                    <div className="flex items-center gap-3">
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
                          label={t.editor.deleteCommand}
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
                            updateCmd(
                              c.id,
                              (x) => {
                                x.name =
                                  x.trigger === "command"
                                    ? normalizeCommand(e.target.value)
                                    : e.target.value;
                              },
                              { coalesce: `cmd:${c.id}` },
                            )
                          }
                        />
                      </div>
                      <input
                        value={c.description}
                        placeholder={t.editor.descriptionPlaceholder}
                        className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:border-primary"
                        onChange={(e) =>
                          updateCmd(
                            c.id,
                            (x) => {
                              x.description = e.target.value;
                            },
                            { coalesce: `cmd:${c.id}` },
                          )
                        }
                      />
                    </div>
                  </div>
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
                      <DropdownMenuContent align="start" className="max-h-96 w-60 overflow-y-auto">
                        {(Object.keys(BLOCK_GROUP_LABELS) as BlockGroup[])
                          .filter((g) =>
                            BLOCK_META.some(
                              (m) => m.group === g && blockSupportedOn(m.type, platform),
                            ),
                          )
                          .map((g, gi) => {
                            const items = BLOCK_META.filter(
                              (m) => m.group === g && blockSupportedOn(m.type, platform),
                            );
                            // Dialog (FSM) blocks render ungrouped; their green icons keep them recognizable.
                            if (g === "dialog") {
                              return (
                                <div key={g}>
                                  {items.map((m) => (
                                    <DropdownMenuItem
                                      key={m.type}
                                      onClick={() => addBlock(m.type, { cid: c.id })}
                                    >
                                      <span className="text-green-800 dark:text-green-500">
                                        {m.icon}
                                      </span>
                                      {m.label}
                                    </DropdownMenuItem>
                                  ))}
                                </div>
                              );
                            }
                            return (
                              <div key={g}>
                                {gi > 0 && <DropdownMenuSeparator />}
                                <DropdownMenuLabel>{BLOCK_GROUP_LABELS[g]}</DropdownMenuLabel>
                                {items.map((m) => (
                                  <DropdownMenuItem
                                    key={m.type}
                                    onClick={() => addBlock(m.type, { cid: c.id })}
                                  >
                                    {m.icon}
                                    {m.label}
                                  </DropdownMenuItem>
                                ))}
                              </div>
                            );
                          })}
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
                  {/* Commands are triggers: the single port is their output. */}
                  <PortHandle
                    nodeId={c.id}
                    portType="out"
                    onPointerDown={handlePortPointerDown}
                    className="-bottom-[22px] left-1/2"
                  />
                </div>

                <TileGrid
                  items={c.blocks}
                  layout={flow.layout}
                  target={{ kind: "cmd", cid: c.id, parentId: null }}
                  connectors
                  connectorLines={false}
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
                        body={<BlockBody cid={c.id} b={b} />}
                        onPortPointerDown={(e, nodeId, portType) =>
                          handlePortPointerDown(e, nodeId, portType)
                        }
                        footer={
                          isContainerBlock(b) ? (
                            <NestedFooter cid={c.id} b={b} opts={nestedOptions(t, b)} />
                          ) : undefined
                        }
                        nested={
                          isContainerBlock(b) ? (
                            <NestedBlocks
                              cid={c.id}
                              b={b}
                              onPortPointerDown={(e, nodeId, portType) =>
                                handlePortPointerDown(e, nodeId, portType)
                              }
                            />
                          ) : undefined
                        }
                      />
                    );
                  }}
                />
              </div>
            );
          })}
          {/* Standalone blocks */}
          {(flow.standaloneBlocks ?? []).map((b) => {
            const cPos = flow.layout[b.id] ?? { c: 0, r: 0 };
            const size = blockPixelSize(b, flow.layout);
            const meta = blockMeta(b);
            return (
              <div
                key={b.id}
                className="absolute"
                style={{
                  left: (cPos.c - planeOrigin.c) * CELL_W,
                  top: (cPos.r - planeOrigin.r) * CELL_H,
                }}
              >
                <BlockCard
                  b={b}
                  label={meta.label}
                  icon={meta.icon}
                  order={0}
                  dragPayload={`movestandalone:${b.id}`}
                  onDelete={() => deleteStandaloneBlock(b.id)}
                  width={size.w}
                  height={size.h}
                  body={<BlockBody cid={null} b={b} />}
                  onPortPointerDown={(e, nodeId, portType) =>
                    handlePortPointerDown(e, nodeId, portType)
                  }
                  footer={
                    isContainerBlock(b) ? (
                      <NestedFooter cid={null} b={b} opts={nestedOptions(t, b)} />
                    ) : undefined
                  }
                  nested={
                    isContainerBlock(b) ? (
                      <NestedBlocks
                        cid={null}
                        b={b}
                        onPortPointerDown={(e, nodeId, portType) =>
                          handlePortPointerDown(e, nodeId, portType)
                        }
                      />
                    ) : undefined
                  }
                />
              </div>
            );
          })}
          {/* Bezier connection curves overlay */}
          <ConnectionCurves
            connections={flow.connections ?? []}
            connecting={connecting}
            connectTarget={connectTarget}
            flow={flow}
            planeRef={planeRef}
            viewScale={view.scale}
            onDeleteConnection={deleteConnection}
          />
        </div>
      </div>
      {marquee && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-40 rounded-sm border border-primary bg-primary/10"
          style={{
            left: Math.min(marquee.x0, marquee.x1),
            top: Math.min(marquee.y0, marquee.y1),
            width: Math.abs(marquee.x1 - marquee.x0),
            height: Math.abs(marquee.y1 - marquee.y0),
          }}
        />
      )}
      {showReturnToBlocks && onReturnToBlocks && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onReturnToBlocks();
          }}
          className="pointer-events-auto absolute right-4 top-4 z-30 flex items-center gap-1.5 rounded-lg border bg-card px-3 py-1.5 text-sm font-medium shadow-md hover:bg-secondary"
        >
          <Crosshair className="h-4 w-4" />
          {t.editor.returnToBlocks}
        </button>
      )}
    </main>
  );
}

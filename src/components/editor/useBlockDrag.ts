import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import type { Cell } from "@/lib/flow";
import { sameDropTarget, type DropTarget } from "./constants";
import { cellAt, dropCellAt, dropZoneAt, latticeTopOf } from "./editor-geometry";

/**
 * How close a release may land beside the card an item came from and still count as on
 * it, in layout px. The tolerance is scaled with the zoom where it is used: measured in
 * screen px it would cover several times as much of the canvas when zoomed out and pull
 * dropped blocks into cards the pointer was never over.
 */
const DROP_SNAP_PX = 28;
/** Pointer travel (screen px) before a press on a card turns into a drag. */
const DRAG_THRESHOLD_PX = 5;

type Options = {
  planeRef: RefObject<HTMLDivElement | null>;
  scale: number;
  applyDrop: (data: string, target: DropTarget, cell: Cell, planeCell: Cell) => void;
};

/**
 * Pointer-based drag of blocks and cards: the dragged item follows the cursor as a ghost
 * copy, the grid under it is highlighted, and on release the drop cell carries the
 * sub-cell offset so nothing snaps away.
 */
export function useBlockDrag({ planeRef, scale, applyDrop }: Options) {
  // Drag window listeners: registered on drag start, removed on pointerup/cancel,
  // and also mirrored into this ref so they get removed if the component unmounts
  // mid-gesture.
  const dragCleanupRef = useRef<(() => void) | null>(null);

  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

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
        : dropZoneAt(planeRef.current, clientX, clientY, {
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
      if (!startRect) return cellAt(gridEl, clientX, clientY, scale);
      return dropCellAt(gridEl, clientX, clientY, scale, { grabX, grabY, latticeTop });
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
          cellAt(zone?.gridEl ?? planeRef.current, ev.clientX, ev.clientY, scale),
        dropCell(planeRef.current, ev.clientX, ev.clientY, 0) ??
          cellAt(planeRef.current, ev.clientX, ev.clientY, scale),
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

  return { dropTarget, startBlockDrag };
}

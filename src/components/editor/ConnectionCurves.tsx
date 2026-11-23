import { useLayoutEffect, useState, type RefObject } from "react";
import type { Connection, Flow } from "@/lib/flow";

/**
 * Calculates a smooth cubic Bézier curve between source port (x1, y1) and target port (x2, y2).
 * Handles vertical layout gracefully: curves down from source and enters target from top.
 */
export function getCurvedPath(x1: number, y1: number, x2: number, y2: number): string {
  const dy = y2 - y1;
  const dx = x2 - x1;

  if (dy >= 30) {
    // Normal top-to-bottom flow: S-curve
    const cy1 = y1 + Math.max(dy * 0.5, 40);
    const cy2 = y2 - Math.max(dy * 0.5, 40);
    return `M ${x1} ${y1} C ${x1} ${cy1}, ${x2} ${cy2}, ${x2} ${y2}`;
  }

  // Target is above or horizontal: curve out to the side gracefully
  const curveOut = Math.max(Math.abs(dx) * 0.35, 60);
  const sign = dx >= 0 ? 1 : -1;
  const cx1 = x1 + curveOut * sign;
  const cy1 = y1 + 60;
  const cx2 = x2 - curveOut * sign;
  const cy2 = y2 - 60;
  return `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
}

/** Computes the exact midpoint on a cubic Bézier curve at t = 0.5 */
export function getCurveMidpoint(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { x: number; y: number } {
  const dy = y2 - y1;
  const dx = x2 - x1;
  let cx1: number;
  let cy1: number;
  let cx2: number;
  let cy2: number;

  if (dy >= 30) {
    cy1 = y1 + Math.max(dy * 0.5, 40);
    cy2 = y2 - Math.max(dy * 0.5, 40);
    cx1 = x1;
    cx2 = x2;
  } else {
    const curveOut = Math.max(Math.abs(dx) * 0.35, 60);
    const sign = dx >= 0 ? 1 : -1;
    cx1 = x1 + curveOut * sign;
    cy1 = y1 + 60;
    cx2 = x2 - curveOut * sign;
    cy2 = y2 - 60;
  }

  // B(0.5) = 0.125*P0 + 0.375*P1 + 0.375*P2 + 0.125*P3
  const x = 0.125 * x1 + 0.375 * cx1 + 0.375 * cx2 + 0.125 * x2;
  const y = 0.125 * y1 + 0.375 * cy1 + 0.375 * cy2 + 0.125 * y2;
  return { x, y };
}

type Point = { x: number; y: number };

/** Reads the on-screen position of a port in plane coordinates (undoing the canvas zoom). */
export function readPortPosition(
  plane: HTMLElement,
  nodeId: string,
  portType: string,
  viewScale: number,
): Point | null {
  const el = plane.querySelector(`[data-port="${nodeId}:${portType}"]`) as HTMLElement | null;
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const pr = plane.getBoundingClientRect();
  return {
    x: (r.left + r.width / 2 - pr.left) / viewScale,
    y: (r.top + r.height / 2 - pr.top) / viewScale,
  };
}

export function ConnectionCurves({
  connections,
  connecting,
  connectTarget,
  flow,
  planeRef,
  viewScale,
  onDeleteConnection,
}: {
  connections: Connection[];
  connecting: {
    fromId: string;
    fromPort: string;
    startPos: { x: number; y: number };
    currentPos: { x: number; y: number };
  } | null;
  /** Port the dragged strip is snapped to; shown as attached before the release. */
  connectTarget?: { nodeId: string; pos: Point } | null;
  flow: Flow;
  planeRef: RefObject<HTMLDivElement | null>;
  viewScale: number;
  onDeleteConnection: (id: string) => void;
}) {
  // Ports move when cards are dragged, nested containers expand or the view changes.
  // Measure after every commit so strips always attach to the ports' current spots.
  const [strips, setStrips] = useState<{ id: string; from: Point; to: Point }[]>([]);

  useLayoutEffect(() => {
    const plane = planeRef.current;
    if (!plane) {
      setStrips((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const next: { id: string; from: Point; to: Point }[] = [];
    for (const conn of connections) {
      const from = readPortPosition(plane, conn.fromId, conn.fromPort ?? "out", viewScale);
      const to = readPortPosition(plane, conn.toId, conn.toPort ?? "in", viewScale);
      if (from && to) next.push({ id: conn.id, from, to });
    }
    setStrips((prev) => {
      if (prev.length !== next.length) return next;
      const same = prev.every(
        (p, i) =>
          p.id === next[i]!.id &&
          p.from.x === next[i]!.from.x &&
          p.from.y === next[i]!.from.y &&
          p.to.x === next[i]!.to.x &&
          p.to.y === next[i]!.to.y,
      );
      return same ? prev : next;
    });
  }, [connections, flow, viewScale, planeRef]);

  return (
    <svg
      aria-hidden
      className="pointer-events-none absolute inset-0 z-10 overflow-visible"
      style={{ width: "100%", height: "100%" }}
    >
      <defs>
        <marker
          id="conn-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="currentColor" className="text-primary" />
        </marker>
      </defs>

      {/* Saved connections: a single clean strip with a hover-only delete button. */}
      {strips.map((strip) => {
        const path = getCurvedPath(strip.from.x, strip.from.y, strip.to.x, strip.to.y);
        const mid = getCurveMidpoint(strip.from.x, strip.from.y, strip.to.x, strip.to.y);

        return (
          <g key={strip.id} className="group pointer-events-auto">
            {/* Wide transparent hit area for the delete button's hover state. */}
            <path
              d={path}
              fill="none"
              stroke="transparent"
              strokeWidth={20}
              className="cursor-pointer"
            />

            <path
              d={path}
              fill="none"
              stroke="currentColor"
              strokeWidth={3}
              strokeLinecap="round"
              markerEnd="url(#conn-arrow)"
              className="text-primary/70 transition-colors group-hover:text-primary"
            />

            <g
              transform={`translate(${mid.x}, ${mid.y})`}
              className="cursor-pointer opacity-0 transition-opacity group-hover:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteConnection(strip.id);
              }}
            >
              <circle
                r={10}
                className="fill-background stroke-primary/60 transition-colors hover:fill-destructive hover:stroke-destructive"
                strokeWidth={1.5}
              />
              <line
                x1={-3}
                y1={-3}
                x2={3}
                y2={3}
                className="stroke-foreground"
                strokeWidth={1.5}
                strokeLinecap="round"
              />
              <line
                x1={3}
                y1={-3}
                x2={-3}
                y2={3}
                className="stroke-foreground"
                strokeWidth={1.5}
                strokeLinecap="round"
              />
            </g>
          </g>
        );
      })}

      {/* Live connecting preview strip: solid and glowing once it snaps to a port. */}
      {connecting && (
        <>
          <path
            d={getCurvedPath(
              connecting.startPos.x,
              connecting.startPos.y,
              connecting.currentPos.x,
              connecting.currentPos.y,
            )}
            fill="none"
            stroke="currentColor"
            strokeWidth={connectTarget ? 4 : 3}
            strokeDasharray={connectTarget ? undefined : "6 6"}
            strokeLinecap="round"
            markerEnd="url(#conn-arrow)"
            className={`pointer-events-none transition-all ${
              connectTarget
                ? "text-primary drop-shadow-[0_0_4px_var(--color-primary)]"
                : "text-primary/80"
            }`}
          />
          {connectTarget && (
            <circle
              cx={connectTarget.pos.x}
              cy={connectTarget.pos.y}
              r={16}
              className="pointer-events-none fill-primary/25 stroke-primary"
              strokeWidth={2.5}
            />
          )}
        </>
      )}
    </svg>
  );
}

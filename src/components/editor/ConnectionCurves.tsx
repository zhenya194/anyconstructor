import { type RefObject } from "react";
import { X } from "lucide-react";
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

export function ConnectionCurves({
  connections,
  connecting,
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
  planeRef: RefObject<HTMLDivElement | null>;
  viewScale: number;
  onDeleteConnection: (id: string) => void;
}) {
  const getPortCoords = (nodeId: string, portType: string): { x: number; y: number } | null => {
    if (!planeRef.current) return null;
    const el = planeRef.current.querySelector(
      `[data-port="${nodeId}:${portType}"]`,
    ) as HTMLElement | null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const pr = planeRef.current.getBoundingClientRect();
    return {
      x: (r.left + r.width / 2 - pr.left) / viewScale,
      y: (r.top + r.height / 2 - pr.top) / viewScale,
    };
  };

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
        <filter id="conn-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      {/* Render saved connections */}
      {connections.map((conn) => {
        const fromPos = getPortCoords(conn.fromId, conn.fromPort ?? "out");
        const toPos = getPortCoords(conn.toId, conn.toPort ?? "in");
        if (!fromPos || !toPos) return null;

        const path = getCurvedPath(fromPos.x, fromPos.y, toPos.x, toPos.y);
        const mid = getCurveMidpoint(fromPos.x, fromPos.y, toPos.x, toPos.y);

        return (
          <g key={conn.id} className="group pointer-events-auto">
            {/* Wide transparent hit area */}
            <path
              d={path}
              fill="none"
              stroke="transparent"
              strokeWidth={24}
              className="cursor-pointer"
            />

            {/* Glowing background ribbon / band ("полоска") */}
            <path
              d={path}
              fill="none"
              stroke="currentColor"
              strokeWidth={8}
              strokeOpacity={0.2}
              className="text-primary transition-all duration-150 group-hover:stroke-primary group-hover:stroke-opacity-40"
            />

            {/* Main sharp curved connection path */}
            <path
              d={path}
              fill="none"
              stroke="currentColor"
              strokeWidth={3.5}
              strokeLinecap="round"
              markerEnd="url(#conn-arrow)"
              className="text-primary transition-all duration-150 group-hover:stroke-[4px]"
            />

            {/* Subtle animated dash stream */}
            <path
              d={path}
              fill="none"
              stroke="white"
              strokeWidth={1.5}
              strokeDasharray="6 12"
              strokeOpacity={0.5}
              className="pointer-events-none"
            />

            {/* Delete button at the curve midpoint */}
            <g
              transform={`translate(${mid.x}, ${mid.y})`}
              className="cursor-pointer opacity-70 transition-opacity hover:opacity-100 group-hover:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteConnection(conn.id);
              }}
            >
              <circle
                r={12}
                className="fill-background stroke-primary/50 shadow-md transition-colors hover:fill-destructive hover:stroke-destructive"
                strokeWidth={1.5}
              />
              <line
                x1={-3.5}
                y1={-3.5}
                x2={3.5}
                y2={3.5}
                className="stroke-foreground transition-colors hover:stroke-destructive-foreground"
                strokeWidth={1.5}
                strokeLinecap="round"
              />
              <line
                x1={3.5}
                y1={-3.5}
                x2={-3.5}
                y2={3.5}
                className="stroke-foreground transition-colors hover:stroke-destructive-foreground"
                strokeWidth={1.5}
                strokeLinecap="round"
              />
            </g>
          </g>
        );
      })}

      {/* Live connecting preview curve */}
      {connecting && (
        <g className="pointer-events-none">
          <path
            d={getCurvedPath(
              connecting.startPos.x,
              connecting.startPos.y,
              connecting.currentPos.x,
              connecting.currentPos.y,
            )}
            fill="none"
            stroke="currentColor"
            strokeWidth={7}
            strokeOpacity={0.25}
            className="text-primary"
          />
          <path
            d={getCurvedPath(
              connecting.startPos.x,
              connecting.startPos.y,
              connecting.currentPos.x,
              connecting.currentPos.y,
            )}
            fill="none"
            stroke="currentColor"
            strokeWidth={3}
            strokeDasharray="6 6"
            strokeLinecap="round"
            markerEnd="url(#conn-arrow)"
            className="text-primary"
          />
        </g>
      )}
    </svg>
  );
}

import { useLayoutEffect, useState, useSyncExternalStore, type RefObject } from "react";
import { measuredVersion, subscribeMeasured, type Connection, type Flow } from "@/lib/flow";
import {
  getCurvedPath,
  getCurveMidpoint,
  readPortPosition,
  type Point,
} from "./connection-geometry";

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
  const version = useSyncExternalStore(subscribeMeasured, measuredVersion);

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
  }, [connections, flow, viewScale, planeRef, version]);

  return (
    <>
      {/*
        Saved strips are painted *under* the cards (negative z-index): a line crossing a
        card must never steal the pointer from it, otherwise dragging a block that sits
        below a connection stops working. Only the exposed parts of a curve in the gaps
        stay hoverable for the delete button.
      */}
      <svg
        aria-hidden
        data-connection-layer="saved"
        className="pointer-events-none absolute inset-0 -z-10 overflow-visible"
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
      </svg>

      {/* Live preview sits above the cards but never intercepts pointers. */}
      <svg
        aria-hidden
        data-connection-layer="live"
        className="pointer-events-none absolute inset-0 z-20 overflow-visible"
        style={{ width: "100%", height: "100%" }}
      >
        <defs>
          <marker
            id="conn-arrow-live"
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
              markerEnd="url(#conn-arrow-live)"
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
    </>
  );
}

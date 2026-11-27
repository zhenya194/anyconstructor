/** Pure geometry helpers for the editor's connection strips. */

export type Point = { x: number; y: number };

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

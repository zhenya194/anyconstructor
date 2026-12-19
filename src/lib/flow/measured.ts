/**
 * Measured natural heights of rendered block cards, keyed by block id.
 *
 * Block editors have a minimum tile height (TILE_H) but can grow when a block
 * shows more controls (e.g. the media editor of a message block). The DOM is the
 * only place that knows the real content height, so BlockCard writes it here and
 * the flow math reads it through blockPixelSize. When no card is mounted the map
 * is empty and every block keeps its base tile size.
 */
const heights = new Map<string, number>();
const listeners = new Set<() => void>();
let version = 0;

/** Last measured height of a block card, if it has been rendered. */
export function measuredHeight(id: string): number | undefined {
  return heights.get(id);
}

/** Snapshot of all measured heights (used by the editor to detect what changed). */
export function measuredHeights(): ReadonlyMap<string, number> {
  return new Map(heights);
}

/** Current measured-store version, for useSyncExternalStore. */
export function measuredVersion(): number {
  return version;
}

/** Subscribe to measured-height changes, for useSyncExternalStore. */
export function subscribeMeasured(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Stores the natural height of a block card and notifies subscribers when it changed. */
export function setMeasuredHeight(id: string, height: number): void {
  if (!Number.isFinite(height) || height <= 0) return;
  const rounded = Math.ceil(height);
  if (heights.get(id) === rounded) return;
  heights.set(id, rounded);
  version++;
  for (const listener of listeners) listener();
}

/** Drops all measured heights (tests). */
export function resetMeasuredHeights(): void {
  heights.clear();
  version++;
  for (const listener of listeners) listener();
}

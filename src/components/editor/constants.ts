export const DND = "application/x-botforge";
export const MIN_ZOOM = 0.35;
export const MAX_ZOOM = 2.5;

/** Input classes of the yellow DB blocks (block-level fields). */
export const dbField =
  "w-full rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:border-yellow-500";
/** Same, for two DB inputs side by side in a row. */
export const dbFieldFlex =
  "min-w-0 flex-1 rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:border-yellow-500";
/** Column/value pair inputs inside the DB block bodies. */
export const dbPairField =
  "min-w-0 flex-1 rounded-lg border bg-card px-2 py-1.5 text-xs outline-none focus:border-yellow-500";

/** Where a dropped payload lands: the plane, a command's block grid, or the init grid. */
export type DropTarget =
  { kind: "plane" } | { kind: "cmd"; cid: string; parentId: string | null } | { kind: "init" };

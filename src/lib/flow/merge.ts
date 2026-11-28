/**
 * Three-way merge of two concurrently edited flows.
 *
 * The editor keeps the last server snapshot it knows as the common base, its
 * own unsaved flow and the flow another collaborator just saved. Blocks carry
 * stable ids, so the merge works per id: a block changed on only one side takes
 * that side, a block changed on both keeps the local version (the local user
 * sees and can fix the overlap, nothing is silently dropped) and a block deleted
 * on one side disappears only if the other side did not edit it.
 *
 * This is deliberately block-granular, not character-level CRDT: concurrent
 * edits inside one block resolve to that block's local version, which is the
 * same guarantee the visual editor needs and keeps the flow valid.
 */
import { nestedBlocks } from "./grid";
import type { Cell, Connection, Flow, CommandBlock, Block, InitBlock, Layout } from "./types";

/** Key-order-independent serialization, so equal blocks always compare equal. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonical(obj[key])}`)
    .join(",")}}`;
}

function index<T extends { id: string }>(items: T[] | undefined): Map<string, T> {
  const map = new Map<string, T>();
  for (const item of items ?? []) map.set(item.id, item);
  return map;
}

type Resolved<T> = { value: T | null; conflict: boolean };

function resolve<T extends { id: string }>(
  base: T | undefined,
  local: T | undefined,
  remote: T | undefined,
): Resolved<T> {
  if (local && remote) {
    const localJson = canonical(local);
    const remoteJson = canonical(remote);
    if (localJson === remoteJson) return { value: local, conflict: false };
    // Only the remote side moved: take their block.
    if (base && canonical(base) === localJson) return { value: remote, conflict: false };
    // Only the local side moved (or both moved the same way): keep ours.
    if (base && canonical(base) === remoteJson) return { value: local, conflict: false };
    return { value: local, conflict: true };
  }
  if (local && !remote) {
    if (!base) return { value: local, conflict: false }; // added locally
    if (canonical(base) === canonical(local)) return { value: null, conflict: false }; // deleted remotely
    return { value: local, conflict: true }; // edited locally, deleted remotely
  }
  if (!local && remote) {
    if (!base) return { value: remote, conflict: false }; // added remotely
    if (canonical(base) === canonical(remote)) return { value: null, conflict: false }; // deleted locally
    return { value: remote, conflict: true }; // deleted locally, edited remotely
  }
  return { value: null, conflict: false };
}

/** Local order first, then items that only exist on the remote side. */
function mergeList<T extends { id: string }>(
  base: T[] | undefined,
  local: T[] | undefined,
  remote: T[] | undefined,
): { items: T[]; conflicts: number } {
  const b = index(base);
  const l = index(local);
  const r = index(remote);
  const order = [...(local ?? []).map((x) => x.id), ...(remote ?? []).map((x) => x.id)];
  const items: T[] = [];
  const seen = new Set<string>();
  let conflicts = 0;
  for (const id of order) {
    if (seen.has(id)) continue;
    seen.add(id);
    const resolved = resolve(b.get(id), l.get(id), r.get(id));
    if (resolved.conflict) conflicts++;
    if (resolved.value) items.push(resolved.value);
  }
  return { items, conflicts };
}

/** Value-level three-way pick (positions are plain values, not id-keyed items). */
function pickValue<T>(base: T | undefined, local: T | undefined, remote: T | undefined): T | null {
  if (local !== undefined && remote !== undefined) {
    if (canonical(local) === canonical(remote)) return local;
    if (base !== undefined && canonical(base) === canonical(local)) return remote;
    return local;
  }
  if (local !== undefined) {
    if (base !== undefined && canonical(base) === canonical(local)) return null;
    return local;
  }
  return remote ?? null;
}

function mergeLayout(
  base: Layout,
  local: Layout,
  remote: Layout,
  alive: ReadonlySet<string>,
): Layout {
  const out: Layout = {};
  for (const id of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    // A merged-away block (deleted on the other side) must not resurrect a
    // position entry that no card uses any more.
    if (!alive.has(id)) continue;
    const next = pickValue<Cell>(base[id], local[id], remote[id]);
    if (next) out[id] = next;
  }
  return out;
}

/** Every id that can own a layout cell: the init card, commands, standalone and nested blocks. */
function layoutOwnerIds(flow: {
  commands: CommandBlock[];
  init: InitBlock[];
  standaloneBlocks?: Block[];
}): Set<string> {
  const ids = new Set<string>(["__init__"]);
  const walk = (block: Block | InitBlock) => {
    ids.add(block.id);
    const nested = nestedBlocks(block);
    if (nested) for (const child of nested) walk(child);
  };
  for (const command of flow.commands) {
    ids.add(command.id);
    for (const block of command.blocks) walk(block);
  }
  for (const block of flow.standaloneBlocks ?? []) walk(block);
  for (const block of flow.init) ids.add(block.id);
  return ids;
}

export type FlowMergeResult = {
  flow: Flow;
  /** Number of blocks edited on both sides; the local version was kept. */
  conflicts: number;
};

export function mergeFlows(base: Flow, local: Flow, remote: Flow): FlowMergeResult {
  const commands = mergeList<CommandBlock>(base.commands, local.commands, remote.commands);
  const init = mergeList<InitBlock>(base.init, local.init, remote.init);
  const standalone = mergeList<Block>(
    base.standaloneBlocks,
    local.standaloneBlocks,
    remote.standaloneBlocks,
  );
  const connections = mergeList<Connection>(
    base.connections,
    local.connections,
    remote.connections,
  );

  const localInitPos = canonical(local.initPos);
  const initPos = localInitPos === canonical(base.initPos) ? remote.initPos : local.initPos;

  const merged = {
    commands: commands.items,
    init: init.items,
    standaloneBlocks: standalone.items,
  };
  const flow: Flow = {
    ...merged,
    layout: mergeLayout(base.layout, local.layout, remote.layout, layoutOwnerIds(merged)),
    initPos,
    connections: connections.items,
  };
  return { flow, conflicts: commands.conflicts + init.conflicts + standalone.conflicts };
}

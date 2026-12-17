import { collectBlocksDeep, type Flow } from "./flow";

/** Actions recorded in the per-bot audit trail (see the «Журнал» sidebar tab). */
export type BotAuditAction =
  | "bot_renamed"
  | "flow_updated"
  | "collaborator_invited"
  | "invite_cancelled"
  | "collaborator_removed"
  | "collaborator_updated"
  | "invite_accepted"
  | "secret_saved"
  | "secret_deleted"
  | "simulation_run";

/** A compact, human-readable description of what changed between two flows. */
export type FlowChangeSummary = {
  changed: boolean;
  commandsBefore: number;
  commandsAfter: number;
  blocksBefore: number;
  blocksAfter: number;
  addedCommands: string[];
  removedCommands: string[];
  editedCommands: string[];
  initChanged: boolean;
};

/** One audit record as returned to the client (actor resolved through a LEFT JOIN). */
export type BotAuditRecord = {
  id: string;
  bot_id: string;
  actor_id: string | null;
  actor_name: string | null;
  actor_email: string | null;
  action: BotAuditAction | string;
  subject: string | null;
  meta: FlowChangeSummary | null;
  created_at: string;
};

function countBlocks(flow: Flow): number {
  let count = flow.init.length;
  for (const command of flow.commands) count += collectBlocksDeep(command.blocks).length;
  count += collectBlocksDeep(flow.standaloneBlocks ?? []).length;
  return count;
}

/**
 * Compares two normalized flows. Layout-only moves are intentionally ignored:
 * the journal is about scenario *content* changes, not card positions.
 */
export function summarizeFlowChange(before: Flow, after: Flow): FlowChangeSummary {
  const beforeById = new Map(before.commands.map((c) => [c.id, c]));
  const afterById = new Map(after.commands.map((c) => [c.id, c]));

  const addedCommands = after.commands.filter((c) => !beforeById.has(c.id)).map((c) => c.name);
  const removedCommands = before.commands.filter((c) => !afterById.has(c.id)).map((c) => c.name);
  const editedCommands = after.commands
    .filter(
      (c) => beforeById.has(c.id) && JSON.stringify(beforeById.get(c.id)) !== JSON.stringify(c),
    )
    .map((c) => c.name);

  const initChanged = JSON.stringify(before.init) !== JSON.stringify(after.init);
  // Standalone blocks and the wiring between them run as part of the scenario,
  // so editing only those is a content change too.
  const standaloneChanged =
    JSON.stringify(before.standaloneBlocks ?? []) !== JSON.stringify(after.standaloneBlocks ?? []);
  const connectionsChanged =
    JSON.stringify(before.connections ?? []) !== JSON.stringify(after.connections ?? []);
  const commandsBefore = before.commands.length;
  const commandsAfter = after.commands.length;
  const blocksBefore = countBlocks(before);
  const blocksAfter = countBlocks(after);

  const changed =
    initChanged ||
    standaloneChanged ||
    connectionsChanged ||
    commandsBefore !== commandsAfter ||
    blocksBefore !== blocksAfter ||
    addedCommands.length > 0 ||
    removedCommands.length > 0 ||
    editedCommands.length > 0;

  return {
    changed,
    commandsBefore,
    commandsAfter,
    blocksBefore,
    blocksAfter,
    addedCommands,
    removedCommands,
    editedCommands,
    initChanged,
  };
}

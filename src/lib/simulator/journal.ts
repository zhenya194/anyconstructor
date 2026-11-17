import type { BlockType, InitBlockType, TriggerKind } from "../flow";

/** The command a block belonged to when the simulator ran it. */
export type SimJournalCommand = { id: string; name: string; trigger: TriggerKind };

export type SimJournalKind = "reset" | "init" | "user" | "command" | "block" | "note";

export type SimJournalTone = "info" | "warn" | "ok" | "error";

/** One sandbox execution event, kept in memory for the «Журнал» sidebar tab. */
export type SimJournalEvent = {
  id: string;
  ts: number;
  kind: SimJournalKind;
  /** Tester identity: null when the ordinary (non-admin) user runs the flow. */
  actorId: string | null;
  command: SimJournalCommand | null;
  blockType: BlockType | InitBlockType | null;
  blockId: string | null;
  text: string;
  tone: SimJournalTone;
};

export type SimJournalInput = {
  kind: SimJournalKind;
  command?: SimJournalCommand | null;
  blockType?: BlockType | InitBlockType | null;
  blockId?: string | null;
  text?: string;
  tone?: SimJournalTone;
};

const LIMIT = 400;
const EMPTY: SimJournalEvent[] = [];
const eventsByBot = new Map<string, SimJournalEvent[]>();
const listenersByBot = new Map<string, Set<() => void>>();

/** Appends an event and caps the per-bot history so long sessions stay cheap. */
export function recordJournalEvent(botId: string, event: SimJournalEvent): void {
  const prev = eventsByBot.get(botId) ?? EMPTY;
  const next =
    prev.length >= LIMIT ? [...prev.slice(prev.length - LIMIT + 1), event] : [...prev, event];
  eventsByBot.set(botId, next);
  for (const listener of listenersByBot.get(botId) ?? []) listener();
}

export function getJournalEvents(botId: string): SimJournalEvent[] {
  return eventsByBot.get(botId) ?? EMPTY;
}

export function subscribeJournalEvents(botId: string, listener: () => void): () => void {
  let listeners = listenersByBot.get(botId);
  if (!listeners) {
    listeners = new Set();
    listenersByBot.set(botId, listeners);
  }
  listeners.add(listener);
  return () => {
    const current = listenersByBot.get(botId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) listenersByBot.delete(botId);
  };
}

export function clearJournalEvents(botId: string): void {
  eventsByBot.set(botId, []);
  for (const listener of listenersByBot.get(botId) ?? []) listener();
}

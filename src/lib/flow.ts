export type MessageBlock = { id: string; type: "message"; text: string };
export type CommandBlock = { id: string; name: string; description: string; blocks: MessageBlock[] };
export type Flow = { commands: CommandBlock[] };

export const uid = () => Math.random().toString(36).slice(2, 10);

export function parseFlow(raw: unknown): Flow {
  const f = raw as Flow | null;
  return f && Array.isArray(f.commands) ? f : { commands: [] };
}

/** Normalizes a command name: lowercase latin/digits/underscore, max 32 chars, no leading slash. */
export function normalizeCommand(name: string): string {
  return name.replace(/^\/+/, "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 32);
}

/** Swaps two items of an array in place (no-op when an index is out of range). */
export function swap<T>(arr: T[], i: number, j: number) {
  const a = arr[i], b = arr[j];
  if (a === undefined || b === undefined) return;
  arr[i] = b;
  arr[j] = a;
}

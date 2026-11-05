export type MessageBlock = { id: string; type: "message"; text: string };
export type ButtonsBlock = { id: string; type: "buttons"; text: string; buttons: string[] };
export type ImageBlock = { id: string; type: "image"; url: string; caption: string };
export type DelayBlock = { id: string; type: "delay"; seconds: number };
export type Block = MessageBlock | ButtonsBlock | ImageBlock | DelayBlock;
export type BlockType = Block["type"];
export type CommandBlock = { id: string; name: string; description: string; blocks: Block[] };
export type Flow = { commands: CommandBlock[] };

export const uid = () => Math.random().toString(36).slice(2, 10);

export function parseFlow(raw: unknown): Flow {
  const f = raw as Flow | null;
  return f && Array.isArray(f.commands) ? f : { commands: [] };
}

export function newBlock(type: BlockType): Block {
  const id = uid();
  switch (type) {
    case "message":
      return { id, type, text: "" };
    case "buttons":
      return { id, type, text: "", buttons: ["Кнопка 1"] };
    case "image":
      return { id, type, url: "", caption: "" };
    case "delay":
      return { id, type, seconds: 1 };
  }
}

/** Normalizes a command name: lowercase latin/digits/underscore, max 32 chars, no leading slash. */
export function normalizeCommand(name: string): string {
  return name.replace(/^\/+/, "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 32);
}

/** Clamps a delay to 1–60 seconds. */
export function clampDelay(n: number): number {
  return Math.min(60, Math.max(1, Math.round(Number.isFinite(n) ? n : 1)));
}

/** Swaps two items of an array in place (no-op when an index is out of range). */
export function swap<T>(arr: T[], i: number, j: number) {
  const a = arr[i], b = arr[j];
  if (a === undefined || b === undefined) return;
  arr[i] = b;
  arr[j] = a;
}

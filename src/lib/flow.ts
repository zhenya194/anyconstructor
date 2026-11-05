export type MessageBlock = { id: string; type: "message"; text: string };
export type ButtonsBlock = { id: string; type: "buttons"; text: string; buttons: string[] };

/**
 * Telegram sends exactly one media item per message (caption ≤ 1024 chars), so each
 * media block is a separate message: a file and an image cannot travel together.
 */
export type MediaKind = "photo" | "video" | "document" | "audio" | "voice" | "animation" | "sticker";
export type MediaBlock = { id: string; type: "media"; kind: MediaKind; url: string; caption: string };
export type LocationBlock = { id: string; type: "location"; latitude: string; longitude: string; label: string };
export type ContactBlock = { id: string; type: "contact"; phone: string; firstName: string; lastName: string };
export type PollBlock = { id: string; type: "poll"; question: string; options: string[] };
export type DelayBlock = { id: string; type: "delay"; seconds: number };
export type Block = MessageBlock | ButtonsBlock | MediaBlock | LocationBlock | ContactBlock | PollBlock | DelayBlock;
export type BlockType = Block["type"];
export type CommandBlock = { id: string; name: string; description: string; blocks: Block[] };
export type Flow = { commands: CommandBlock[] };

export const uid = () => Math.random().toString(36).slice(2, 10);

/** Telegram accepts 2–10 poll answer options. */
export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_OPTIONS = 10;

function normalizeBlock(raw: Record<string, unknown>): Block {
  // Flows saved before the media block: "image" became "media" with kind "photo".
  if (raw["type"] === "image") {
    return {
      id: typeof raw["id"] === "string" ? raw["id"] : uid(),
      type: "media",
      kind: "photo",
      url: typeof raw["url"] === "string" ? raw["url"] : "",
      caption: typeof raw["caption"] === "string" ? raw["caption"] : "",
    };
  }
  return raw as unknown as Block;
}

export function parseFlow(raw: unknown): Flow {
  const f = raw as { commands?: { id?: string; name?: string; description?: string; blocks?: unknown[] }[] } | null;
  if (!f || !Array.isArray(f.commands)) return { commands: [] };
  return {
    commands: f.commands.map((c) => ({
      id: typeof c.id === "string" ? c.id : uid(),
      name: typeof c.name === "string" ? c.name : "",
      description: typeof c.description === "string" ? c.description : "",
      blocks: Array.isArray(c.blocks) ? c.blocks.map((b) => normalizeBlock(b as Record<string, unknown>)) : [],
    })),
  };
}

export function newBlock(type: BlockType, kind: MediaKind = "photo"): Block {
  const id = uid();
  switch (type) {
    case "message":
      return { id, type, text: "" };
    case "buttons":
      return { id, type, text: "", buttons: ["Кнопка 1"] };
    case "media":
      return { id, type, kind, url: "", caption: "" };
    case "location":
      return { id, type, latitude: "", longitude: "", label: "" };
    case "contact":
      return { id, type, phone: "", firstName: "", lastName: "" };
    case "poll":
      return { id, type, question: "", options: ["Вариант 1", "Вариант 2"] };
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

/** Clamps poll option count to the Telegram limit. */
export function clampPollOptionCount(n: number): number {
  return Math.min(MAX_POLL_OPTIONS, Math.max(MIN_POLL_OPTIONS, n));
}

/** Swaps two items of an array in place (no-op when an index is out of range). */
export function swap<T>(arr: T[], i: number, j: number) {
  const a = arr[i], b = arr[j];
  if (a === undefined || b === undefined) return;
  arr[i] = b;
  arr[j] = a;
}

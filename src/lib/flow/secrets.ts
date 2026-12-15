/**
 * Bot secrets (API keys, tokens) referenced from the flow as `{secret:NAME}`.
 *
 * The flow JSON only ever carries the reference — real values live server-side
 * in the `bot_secrets` table (AES-256-GCM, see lib/secrets-crypto.server.ts).
 * Secrets are substituted only inside `http_request` url/body, never in
 * user-visible message text.
 */
import type { Block, Flow } from "./types";
import { httpRequestTexts } from "./http-presets";
import { nestedBlocks } from "./grid";
import { getCommandBlocks } from "./normalize";

/** Valid secret names: env-var style, so generated bots can `os.getenv(name)` them. */
export const SECRET_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
export const MAX_SECRET_VALUE_LENGTH = 4096;
export const MAX_SECRETS_PER_BOT = 50;

/** Unique secret names referenced by one text, in order of appearance. */
export function secretRefs(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const re = /\{secret:([A-Za-z_][A-Za-z0-9_]*)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const name = match[1];
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

/** True when the text contains at least one `{secret:NAME}` reference. */
export function hasSecretRef(text: string): boolean {
  return /\{secret:[A-Za-z_][A-Za-z0-9_]*\}/.test(text);
}

/** Replaces every `{secret:NAME}` with `values[NAME]`; unknown names stay literal. */
export function substituteSecrets(text: string, values: Record<string, string>): string {
  return text.replace(/\{secret:([A-Za-z_][A-Za-z0-9_]*)\}/g, (original, name: string) =>
    Object.prototype.hasOwnProperty.call(values, name) ? values[name]! : original,
  );
}

function walkBlocks(blocks: Block[], visit: (block: Block) => void): void {
  for (const block of blocks) {
    visit(block);
    const nested = nestedBlocks(block);
    if (nested) walkBlocks(nested, visit);
  }
}

/**
 * Every secret name referenced by the flow's `http_request` blocks (deep walk),
 * unique and ordered. Command blocks are expanded first so secrets used by
 * standalone blocks chained through `connections` are included as well.
 */
export function flowSecretRefs(flow: Flow): string[] {
  const out = new Set<string>();
  for (const command of flow.commands) {
    walkBlocks(getCommandBlocks(command, flow), (block) => {
      if (block.type !== "http_request") return;
      for (const text of httpRequestTexts(block)) {
        for (const name of secretRefs(text)) out.add(name);
      }
    });
  }
  return [...out];
}

/**
 * Telegram caps callback_data at 64 UTF-8 bytes. Longer values are cut to 55
 * bytes plus a short FNV-1a hash of the full value, so distinct long values
 * never collide after truncation. Kept isomorphic (no node:crypto) so the
 * generated bot, the codegen and the simulator all match on the same payload.
 */

const MAX_CALLBACK_DATA = 64;
const HEAD_BYTES = 55;

const encoder = new TextEncoder();

/** FNV-1a over the UTF-8 bytes, rendered as 8 lowercase hex chars. */
function fnv1a(s: string): string {
  const bytes = encoder.encode(s);
  let h = 2166136261 >>> 0;
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** The exact bytes the bot sends as callback_data for a free-form value. */
export function callbackPayload(value: string): string {
  if (encoder.encode(value).length <= MAX_CALLBACK_DATA) return value;
  let head = "";
  let used = 0;
  for (const ch of value) {
    const n = encoder.encode(ch).length;
    if (used + n > HEAD_BYTES) break;
    head += ch;
    used += n;
  }
  return `${head}-${fnv1a(value)}`;
}

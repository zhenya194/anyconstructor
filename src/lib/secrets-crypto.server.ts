// Server-only AES-256-GCM seal for bot secret values at rest (node:crypto).
// Reach it via dynamic import inside server-fn handlers — a top-level import
// would drag Node APIs into the client.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { writeFileSecure } from "./secure-fs.server";

const DATA_DIR = path.resolve(process.cwd(), "data");
const KEY_FILE = path.join(DATA_DIR, ".secret-key");

/**
 * Key material resolution, in order:
 * 1. ANYCONSTRUCTOR_SECRET_KEY env var (any string — hashed to 32 bytes);
 * 2. a random 32-byte hex key generated once into data/.secret-key (untracked,
 *    mode 0600). Losing it makes every stored secret unreadable, which is the
 *    safe failure mode — values can simply be re-entered in the UI.
 */
function keyBytes(): Buffer {
  const envKey = process.env["ANYCONSTRUCTOR_SECRET_KEY"];
  if (envKey && envKey.length > 0) {
    return createHash("sha256").update(envKey, "utf8").digest();
  }
  if (existsSync(KEY_FILE)) {
    const raw = readFileSync(KEY_FILE, "utf8").trim();
    const decoded = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : null;
    if (decoded) return decoded;
    // A corrupt key file must not silently fall through to a fresh key: secrets
    // would become unreadable with no hint why. Fail loudly instead.
    throw new Error(`Secret key file ${KEY_FILE} is unreadable — fix or remove it`);
  }
  mkdirSync(DATA_DIR, { recursive: true });
  const generated = randomBytes(32);
  writeFileSecure(KEY_FILE, generated.toString("hex"), 0o600);
  return generated;
}

let cachedKey: Buffer | null = null;

function key(): Buffer {
  cachedKey ??= keyBytes();
  return cachedKey;
}

/** Encrypts `plain`; output is base64(iv | tag | ciphertext). */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

/** Decrypts a payload produced by encryptSecret. Throws on tampering/wrong key. */
export function decryptSecret(payload: string): string {
  const raw = Buffer.from(payload, "base64");
  if (raw.length < 12 + 16 + 1) throw new Error("Malformed secret payload");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const encrypted = raw.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

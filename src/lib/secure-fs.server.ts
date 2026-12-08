// Owner-only file writes for server files that hold secrets (bot .env files,
// data directories). Server-only: import from *.server modules or dynamically.
import { chmodSync, writeFileSync } from "node:fs";

/**
 * Writes a UTF-8 text file readable only by the process owner (0600).
 *
 * `writeFileSync`'s `mode` only applies when the file is created, so an existing
 * world-readable file keeps its permissions; the explicit chmod afterwards fixes
 * that. On platforms without POSIX permission bits (Windows) the chmod is a
 * no-op and is ignored.
 */
export function writeFileSecure(file: string, data: string, mode = 0o600): void {
  writeFileSync(file, data, { encoding: "utf8", mode });
  try {
    chmodSync(file, mode);
  } catch {
    // Windows has no POSIX permission bits; the write above is the best we can do.
  }
}

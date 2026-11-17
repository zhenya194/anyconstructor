// Consistent online backup of data/app.db via SQLite VACUUM INTO
// (safe while the app is running; picks up WAL content).
import { chmodSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

// Backups contain password hashes and personal data — treat them as secrets.
// Store them encrypted, never inside the repo, never in git (data/backups is
// gitignored). Rotate them like any other credential-bearing artifact.
console.error(
  [
    "==============================================================",
    "WARNING: this backup contains password hashes and personal data.",
    "Store it encrypted, NEVER inside the repository, NEVER in git.",
    "(data/backups is gitignored, but that is not sufficient protection.)",
    "Rotate and delete old backups as you would secrets.",
    "==============================================================",
  ].join("\n"),
);

const dbPath = path.resolve(process.cwd(), "data", "app.db");
const outDir = path.resolve(process.cwd(), "data", "backups");
mkdirSync(outDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const outPath = path.join(outDir, `app-${stamp}.db`);

const db = new DatabaseSync(dbPath, { readOnly: true });
try {
  db.prepare("VACUUM INTO ?").run(outPath);
} finally {
  db.close();
}

// Restrict the backup to the owner (POSIX only; Windows has no chmod 600
// semantics for ACLs this way, so failures there are expected and ignored).
try {
  chmodSync(outPath, 0o600);
} catch {
  // No-op on platforms without POSIX permission bits (e.g. Windows).
}

const sizeMb = statSync(outPath).size / (1024 * 1024);
console.log(`Backup written to ${outPath} (${sizeMb.toFixed(2)} MB)`);

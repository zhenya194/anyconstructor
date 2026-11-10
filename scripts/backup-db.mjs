// Consistent online backup of data/app.db via SQLite VACUUM INTO
// (safe while the app is running; picks up WAL content).
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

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

console.log(`Backup written to ${outPath}`);

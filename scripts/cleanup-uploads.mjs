import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const args = process.argv.slice(2);
function argValue(flag, fallback) {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return fallback;
}

const dbPath = path.resolve(argValue("--db", process.env.DB_PATH || "data/presentation.sqlite"));
const uploadsDir = path.resolve(argValue("--uploads", process.env.UPLOADS_DIR || "data/uploads"));
const rawMinAge = argValue("--min-age-hours", "24");
if (!/^\d+(\.\d+)?$/.test(rawMinAge)) {
  console.error(`--min-age-hours must be a number of hours, 0 or more, got: ${rawMinAge}`);
  process.exit(1);
}
const minAgeHours = Number(rawMinAge);
const apply = args.includes("--apply");

if (!fs.existsSync(dbPath)) {
  console.error(`DB not found: ${dbPath}`);
  process.exit(1);
}
if (!fs.existsSync(uploadsDir)) {
  console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", totalFiles: 0, referencedFiles: 0, orphanFiles: 0, deletedFiles: 0, freedBytes: 0 }));
  process.exit(0);
}

const db = new DatabaseSync(dbPath, { readOnly: !apply });
const hasHistory = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='deck_history'").get();
const rows = db.prepare("SELECT config_json FROM decks" +
  (hasHistory ? " UNION ALL SELECT config_json FROM deck_history" : "")).iterate();
const referenced = new Set();
const UPLOAD_RE = /\/uploads\/([a-zA-Z0-9_-]+\.[a-zA-Z0-9]+)/g;

for (const row of rows) {
  const text = String(row.config_json || "");
  for (const m of text.matchAll(UPLOAD_RE)) {
    referenced.add(m[1]);
  }
}

const cutoff = Date.now() - minAgeHours * 3600_000;
const entries = fs.readdirSync(uploadsDir, { withFileTypes: true }).filter((d) => d.isFile());
const hasUploadOwners = Boolean(
  db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='upload_owners'").get()
);
const deleteOwnerStmt = apply && hasUploadOwners ? db.prepare("DELETE FROM upload_owners WHERE filename = ?") : null;

let orphanFiles = 0;
let deletedFiles = 0;
let freedBytes = 0;

for (const entry of entries) {
  if (referenced.has(entry.name)) continue;
  const fullPath = path.join(uploadsDir, entry.name);
  const st = fs.statSync(fullPath);
  if (minAgeHours > 0 && st.mtimeMs > cutoff) continue;
  orphanFiles += 1;
  freedBytes += st.size;
  if (apply) {
    fs.unlinkSync(fullPath);
    deleteOwnerStmt?.run(entry.name);
    deletedFiles += 1;
  }
}

db.close();
console.log(
  JSON.stringify({
    mode: apply ? "apply" : "dry-run",
    totalFiles: entries.length,
    referencedFiles: referenced.size,
    orphanFiles,
    deletedFiles,
    freedBytes
  })
);

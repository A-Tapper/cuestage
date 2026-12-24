import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export interface AppDatabase {
  db: DatabaseSync;
  getKv<T>(key: string, fallback: T): T;
  setKv(key: string, value: unknown): void;
  close(): void;
}

export function createDatabase(dbFilePath: string): AppDatabase {
  if (dbFilePath !== ":memory:") {
    const dir = path.dirname(dbFilePath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbFilePath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA temp_store = MEMORY;");
  db.exec("PRAGMA cache_size = -16000;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS kv_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS decks (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      config_json TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS winter_lights (
      deck_id TEXT NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
      round INTEGER NOT NULL,
      audience_id TEXT NOT NULL,
      PRIMARY KEY (deck_id, round, audience_id)
    );

    CREATE TABLE IF NOT EXISTS poll_votes (
      poll_id TEXT NOT NULL,
      audience_id TEXT NOT NULL,
      option_index INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (poll_id, audience_id)
    );

    CREATE TABLE IF NOT EXISTS qa_questions (
      id TEXT PRIMARY KEY,
      product_id TEXT,
      author TEXT NOT NULL,
      text TEXT NOT NULL,
      featured INTEGER NOT NULL DEFAULT 0,
      answered INTEGER NOT NULL DEFAULT 0,
      hidden INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS qa_upvotes (
      question_id TEXT NOT NULL,
      audience_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (question_id, audience_id)
    );

    CREATE TABLE IF NOT EXISTS quiz_answers (
      quiz_id TEXT NOT NULL,
      audience_id TEXT NOT NULL,
      name TEXT NOT NULL,
      option_index INTEGER NOT NULL,
      is_correct INTEGER NOT NULL,
      points INTEGER NOT NULL,
      answered_at INTEGER NOT NULL,
      PRIMARY KEY (quiz_id, audience_id)
    );

    CREATE TABLE IF NOT EXISTS poll_words (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      poll_id TEXT NOT NULL,
      audience_id TEXT NOT NULL,
      word TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_poll_words_poll ON poll_words(poll_id, audience_id);
    CREATE INDEX IF NOT EXISTS idx_qa_upvotes_viewer ON qa_upvotes(audience_id, question_id);
  `);

  const voteCols = db.prepare("PRAGMA table_info(poll_votes)").all() as { name: string }[];
  if (!voteCols.some(c => c.name === "player_name")) db.exec("ALTER TABLE poll_votes ADD COLUMN player_name TEXT");
  if (!voteCols.some(c => c.name === "is_winner")) db.exec("ALTER TABLE poll_votes ADD COLUMN is_winner INTEGER NOT NULL DEFAULT 0");

  const deckCols = db.prepare("PRAGMA table_info(decks)").all() as { name: string }[];
  const colNames = new Set(deckCols.map((c) => c.name));
  if (!colNames.has("owner_login")) {
    db.exec("ALTER TABLE decks ADD COLUMN owner_login TEXT NOT NULL DEFAULT ''");
  }
  if (!colNames.has("shared_with_json")) {
    db.exec("ALTER TABLE decks ADD COLUMN shared_with_json TEXT NOT NULL DEFAULT '[]'");
  }
  if (!colNames.has("is_public")) {
    db.exec("ALTER TABLE decks ADD COLUMN is_public INTEGER NOT NULL DEFAULT 1");
  }
  if (!colNames.has("version")) {
    db.exec("ALTER TABLE decks ADD COLUMN version INTEGER NOT NULL DEFAULT 1");
  }
  // Capture the previous content in the same statement as the write, for every
  // editing path. Changes to sharing settings alone do not create revisions.
  db.exec(`
    CREATE TABLE IF NOT EXISTS deck_history (
      deck_id TEXT NOT NULL REFERENCES decks(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      title TEXT NOT NULL,
      saved_at INTEGER NOT NULL,
      slide_count INTEGER NOT NULL,
      config_json TEXT NOT NULL,
      PRIMARY KEY (deck_id, version)
    );
    -- Recreated at every start: databases of earlier releases hold a trigger that kept only 32 versions.
    DROP TRIGGER IF EXISTS archive_deck_version;
    CREATE TRIGGER archive_deck_version
    AFTER UPDATE OF version ON decks WHEN NEW.version > OLD.version
    BEGIN
      INSERT INTO deck_history (deck_id, version, title, saved_at, slide_count, config_json)
      VALUES (OLD.id, OLD.version, OLD.title, OLD.updated_at,
              coalesce(json_array_length(OLD.config_json, '$.slides'), 0), OLD.config_json);
      -- Keep the last 32 versions, then the last one of each hour (48) and of each UTC day (30): at most 110 rows per deck.
      DELETE FROM deck_history WHERE deck_id = OLD.id AND version < NEW.version - 32
        AND version NOT IN (SELECT max(version) FROM deck_history
          WHERE deck_id = OLD.id AND saved_at / 3600000 > NEW.updated_at / 3600000 - 48 GROUP BY saved_at / 3600000)
        AND version NOT IN (SELECT max(version) FROM deck_history
          WHERE deck_id = OLD.id AND saved_at / 86400000 > NEW.updated_at / 86400000 - 30 GROUP BY saved_at / 86400000);
    END;
    -- The deck list reads these columns only; without the index SQLite walks every config_json to reach them.
    CREATE INDEX IF NOT EXISTS decks_list
      ON decks(id, version, is_active, updated_at, owner_login, shared_with_json, is_public);
  `);

  const qaCols = db.prepare("PRAGMA table_info(qa_questions)").all() as { name: string }[];
  const qaColNames = new Set(qaCols.map((c) => c.name));
  if (!qaColNames.has("deck_id")) {
    db.exec("ALTER TABLE qa_questions ADD COLUMN deck_id TEXT NOT NULL DEFAULT ''");
  }

  const getStmt = db.prepare("SELECT value FROM kv_state WHERE key = ?");
  const setStmt = db.prepare(
    "INSERT INTO kv_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at"
  );

  return {
    db,
    getKv<T>(key: string, fallback: T): T {
      const row = getStmt.get(key) as { value?: string } | undefined;
      if (!row?.value) return fallback;
      try {
        return JSON.parse(row.value) as T;
      } catch {
        return fallback;
      }
    },
    setKv(key: string, value: unknown): void {
      setStmt.run(key, JSON.stringify(value), Date.now());
    },
    close(): void {
      db.close();
    }
  };
}

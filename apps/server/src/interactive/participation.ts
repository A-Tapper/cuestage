import type { AppDatabase } from "../db/database.js";

/** Within the caller's transaction, clear even rounds no longer present in the deck. */
export function deleteParticipation(db: AppDatabase, deckId: string): void {
  if (!deckId) throw new Error("Для очистки результатов нужна конкретная презентация");
  const prefix = `${deckId}::`;
  db.db.prepare("DELETE FROM poll_votes WHERE instr(poll_id, ?) = 1").run(prefix);
  db.db.prepare("DELETE FROM poll_words WHERE instr(poll_id, ?) = 1").run(prefix);
  db.db.prepare("DELETE FROM quiz_answers WHERE instr(quiz_id, ?) = 1").run(prefix);
  db.db.prepare("DELETE FROM qa_upvotes WHERE question_id IN (SELECT id FROM qa_questions WHERE deck_id = ?)").run(deckId);
  db.db.prepare("DELETE FROM qa_questions WHERE deck_id = ?").run(deckId);
  db.db.prepare("DELETE FROM kv_state WHERE key IN (?, ?, ?)").run(
    `poll_phases:${deckId}`, `quiz_meta:${deckId}`, `reactions_enabled:${deckId}:counts`
  );
}

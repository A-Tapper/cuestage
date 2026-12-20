import assert from "node:assert/strict";
import { createDatabase } from "../apps/server/dist/db/database.js";
import { DeckStore } from "../apps/server/dist/state/deckStore.js";
import { BroadcastManager } from "../apps/server/dist/state/broadcastManager.js";

const database = createDatabase(":memory:");
const { db } = database;
const decks = new DeckStore(database);
const poll = { id: "poll", productId: null, question: "Poll?", options: ["A", "B"] };
const quiz = { id: "quiz", productId: null, question: "Quiz?", options: ["A", "B"], correctIndex: 0, durationSec: 30 };
const roomId = "deck-test";
const neighborId = "deck-test-other";
for (const id of [roomId, neighborId]) {
  const created = decks.importDeckForUser({ polls: { poll }, quizzes: { quiz } }, "owner");
  db.prepare("UPDATE decks SET id = ? WHERE id = ?").run(id, created.id);
}
const broadcasts = new BroadcastManager(database, decks);
for (const id of [roomId, neighborId]) {
  const { interactive } = broadcasts.startBroadcast(id);
  assert.ok(interactive.poll.setPhase("poll", "open").ok);
  assert.ok(interactive.poll.vote("poll", 0, "viewer").ok);
  assert.ok(interactive.quiz.setPhase("quiz", "open").ok);
  assert.ok(interactive.quiz.answer({ quizId: "quiz", audienceId: "viewer", name: "Viewer", optionIndex: 0 }).ok);
  assert.ok(interactive.qa.submit({ productId: null, author: "Viewer", audienceId: "viewer", text: "Question?" }).ok);
  interactive.reactions.setEnabled(true);
  assert.ok(interactive.reactions.tryCreateBurst("viewer", "👏"));
  database.setKv(`session_nav:${id}`, {});
}
const room = broadcasts.getRoomIfLoaded(roomId);
const changedPoll = { ...poll, options: ["B", "A"] };
assert.match(decks.patchInteractive(roomId, "poll", "poll", changedPoll).message, /Сбросьте/);
assert.match(decks.patchInteractive(roomId, "quiz", "quiz", { ...quiz, correctIndex: 1 }).message, /Сбросьте/);
assert.match(decks.patchInteractive(roomId, "quiz", "quiz", { ...quiz, durationSec: 60 }).message, /Сбросьте/);
assert.match(decks.patchInteractive(roomId, "poll", "poll", { ...poll, question: "Changed?" }).message, /Сбросьте/);
assert.match(decks.patchInteractive(roomId, "quiz", "quiz", { ...quiz, question: "Changed?" }).message, /Сбросьте/);
assert.ok(decks.patchInteractive(roomId, "poll", "poll", poll).ok);
const current = decks.getRawConfigById(roomId);
assert.deepEqual(current.polls.poll.options, poll.options);
const denied = decks.saveStudioMerge(roomId, "owner", false, {
  baseVersion: 1, interactiveDirty: true, deck: { ...current, polls: { poll: changedPoll } }
});
assert.equal(denied.status, 409);
assert.ok(room.interactive.poll.setPhase("poll", "idle").ok);
assert.ok(decks.patchInteractive(roomId, "poll", "poll", changedPoll).ok);
assert.ok(room.interactive.quiz.setPhase("quiz", "idle").ok);
assert.ok(decks.patchInteractive(roomId, "quiz", "quiz", { ...quiz, correctIndex: 1 }).ok);
const reset = decks.getRawConfigById(roomId);
const edited = decks.saveStudioMerge(roomId, "owner", false, {
  baseVersion: decks.getDeckVersionInfo(roomId).version,
  interactiveDirty: true,
  deck: {
    ...reset,
    polls: { poll: { ...reset.polls.poll, question: "New poll?" } },
    quizzes: { quiz: { ...reset.quizzes.quiz, question: "New quiz?" } }
  }
});
assert.ok(edited.ok);
const updated = decks.getRawConfigById(roomId);
assert.equal(updated.polls.poll.question, "New poll?");
assert.equal(updated.quizzes.quiz.question, "New quiz?");
broadcasts.syncDeckIfLoaded(roomId);
assert.ok(room.interactive.poll.setPhase("poll", "open").ok);
assert.ok(room.interactive.poll.vote("poll", 0, "viewer").ok);
assert.ok(room.interactive.quiz.setPhase("quiz", "open").ok);
assert.ok(room.interactive.quiz.answer({ quizId: "quiz", audienceId: "viewer", name: "Viewer", optionIndex: 1 }).ok);

function snapshot(id) {
  const polls = db.prepare("SELECT * FROM poll_votes WHERE poll_id = ?").all(`${id}::poll`);
  const quizzes = db.prepare("SELECT * FROM quiz_answers WHERE quiz_id = ?").all(`${id}::quiz`);
  const questions = db.prepare("SELECT * FROM qa_questions WHERE deck_id = ?").all(id);
  const upvotes = db.prepare("SELECT u.* FROM qa_upvotes u JOIN qa_questions q ON q.id=u.question_id WHERE q.deck_id = ?").all(id);
  const keys = ["broadcast_meta", "session_nav", "poll_phases", "quiz_meta", "reactions_enabled"]
    .map(key => `${key}:${id}`).concat(`reactions_enabled:${id}:counts`);
  const meta = keys.flatMap(key => db.prepare("SELECT * FROM kv_state WHERE key = ?").all(key));
  return { polls, quizzes, questions, upvotes, meta };
}
const currentVersion = decks.getDeckVersionInfo(roomId).version;
assert.equal(decks.restore(roomId, "owner", 1, currentVersion).status, 409);
assert.equal(decks.updateDeckFromImport(roomId, current, "owner", currentVersion).status, 409);
const history = decks.history(roomId, "owner");
assert.ok(history.revisions.length > 0);
const before = snapshot(roomId);
const neighbor = snapshot(neighborId);
assert.ok(Object.values(before).every(rows => rows.length > 0));
db.exec("CREATE TRIGGER reject_delete BEFORE DELETE ON qa_questions BEGIN SELECT RAISE(ABORT, 'test rollback'); END");
assert.throws(() => decks.deleteDeck(roomId), /test rollback/);
assert.deepEqual(decks.history(roomId, "owner"), history);
assert.ok(decks.getRawConfigById(roomId));
assert.deepEqual(snapshot(roomId), before);
db.exec("DROP TRIGGER reject_delete");
assert.ok(decks.deleteDeck(roomId).ok);
assert.equal(db.prepare("SELECT count(*) AS n FROM deck_history WHERE deck_id = ?").get(roomId).n, 0);
broadcasts.removeBroadcast(roomId);
assert.equal(decks.getRawConfigById(roomId), null);
assert.equal(broadcasts.getOrCreateRoom(roomId), null);
assert.ok(Object.values(snapshot(roomId)).every(rows => rows.length === 0));
assert.equal(db.prepare("SELECT COUNT(*) AS count FROM qa_upvotes WHERE question_id = ?").get(before.questions[0].id).count, 0);
assert.deepEqual(snapshot(neighborId), neighbor);
assert.ok(broadcasts.getRoomIfLoaded(neighborId));
const limited = decks.createDeckForUser({ title: "History", ownerLogin: "owner" });
for (let i = 1; i <= 36; i++) {
  const saved = decks.saveStudioMerge(limited.id, "owner", false, {
    baseVersion: i, metaDirty: true, deck: { title: "History " + i }
  });
  assert.ok(saved.ok);
}
assert.deepEqual(decks.history(limited.id, "owner").revisions.map(item => item.version),
  Array.from({ length: 32 }, (_, i) => 36 - i));
assert.equal(decks.restore(limited.id, "owner", 4, 37).status, 404);
assert.equal(decks.restore(limited.id, "owner", 5, 37).version, 38);
database.close();
console.log("PASS: interactive edit protection, explicit reset, isolated transactional room deletion");

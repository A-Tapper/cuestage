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
// Older versions are thinned to the last one of each hour (48 hours) and of each UTC day (30 days).
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const thinned = decks.createDeckForUser({ title: "Thinned", ownerLogin: "owner" });
const now = Date.now();
const hour = Math.floor(now / HOUR) * HOUR;
const today = Math.floor(now / DAY) * DAY;
// Two saves in each period: only the second one may stay.
const old = [];
for (let d = 40; d >= 3; d--) old.push(today - d * DAY + HOUR, today - d * DAY + 2 * HOUR);
for (let h = 47; h >= 3; h--) old.push(hour - h * HOUR + 1000, hour - h * HOUR + 2000);
db.prepare("UPDATE decks SET version = ? WHERE id = ?").run(old.length + 1, thinned.id);
db.prepare("DELETE FROM deck_history WHERE deck_id = ?").run(thinned.id);
const insertOld = db.prepare("INSERT INTO deck_history VALUES (?, ?, 'Old', ?, 1, '{}')");
old.forEach((savedAt, i) => insertOld.run(thinned.id, i + 1, savedAt));
for (let i = 0; i < 40; i++) assert.ok(decks.patchMeta(thinned.id, { title: "New " + i }).ok);
const kept = decks.history(thinned.id, "owner").revisions;
const newest = old.length + 41;
assert.deepEqual(kept.slice(0, 32).map(r => r.version), Array.from({ length: 32 }, (_, i) => newest - 1 - i));
const keptTimes = new Set(kept.map(r => r.savedAt));
for (let h = 47; h >= 3; h--) {
  assert.ok(keptTimes.has(hour - h * HOUR + 2000), `The last version ${h} hours ago must stay`);
  assert.ok(!keptTimes.has(hour - h * HOUR + 1000));
}
for (let d = 40; d >= 3; d--) {
  assert.equal(keptTimes.has(today - d * DAY + 2 * HOUR), d < 30, `Daily version, ${d} days ago`);
  assert.ok(!keptTimes.has(today - d * DAY + HOUR));
}
assert.ok(kept.length <= 110);

// The list shows exactly the decks a member may open, and follows edits.
const listed = login => decks.listDecksForUser(login).filter(d => !d.isPublic).map(d => d.id);
const own = decks.createDeckForUser({ title: "Own", ownerLogin: "lister" });
const shared = decks.createDeckForUser({ title: "Shared", ownerLogin: "sharer" });
const closed = decks.createDeckForUser({ title: "Closed", ownerLogin: "sharer" });
assert.deepEqual(listed("lister"), [own.id]);
assert.ok(decks.updateDeckSharing(shared.id, "sharer", { sharedWith: ["lister"] }).ok);
assert.deepEqual(new Set(listed("lister")), new Set([own.id, shared.id]));
assert.equal(decks.countDecks("lister", false), decks.listDecksForUser("lister").length);
assert.ok(decks.patchMeta(shared.id, { title: "Renamed" }).ok);
const renamed = decks.listDecksForUser("lister").find(d => d.id === shared.id);
assert.equal(renamed.title, "Renamed");
assert.equal(renamed.role, "editor");
assert.deepEqual(renamed, decks.getDeckForStudio(shared.id, "lister").payload.meta);
const parse = JSON.parse;
let parsed = 0;
JSON.parse = (text, ...rest) => { if (text.length > 100) parsed++; return parse(text, ...rest); };
decks.listDecksForUser("lister");
JSON.parse = parse;
assert.equal(parsed, 0, "An unchanged list must not parse decks again");
assert.ok(decks.deleteDeck(closed.id).ok);
// Legacy deck: seven folders in the outline, first section appended at the end,
// and sections two and three reversed in the stored slide array.
const sizes = [5, 8, 20, 17, 5, 15, 6];
const products = sizes.map((_, i) => ({ id: "p" + i, index: i + 1, name: "Section " + i, speakerIds: [] }));
const groups = sizes.map((size, i) => Array.from({length: size}, (_, j) => ({
  id: "s" + i + "-" + j, productId: products[i].id, layout: "hero", speakerNotes: "note-" + j,
  data: { headline: "Slide " + j, badge: "", lead: "", highlights: [] }
})));
const ordered = decks.importDeckForUser({ products, slides: groups.flat(), quizzes: {}, polls: {} }, "owner");
const legacy = decks.getRawConfigById(ordered.id);
legacy.slides = [2, 1, 3, 4, 5, 6, 0].flatMap(i => groups[i]);
db.prepare("UPDATE decks SET config_json=? WHERE id=?").run(JSON.stringify(legacy), ordered.id);
function checkOrder(sequence) {
  const expected = sequence.flatMap(i => groups[i]);
  const studio = decks.getDeckForStudio(ordered.id, "owner").payload.deck;
  assert.deepEqual(studio.slides, expected);
  const room = broadcasts.startBroadcast(ordered.id);
  for (const screen of ["team", "stage", "phone"]) {
    assert.deepEqual(room.views[screen].slides.map(s => s.id), expected.map(s => s.id));
  }
  room.store.gotoSlide(0);
  for (const [i, slide] of expected.entries()) {
    assert.equal(room.store.getCurrentSlide().id, slide.id);
    assert.equal(room.store.nextSlide(), i < expected.length - 1);
  }
  broadcasts.stopBroadcast(ordered.id);
}
checkOrder([0, 1, 2, 3, 4, 5, 6]);
assert.equal(db.prepare("SELECT config_json FROM decks WHERE id=?").get(ordered.id).config_json, JSON.stringify(legacy));
const presenting = broadcasts.startBroadcast(ordered.id);
presenting.store.setCurtainOpen(true);
presenting.store.gotoSlide(5);
assert.equal(presenting.store.getCurrentSlide().id, "s1-0");
const { deck: outline, version: outlineVersion } = decks.getDeckForStudio(ordered.id, "owner").payload;
assert.ok(decks.saveStudioMerge(ordered.id, "owner", false, {
  baseVersion: outlineVersion, structureDirty: true,
  deck: { ...outline, products: [0, 2, 1, 3, 4, 5, 6].map(i => outline.products[i]) }
}).ok);
broadcasts.syncDeckIfLoaded(ordered.id);
assert.equal(presenting.store.getCurrentSlide().id, "s1-0");
assert.equal(presenting.store.getSnapshot().currentSlideIndex, 25);
checkOrder([0, 2, 1, 3, 4, 5, 6]);
console.log("PASS: all 76 slides follow Studio section order in navigation, director, stage and phone");
database.close();
console.log("PASS: interactive edit protection, explicit reset, isolated transactional room deletion");

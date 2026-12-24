import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once, on } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { io } from "socket.io-client";
import { startPresentationServer } from "../apps/server/dist/index.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-reset-"));
const token = randomBytes(32).toString("hex");
const server = await startPresentationServer({
  port: 0, host: "127.0.0.1", teamMode: true, bootstrapToken: token, directorPin: "9782",
  dbPath: path.join(dir, "state.sqlite"), uploadsDir: path.join(dir, "uploads")
});
const base = `http://127.0.0.1:${server.app.server.address().port}`;
const sockets = [];
async function post(route, body, headers, expected = [200]) {
  const res = await fetch(`${base}/api/${route}`, {
    method: "POST", headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10000)
  });
  const data = await res.json();
  assert.ok(expected.includes(res.status), `${route}: ${res.status} ${data.error ?? ""}`);
  if (!res.ok) assert.match(data.error, /\S/);
  return { data, cookie: res.headers.get("set-cookie")?.split(";")[0] };
}
async function login(route, credentials) {
  const { cookie } = await post(`auth/${route}`, { ...credentials, password: randomBytes(24).toString("hex") });
  assert.ok(cookie);
  for (const step of [1, 2, 3]) await post("onboarding/progress", { step }, { cookie });
  return { cookie };
}
function connect(deckId, role) {
  const socket = io(base, { transports: ["websocket"], reconnection: false,
    auth: { deckId, role, name: "Viewer", audienceId: "same-browser" } });
  sockets.push(socket);
  return socket;
}
const next = (socket, event) => once(socket, event, { signal: AbortSignal.timeout(5000) }).then(([value]) => value);
async function cleared(socket) {
  // A coalesced audience-count update may be in flight when the HTTP request starts.
  for await (const [state] of on(socket, "session:snapshot", { signal: AbortSignal.timeout(5000) })) {
    if (state.interactive.polls.poll.totalVotes === 0) return state.interactive;
  }
}
const poll = { id: "poll", productId: null, question: "Poll?", options: ["A", "B"] };
const words = { ...poll, id: "words", pollMode: "wordcloud", question: "Word?", options: [] };
const quiz = { ...poll, id: "quiz", question: "Quiz?", correctIndex: 0, durationSec: 60 };
function create(title) {
  const { id } = server.deckStore.importDeckForUser({ title, products: [],
    slides: [{ id: "cover", layout: "canvas", productId: null, speakerNotes: "", data: { elements: [] } }],
    polls: { poll, words }, quizzes: { quiz }
  }, "owner");
  return server.broadcastManager.startBroadcast(id);
}
function populate({ interactive: engine }, audienceId) {
  assert.ok(engine.poll.setPhase("poll", "open").ok);
  assert.ok(engine.poll.vote("poll", 0, audienceId).ok);
  assert.ok(engine.poll.setPhase("words", "open").ok);
  assert.ok(engine.poll.submitWord("words", "Hello", audienceId).ok);
  assert.ok(engine.quiz.setPhase("quiz", "open").ok);
  assert.ok(engine.quiz.answer({ quizId: "quiz", audienceId, name: "Viewer", optionIndex: 0 }).ok);
  assert.ok(engine.quiz.setPhase("quiz", "revealed").ok);
  assert.ok(engine.qa.submit({ productId: null, author: "Viewer", audienceId, text: "Question?" }).ok);
  engine.qa.setFeatured(engine.qa.getQuestions().list[0].id);
  engine.reactions.setEnabled(true);
  assert.ok(engine.reactions.tryCreateBurst(audienceId, "👏"));
}
function check(state, count) {
  assert.equal(state.polls.poll.totalVotes, count);
  assert.equal(state.polls.words.totalVotes, count);
  assert.equal(state.quizzes.quiz.totalAnswers, count);
  assert.equal(state.leaderboard.length, count);
  assert.equal(Object.values(state.leaderboardsByGroup).flatMap(group => group.leaderboard).length, count);
  assert.equal(state.qa.length, count);
  assert.equal(state.featuredQaId, state.qa[0]?.id ?? null);
  if (!count) {
    for (const item of [state.polls.poll, state.polls.words, state.quizzes.quiz]) assert.equal(item.phase, "idle");
  }
}
try {
  const owner = await login("bootstrap", { token, login: "owner", displayName: "Owner" });
  const invite = await post("admin/users", { login: "other", displayName: "Other", role: "member" }, owner);
  const other = await login("accept", { token: invite.data.token });
  const a = create("First"), b = create("Second");
  const id = a.deckId, route = `decks/${id}/reset-participation`;
  const probe = connect(id, "audience");
  const { participantId } = await next(probe, "session:access");
  probe.disconnect();
  assert.ok(participantId);
  populate(a, participantId);
  populate(b, participantId);
  const snapshot = room => room.interactive.getSnapshot();
  const before = snapshot(a), neighbor = snapshot(b);
  check(before, 1);
  assert.equal(a.interactive.reactions.getExportData().totalSent, 1);
  const { deck, version } = server.deckStore.getDeckForStudio(id, "owner").payload;
  const save = (changes, status) => post(`studio/decks/${id}/save`, {
    baseVersion: version, interactiveDirty: true, deck: { ...deck, ...changes }
  }, owner, [status]);
  const polls = { ...deck.polls, poll: { ...poll, question: "Edited?" } };
  const quizzes = { quiz: { ...quiz, correctIndex: 1 } };
  await save({ polls }, 409);
  await save({ quizzes }, 409);
  await post(route, { confirm: id }, {}, [401, 403]);
  await post(route, { confirm: id }, { ...other, "x-director-pin": "9782", "x-user-login": "owner" }, [401, 403, 404]);
  await post(route, {}, owner, [400]);
  await post(route, { confirm: b.deckId }, owner, [400]);
  assert.deepEqual(snapshot(a), before);

  const stage = connect(id, "stage"), phone = connect(id, "audience");
  const [shown, choices] = await Promise.all([next(stage, "session:snapshot"), next(phone, "audience:choices")]);
  check(shown.interactive, 1);
  assert.deepEqual(choices.qaVotes, [before.featuredQaId]);
  assert.deepEqual(choices.pollWords, { words: ["Hello"] });
  assert.equal(choices.quizzes.quiz, 0);
  assert.equal(choices.polls.poll, 0);
  const [screen, mobile, empty, result] = await Promise.all([
    cleared(stage), cleared(phone), next(phone, "audience:choices"), post(route, { confirm: id }, owner)
  ]);
  assert.equal(result.data.ok, true);
  for (const state of [screen, mobile, snapshot(a)]) check(state, 0);
  assert.deepEqual(empty, { polls: {}, quizzes: {}, qaVotes: [], pollWords: {} });
  assert.ok(a.isLive && stage.connected && phone.connected);
  assert.equal(a.interactive.reactions.getExportData().totalSent, 0);
  assert.deepEqual(a.interactive.quiz.getLeaderboard(), []);
  assert.equal(server.db.db.prepare("SELECT COUNT(*) AS n FROM qa_upvotes WHERE question_id=?").get(before.featuredQaId).n, 0);
  assert.deepEqual(server.deckStore.getDeckForStudio(id, "owner").payload.deck, deck);
  // Opening a deck is not enough to erase its results: only its owner or a team admin may.
  const share = (deck, sharedWith) => assert.ok(server.deckStore.updateDeckSharing(deck, "", { sharedWith }, true).ok);
  share(id, ["other"]);
  populate(a, participantId);
  const refused = await post(route, { confirm: id }, other, [403]);
  assert.equal(refused.data.error, "Сбросить участие может владелец презентации или администратор с доступом к ней");
  check(snapshot(a), 1);
  await post(route, { confirm: id }, owner);
  check(snapshot(a), 0);
  const { id: own } = server.deckStore.importDeckForUser(server.deckStore.getRawConfigById(id), "other", "Own");
  const ownRoute = `decks/${own}/reset-participation`;
  await post(ownRoute, { confirm: own }, other);
  await post(ownRoute, { confirm: own }, owner, [403]);
  share(own, ["owner"]);
  await post(ownRoute, { confirm: own }, owner);
  const unowned = server.db.db.prepare("SELECT id FROM decks WHERE coalesce(owner_login, '') = ''").get()?.id;
  assert.ok(unowned, "the default deck has no owner");
  await post(`decks/${unowned}/reset-participation`, { confirm: unowned }, other, [403]);
  await post(`decks/${unowned}/reset-participation`, { confirm: unowned }, owner);
  await save({ polls, quizzes }, 200);
  const saved = server.deckStore.getRawConfigById(id);
  assert.equal(saved.polls.poll.question, "Edited?");
  assert.equal(saved.quizzes.quiz.correctIndex, 1);
  assert.deepEqual(snapshot(b), neighbor);
  assert.equal(b.interactive.reactions.getExportData().totalSent, 1);
  console.log("PASS: reset permissions, confirmation, answers, words, rankings, Q&A, reactions, live screens, isolation and save retry");
} finally {
  for (const socket of sockets) socket.disconnect();
  await server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}

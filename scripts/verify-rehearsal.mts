import assert from "node:assert/strict";
import type { PublicPresentationConfig, PollMode } from "@annual/shared";
import { ask, changePhase, move, newRoom, preview, tick } from "../apps/web/src/rehearsal/simulation.ts";

const modes: PollMode[] = ["choice", "rating", "wordcloud", "scale", "guess", "wheel"];
const deck = {
  id: "test", curtain: { effect: "fade" },
  slides: ["quiz", ...modes].map(id => ({ id, layout: "interactive", data: { interactiveType: id === "quiz" ? id : "poll", interactiveId: id } })),
  quizzes: { quiz: { id: "quiz", durationSec: 5, options: ["A", "B"], correctIndex: 1 } },
  polls: Object.fromEntries(modes.map(id => [id, { id, pollMode: id, targetNumber: -5,
    options: Array.from({length: id === "rating" ? 5 : id === "scale" ? 10 : id === "choice" ? 3 : 0}, (_,i) => String(i+1)) }]))
} as unknown as PublicPresentationConfig;
const original = structuredClone(deck);
const clean = newRoom(deck, 0, 1000, 0);
let room = ask(changePhase(deck, clean, "open", 0), 0);
assert.equal(room.questions.length, 1);
room = tick(deck, room, 2000);
assert.equal(preview(deck, room).interactive.quizzes.quiz.totalAnswers, 400);
room = tick(deck, room, 5000);
assert.equal(preview(deck, room).interactive.quizzes.quiz.phase, "locked");
assert.equal(preview(deck, room).interactive.leaderboard.length, 0);
room = changePhase(deck, room, "revealed", 6000);
const results = preview(deck, room).interactive;
assert.equal(results.quizzes.quiz.correctIndex, 1);
assert.equal(results.leaderboard.length, 10);
assert.equal(results.leaderboardsByGroup?.default.revealedCount, 1);
for (const [i, id] of modes.entries()) {
  room = move(deck, room, i + 1, 0, 7000);
  room = changePhase(deck, room, "open", 7000);
  room = changePhase(deck, room, "locked", 10000);
  const locked = preview(deck, room).interactive.polls[id];
  assert.equal(locked.totalVotes, 500);
  assert.equal(locked.winnerName, undefined);
  room = changePhase(deck, room, "open", 10000);
  room = changePhase(deck, room, "revealed", 16000);
  const poll = preview(deck, room).interactive.polls[id];
  assert.equal(poll.totalVotes, 1000);
  if (id === "guess" || id === "wheel") assert.ok(poll.winnerName);
  else if (id === "wordcloud") assert.equal(poll.words?.reduce((s,w) => s + w.count, 0), 1000);
  else assert.equal(poll.counts.reduce((s,n) => s + n, 0), 1000);
  if (id === "guess") assert.equal(poll.targetNumber, -5);
  if (id === "scale" || id === "rating") assert.ok(poll.averageRating && poll.averageRating <= poll.counts.length);
  assert.deepEqual(preview(deck, room).interactive.polls[id], poll);
}
room = move(deck, room, 0, 0, 17000);
assert.deepEqual(preview(deck, room).interactive.leaderboard, results.leaderboard);
room = changePhase(deck, room, "idle", 18000);
assert.equal(preview(deck, room).interactive.leaderboard.length, 0);
room = changePhase(deck, room, "open", 19000);
room = move(deck, room, 1, 0, 20000);
assert.equal(preview(deck, room).interactive.quizzes.quiz.phase, "locked");
assert.deepEqual(newRoom(deck, 0, 1000, 0), clean);
assert.deepEqual(deck, original);
console.log("PASS: isolated room, 1000 seats, questions, timer, scores, navigation, six poll modes, reset");

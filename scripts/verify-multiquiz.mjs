import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { io } from "socket.io-client";
import { quizGroupIdForTitle, toStudioDeck } from "../packages/shared/dist/index.js";
import { startPresentationServer } from "../apps/server/dist/index.js";

function onceSnapshot(socket, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off("session:snapshot", handler);
      reject(new Error("Timed out waiting for matching session:snapshot"));
    }, timeoutMs);
    const handler = (snap) => {
      if (predicate(snap)) {
        clearTimeout(timer);
        socket.off("session:snapshot", handler);
        resolve(snap);
      }
    };
    socket.on("session:snapshot", handler);
  });
}

async function connectRole(baseUrl, auth) {
  const socket = io(baseUrl, { transports: ["websocket"], auth });
  let latestSnapshot = null;
  socket.on("session:snapshot", (snap) => {
    latestSnapshot = snap;
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Connect timeout for ${auth.role}`)), 4000);
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.once("connect_error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  if (!latestSnapshot) {
    latestSnapshot = await onceSnapshot(socket, () => true);
  }
  return { socket, getSnapshot: () => latestSnapshot };
}

function emitWithAck(socket, event, payload) {
  return new Promise((resolve, reject) => {
    socket.emit(event, payload, (res) => {
      if (res && res.ok) resolve(res);
      else reject(new Error(res?.message || `${event} failed`));
    });
  });
}

async function run() {
  const bigTitle = "Большой квиз";
  const techTitle = "Техчасть";
  const bigGroupId = quizGroupIdForTitle(bigTitle);
  const techGroupId = quizGroupIdForTitle(techTitle);
  assert.notEqual(bigGroupId, techGroupId);

  const localProj = {
    format: "cuestage-local-1",
    title: "Мульти-квиз проверка",
    theme: "royal-violet",
    slides: [
      {
        id: "q1",
        kind: "question",
        title: "Вопрос 1: Какой рост?",
        notes: "",
        comment: "",
        choices: ["10%", "25%", "50%"],
        correct: 1,
        quizGroup: bigTitle
      },
      {
        id: "proof1",
        kind: "story",
        title: "Доказательство: 25%",
        body: "На графике видно рост с 20% до 25%.",
        items: ["Источник: аналитика"],
        notes: "",
        comment: ""
      },
      {
        id: "q2",
        kind: "question",
        title: "Вопрос 2: Главный драйвер?",
        notes: "",
        comment: "",
        choices: ["Реклама", "Поиск", "Упрощение формы"],
        correct: 2,
        quizGroup: bigTitle
      },
      {
        id: "resBig",
        kind: "quiz-results",
        title: "Итоги большого квиза",
        quizGroup: bigTitle,
        notes: "",
        comment: ""
      },
      {
        id: "q3",
        kind: "question",
        title: "Технический вопрос: База?",
        notes: "",
        comment: "",
        choices: ["SQLite", "Mongo", "Redis"],
        correct: 0,
        quizGroup: techTitle
      },
      {
        id: "resTech",
        kind: "quiz-results",
        title: "Итоги техчасти",
        quizGroup: techTitle,
        notes: "",
        comment: ""
      }
    ]
  };

  const studioConfig = toStudioDeck(localProj, false, true);
  assert.equal(Object.keys(studioConfig.quizzes).length, 3);
  assert.equal(studioConfig.quizzes["activity-q1"].quizGroupId, bigGroupId);
  assert.equal(studioConfig.quizzes["activity-q2"].quizGroupId, bigGroupId);
  assert.equal(studioConfig.quizzes["activity-q3"].quizGroupId, techGroupId);
  const resSlideBig = studioConfig.slides.find((s) => s.id === "resBig");
  assert.equal(resSlideBig?.layout, "interactive");
  assert.equal(resSlideBig?.data.interactiveType, "quiz-results");
  assert.equal(resSlideBig?.data.interactiveId, bigGroupId);
  console.log("PASS: toStudioDeck multi-quiz conversion & quiz-results slide mapping");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-multiquiz-"));
  const dbPath = path.join(tmpDir, "test.sqlite");
  const server = await startPresentationServer({
    port: 0,
    host: "127.0.0.1",
    dbPath,
    uploadsDir: path.join(tmpDir, "uploads"),
    directorPin: "9999"
  });
  const addr = server.app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const socketsToClose = [];

  try {
    const imported = await fetch(`${baseUrl}/api/studio/decks/import-json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-login": "alice" },
      body: JSON.stringify({ config: studioConfig, title: "Мульти-квиз тест", isPublic: true })
    }).then((r) => r.json());
    assert.equal(imported.ok, true);
    const deckId = imported.deck.id;

    const started = await fetch(`${baseUrl}/api/studio/decks/${deckId}/broadcast/start`, {
      method: "POST",
      headers: { "x-user-login": "alice" }
    }).then((r) => r.json());
    assert.equal(started.ok, true);
    const directorKey = new URL(started.broadcast.directorUrl).searchParams.get("key");

    const dir = await connectRole(baseUrl, { role: "director", deckId, directorKey });
    const stage = await connectRole(baseUrl, { role: "stage", deckId });
    const audA = await connectRole(baseUrl, { role: "audience", deckId, audienceId: "aud-a", name: "Анна" });
    const audB = await connectRole(baseUrl, { role: "audience", deckId, audienceId: "aud-b", name: "Борис" });
    socketsToClose.push(dir.socket, stage.socket, audA.socket, audB.socket);

    // Use Case 1: Scattered big quiz with lock before proof slide and delayed reveal at end
    const pOpen1 = onceSnapshot(stage.socket, (s) => s.interactive.quizzes["activity-q1"]?.phase === "open");
    dir.socket.emit("quiz:setPhase", { quizId: "activity-q1", phase: "open" });
    await pOpen1;

    await emitWithAck(audA.socket, "quiz:answer", {
      quizId: "activity-q1",
      optionIndex: 1,
      audienceId: "aud-a",
      name: "Анна"
    });
    await emitWithAck(audB.socket, "quiz:answer", {
      quizId: "activity-q1",
      optionIndex: 0,
      audienceId: "aud-b",
      name: "Борис"
    });

    const pLock1 = onceSnapshot(stage.socket, (s) => s.interactive.quizzes["activity-q1"]?.phase === "locked");
    dir.socket.emit("quiz:setPhase", { quizId: "activity-q1", phase: "locked" });
    const snapAfterLock1 = await pLock1;
    assert.equal(
      snapAfterLock1.interactive.leaderboardsByGroup?.[bigGroupId]?.leaderboard.length ?? 0,
      0,
      "Locked quiz must not reveal leaderboard spoilers before reveal"
    );

    // Jump to proof slide (1) then Q2 (2)
    dir.socket.emit("slide:goto", { slideIndex: 1 });
    await onceSnapshot(stage.socket, (s) => s.currentSlideIndex === 1);

    dir.socket.emit("slide:goto", { slideIndex: 2 });
    const pOpen2 = onceSnapshot(stage.socket, (s) => s.interactive.quizzes["activity-q2"]?.phase === "open");
    dir.socket.emit("quiz:setPhase", { quizId: "activity-q2", phase: "open" });
    await pOpen2;

    await emitWithAck(audA.socket, "quiz:answer", {
      quizId: "activity-q2",
      optionIndex: 2,
      audienceId: "aud-a",
      name: "Анна"
    });
    await emitWithAck(audB.socket, "quiz:answer", {
      quizId: "activity-q2",
      optionIndex: 2,
      audienceId: "aud-b",
      name: "Борис"
    });

    const pLock2 = onceSnapshot(stage.socket, (s) => s.interactive.quizzes["activity-q2"]?.phase === "locked");
    dir.socket.emit("quiz:setPhase", { quizId: "activity-q2", phase: "locked" });
    await pLock2;

    // Move to Quiz Results slide (3) and batch reveal Big Quiz
    dir.socket.emit("slide:goto", { slideIndex: 3 });
    const pRevealBig = onceSnapshot(
      stage.socket,
      (s) =>
        s.interactive.quizzes["activity-q1"]?.phase === "revealed" &&
        s.interactive.quizzes["activity-q2"]?.phase === "revealed"
    );
    dir.socket.emit("quiz:revealGroup", { groupId: bigGroupId });
    const snapBigRevealed = await pRevealBig;

    const bigLb = snapBigRevealed.interactive.leaderboardsByGroup?.[bigGroupId];
    assert.ok(bigLb);
    assert.equal(bigLb.revealedCount, 2);
    assert.equal(bigLb.questionIds.length, 2);
    assert.equal(bigLb.leaderboard[0].audienceId, "aud-a");
    assert.equal(bigLb.leaderboard[0].correctCount, 2);
    assert.equal(bigLb.leaderboard[1].audienceId, "aud-b");
    assert.equal(bigLb.leaderboard[1].correctCount, 1);
    assert.ok(bigLb.leaderboard[0].score > bigLb.leaderboard[1].score);
    console.log("PASS: delayed batch reveal summed Big Quiz across scattered slides cleanly");

    // Use Case 2: Second separate quiz in the same presentation
    dir.socket.emit("slide:goto", { slideIndex: 4 });
    const pOpen3 = onceSnapshot(stage.socket, (s) => s.interactive.quizzes["activity-q3"]?.phase === "open");
    dir.socket.emit("quiz:setPhase", { quizId: "activity-q3", phase: "open" });
    await pOpen3;

    await emitWithAck(audB.socket, "quiz:answer", {
      quizId: "activity-q3",
      optionIndex: 0,
      audienceId: "aud-b",
      name: "Борис"
    });
    await emitWithAck(audA.socket, "quiz:answer", {
      quizId: "activity-q3",
      optionIndex: 2,
      audienceId: "aud-a",
      name: "Анна"
    });

    const pRevealTech = onceSnapshot(stage.socket, (s) => s.interactive.quizzes["activity-q3"]?.phase === "revealed");
    dir.socket.emit("quiz:revealGroup", { groupId: techGroupId });
    const snapTechRevealed = await pRevealTech;

    const techLb = snapTechRevealed.interactive.leaderboardsByGroup?.[techGroupId];
    const bigLbStill = snapTechRevealed.interactive.leaderboardsByGroup?.[bigGroupId];
    assert.ok(techLb && bigLbStill);
    assert.equal(techLb.leaderboard[0].audienceId, "aud-b");
    assert.equal(techLb.leaderboard[0].correctCount, 1);
    assert.equal(bigLbStill.leaderboard[0].audienceId, "aud-a");
    assert.equal(bigLbStill.leaderboard[0].correctCount, 2);

    // Check JSON and CSV exports include both groups independently
    const expJson = await fetch(`${baseUrl}/api/decks/${deckId}/export/json`).then((r) => r.json());
    assert.equal(expJson.quiz.groups.length, 2);
    const expCsv = await fetch(`${baseUrl}/api/decks/${deckId}/export/csv`).then((r) => r.text());
    assert.ok(expCsv.includes(`Рейтинг: ${bigTitle}`));
    assert.ok(expCsv.includes(`Рейтинг: ${techTitle}`));

    // Reset ONLY Tech Quiz -> Big Quiz remains intact
    const pResetTech = onceSnapshot(
      stage.socket,
      (s) =>
        s.interactive.quizzes["activity-q3"]?.phase === "idle" &&
        s.interactive.leaderboardsByGroup?.[techGroupId]?.leaderboard.length === 0
    );
    dir.socket.emit("quiz:resetGroup", { groupId: techGroupId });
    const snapAfterReset = await pResetTech;
    assert.equal(snapAfterReset.interactive.quizzes["activity-q1"]?.phase, "revealed");
    assert.equal(snapAfterReset.interactive.leaderboardsByGroup?.[bigGroupId]?.leaderboard.length, 2);
    console.log("PASS: multiple separate quizzes & selective quiz:resetGroup isolated cleanly");

    // Use Case 3: the shared top stays at ten, and a player below it still gets their own place
    const pOpenTop = onceSnapshot(stage.socket, (s) => s.interactive.quizzes["activity-q3"]?.phase === "open");
    dir.socket.emit("quiz:setPhase", { quizId: "activity-q3", phase: "open" });
    await pOpenTop;
    let last;
    for (let i = 1; i <= 12; i++) {
      last = await connectRole(baseUrl, { role: "audience", deckId, audienceId: `p-${i}`, name: `Игрок ${i}` });
      socketsToClose.push(last.socket);
      await emitWithAck(last.socket, "quiz:answer", { quizId: "activity-q3", optionIndex: 0 });
    }
    const nextRanks = (matches) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("Timed out waiting for own rank")), 4000);
      last.socket.on("audience:choices", function check({ quizRanks }) {
        if (!matches(quizRanks)) return;
        clearTimeout(timer);
        last.socket.off("audience:choices", check);
        resolve(quizRanks);
      });
    });
    const ranked = nextRanks((ranks) => ranks?.[techGroupId]);
    const pTop = onceSnapshot(stage.socket, (s) => s.interactive.quizzes["activity-q3"]?.phase === "revealed");
    dir.socket.emit("quiz:setPhase", { quizId: "activity-q3", phase: "revealed" });
    const { score } = server.db.db.prepare("SELECT points AS score FROM quiz_answers WHERE audience_id = 'p-12'").get();
    assert.ok(score > 0);
    assert.deepEqual((await ranked)[techGroupId], { rank: 12, score });
    assert.equal((await pTop).interactive.leaderboardsByGroup[techGroupId].leaderboard.length, 10);
    const forgotten = nextRanks((ranks) => !ranks?.[techGroupId]);
    dir.socket.emit("quiz:resetGroup", { groupId: techGroupId });
    await forgotten;
    console.log("PASS: a player outside the top ten receives their own rank and score");
  } finally {
    for (const s of socketsToClose) {
      s.disconnect();
    }
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error("VERIFY MULTIQUIZ FAILED:", err);
  process.exit(1);
});

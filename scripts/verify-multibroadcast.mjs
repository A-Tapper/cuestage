import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { io } from "socket.io-client";
import { createDefaultSlide } from "../packages/shared/dist/index.js";
import { startPresentationServer } from "../apps/server/dist/index.js";

function onceEvent(socket, event, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for matching ${event}`));
    }, timeoutMs);
    const handler = (snap) => {
      if (predicate(snap)) {
        clearTimeout(timer);
        socket.off(event, handler);
        resolve(snap);
      }
    };
    socket.on(event, handler);
  });
}

function onceSnapshot(socket, predicate) {
  return onceEvent(socket, "session:snapshot", predicate);
}

async function connectRole(baseUrl, auth) {
  const socket = io(baseUrl, {
    transports: ["websocket"],
    auth
  });
  let latestSnapshot = null;
  let latestConfig = null;
  socket.on("deck:updated", config => { latestConfig = config; });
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
  return { socket, getSnapshot: () => latestSnapshot, getConfig: () => latestConfig };
}

async function run() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-multi-"));
  const dbPath = path.join(tmpDir, "test.sqlite");

  const server = await startPresentationServer({
    port: 0,
    host: "127.0.0.1",
    dbPath,
    uploadsDir: path.join(tmpDir, "uploads"),
    directorPin: "9999",
    teamMode: false
  });

  const addr = server.app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const socketsToClose = [];

  try {
    // 1. Async concurrent Studio merge test
    const create1 = await fetch(`${baseUrl}/api/studio/decks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-login": "alice" },
      body: JSON.stringify({ title: "Deck One Concurrent", isPublic: true })
    }).then((r) => r.json());
    assert.equal(create1.ok, true);
    const deck1Id = create1.deck.id;

    // Seed Deck 1 with 3 slides so concurrent slide editing & live slide jumping both have targets
    const initialLoadA = await fetch(`${baseUrl}/api/studio/decks/${deck1Id}`, {
      headers: { "x-user-login": "alice" }
    }).then((r) => r.json());

    const extraA = createDefaultSlide(null, "quote").slide;
    const extraB = createDefaultSlide(null, "hero").slide;
    extraA.id = "slide-extra-1";
    extraB.id = "slide-extra-2";
    const prepDeck = {
      ...initialLoadA.deck,
      slides: [initialLoadA.deck.slides[0], extraA, extraB]
    };

    const prepSave = await fetch(`${baseUrl}/api/studio/decks/${deck1Id}/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-login": "alice" },
      body: JSON.stringify({
        baseVersion: initialLoadA.version,
        deck: prepDeck,
        dirtySlideIds: [extraA.id, extraB.id],
        deletedSlideIds: [],
        dirtyProductIds: [],
        deletedProductIds: [],
        metaDirty: false,
        structureDirty: true
      })
    }).then((r) => r.json());
    assert.equal(prepSave.ok, true);
    const sharedVersion = prepSave.version;

    // Alice and Bob load the same version
    const aliceLoad = await fetch(`${baseUrl}/api/studio/decks/${deck1Id}`, {
      headers: { "x-user-login": "alice" }
    }).then((r) => r.json());
    const bobLoad = await fetch(`${baseUrl}/api/studio/decks/${deck1Id}`, {
      headers: { "x-user-login": "bob" }
    }).then((r) => r.json());
    assert.equal(aliceLoad.version, sharedVersion);
    assert.equal(bobLoad.version, sharedVersion);

    // Alice modifies slide 0 and saves
    const aliceSlides = JSON.parse(JSON.stringify(aliceLoad.deck.slides));
    aliceSlides[0] = {
      ...aliceSlides[0],
      speakerNotes: "ALICE_CONCURRENT_EDIT"
    };
    const aliceSave = await fetch(`${baseUrl}/api/studio/decks/${deck1Id}/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-login": "alice" },
      body: JSON.stringify({
        baseVersion: aliceLoad.version,
        deck: { ...aliceLoad.deck, slides: aliceSlides },
        dirtySlideIds: [aliceSlides[0].id],
        deletedSlideIds: [],
        dirtyProductIds: [],
        deletedProductIds: [],
        metaDirty: false,
        structureDirty: false
      })
    }).then((r) => r.json());
    assert.equal(aliceSave.ok, true);
    assert.equal(aliceSave.mergedWithRemote, false);

    // Bob sees version bump passively
    const verCheck = await fetch(`${baseUrl}/api/studio/decks/${deck1Id}/version`, {
      headers: { "x-user-login": "bob" }
    }).then((r) => r.json());
    assert.equal(verCheck.version, aliceSave.version);

    // Bob modifies slide 1 from stale baseVersion and saves -> merges with Alice!
    const bobSlides = JSON.parse(JSON.stringify(bobLoad.deck.slides));
    bobSlides[1] = {
      ...bobSlides[1],
      speakerNotes: "BOB_CONCURRENT_EDIT"
    };
    const bobSave = await fetch(`${baseUrl}/api/studio/decks/${deck1Id}/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-login": "bob" },
      body: JSON.stringify({
        baseVersion: bobLoad.version,
        deck: { ...bobLoad.deck, slides: bobSlides },
        dirtySlideIds: [bobSlides[1].id],
        deletedSlideIds: [],
        dirtyProductIds: [],
        deletedProductIds: [],
        metaDirty: false,
        structureDirty: false
      })
    }).then((r) => r.json());
    assert.equal(bobSave.ok, true);
    assert.equal(bobSave.mergedWithRemote, true);
    assert.equal(bobSave.deck.slides[0].speakerNotes, "ALICE_CONCURRENT_EDIT");
    assert.equal(bobSave.deck.slides[1].speakerNotes, "BOB_CONCURRENT_EDIT");
    console.log("PASS: async concurrent Studio merge preserved both edits");

    // 2. Create Deck 2 and start isolated live broadcasts for BOTH decks simultaneously
    const create2 = await fetch(`${baseUrl}/api/studio/decks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-login": "bob" },
      body: JSON.stringify({ title: "Deck Two Parallel", isPublic: true })
    }).then((r) => r.json());
    assert.equal(create2.ok, true);
    const deck2Id = create2.deck.id;

    const load2 = await fetch(`${baseUrl}/api/studio/decks/${deck2Id}`, {
      headers: { "x-user-login": "bob" }
    }).then((r) => r.json());
    const d2Slide2 = createDefaultSlide(null, "hero").slide;
    const d2Slide3 = createDefaultSlide(null, "quote").slide;
    d2Slide2.id = "d2-slide-2";
    d2Slide3.id = "d2-slide-3";
    await fetch(`${baseUrl}/api/studio/decks/${deck2Id}/save`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-login": "bob" },
      body: JSON.stringify({
        baseVersion: load2.version,
        deck: { ...load2.deck, slides: [load2.deck.slides[0], d2Slide2, d2Slide3] },
        dirtySlideIds: [d2Slide2.id, d2Slide3.id],
        deletedSlideIds: [],
        dirtyProductIds: [],
        deletedProductIds: [],
        metaDirty: false,
        structureDirty: true
      })
    });

    const start1 = await fetch(`${baseUrl}/api/studio/decks/${deck1Id}/broadcast/start`, {
      method: "POST",
      headers: { "x-user-login": "alice" }
    }).then((r) => r.json());
    const start2 = await fetch(`${baseUrl}/api/studio/decks/${deck2Id}/broadcast/start`, {
      method: "POST",
      headers: { "x-user-login": "bob" }
    }).then((r) => r.json());

    assert.equal(start1.ok, true);
    assert.equal(start1.broadcast.isLive, true);
    assert.equal(start2.ok, true);
    assert.equal(start2.broadcast.isLive, true);

    const key1 = new URL(start1.broadcast.directorUrl).searchParams.get("key");
    const key2 = new URL(start2.broadcast.directorUrl).searchParams.get("key");
    assert.ok(key1 && key2 && key1 !== key2);

    // Connect stage/director/audience to both decks in parallel
    const dir1 = await connectRole(baseUrl, { role: "director", deckId: deck1Id, directorKey: key1 });
    const stage1 = await connectRole(baseUrl, { role: "stage", deckId: deck1Id });
    const aud1 = await connectRole(baseUrl, { role: "audience", deckId: deck1Id, audienceId: "aud-1", name: "Зритель Один" });

    const dir2 = await connectRole(baseUrl, { role: "director", deckId: deck2Id, directorKey: key2 });
    const stage2 = await connectRole(baseUrl, { role: "stage", deckId: deck2Id });
    const aud2 = await connectRole(baseUrl, { role: "audience", deckId: deck2Id, audienceId: "aud-2", name: "Зритель Два" });
    socketsToClose.push(dir1.socket, stage1.socket, aud1.socket, dir2.socket, stage2.socket, aud2.socket);

    // Same browser identity across multiple tabs counts once and receives personal choices together.
    const tab = await connectRole(baseUrl, { role: "audience", deckId: deck1Id, audienceId: "aud-1", name: "Зритель Один" });
    const sameBrowserElsewhere = await connectRole(baseUrl, { role: "audience", deckId: deck2Id, audienceId: "aud-1", name: "Зритель Один" });
    const controlStage = await connectRole(baseUrl, { role: "stage", deckId: deck1Id, directorKey: key1 });
    socketsToClose.push(tab.socket, sameBrowserElsewhere.socket, controlStage.socket);
    assert.equal(tab.getSnapshot().audienceCount, 1);
    assert.equal(sameBrowserElsewhere.getSnapshot().audienceCount, 2);
    assert.equal(aud1.getConfig().slides[0].speakerNotes, "");
    assert.equal(stage1.getConfig().slides[0].speakerNotes, "");
    assert.equal(controlStage.getConfig().slides[0].speakerNotes, "ALICE_CONCURRENT_EDIT");

    const soundLog = [];
    for (const [name,client] of Object.entries({ stage1, stage2, aud1, aud2, controlStage, dir2 })) {
      client.socket.on("sound:command", command => soundLog.push([name,command]));
    }
    const enabled = onceEvent(dir1.socket, "sound:outputs", n => n === 1);
    stage1.socket.emit("sound:ready", true);
    await enabled;
    const cue = { action:"play", id:"fanfare", volume:.4 };
    aud1.socket.emit("sound:ready", true);
    aud1.socket.emit("sound:command", cue);
    controlStage.socket.emit("sound:command", cue);
    dir1.socket.emit("sound:command", {...cue, id:"not-a-sound"});
    dir1.socket.emit("sound:command", {...cue, volume:2});
    const stopped = onceEvent(stage1.socket, "sound:command", c => c.action === "stop");
    dir1.socket.emit("sound:command", cue);
    dir1.socket.emit("sound:command", {action:"volume",volume:.2});
    dir1.socket.emit("sound:command", {action:"stop"});
    await stopped;
    const disabled = onceEvent(dir1.socket, "sound:outputs", n => n === 0);
    stage1.socket.emit("sound:ready", false);
    await disabled;
    dir1.socket.emit("sound:command", cue);
    const checked = onceEvent(dir1.socket, "sound:outputs");
    dir1.socket.emit("sound:check");
    assert.equal(await checked, 0);
    assert.deepEqual(soundLog, [["stage1",cue],["stage1",{action:"volume",volume:.2}],["stage1",{action:"stop"}]]);
    console.log("PASS: sound commands require a director and only reach enabled outputs in the same room");

    const addInteractive = async (body) => {
      const res = await fetch(`${baseUrl}/api/studio/decks/${deck1Id}/interactive`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-login": "alice" },
        body: JSON.stringify(body)
      });
      assert.equal(res.status, 200);
    };
    const { newPoll } = createDefaultSlide(null, "interactive", "poll");
    const { newQuiz } = createDefaultSlide(null, "interactive", "quiz");
    const quizId = newQuiz.id;
    const pollId = newPoll.id;
    const quizUpdated = onceEvent(aud1.socket, "deck:updated", config => Boolean(config.quizzes[quizId]));
    const directorUpdated = onceEvent(dir1.socket, "deck:updated", config => Boolean(config.quizzes[quizId]));
    await addInteractive({ ...newQuiz, kind: "quiz", quizId });
    assert.equal((await quizUpdated).quizzes[quizId].correctIndex, -1);
    assert.equal((await directorUpdated).quizzes[quizId].correctIndex, newQuiz.correctIndex);
    const guestView = await fetch(`${baseUrl}/api/decks/${deck1Id}/public`).then(r => r.json());
    assert.equal(guestView.slides[0].speakerNotes, "");
    assert.equal(guestView.quizzes[quizId].correctIndex, -1);
    assert.equal(guestView.stageKey, "");
    assert.ok(guestView.speakers.every(s => !s.token));
    const pollUpdated = onceEvent(aud1.socket, "deck:updated", config => Boolean(config.polls[pollId]));
    await addInteractive({ ...newPoll, kind: "poll", pollId });
    await pollUpdated;
    let opened = onceSnapshot(aud1.socket, s => s.interactive.quizzes[quizId]?.phase === "open");
    dir1.socket.emit("quiz:setPhase", { quizId, phase: "open" });
    assert.equal((await opened).interactive.quizzes[quizId].correctIndex, undefined);
    const tabAnswer = onceEvent(tab.socket, "audience:choices", c => c.quizzes[quizId] === newQuiz.correctIndex);
    assert.equal((await aud1.socket.timeout(3000).emitWithAck("quiz:answer", { quizId, optionIndex: newQuiz.correctIndex })).ok, true);
    await tabAnswer;
    assert.equal((await tab.socket.timeout(3000).emitWithAck("quiz:answer", { quizId, optionIndex: newQuiz.correctIndex })).ok, false);
    const revealed = onceSnapshot(aud1.socket, s => s.interactive.quizzes[quizId]?.phase === "revealed");
    dir1.socket.emit("quiz:setPhase", { quizId, phase: "revealed" });
    assert.equal((await revealed).interactive.quizzes[quizId].correctIndex, newQuiz.correctIndex);
    opened = onceSnapshot(aud1.socket, s => s.interactive.polls[pollId]?.phase === "open");
    dir1.socket.emit("poll:setPhase", { pollId, phase: "open" });
    await opened;
    let elsewhereChoices = 0;
    sameBrowserElsewhere.socket.on("audience:choices", () => { elsewhereChoices++; });
    const tabVote = onceEvent(tab.socket, "audience:choices", c => c.polls[pollId] === 0);
    assert.equal((await aud1.socket.timeout(3000).emitWithAck("poll:vote", { pollId, optionIndex: 0 })).ok, true);
    await tabVote;
    const firstVoteUpdate = onceEvent(aud1.socket, "audience:choices", c => c.polls[pollId] === 1);
    assert.equal((await tab.socket.timeout(3000).emitWithAck("poll:vote", { pollId, optionIndex: 1 })).ok, true);
    await firstVoteUpdate;
    const curtainUpdate = onceEvent(aud1.socket, "deck:updated", d => d.curtain.effect === "aurora");
    dir1.socket.emit("curtain:setEffect", { effect: "aurora" });
    const sanitized = await curtainUpdate;
    assert.equal(sanitized.slides[0].speakerNotes, "");
    assert.equal(sanitized.quizzes[quizId].correctIndex, -1);
    assert.equal(sanitized.stageKey, "");
    assert(sanitized.speakers.every(s => !s.token));
    assert.equal(elsewhereChoices, 0);
    tab.socket.disconnect();
    const stillPresent = await onceSnapshot(dir1.socket, s => s.audienceCount === 1 && s.interactive.polls[pollId].totalVotes === 1);
    assert.deepEqual(stillPresent.interactive.polls[pollId].counts.slice(0, 2), [0, 1]);
    const reconnected = io(baseUrl, { transports: ["websocket"], auth: { role: "audience", deckId: deck1Id, audienceId: "aud-1", name: "Зритель Один" } });
    socketsToClose.push(reconnected);
    assert.equal((await onceEvent(reconnected, "audience:choices")).polls[pollId], 1);
    const reset = onceEvent(reconnected, "audience:choices", c => c.polls[pollId] === undefined);
    dir1.socket.emit("poll:setPhase", { pollId, phase: "idle" });
    await reset;
    console.log("PASS: unique viewers, synchronized choices, room isolation and sanitized deck updates");

    // Mutate Deck 1 ONLY
    const pStage1Moved = onceSnapshot(stage1.socket, (s) => s.currentSlideIndex === 1 && s.curtainOpen === true);
    const pStage1Qa = onceSnapshot(stage1.socket, (s) =>
      s.interactive.qa.some((q) => q.text === "Вопрос только для Деки 1")
    );
    dir1.socket.emit("slide:goto", { slideIndex: 1 });
    dir1.socket.emit("curtain:setOpen", { open: true });
    aud1.socket.emit("qa:submit", { audienceId: "aud-1", author: "Зритель Один", text: "Вопрос только для Деки 1" });
    await Promise.all([pStage1Moved, pStage1Qa]);

    // Small settle wait to confirm zero leakage to Deck 2
    await new Promise((r) => setTimeout(r, 250));
    const snap2AfterDeck1 = stage2.getSnapshot();
    assert.equal(snap2AfterDeck1.currentSlideIndex, 0, "Deck 2 slide index must remain 0");
    assert.equal(snap2AfterDeck1.curtainOpen, false, "Deck 2 curtain must remain closed");
    assert.equal(
      snap2AfterDeck1.interactive.qa.some((q) => q.text === "Вопрос только для Деки 1"),
      false,
      "Deck 2 QA must not receive Deck 1 question"
    );

    // Mutate Deck 2 ONLY
    const pStage2Moved = onceSnapshot(stage2.socket, (s) => s.currentSlideIndex === 2);
    const pStage2Qa = onceSnapshot(stage2.socket, (s) =>
      s.interactive.qa.some((q) => q.text === "Вопрос только для Деки 2")
    );
    dir2.socket.emit("slide:goto", { slideIndex: 2 });
    aud2.socket.emit("qa:submit", { audienceId: "aud-2", author: "Зритель Два", text: "Вопрос только для Деки 2" });
    await Promise.all([pStage2Moved, pStage2Qa]);

    await new Promise((r) => setTimeout(r, 250));
    const snap1Final = stage1.getSnapshot();
    assert.equal(snap1Final.currentSlideIndex, 1, "Deck 1 slide index must remain 1");
    assert.equal(
      snap1Final.interactive.qa.some((q) => q.text === "Вопрос только для Деки 2"),
      false,
      "Deck 1 QA must not receive Deck 2 question"
    );

    // Check deck-scoped export isolation
    const exp1 = await fetch(`${baseUrl}/api/decks/${deck1Id}/export/json`).then((r) => r.json());
    const exp2 = await fetch(`${baseUrl}/api/decks/${deck2Id}/export/json`).then((r) => r.json());
    assert.ok(exp1.qa.some((q) => q.text === "Вопрос только для Деки 1"));
    assert.ok(!exp1.qa.some((q) => q.text === "Вопрос только для Деки 2"));
    assert.ok(exp2.qa.some((q) => q.text === "Вопрос только для Деки 2"));
    assert.ok(!exp2.qa.some((q) => q.text === "Вопрос только для Деки 1"));

    // Check legacy global endpoints are removed and per-deck curtain is isolated
    const legacyDeckRes = await fetch(`${baseUrl}/api/deck`);
    assert.equal(legacyDeckRes.status, 404, "Legacy GET /api/deck must return 404");

    const legacyExportRes = await fetch(`${baseUrl}/api/export/json`);
    assert.equal(legacyExportRes.status, 404, "Legacy GET /api/export/json must return 404");

    const curtainPut = await fetch(`${baseUrl}/api/decks/${deck1Id}/curtain`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-director-key": key1 },
      body: JSON.stringify({ title: "Curtain Only Deck 1" })
    });
    assert.equal(curtainPut.status, 200);
    const curtainJson = await curtainPut.json();
    assert.equal(curtainJson.ok, true);
    assert.equal(curtainJson.deck.curtain.title, "Curtain Only Deck 1");

    const deck2Pub = await fetch(`${baseUrl}/api/decks/${deck2Id}/public`).then((r) => r.json());
    assert.notEqual(deck2Pub.curtain.title, "Curtain Only Deck 1");

    // Socket.IO connection without deckId must fail with connect_error
    await new Promise((resolve, reject) => {
      const noDeckSock = io(baseUrl, { transports: ["websocket"], auth: { role: "stage" } });
      const timer = setTimeout(() => {
        noDeckSock.disconnect();
        reject(new Error("Expected socket without deckId to fail"));
      }, 3000);
      noDeckSock.once("connect", () => {
        clearTimeout(timer);
        noDeckSock.disconnect();
        reject(new Error("Socket without deckId should not connect"));
      });
      noDeckSock.once("connect_error", () => {
        clearTimeout(timer);
        noDeckSock.disconnect();
        resolve();
      });
    });

    console.log("PASS: simultaneous independent live broadcasts isolated completely (legacy globals removed)");
  } finally {
    for (const s of socketsToClose) {
      s.disconnect();
    }
    await server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error("VERIFY FAILED:", err);
  process.exit(1);
});

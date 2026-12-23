import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import JSZip from "jszip";
import { io } from "socket.io-client";
import { startPresentationServer } from "../apps/server/dist/index.js";

const run = promisify(execFile);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-hardening-"));
const dbPath = path.join(tmpDir, "test.sqlite");
const uploadsDir = path.join(tmpDir, "uploads");
const bootstrapToken = randomBytes(32).toString("base64url");
const PNG_1X1_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const nextSnapshot = (socket, matches) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("Timed out waiting for a snapshot")), 5000);
  socket.on("session:snapshot", function check(snapshot) {
    if (!matches(snapshot)) return;
    clearTimeout(timer);
    socket.off("session:snapshot", check);
    resolve(snapshot);
  });
});

let srv;
const sockets = [];
try {
  srv = await startPresentationServer({
    port: 0,
    host: "127.0.0.1",
    dbPath,
    uploadsDir,
    teamMode: true,
    bootstrapToken
  });
  const addr = srv.app.server.address();
  const base = `http://127.0.0.1:${addr.port}`;

  async function req(p, { method = "GET", cookie = "", body, headers = {} } = {}) {
    const res = await fetch(base + p, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const setCookie = res.headers.get("set-cookie")?.split(";")[0] || cookie;
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-json
    }
    return { status: res.status, cookie: setCookie, json, text };
  }

  // 1. Bootstrap admin & invite member
  const adminPass1 = "AdminPassword!2026";
  const adminPass2 = "AdminPassword#Updated2026";
  const boot = await req("/api/auth/bootstrap", {
    method: "POST",
    body: { token: bootstrapToken, login: "admin1", displayName: "Админ", password: adminPass1 }
  });
  assert.equal(boot.status, 200);
  let adminCookie = boot.cookie;
  for (const step of [1, 2, 3]) {
    assert.equal((await req("/api/onboarding/progress", { method: "POST", cookie: adminCookie, body: { step } })).status, 200);
  }

  const inv = await req("/api/admin/users", {
    method: "POST",
    cookie: adminCookie,
    body: { login: "alice", displayName: "Алиса", role: "member" }
  });
  assert.equal(inv.status, 200);
  const memberPass1 = "AlicePassword!2026";
  const memberPass2 = "AlicePassword#Reset2026";
  const acc = await req("/api/auth/accept", {
    method: "POST",
    body: { token: inv.json.token, password: memberPass1 }
  });
  assert.equal(acc.status, 200);
  let memberCookie = acc.cookie;
  for (const step of [1, 2, 3]) {
    assert.equal((await req("/api/onboarding/progress", { method: "POST", cookie: memberCookie, body: { step } })).status, 200);
  }

  // 2. trustProxy: per-IP rate limiting via X-Forwarded-For from loopback Nginx
  for (let i = 0; i < 40; i++) {
    const fail = await req("/api/auth/login", {
      method: "POST",
      headers: { "X-Forwarded-For": "203.0.113.10" },
      body: { login: "alice", password: "WrongPassword1234" }
    });
    assert.equal(fail.status, 401);
  }
  const throttled = await req("/api/auth/login", {
    method: "POST",
    headers: { "X-Forwarded-For": "203.0.113.10" },
    body: { login: "alice", password: "WrongPassword1234" }
  });
  assert.equal(throttled.status, 429);

  // Another client IP behind the same Nginx loopback must NOT be blocked
  const otherIpLogin = await req("/api/auth/login", {
    method: "POST",
    headers: { "X-Forwarded-For": "203.0.113.11" },
    body: { login: "admin1", password: adminPass1 }
  });
  assert.equal(otherIpLogin.status, 200);
  const adminSecondCookie = otherIpLogin.cookie;

  // 3. Self-service password change revokes other sessions & keeps current session
  const badPw = await req("/api/auth/password", {
    method: "POST",
    cookie: adminCookie,
    body: { currentPassword: "WrongCurrentPassword!", newPassword: adminPass2 }
  });
  assert.equal(badPw.status, 401);

  const okPw = await req("/api/auth/password", {
    method: "POST",
    cookie: adminCookie,
    body: { currentPassword: adminPass1, newPassword: adminPass2 }
  });
  assert.equal(okPw.status, 200);

  // Current session stays valid; second session was invalidated
  assert.equal((await req("/api/studio/decks", { cookie: adminCookie })).status, 200);
  assert.equal((await req("/api/studio/decks", { cookie: adminSecondCookie })).status, 401);
  assert.equal(
    (await req("/api/auth/login", { method: "POST", body: { login: "admin1", password: adminPass1 } })).status,
    401
  );
  assert.equal(
    (await req("/api/auth/login", { method: "POST", body: { login: "admin1", password: adminPass2 } })).status,
    200
  );

  // 4. Admin reset password: blocks self-reset, resets member, preserves step=3
  const selfReset = await req("/api/admin/users/admin1/reset-password", {
    method: "POST",
    cookie: adminCookie,
    body: {}
  });
  assert.equal(selfReset.status, 409);

  const mcpKey = await req("/api/auth/mcp-token", { method: "POST", cookie: memberCookie, body: {} });
  assert.equal(mcpKey.status, 200);
  const mcpHeaders = { Authorization: `Bearer ${mcpKey.json.token}` };
  assert.equal((await req("/api/studio/decks", { headers: mcpHeaders })).status, 200);

  const resetRes = await req("/api/admin/users/alice/reset-password", {
    method: "POST",
    cookie: adminCookie,
    body: {}
  });
  assert.equal(resetRes.status, 200);
  assert.ok(resetRes.json.token);
  assert.equal(resetRes.json.user.onboarding.complete, true);
  // Old member session must be dead immediately
  assert.equal((await req("/api/studio/decks", { cookie: memberCookie })).status, 401);
  assert.equal(resetRes.json.user.hasMcpToken, false);
  assert.equal((await req("/api/studio/decks", { headers: mcpHeaders })).status, 401);

  const reAccept = await req("/api/auth/accept", {
    method: "POST",
    body: { token: resetRes.json.token, password: memberPass2 }
  });
  assert.equal(reAccept.status, 200);
  memberCookie = reAccept.cookie;
  assert.equal((await req("/api/studio/decks", { cookie: memberCookie })).status, 200);
  assert.equal((await req("/api/studio/decks", { headers: mcpHeaders })).status, 401);

  // 5. TeamUploads inside hero.data.templateValues + live broadcast visibility
  const up1 = await req("/api/uploads", {
    method: "POST",
    cookie: memberCookie,
    body: { filename: "hero.png", mimeType: "image/png", dataBase64: PNG_1X1_B64 }
  });
  assert.equal(up1.status, 200);
  const usedUploadUrl = up1.json.url;

  const upOrphan = await req("/api/uploads", {
    method: "POST",
    cookie: memberCookie,
    body: { filename: "orphan.png", mimeType: "image/png", dataBase64: PNG_1X1_B64 }
  });
  assert.equal(upOrphan.status, 200);
  const orphanName = path.basename(upOrphan.json.url);

  const createdDeck = await req("/api/studio/decks", {
    method: "POST",
    cookie: memberCookie,
    body: { title: "Template Media Deck" }
  });
  assert.equal(createdDeck.status, 200);
  const deckId = createdDeck.json.deck.id;

  const loaded = await req(`/api/studio/decks/${deckId}`, { cookie: memberCookie });
  const firstSlideId = loaded.json.deck.slides[0].id;
  const patched = await req(`/api/studio/decks/${deckId}/slides/${firstSlideId}`, {
    method: "PATCH",
    cookie: memberCookie,
    body: {
      layout: "hero",
      design: "brand",
      designLayout: "B01",
      data: { headline: "Слайд с фото", templateValues: { img1: usedUploadUrl } }
    }
  });
  assert.equal(patched.status, 200);

  // Anonymous viewer cannot fetch upload before broadcast starts
  assert.equal((await req(usedUploadUrl)).status, 404);
  // Start broadcast -> anonymous viewer CAN fetch templateValues upload
  assert.equal((await req(`/api/studio/decks/${deckId}/broadcast/start`, { method: "POST", cookie: memberCookie })).status, 200);
  assert.equal((await req(usedUploadUrl)).status, 200);
  // Stop broadcast -> anonymous viewer blocked again, owner still allowed
  assert.equal((await req(`/api/studio/decks/${deckId}/broadcast/stop`, { method: "POST", cookie: memberCookie })).status, 200);
  assert.equal((await req(usedUploadUrl)).status, 404);
  assert.equal((await req(usedUploadUrl, { cookie: memberCookie })).status, 200);

  // 5b. Bento card image binary multipart upload + ACL + getSlideMaxStep reveal-on-focus checks
  const { getSlideMaxStep } = await import("../packages/shared/dist/index.js");
  const bentoForm = new FormData();
  bentoForm.set("file", new Blob([Buffer.from(PNG_1X1_B64, "base64")], { type: "image/png" }), "bento-card.png");
  const upBentoResp = await fetch(`${base}/api/uploads`, {
    method: "POST",
    headers: { cookie: memberCookie },
    body: bentoForm
  });
  assert.equal(upBentoResp.status, 200);
  const bentoUrl = (await upBentoResp.json()).url;
  const bentoAdded = await req(`/api/studio/decks/${deckId}/slides`, {
    method: "POST",
    cookie: memberCookie,
    body: {
      productId: null,
      slides: [
        {
          layout: "bento",
          speakerNotes: "Bento с картинкой",
          data: {
            headline: "Флоу в Bento",
            spotlightSteps: true,
            revealImagesOnFocus: true,
            revealAllAtEnd: true,
            items: [
              { tag: "01", title: "Шаг 1", detail: "Первый", imageUrl: bentoUrl, imageFit: "contain" },
              { tag: "02", title: "Шаг 2", detail: "Второй" }
            ]
          }
        }
      ]
    }
  });
  assert.equal(bentoAdded.status, 200);
  const bentoSlide = bentoAdded.json.slides[0];
  assert.equal(getSlideMaxStep(bentoSlide), 3); // 2 items + final revealAllAtEnd step
  assert.equal(getSlideMaxStep({ ...bentoSlide, data: { ...bentoSlide.data, revealAllAtEnd: false } }), 2);
  assert.equal(getSlideMaxStep({ ...bentoSlide, data: { ...bentoSlide.data, revealImagesOnFocus: false } }), 2);
  assert.equal(getSlideMaxStep({ ...bentoSlide, data: { ...bentoSlide.data, spotlightSteps: false } }), 0);

  assert.equal((await req(bentoUrl)).status, 404);
  assert.equal((await req(`/api/studio/decks/${deckId}/broadcast/start`, { method: "POST", cookie: memberCookie })).status, 200);
  assert.equal((await req(bentoUrl)).status, 200);
  assert.equal((await req(`/api/studio/decks/${deckId}/broadcast/stop`, { method: "POST", cookie: memberCookie })).status, 200);
  assert.equal((await req(bentoUrl)).status, 404);

  // 5c. Canvas backgroundVideoUrl + video element mediaUrl upload ACL
  const canvasBgVid = await req("/api/uploads", {
    method: "POST",
    cookie: memberCookie,
    body: { filename: "bg-loop.mp4", mimeType: "video/mp4", dataBase64: Buffer.from("0000001866747970", "hex").toString("base64") }
  });
  const canvasElVid = await req("/api/uploads", {
    method: "POST",
    cookie: memberCookie,
    body: { filename: "el-loop.mp4", mimeType: "video/mp4", dataBase64: Buffer.from("0000001866747970", "hex").toString("base64") }
  });
  assert.equal(canvasBgVid.status, 200);
  assert.equal(canvasElVid.status, 200);
  const bgVidUrl = canvasBgVid.json.url;
  const elVidUrl = canvasElVid.json.url;
  const canvasAdded = await req(`/api/studio/decks/${deckId}/slides`, {
    method: "POST",
    cookie: memberCookie,
    body: {
      productId: null,
      slides: [
        {
          layout: "canvas",
          speakerNotes: "Холст с видео",
          data: {
            headline: "Видео на холсте",
            backgroundMode: "video",
            backgroundVideoUrl: bgVidUrl,
            fullBleed: true,
            showHeader: false,
            showFooter: false,
            showBackground: true,
            elements: [
              {
                id: "vid-1",
                type: "video",
                x: 100,
                y: 80,
                w: 640,
                h: 360,
                mediaUrl: elVidUrl,
                imageFit: "cover",
                hidden: false
              }
            ]
          }
        }
      ]
    }
  });
  assert.equal(canvasAdded.status, 200);
  assert.equal((await req(bgVidUrl)).status, 404);
  assert.equal((await req(elVidUrl)).status, 404);
  assert.equal((await req(`/api/studio/decks/${deckId}/broadcast/start`, { method: "POST", cookie: memberCookie })).status, 200);
  assert.equal((await req(bgVidUrl)).status, 200);
  assert.equal((await req(elVidUrl)).status, 200);
  assert.equal((await req(`/api/studio/decks/${deckId}/broadcast/stop`, { method: "POST", cookie: memberCookie })).status, 200);
  assert.equal((await req(bgVidUrl)).status, 404);
  assert.equal((await req(elVidUrl)).status, 404);

  // 6. Interactive REST endpoint (poll, multi-quiz, quiz-results)
  const pollRes = await req(`/api/studio/decks/${deckId}/interactive`, {
    method: "POST",
    cookie: memberCookie,
    body: {
      kind: "poll",
      question: "Какой формат лучше?",
      options: ["Онлайн", "Офлайн"]
    }
  });
  assert.equal(pollRes.status, 200);
  assert.equal(pollRes.json.slide.data.interactiveType, "poll");

  const q1 = await req(`/api/studio/decks/${deckId}/interactive`, {
    method: "POST",
    cookie: memberCookie,
    body: {
      kind: "quiz",
      question: "Вопрос 1",
      options: ["A", "B"],
      correctIndex: 0,
      quizGroupTitle: "Финал"
    }
  });
  const q2 = await req(`/api/studio/decks/${deckId}/interactive`, {
    method: "POST",
    cookie: memberCookie,
    body: {
      kind: "quiz",
      question: "Вопрос 2",
      options: ["C", "D"],
      correctIndex: 1,
      quizGroupTitle: "Финал"
    }
  });
  const qr = await req(`/api/studio/decks/${deckId}/interactive`, {
    method: "POST",
    cookie: memberCookie,
    body: { kind: "quiz-results", quizGroupTitle: "Финал", headline: "Итоги Финала" }
  });
  assert.equal(q1.status, 200);
  assert.equal(q2.status, 200);
  assert.equal(qr.status, 200);
  assert.equal(q1.json.quiz.quizGroupId, q2.json.quiz.quizGroupId);
  assert.equal(qr.json.slide.data.interactiveId, q1.json.quiz.quizGroupId);

  // 7. Orphan upload cleanup script (keeps used upload, removes orphan)
  const dry = await run(process.execPath, [
    "scripts/cleanup-uploads.mjs",
    "--db", dbPath,
    "--uploads", uploadsDir,
    "--min-age-hours", "0"
  ]);
  const dryJson = JSON.parse(dry.stdout.trim());
  assert.equal(dryJson.referencedFiles, 4);
  assert.equal(dryJson.orphanFiles, 1);
  assert.equal(dryJson.deletedFiles, 0);

  const applied = await run(process.execPath, [
    "scripts/cleanup-uploads.mjs",
    "--db", dbPath,
    "--uploads", uploadsDir,
    "--min-age-hours", "0",
    "--apply"
  ]);
  const appliedJson = JSON.parse(applied.stdout.trim());
  assert.equal(appliedJson.deletedFiles, 1);
  assert.equal(fs.existsSync(path.join(uploadsDir, path.basename(usedUploadUrl))), true);
  assert.equal(fs.existsSync(path.join(uploadsDir, orphanName)), false);

  // 8. A file becomes readable once attached to a live deck, and unreadable once its slide or deck is gone
  const uploadPng = async (cookie) => {
    const res = await req("/api/uploads", {
      method: "POST", cookie, body: { filename: "x.png", mimeType: "image/png", dataBase64: PNG_1X1_B64 }
    });
    assert.equal(res.status, 200);
    return res.json.url;
  };
  const attach = async (cookie, id, imageUrl) => {
    const res = await req(`/api/studio/decks/${id}/slides`, {
      method: "POST", cookie, body: { productId: null, slides: [{ layout: "media", data: { headline: "Фото", imageUrl } }] }
    });
    assert.equal(res.status, 200);
    return res.json.slides[0].id;
  };
  assert.equal((await req(`/api/studio/decks/${deckId}/broadcast/start`, { method: "POST", cookie: memberCookie })).status, 200);
  const lateUrl = await uploadPng(memberCookie);
  assert.equal((await req(usedUploadUrl)).status, 200);
  assert.equal((await req(lateUrl)).status, 404);
  const lateSlideId = await attach(memberCookie, deckId, lateUrl);
  assert.equal((await req(lateUrl)).status, 200);
  assert.equal((await req(`/api/studio/decks/${deckId}/slides/${lateSlideId}`, { method: "DELETE", cookie: memberCookie })).status, 200);
  assert.equal((await req(lateUrl)).status, 404);
  assert.equal((await req(usedUploadUrl)).status, 200);

  // 9. A package cannot attach a colleague's private file
  const privateUrl = await uploadPng(adminCookie);
  const sharedDeckId = (await req("/api/studio/decks", {
    method: "POST", cookie: adminCookie, body: { title: "Admin deck", isPublic: true }
  })).json.deck.id;
  await attach(adminCookie, sharedDeckId, privateUrl);
  assert.equal((await req(privateUrl, { cookie: memberCookie })).status, 200);
  const importPackage = async (imageUrl) => {
    const zip = new JSZip();
    zip.file("deck.json", JSON.stringify({
      title: "Package", slides: [{ id: "s1", productId: null, layout: "media", speakerNotes: "", data: { headline: "Фото", imageUrl } }]
    }));
    const form = new FormData();
    form.set("file", new Blob([await zip.generateAsync({ type: "nodebuffer" })]), "deck.cuestage.zip");
    return fetch(`${base}/api/studio/decks/import-package`, { method: "POST", headers: { cookie: memberCookie }, body: form });
  };
  assert.equal((await req(`/api/studio/decks/${sharedDeckId}`, { method: "DELETE", cookie: adminCookie })).status, 200);
  assert.equal((await req(privateUrl, { cookie: memberCookie })).status, 404);
  assert.equal((await importPackage(lateUrl)).status, 200);
  const stolen = await importPackage(privateUrl);
  assert.ok([400, 403].includes(stolen.status), `Package import returned ${stolen.status}`);
  assert.equal((await req(privateUrl, { cookie: memberCookie })).status, 404);

  // 10. Malformed viewer packets are refused without stopping the server
  const room = srv.broadcastManager.getRoomIfLoaded(deckId);
  const pollId = pollRes.json.poll.id;
  assert.equal(room.interactive.poll.setPhase(pollId, "open").ok, true);
  const openViewer = async (audienceId, wait = true, fields = {}) => {
    const socket = io(base, { transports: ["websocket"], forceNew: true, reconnection: false,
      auth: { role: "audience", deckId, audienceId, name: "Зритель", ...fields } });
    sockets.push(socket);
    if (!wait) return socket;
    await new Promise((resolve, reject) => { socket.once("connect", resolve); socket.once("connect_error", reject); });
    return socket;
  };
  const viewer = await openViewer("viewer-1");
  let notices = 0;
  viewer.on("error:notice", () => { notices++; });
  const consoleError = console.error;
  console.error = () => {};
  try {
    for (const event of ["reactions:send", "qa:submit", "qa:upvote", "poll:vote", "poll:submitWord", "quiz:answer",
      "slide:goto", "qa:feature", "qa:screen", "qa:ticker", "qa:page", "stage:setBlackout"]) {
      viewer.emit(event);
      viewer.emit(event, null);
    }
    assert.equal((await viewer.timeout(3000).emitWithAck("poll:vote", { pollId, optionIndex: 0 })).ok, true);
  } finally {
    console.error = consoleError;
  }
  assert.equal(notices, 24);
  assert.equal((await req("/api/health")).status, 200);

  // 11. One viewer cannot flood the room with questions, even after withdrawing an upvote
  const ask = (socket, text) => socket.timeout(3000).emitWithAck("qa:submit", { productId: null, text });
  for (let i = 1; i <= 10; i++) assert.equal((await ask(viewer, `Вопрос ${i}`)).ok, true);
  const questionId = room.interactive.qa.getQuestions().list[0].id;
  assert.equal((await viewer.timeout(3000).emitWithAck("qa:upvote", { questionId })).ok, true);
  assert.equal((await ask(viewer, "Вопрос 11")).ok, false);
  const secondViewer = await openViewer("viewer-2");
  assert.equal((await ask(secondViewer, "Вопрос соседа")).ok, true);
  for (let i = 11; i < 500; i++) {
    assert.equal(room.interactive.qa.submit({ productId: null, author: "Зритель", text: "Вопрос", audienceId: `seed-${i}` }).ok, true);
  }
  assert.equal((await ask(secondViewer, "Вопрос 501")).ok, false);
  room.interactive.qa.setAnswered(questionId, true);
  assert.equal((await ask(secondViewer, "Вопрос после ответа")).ok, true);

  // 12. Oversized or unknown fields from a viewer are neither stored nor broadcast
  const qa = room.interactive.qa;
  const asked = text => qa.getQuestions().list.find(q => q.text === text);
  const snapshotSize = () => JSON.stringify(room.store.getSnapshot()).length;
  const productId = "prod-test";
  qa.syncProducts([{ id: productId }]);
  for (const q of qa.getQuestions().list.slice(0, 5)) qa.setAnswered(q.id, true);
  const third = await openViewer("viewer-3");
  const sizeBefore = snapshotSize();
  const topic = (text, id) => third.timeout(3000).emitWithAck("qa:submit", { productId: id, text });
  assert.equal((await topic("Длинная тема", "x".repeat(10_000))).ok, true);
  assert.equal((await topic("Известная тема", productId)).ok, true);
  assert.equal(asked("Длинная тема").productId, null);
  assert.equal(asked("Известная тема").productId, productId);
  assert.equal(srv.db.db.prepare("SELECT MAX(length(product_id)) AS n FROM qa_questions").get().n, productId.length);
  // A row saved by an older version stays in the database but never reaches a snapshot.
  srv.db.db.prepare("UPDATE qa_questions SET product_id = ? WHERE id = ?").run("x".repeat(1_000_000), asked("Длинная тема").id);
  assert.equal(asked("Длинная тема").productId, null);
  assert.ok(snapshotSize() - sizeBefore < 2000);
  const oversized = new Promise(resolve => third.once("disconnect", resolve));
  third.emit("qa:submit", { productId: "x".repeat(100_000), text: "Слишком большой пакет" });
  await oversized;
  assert.equal(asked("Слишком большой пакет"), undefined);
  assert.equal(viewer.connected && secondViewer.connected, true);
  const projector = io(base, { transports: ["websocket"], forceNew: true, reconnection: false,
    extraHeaders: { cookie: memberCookie }, auth: { role: "stage", deckId } });
  sockets.push(projector);
  await nextSnapshot(projector, () => true);
  const played = nextSnapshot(projector, s => s.videoPlayback);
  projector.emit("stage:videoCommand", { slideId: "x".repeat(10_000), action: "play" });
  projector.emit("stage:videoCommand", { slideId: firstSlideId, action: "play" });
  assert.equal((await played).videoPlayback.slideId, firstSlideId);

  // 13. A flooding viewer is cut off while the others keep getting quick answers
  await sleep(1100);
  const flooder = await openViewer("viewer-flood");
  const { id: votedId } = qa.getQuestions().list.find(q => !q.answered);
  let handled = 0;
  for (let i = 0; i < 70; i++) flooder.emit("qa:upvote", { questionId: votedId }, () => { handled++; });
  await sleep(1100);
  // The burst can cross a one-second boundary only if this machine stalls.
  assert.ok(handled >= 50 && handled < 70, `Burst handled ${handled} packets`);
  assert.equal(flooder.connected, true);
  const cutOff = new Promise(resolve => flooder.once("disconnect", resolve));
  for (let i = 0; i < 20_000; i++) flooder.emit("qa:upvote", { questionId: votedId }, () => { handled++; });
  const asking = performance.now();
  assert.equal((await secondViewer.timeout(3000).emitWithAck("qa:upvote", { questionId: votedId })).ok, true);
  assert.ok(performance.now() - asking < 1000);
  await cutOff;
  assert.ok(handled < 200, `Flood handled ${handled} packets`);

  // 14. A failed database write at the quiz deadline, or a broken snapshot, does not stop the server
  const quizId = q1.json.quiz.id;
  room.views.config.quizzes[quizId].durationSec = 1;
  assert.equal(room.interactive.quiz.setPhase(quizId, "open").ok, true);
  const { setKv } = srv.db;
  const { getSnapshot } = room.store;
  console.error = () => {};
  try {
    // The same failure a full disk gives: every state write throws.
    srv.db.setKv = () => { throw new Error("database or disk is full"); };
    const locked = nextSnapshot(secondViewer, s => s.interactive.quizzes[quizId].phase === "locked");
    assert.equal((await secondViewer.timeout(3000).emitWithAck("qa:upvote", { questionId: votedId })).ok, true);
    await locked;
    const late = await nextSnapshot(await openViewer("viewer-late", false), () => true);
    assert.equal(late.interactive.quizzes[quizId].phase, "locked");

    // A read that fails: first in the broadcast timer, then while a viewer connects.
    room.store.getSnapshot = () => { throw new Error("database disk image is malformed"); };
    await secondViewer.timeout(3000).emitWithAck("qa:upvote", { questionId: votedId });
    await sleep(400);
    const refused = await openViewer("viewer-refused", false);
    await new Promise(resolve => refused.once("disconnect", resolve));
  } finally {
    console.error = consoleError;
    srv.db.setKv = setKv;
    room.store.getSnapshot = getSnapshot;
  }
  await nextSnapshot(await openViewer("viewer-refused", false), () => true);

  // 15. Exports keep every word, screens show 40, and a phone gets words only for the poll on screen
  const clouds = [];
  for (const question of ["Первое облако", "Второе облако"]) {
    const res = await req(`/api/studio/decks/${deckId}/interactive`, {
      method: "POST", cookie: memberCookie, body: { kind: "poll", pollMode: "wordcloud", question, options: [] }
    });
    assert.equal(res.status, 200, res.text);
    clouds.push(res.json);
  }
  for (const [n, { poll }] of clouds.entries()) {
    assert.equal(room.interactive.poll.setPhase(poll.id, "open").ok, true);
    for (let i = 0; i < 60; i++) assert.equal(room.interactive.poll.submitWord(poll.id, `Слово ${n}-${i}`, `cloud-${i}`).ok, true);
  }
  const exported = await req(`/api/decks/${deckId}/export/json`, { cookie: memberCookie });
  assert.equal(exported.json.polls.find(p => p.id === clouds[0].poll.id).words.length, 60);
  const csv = await req(`/api/decks/${deckId}/export/csv`, { cookie: memberCookie });
  assert.equal(csv.text.match(/Слово 0-/g).length, 60);
  room.store.gotoSlide(room.views.stage.slides.findIndex(s => s.id === clouds[0].slide.id));
  const { polls } = (await nextSnapshot(await openViewer("viewer-phone", false, { qaPaging: true }),
    s => s.interactive.activePollId === clouds[0].poll.id)).interactive;
  assert.equal(polls[clouds[0].poll.id].words.length, 40);
  assert.equal(polls[clouds[1].poll.id].words, undefined);
  assert.equal(polls[clouds[1].poll.id].totalVotes, 60);

  console.log("PASS: hardening, rate-limit, password reset/change, templateValues uploads, interactive API & cleanup");
} finally {
  sockets.forEach(socket => socket.disconnect());
  await srv?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

import assert from "node:assert/strict";
import crypto from "node:crypto";
import { fork } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateSync, crc32 } from "node:zlib";
import { io } from "socket.io-client";
import { createDefaultSlide, fetchRoomPreview, MAX_VISIBLE_REACTIONS, REACTION_LIFETIME_MS, QA_PAGE_SIZE } from "../packages/shared/dist/index.js";

const args = Object.fromEntries(process.argv.slice(2).map(arg => {
  const [key, ...value] = arg.replace(/^--/, "").split("=");
  return [key, value.length ? value.join("=") : "true"];
}));
const root = path.resolve(args.root ?? path.dirname(fileURLToPath(new URL("../package.json", import.meta.url))));
const count = (key, fallback, min = 1) => {
  const value = Number(args[key] ?? fallback);
  assert.ok(Number.isSafeInteger(value) && value >= min, `Invalid --${key}`);
  return value;
};
const audienceCount = count("audience", 200);
const directorCount = count("directors", 15);
const timeout = count("timeout", 30000);
const joinInterval = count("join-interval", 0, 0);
const viewerRetry = args["viewer-retry"] === "true";
const heavy = args.heavy === "true";
const teamMode = args.team === "true";
const live = args.mode === "live";
const mixed = args.mixed === "true";
const waves = count("waves", 1);
const editors = [];
const editorCount = count("editors", mixed ? 20 : 0, 0);
if (mixed || editorCount) assert.ok(teamMode && !live && !args.url, "Mixed tests use only a disposable local team server");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function allJobs(jobs) {
  const results = await Promise.allSettled(jobs);
  const failed = results.find(result => result.status === "rejected");
  if (failed) throw failed.reason;
  return results.map(result => result.value);
}
const clients = [];
const stats = { audienceTarget: audienceCount, directorsTarget: directorCount, heavy, teamMode, joinInterval, viewerRetry, httpRetries: 0 };
let base, server, tempDir;

// Run the measured server in its own OS process so client HTTP parsing and socket
// callbacks cannot starve its listener or skew its event-loop measurements.
async function serverChild() {
  let instance;
  const monitor = monitorEventLoopDelay({ resolution: 10 });
  const metrics = () => ({ rssMb: Math.round(process.memoryUsage().rss / 1048576), eventLoopDelay: {
    p95Ms: Math.round(monitor.percentile(95) / 1e6), maxMs: Math.round(monitor.max / 1e6)
  } });
  process.on("message", async ({ id, command, payload }) => {
    try {
      let result;
      if (command === "start") {
        const { startPresentationServer } = await import(pathToFileURL(payload.entry).href);
        monitor.enable();
        instance = await startPresentationServer(payload.options);
        result = { port: instance.app.server.address().port };
      } else if (command === "reactions") {
        result = instance.broadcastManager.getRoomIfLoaded(payload.deckId).interactive.reactions.getExportData();
      } else if (command === "metrics") {
        result = metrics();
      } else if (command === "close") {
        monitor.disable();
        if (instance) await instance.close();
        process.send({ id, result: true }, () => process.disconnect());
        return;
      } else {
        throw new Error(`Unknown server command: ${command}`);
      }
      process.send({ id, result });
    } catch (error) {
      process.send({ id, error: error.message });
    }
  });
  process.on("disconnect", () => process.exit());
}
function launchServerChild() {
  const child = fork(fileURLToPath(import.meta.url), ["--server-child"], { stdio: ["ignore", "inherit", "inherit", "ipc"] });
  const pending = new Map();
  let nextId = 0;
  let exited = false;
  const failed = error => {
    exited = true;
    for (const request of pending.values()) request.reject(error);
    pending.clear();
  };
  child.on("message", ({ id, result, error }) => {
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    if (error) request.reject(new Error(error));
    else request.resolve(result);
  });
  child.on("error", failed);
  const exit = new Promise(resolve => child.once("exit", (code, signal) => {
    failed(new Error(`Server process exited: ${code ?? signal}`));
    resolve();
  }));
  function request(command, payload) {
    if (exited) return Promise.reject(new Error("Server process is unavailable"));
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Server IPC timeout: ${command}`));
      }, timeout);
      pending.set(id, {
        resolve: result => { clearTimeout(timer); resolve(result); },
        reject: error => { clearTimeout(timer); reject(error); }
      });
      child.send({ id, command, payload }, error => {
        if (error) {
          clearTimeout(timer);
          pending.delete(id);
          reject(error);
        }
      });
    });
  }
  return {
    request,
    close: async () => {
      try { if (!exited) await request("close"); }
      finally { if (!exited) child.kill(); await exit; }
    }
  };
}

function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const quantile = p => Math.round(sorted[Math.ceil(p * sorted.length) - 1] * 10) / 10;
  return { p50: quantile(0.5), p95: quantile(0.95), max: quantile(1) };
}
async function api(route, options = {}) {
  const response = await fetch(base + route, { ...options, signal: AbortSignal.timeout(timeout) });
  assert.ok(response.ok, `${options.method ?? "GET"} ${route}: HTTP ${response.status}`);
  return { data: await response.json(), cookie: response.headers.get("set-cookie")?.split(";")[0] };
}
const post = (route, body, headers = {}) => api(route, {
  method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body)
});
function png(size) {
  // Actual RGB PNG: random pixel data prevents compression from reducing the fixture to a few bytes.
  const chunk = (type, bytes) => {
    const payload = Buffer.concat([Buffer.from(type), bytes]);
    const output = Buffer.alloc(12 + bytes.length);
    output.writeUInt32BE(bytes.length); payload.copy(output, 4);
    output.writeUInt32BE(crc32(payload), output.length - 4);
    return output;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 2;
  const pixels = crypto.randomBytes(size * (1 + 3 * size));
  for (let y = 0; y < size; y++) pixels[y * (1 + 3 * size)] = 0;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", deflateSync(pixels)), chunk("IEND", Buffer.alloc(0))]);
}
async function fixture(headers) {
  const poll = createDefaultSlide(null, "interactive", "poll");
  const quiz = createDefaultSlide(null, "interactive", "quiz");
  quiz.newQuiz.durationSec = 120;
  const slides = Array.from({ length: Math.max(editorCount, heavy ? 100 : 16) }, (_, i) => {
    const { slide } = createDefaultSlide(null, "hero");
    slide.id = `stress-slide-${i}`;
    return slide;
  });
  let imageBytes = 0;
  if (heavy) {
    for (const [i, slide] of slides.slice(0, 5).entries()) {
      const image = png(teamMode ? 1152 : 512); imageBytes += image.length;
      if (teamMode) {
        const uploaded = await post("/api/uploads", { filename: `stress-${i}.png`, mimeType: "image/png", dataBase64: image.toString("base64") }, headers);
        slide.data.imageUrl = uploaded.data.url;
      } else {
        slide.data.imageUrl = `data:image/png;base64,${image.toString("base64")}`;
      }
    }
    assert.ok(imageBytes > 3 * 1024 * 1024);
  }
  slides.push(poll.slide, quiz.slide);
  const config = {
    title: "Stress fixture", subtitle: "Synthetic presentation", year: 2026, stageKey: "",
    curtain: { badge: "", title: "Stress", subtitle: "", effect: "prism" }, products: [], speakers: [], slides,
    polls: { [poll.newPoll.id]: poll.newPoll }, quizzes: { [quiz.newQuiz.id]: quiz.newQuiz }
  };
  stats.fixture = { slides: slides.length, imageBytes, configBytes: Buffer.byteLength(JSON.stringify(config)) };
  const imported = await post("/api/studio/decks/import-json", { config }, headers);
  assert.equal(imported.data.ok, true);
  const deckId = imported.data.deck.id;
  const started = await post(`/api/studio/decks/${deckId}/broadcast/start`, {}, headers);
  assert.equal(started.data.broadcast.isLive, true);
  return { deckId, config, directorKey: started.data.broadcast.directorKey };
}
function connect(auth, headers = {}) {
  const started = performance.now();
  const socket = io(base, { auth, extraHeaders: headers, transports: ["websocket"], forceNew: true, reconnection: false, timeout, autoConnect: false });
  const client = { socket, role: auth.role, errors: [], bursts: [], snapshots: 0, configUpdates: 0, disconnected: false };
  (auth.role === "studio" ? editors : clients).push(client);
  socket.on("studio:version", ({version}) => {client.version = version;});
  socket.on("studio:collaborators", ({collaborators}) => {client.peers = collaborators.length;});
  socket.on("session:snapshot", snapshot => { client.snapshot = snapshot; client.snapshots++; });
  socket.on("deck:updated", config => {
    client.config = { id: config.id, count: config.slides?.length, title: config.title };
    if (heavy && client.role !== "audience" && client.configUpdates === 0) {
      client.initialImages = config.slides?.flatMap(slide => slide.data?.imageUrl ? [slide.data.imageUrl] : []) ?? [];
    }
    client.configUpdates++;
  });
  socket.on("audience:choices", choices => { client.choices = choices; });
  socket.on("session:access", access => { client.access = access; });
  socket.on("reaction:burst", burst => { client.bursts.push(burst.id); (client.times ??= []).push(burst.createdAt); });
  socket.on("error:notice", error => client.errors.push(error));
  socket.on("disconnect", reason => { if (reason !== "io client disconnect") client.disconnected = true; });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Connection timeout for ${auth.role}`)), timeout);
    socket.once("connect", () => { clearTimeout(timer); client.connectMs = performance.now() - started; resolve(client); });
    socket.once("connect_error", error => { clearTimeout(timer); reject(new Error(`${auth.role} connection failed: ${error.message}`)); });
    socket.connect();
  });
}
function healthy() {
  const failed = [...clients,...editors].find(c => c.disconnected || c.errors.length);
  assert.ok(!failed, `Unexpected ${failed?.role} error/disconnect: ${JSON.stringify(failed?.errors?.[0])}`);
}
async function until(label, predicate) {
  const started = performance.now();
  while (performance.now() - started < timeout) {
    healthy();
    if (await predicate()) return performance.now() - started;
    await sleep(20);
  }
  throw new Error(`Timed out waiting for ${label}`);
}
const every = predicate => clients.every(c => c.snapshot && predicate(c.snapshot, c));
function ack(client, event, body) {
  return new Promise((resolve, reject) => client.socket.timeout(timeout).emit(event, body, (error, result) => {
    if (error || !result?.ok) reject(new Error(`${event} failed: ${error?.message ?? result?.message}`));
    else resolve();
  }));
}
async function run() {
  let deckId, expected, directorKey;
  let headers = { "x-user-login": "stress-owner" };
  if (args.url) {
    assert.ok(live && args["deck-id"], "External tests require --mode=live --url=... --deck-id=...");
    base = args.url.replace(/\/$/, ""); deckId = args["deck-id"];
    directorKey = args["director-key"];
    headers = process.env.STRESS_COOKIE ? { Cookie: process.env.STRESS_COOKIE } : {};
  } else {
    assert.ok(!live, "--mode=live requires --url");
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-stress-"));
    const bootstrapToken = crypto.randomBytes(32).toString("base64url");
    const entry = path.resolve(args["server-entry"] ?? path.join(root, "apps/server/dist/index.js"));
    server = launchServerChild();
    const { port } = await server.request("start", { entry, options: {
      port: 0, host: "127.0.0.1", dbPath: path.join(tempDir, "stress.sqlite"), uploadsDir: path.join(tempDir, "uploads"), directorPin: "9876", teamMode, bootstrapToken
    } });
    base = `http://127.0.0.1:${port}`;
    if (teamMode) {
      const account = await post("/api/auth/bootstrap", { login: "stress-owner", displayName: "Stress Owner", token: bootstrapToken, password: crypto.randomBytes(24).toString("base64url") });
      assert.ok(account.cookie);
      headers = { Cookie: account.cookie };
      for (const step of [1, 2, 3]) await post("/api/onboarding/progress", { step }, headers);
    }
    ({ deckId, config: expected, directorKey } = await fixture(headers));
    console.log("[fixture]", stats.fixture);
  }
  const publicRoute = `/api/decks/${encodeURIComponent(deckId)}/public`;
  const { data: deck } = await api(publicRoute);
  assert.equal(deck.id, deckId);
  assert.ok(deck.slides?.length);
  if (expected) assert.equal(deck.slides.length, expected.slides.length);
  const httpTimes = await allJobs(Array.from({ length: audienceCount }, async (_, i) => {
    if (joinInterval) await sleep(i * joinInterval);
    const started = performance.now();
    const signal = AbortSignal.timeout(timeout);
    const response = viewerRetry
      ? await fetchRoomPreview(base + publicRoute, signal, () => { stats.httpRetries++; })
      : await fetch(base + publicRoute, { signal });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.id, deckId);
    assert.equal(data.slides.length, deck.slides.length);
    return performance.now() - started;
  }));
  stats.http = { ok: httpTimes.length, total: audienceCount, ...summarize(httpTimes) };
  console.log("[http]", stats.http);
  const roles = [{ role: "stage", deckId }, ...Array.from({ length: directorCount }, () => ({ role: "director", deckId, directorKey, pin: live ? args.pin : "9876" })), ...Array.from({ length: audienceCount }, (_, i) => ({ role: "audience", deckId, audienceId: `stress-${crypto.randomUUID()}`, name: `Viewer ${i + 1}` }))];
  await allJobs(roles.map(async (auth, i) => {
    if (joinInterval) await sleep(i * joinInterval);
    await connect({ ...auth, qaPaging: mixed && auth.role === "audience" }, auth.role === "director" ? headers : {});
  }));
  const stage = clients.find(c => c.role === "stage");
  const directors = clients.filter(c => c.role === "director");
  const audience = clients.filter(c => c.role === "audience");
  await until("initial config, snapshot and all audience members", () => every((s, c) => s.broadcastLive && c.config?.id === deckId && c.config.count > 0 && (live ? s.audienceCount >= audienceCount : s.audienceCount === audienceCount)) && audience.every(c => c.access?.participantId && c.choices));
  assert.equal(new Set(audience.map(c => c.access.participantId)).size, audienceCount);
  assert.equal(clients.length, audienceCount + directorCount + 1);
  assert.equal(directors.length, directorCount);
  assert.equal(audience.length, audienceCount);
  assert.ok(stage);
  if (expected && heavy) {
    const expectedImages = expected.slides.flatMap(slide => slide.data?.imageUrl ? [slide.data.imageUrl] : []);
    const byteCounts = await allJobs([stage, ...directors].map(async client => {
      const imageUrls = client.initialImages;
      assert.deepEqual(imageUrls, expectedImages, `${client.role} did not receive all heavy image references`);
      let receivedBytes = 0;
      for (const url of imageUrls) {
        if (url.startsWith("data:")) {
          receivedBytes += Buffer.from(url.split(",")[1], "base64").length;
        } else {
          const response = await fetch(new URL(url, base), {
            headers: client.role === "director" ? headers : {}, signal: AbortSignal.timeout(timeout)
          });
          assert.ok(response.ok, `Image not available during broadcast: ${response.status}`);
          receivedBytes += (await response.arrayBuffer()).byteLength;
        }
      }
      assert.equal(receivedBytes, stats.fixture.imageBytes, `${client.role} heavy media byte count`);
      delete client.initialImages;
      return receivedBytes;
    }));
    stats.fixture.availableImageBytes = byteCounts.reduce((sum, bytes) => sum + bytes, 0);
    stats.fixture.imageRecipients = byteCounts.length;
  }
  stats.wsConnect = { connected: clients.length, total: roles.length, ...summarize(clients.map(c => c.connectMs)) };
  console.log("[ws]", stats.wsConnect);
  if (live) { await sleep(1500); healthy(); return; }
  if (editorCount) {
    await allJobs(Array.from({length:editorCount}, async () => {
      const editor = await connect({ role: "studio" }, headers);
      editor.socket.emit("studio:join", {deckId});
    }));
    await until("Studio presence", () => editors.every(e => e.version && e.peers === editorCount));
    stats.editorsConnected = editors.length;
  }
  async function editSlides() {
    const url = "/api/studio/decks/" + deckId;
    const times = [];
    let retries = 0;
    await allJobs(editors.map(async (editor,i) => {
      await sleep(i * 35);
      const started = performance.now();
      const slide = deck.slides[i % (deck.slides.length - 2)];
      editor.socket.emit("studio:presence", {deckId, activeSlideId:slide.id});
      let baseVersion = editor.version;
      for (let attempt = 0; attempt <= editors.length; attempt++) {
        const res = await fetch(base + url + "/save", { method:"POST", headers:{...headers,"Content-Type":"application/json"},
          signal: AbortSignal.timeout(timeout), body: JSON.stringify({baseVersion,exactVersion:true,allowIndependentSlides:true,
            patch:[{op:"set",path:["slides",slide.id,"speakerNotes"],value:"Edited "+slide.id}]}) });
        const data = await res.json();
        if (res.ok) { times.push(performance.now()-started); return; }
        assert.equal(res.status,409);
        retries++;
        baseVersion = (await api(url+"?since="+baseVersion,{headers})).data.version;
      }
      throw new Error("Editor retries exhausted");
    }));
    const { data } = await api(url,{headers});
    await until("All editors receive final revision", () => editors.every(e=>e.version === data.version));
    for (const slide of data.deck.slides.slice(0, Math.min(editorCount,deck.slides.length-2))) {
      assert.equal(slide.speakerNotes,"Edited "+slide.id);
    }
    stats.editorSaves = {saved:times.length,retries,...summarize(times)};
  }
  const control = (event, body, predicate, director = directors[0]) => {
    const before = clients.map(c => c.snapshots);
    director.socket.emit(event, body);
    return until(event, () => every(predicate) && clients.every((c, i) => c.snapshots > before[i]));
  };
  await control("curtain:setOpen", { open: true }, s => s.curtainOpen === true);
  const transitions = [];
  for (let i = 0; i < directorCount; i++) {
    const slideIndex = (stage.snapshot.currentSlideIndex + 1) % deck.slides.length;
    transitions.push(await control("slide:goto", { slideIndex }, s => s.currentSlideIndex === slideIndex, directors[i]));
  }
  stats.directorSync = { transitions: transitions.length, ...summarize(transitions) };
  console.log("[directors]", stats.directorSync);
  const pollId = Object.keys(expected.polls)[0];
  const quizId = Object.keys(expected.quizzes)[0];
  await control("reactions:toggle", { enabled: true }, s => s.interactive.reactionsEnabled);
  const qaCount = mixed ? audienceCount : Math.min(25, audienceCount);
  const questions = audience.slice(0, qaCount);
  const startQa = stage.snapshot.interactive.qa.length;
  const startBursts = stage.bursts.length;
  const sendQuestions = () => Promise.all(questions.map((c, i) => ack(c, "qa:submit", { productId: null, text: `Stress question ${i}` })));
  const sendReactions = () => {
    for (const c of audience) for (const emoji of ["👏", "🔥", "🚀"]) c.socket.emit("reactions:send", { emoji });
  };
  if (mixed) {
    for (const c of audience) c.socket.emit("qa:page",{page:0});
    await until("Q&A subscriptions",()=>audience.every(c=>c.snapshot.interactive.qaPage===0));
  }
  for (const [kind, id, event, total] of [["poll", pollId, "poll:vote", "totalVotes"], ["quiz", quizId, "quiz:answer", "totalAnswers"]]) {
    const key = kind === "poll" ? "polls" : "quizzes";
    const options = expected[key][id].options.length;
    const field = `${kind}Id`;
    const activitySlide = deck.slides.findIndex(slide => slide.data?.interactiveId === id);
    assert.ok(activitySlide >= 0);
    if (stage.snapshot.currentSlideIndex !== activitySlide) await control("slide:goto", { slideIndex: activitySlide }, s => s.currentSlideIndex === activitySlide);
    await control(`${kind}:setPhase`, { [field]: id, phase: "open" }, s => s.interactive[key][id]?.phase === "open");
    const started = performance.now();
    const counts = Array(options).fill(0);
    const times=[];
    const votes = Promise.all(audience.map(async (c, i) => {
      const optionIndex = i % options;
      counts[optionIndex]++;
      const sent = performance.now();
      await ack(c,event,{[field]:id,optionIndex});
      times.push(performance.now()-sent);
    }));
    if (kind === "quiz" && mixed) {
      sendReactions();
      await Promise.all([votes,sendQuestions(),editSlides()]);
    } else await votes;
    stats[kind+"AckMs"] = summarize(times);
    await until(`${kind} total and personal choices`, () => every(s => s.interactive[key][id]?.[total] === audienceCount) && audience.every((c, i) => c.choices?.[key]?.[id] === i % options));
    await control(`${kind}:setPhase`, { [field]: id, phase: "revealed" }, s => s.interactive[key][id]?.phase === "revealed");
    assert.deepEqual(stage.snapshot.interactive[key][id].counts, counts);
    assert.ok(every(s => JSON.stringify(s.interactive[key][id].counts) === JSON.stringify(counts)));
    if (kind === "quiz") assert.equal(stage.snapshot.interactive.leaderboard.length, Math.min(10, audienceCount));
    stats[kind] = { accepted: audienceCount, observed: stage.snapshot.interactive[key][id][total], durationMs: Math.round(performance.now() - started) };
    console.log(`[${kind}]`, stats[kind]);
  }
  if (!mixed) await sendQuestions();
  await until("Q&A creation", () => every(s => (s.interactive.qaTotal ?? s.interactive.qa.length) === startQa + qaCount));
  if (mixed) assert.ok(audience.every(c=>c.snapshot.interactive.qa.length===Math.min(QA_PAGE_SIZE,qaCount)));
  const target = stage.snapshot.interactive.qa.find(q => q.text === "Stress question 0");
  assert.ok(target);
  // Submitting a question automatically adds the author's upvote, skip that participant.
  const voters = audience.slice(1, mixed ? audience.length : 101);
  await Promise.all(voters.map(c => ack(c, "qa:upvote", { questionId: target.id })));
  const expectedVotes = target.upvotes + voters.length;
  await until("all Q&A upvotes", () => every(s => s.interactive.qa.find(q => q.id === target.id)?.upvotes === expectedVotes));
  await control("qa:feature", { questionId: target.id }, s => s.interactive.featuredQaId === target.id);
  if (!mixed) sendReactions();
  await control("qa:screen", {open:true}, s=>s.interactive.qaScreenOpen);
  await control("qa:screen", {open:false}, s=>!s.interactive.qaScreenOpen && !s.interactive.featuredQaId);
  const reactionCounts = () => server.request("reactions", { deckId });
  for (let wave = 1; wave <= waves; wave++) {
    if (wave > 1) {
      await sleep(REACTION_LIFETIME_MS + 100);
      sendReactions();
      if (mixed && qaCount > QA_PAGE_SIZE) {
        const page = wave % 2;
        audience.forEach(c => c.socket.emit("qa:page",{page}));
        await until("Q&A page update",()=>audience.every(c=>c.snapshot.interactive.qaPage===page));
      }
    }
    await until("reaction counts and burst delivery", async () => (await reactionCounts()).totalSent === audienceCount * 3 * wave && stage.bursts.length > startBursts && directors.every(c => c.bursts.length === stage.bursts.length));
  }
  await sleep(500); healthy();
  assert.ok(directors.every(c => JSON.stringify(c.bursts) === JSON.stringify(stage.bursts)), "Reaction bursts diverged across recipients");
  assert.ok(stage.times.every((time,i,times) => i < MAX_VISIBLE_REACTIONS || time - times[i-MAX_VISIBLE_REACTIONS] >= REACTION_LIFETIME_MS));
  const title = `Updated ${crypto.randomUUID()}`;
  const previousUpdates = clients.map(c => c.configUpdates);
  await api(`/api/studio/decks/${deckId}/meta`, { method: "PATCH", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ title }) });
  await until("deck update delivery", () => clients.every((c, i) => c.configUpdates > previousUpdates[i] && c.config?.title === title));
  stats.reactionsAndQa = { questions: qaCount, upvotes: expectedVotes, reactionAttempts: audienceCount * 3 * waves, reactionsRecorded: (await reactionCounts()).totalSent, visualBursts: stage.bursts.length - startBursts };
  stats.deckUpdateRecipients = clients.length;
  healthy();
}
async function main() {
  try {
    await run();
    stats.unexpectedDisconnects = 0; stats.serverErrorNotices = 0;
    stats.clientRssMb = Math.round(process.memoryUsage().rss / 1048576);
    if (server) Object.assign(stats, await server.request("metrics"), { serverIsolation: "process" });
    console.log("STRESS_SUMMARY_JSON=" + JSON.stringify({ ...stats, ok: true }));
  } catch (error) {
    console.error("[stress] FAILED:", error);
    process.exitCode = 1;
    console.log("STRESS_SUMMARY_JSON=" + JSON.stringify({ ...stats, ok: false, error: error.message, cause: error.cause?.code }));
  } finally {
    for (const client of [...clients,...editors]) client.socket.disconnect();
    try { if (server) await server.close(); }
    finally { if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true }); }
  }
}
if (args["server-child"]) await serverChild();
else await main();

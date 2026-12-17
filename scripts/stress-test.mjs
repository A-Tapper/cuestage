import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const clean = arg.replace(/^--/, "");
    const eq = clean.indexOf("=");
    if (eq === -1) return [clean, "true"];
    return [clean.slice(0, eq), clean.slice(eq + 1)];
  })
);

const rootDir = path.resolve(args.root || path.resolve(__dirname, ".."));
const mode = args.mode === "live" ? "live" : "full";
const targetUrl = args.url ? args.url.replace(/\/$/, "") : null;
const audienceCount = Math.max(1, Number(args.audience ?? 200));
const directorCount = Math.max(1, Number(args.directors ?? 15));

function loadPinFromEnv(dir) {
  if (args.pin) return args.pin;
  if (process.env.DIRECTOR_PIN) return process.env.DIRECTOR_PIN;
  const envPath = path.join(dir, ".env");
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^DIRECTOR_PIN=(.*)$/);
      if (m) return m[1].trim();
    }
  }
  return "2026";
}

const directorPin = loadPinFromEnv(rootDir);
const require = createRequire(pathToFileURL(path.join(rootDir, "package.json")).href);
const { io } = require("socket.io-client");

function percentile(values, p) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 10) / 10;
}

function summarize(values) {
  if (values.length === 0) return { p50: 0, p95: 0, max: 0 };
  return {
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    max: Math.round(Math.max(...values) * 10) / 10
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(predicate, timeoutMs = 6000, intervalMs = 20) {
  const start = performance.now();
  while (performance.now() - start < timeoutMs) {
    if (predicate()) return true;
    await sleep(intervalMs);
  }
  return predicate();
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function connectClient(baseUrl, auth) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const socket = io(baseUrl, {
      transports: ["websocket"],
      forceNew: true,
      reconnection: false,
      timeout: 15000,
      auth
    });

    const state = {
      socket,
      latestSnapshot: null,
      snapshotCount: 0,
      lastSnapshotBytes: 0,
      burstCount: 0,
      errors: [],
      disconnectedUnexpectedly: false
    };

    let settled = false;
    const done = (ok, errMsg) => {
      if (settled) return;
      settled = true;
      resolve({ ok, ms: performance.now() - t0, errMsg, state });
    };

    socket.on("session:snapshot", (snap) => {
      state.latestSnapshot = snap;
      state.snapshotCount += 1;
      state.lastSnapshotBytes = Buffer.byteLength(JSON.stringify(snap), "utf8");
    });

    socket.on("reaction:burst", () => {
      state.burstCount += 1;
    });

    socket.on("error:notice", (err) => {
      state.errors.push(err);
    });

    socket.on("connect", () => done(true));
    socket.on("connect_error", (err) => done(false, err?.message || "connect_error"));
    socket.on("disconnect", (reason) => {
      if (reason !== "io client disconnect") {
        state.disconnectedUnexpectedly = true;
      }
    });
  });
}

async function run() {
  let embedded = null;
  let tempDir = null;
  let elMonitor = null;
  let baseUrl = targetUrl;

  if (!baseUrl) {
    if (mode === "live") {
      throw new Error("--mode=live requires --url=<https://...>");
    }
    const serverEntry = path.resolve(args["server-entry"] || path.join(rootDir, "apps/server/dist/index.js"));
    const { startPresentationServer } = await import(pathToFileURL(serverEntry).href);
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "annual-stress-"));
    const dbPath = path.join(tempDir, "stress.sqlite");
    const uploadsDir = path.join(tempDir, "uploads");
    elMonitor = monitorEventLoopDelay({ resolution: 10 });
    elMonitor.enable();
    const freePort = await getFreePort();
    embedded = await startPresentationServer({
      port: freePort,
      host: "127.0.0.1",
      dbPath,
      uploadsDir,
      directorPin
    });
    baseUrl = `http://127.0.0.1:${freePort}`;
  }

  const clients = [];
  const summary = {
    mode,
    target: targetUrl ? "external" : "embedded",
    audienceTarget: audienceCount,
    directorsTarget: directorCount
  };

  try {
    console.log(`[stress] mode=${mode} target=${baseUrl} audience=${audienceCount} directors=${directorCount}`);

    // Phase 1A: Concurrent HTTP GET /api/deck
    const httpLatencies = [];
    let httpOk = 0;
    let deckJson = null;
    await Promise.all(
      Array.from({ length: audienceCount }, async (_, i) => {
        const t0 = performance.now();
        try {
          const res = await fetch(`${baseUrl}/api/deck`);
          const txt = await res.text();
          if (res.ok) {
            httpOk += 1;
            if (i === 0) deckJson = JSON.parse(txt);
          }
          httpLatencies.push(performance.now() - t0);
        } catch {
          httpLatencies.push(performance.now() - t0);
        }
      })
    );

    if (!deckJson) {
      const res = await fetch(`${baseUrl}/api/deck`);
      deckJson = await res.json();
    }

    summary.http = { ok: httpOk, total: audienceCount, ...summarize(httpLatencies) };
    console.log(`[1/5] HTTP GET /api/deck: ${httpOk}/${audienceCount} OK`, summary.http);

    // Phase 1B: Concurrent Socket.IO connections (audience + directors + stage)
    const connectJobs = [
      connectClient(baseUrl, { role: "stage", pin: directorPin }),
      ...Array.from({ length: directorCount }, (_, i) =>
        connectClient(baseUrl, { role: "director", pin: directorPin, name: `Режиссёр ${i + 1}` })
      ),
      ...Array.from({ length: audienceCount }, (_, i) =>
        connectClient(baseUrl, {
          role: "audience",
          audienceId: `stress-aud-${i + 1}-${crypto.randomUUID().slice(0, 4)}`,
          name: `Зритель ${i + 1}`
        })
      )
    ];

    const results = await Promise.all(connectJobs);
    const failedConnects = results.filter((r) => !r.ok);
    const connectTimes = results.filter((r) => r.ok).map((r) => r.ms);
    for (const r of results) {
      if (r.ok) clients.push(r.state);
    }

    const stage = results[0].ok ? results[0].state : null;
    const directors = results.slice(1, 1 + directorCount).filter((r) => r.ok).map((r) => r.state);
    const audience = results.slice(1 + directorCount).filter((r) => r.ok).map((r) => ({
      state: r.state,
      audienceId: r.state.socket.auth.audienceId,
      name: r.state.socket.auth.name
    }));

    summary.wsConnect = {
      connected: clients.length,
      total: 1 + directorCount + audienceCount,
      failed: failedConnects.length,
      firstFailure: failedConnects[0]?.errMsg ?? null,
      ...summarize(connectTimes)
    };
    console.log(`[1/5] WS Connect:`, summary.wsConnect);

    await waitFor(() => clients.every((c) => c.latestSnapshot !== null), 5000);

    if (mode === "live") {
      // Non-destructive reaction test only
      const burstsBefore = stage?.burstCount ?? 0;
      const snapsBefore = stage?.snapshotCount ?? 0;
      const rxEnabled = Boolean(stage?.latestSnapshot?.interactive?.reactionsEnabled);
      if (rxEnabled) {
        await Promise.all(
          audience.map(async (a, idx) => {
            await sleep(Math.floor((idx / Math.max(1, audience.length)) * 500));
            a.state.socket.emit("reactions:send", { emoji: "🔥" });
            a.state.socket.emit("reactions:send", { emoji: "👏" });
          })
        );
        await sleep(1200);
      } else {
        await sleep(1500);
      }

      const unexpectedDisconnects = clients.filter((c) => c.disconnectedUnexpectedly).length;
      summary.liveCheck = {
        reactionsEnabled: rxEnabled,
        burstsReceivedByStage: (stage?.burstCount ?? 0) - burstsBefore,
        snapshotsReceivedByStageDuringHold: (stage?.snapshotCount ?? 0) - snapsBefore,
        snapshotBytes: stage?.lastSnapshotBytes ?? 0,
        audienceCountReported: stage?.latestSnapshot?.audienceCount ?? 0,
        unexpectedDisconnects
      };
      console.log("[live] Stability & reaction burst summary:", summary.liveCheck);
      console.log("STRESS_SUMMARY_JSON=" + JSON.stringify(summary));
      return;
    }

    // FULL MODE (embedded isolated DB)
    // Phase 2: 15 Directors Sync
    const slidesCount = deckJson.slides?.length || 1;
    const transitionLatencies = [];
    if (directors.length > 0 && stage) {
      directors[0].socket.emit("curtain:setOpen", { open: true });
      await waitFor(() => clients.every((c) => c.latestSnapshot?.curtainOpen === true), 4000);

      for (let step = 0; step < Math.max(15, directors.length); step++) {
        const dir = directors[step % directors.length];
        const targetSlideIdx = slidesCount > 1 ? (step + 1) % slidesCount : 0;
        const t0 = performance.now();
        dir.socket.emit("slide:goto", { slideIndex: targetSlideIdx });
        const ok = await waitFor(
          () => clients.every((c) => c.latestSnapshot?.currentSlideIndex === targetSlideIdx),
          4000,
          10
        );
        if (!ok) {
          throw new Error(`Director transition ${step} to slide ${targetSlideIdx} did not propagate to all clients`);
        }
        transitionLatencies.push(performance.now() - t0);
      }
    }
    summary.directorSync = { transitions: transitionLatencies.length, ...summarize(transitionLatencies) };
    console.log("[2/5] 15 Directors sync latency (ms across all 216 clients):", summary.directorSync);

    // Phase 3: 200-User Live Poll Storm
    const pollIds = Object.keys(deckJson.polls || {});
    if (pollIds.length > 0 && directors.length > 0 && stage) {
      const pollId = pollIds[0];
      const optionCount = deckJson.polls[pollId].options.length;
      const snapsBefore = stage.snapshotCount;

      directors[0].socket.emit("poll:setPhase", { pollId, phase: "open" });
      await waitFor(() => stage.latestSnapshot?.interactive?.polls?.[pollId]?.phase === "open", 4000);

      const t0 = performance.now();
      await Promise.all(
        audience.map(async (a, idx) => {
          await sleep(Math.floor((idx / audience.length) * 600));
          a.state.socket.emit("poll:vote", {
            pollId,
            optionIndex: idx % optionCount,
            audienceId: a.audienceId
          });
        })
      );

      const pollOk = await waitFor(
        () =>
          stage.latestSnapshot?.interactive?.polls?.[pollId]?.totalVotes === audience.length &&
          directors.every((d) => d.latestSnapshot?.interactive?.polls?.[pollId]?.totalVotes === audience.length),
        6000
      );
      const pollMs = Math.round(performance.now() - t0);
      summary.pollStorm = {
        ok: pollOk,
        votesObserved: stage.latestSnapshot?.interactive?.polls?.[pollId]?.totalVotes ?? 0,
        durationMs: pollMs,
        stageSnapshotsReceived: stage.snapshotCount - snapsBefore
      };
      console.log("[3/5] 200-User Poll Storm:", summary.pollStorm);
      if (!pollOk) throw new Error("Poll storm did not converge to all 200 votes");
    }

    // Phase 4: 200-User Live Quiz Storm
    const quizIds = Object.keys(deckJson.quizzes || {});
    if (quizIds.length > 0 && directors.length > 0 && stage) {
      const quizId = quizIds[0];
      const optionCount = deckJson.quizzes[quizId].options.length;
      const snapsBefore = stage.snapshotCount;

      directors[1 % directors.length].socket.emit("quiz:setPhase", { quizId, phase: "open" });
      await waitFor(() => stage.latestSnapshot?.interactive?.quizzes?.[quizId]?.phase === "open", 4000);

      const t0 = performance.now();
      await Promise.all(
        audience.map(async (a, idx) => {
          await sleep(Math.floor((idx / audience.length) * 700));
          a.state.socket.emit("quiz:answer", {
            quizId,
            optionIndex: idx % optionCount,
            audienceId: a.audienceId,
            name: a.name
          });
        })
      );

      const quizOk = await waitFor(
        () =>
          stage.latestSnapshot?.interactive?.quizzes?.[quizId]?.totalAnswers === audience.length &&
          (stage.latestSnapshot?.interactive?.leaderboard?.length ?? 0) === Math.min(10, audience.length) &&
          directors.every((d) => d.latestSnapshot?.interactive?.quizzes?.[quizId]?.totalAnswers === audience.length),
        6000
      );
      const quizMs = Math.round(performance.now() - t0);
      summary.quizStorm = {
        ok: quizOk,
        answersObserved: stage.latestSnapshot?.interactive?.quizzes?.[quizId]?.totalAnswers ?? 0,
        leaderboardTop: stage.latestSnapshot?.interactive?.leaderboard?.length ?? 0,
        durationMs: quizMs,
        stageSnapshotsReceived: stage.snapshotCount - snapsBefore
      };
      console.log("[4/5] 200-User Quiz Storm:", summary.quizStorm);
      if (!quizOk) throw new Error("Quiz storm did not converge to all 200 answers");
    }

    // Phase 5: 200-User Reaction Shower + Q&A Storm
    const burstsBefore = stage?.burstCount ?? 0;
    const qaSnapsBefore = stage?.snapshotCount ?? 0;
    const qaBeforeCount = stage?.latestSnapshot?.interactive?.qa?.length ?? 0;

    await Promise.all(
      audience.map(async (a, idx) => {
        await sleep(Math.floor((idx / audience.length) * 500));
        a.state.socket.emit("reactions:send", { emoji: "🔥" });
        a.state.socket.emit("reactions:send", { emoji: "👏" });
        a.state.socket.emit("reactions:send", { emoji: "🚀" });
        if (idx < 25) {
          a.state.socket.emit("qa:submit", {
            productId: deckJson.products?.[0]?.id ?? null,
            author: a.name,
            text: `Стресс-вопрос #${idx + 1} от участника`,
            audienceId: a.audienceId
          });
        }
      })
    );

    const qaSubmittedOk = await waitFor(
      () => (stage?.latestSnapshot?.interactive?.qa?.length ?? 0) >= qaBeforeCount + 25,
      5000
    );

    // 100 upvotes on the newest question
    const targetQId = stage?.latestSnapshot?.interactive?.qa?.[0]?.id;
    if (targetQId) {
      await Promise.all(
        audience.slice(0, 100).map(async (a, idx) => {
          await sleep(Math.floor((idx / 100) * 300));
          a.state.socket.emit("qa:upvote", { questionId: targetQId, audienceId: a.audienceId });
        })
      );
    }

    await sleep(600);

    const unexpectedDisconnects = clients.filter((c) => c.disconnectedUnexpectedly).length;
    const serverErrors = clients.reduce((acc, c) => acc + c.errors.length, 0);
    const rssMb = Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10;
    const elSummary = elMonitor
      ? {
          p50Ms: Math.round((elMonitor.percentile(50) / 1e6) * 10) / 10,
          p95Ms: Math.round((elMonitor.percentile(95) / 1e6) * 10) / 10,
          maxMs: Math.round((elMonitor.max / 1e6) * 10) / 10
        }
      : null;

    summary.reactionsAndQa = {
      reactionAttempts: audience.length * 3,
      burstsReceivedByStage: (stage?.burstCount ?? 0) - burstsBefore,
      qaSubmittedOk,
      qaCountTotal: stage?.latestSnapshot?.interactive?.qa?.length ?? 0,
      stageSnapshotsReceived: (stage?.snapshotCount ?? 0) - qaSnapsBefore,
      snapshotBytes: stage?.lastSnapshotBytes ?? 0,
      unexpectedDisconnects,
      serverErrorNotices: serverErrors,
      rssMb,
      eventLoopDelay: elSummary
    };

    console.log("[5/5] Reactions + Q&A Storm & Server Health:", summary.reactionsAndQa);
    console.log("STRESS_SUMMARY_JSON=" + JSON.stringify(summary));
  } finally {
    for (const c of clients) {
      try {
        c.socket.disconnect();
      } catch {
        // ignore
      }
    }
    if (elMonitor) elMonitor.disable();
    if (embedded) await embedded.close();
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error("[stress] FAILED:", err);
  process.exit(1);
});

// Bounded loopback benchmark. No target, credentials or paths accepted from the CLI.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { io } from 'socket.io-client';

const steps = [100, 500, 1000];
const host = '127.0.0.1';
const MiB = 2 ** 20;
const now = () => performance.now();
const round = value => Math.round(value * 10) / 10;

async function serve(dir) {
  const { startPresentationServer } = await import('../../apps/server/dist/index.js');
  const server = await startPresentationServer({
    host, port: 0, teamMode: true, bootstrapToken: randomBytes(32).toString('hex'),
    directorPin: randomBytes(16).toString('hex'),
    dbPath: path.join(dir, 'test.sqlite'), uploadsDir: path.join(dir, 'uploads')
  });
  const polls = Object.fromEntries(steps.map(n => [`p${n}`, {
    id: `p${n}`, productId: null, question: `Sample ${n}`, options: ['A', 'B']
  }]));
  const quizzes = Object.fromEntries(steps.map(n => [`q${n}`, {
    ...polls[`p${n}`], id: `q${n}`, durationSec: 60, correctIndex: 0
  }]));
  const { id } = server.deckStore.importDeckForUser({
    title: 'Local audience test', products: [], polls, quizzes,
    slides: [{ id: 'cover', layout: 'canvas', productId: null, speakerNotes: '', data: { elements: [] } }]
  }, 'owner');
  const room = server.broadcastManager.startBroadcast(id);
  const lag = monitorEventLoopDelay({ resolution: 10 });
  let baseline;
  lag.enable();
  parentPort.on('message', async ({ op, pollId }) => {
    if (op === 'open') {
      assert.ok(room.interactive.poll.setPhase(pollId, 'open').ok);
      room.interactive.lockOthers({ kind: 'poll', id: pollId });
      room.interactive.setActivePoll(pollId);
      lag.reset();
      baseline = performance.eventLoopUtilization();
      parentPort.postMessage({});
    } else if (op === 'results') {
      const { counts } = room.interactive.getSnapshot().polls[pollId];
      parentPort.postMessage({ counts, audience: room.store.getAudienceCount(),
        loopP99: round(lag.percentile(99) / 1e6), loopMax: round(lag.max / 1e6),
        loopActivePct: round(100 * performance.eventLoopUtilization(baseline).utilization),
        serverHeapMiB: round(process.memoryUsage().heapUsed / MiB) });
    } else if (op === 'quiz') {
      assert.ok(room.interactive.poll.setPhase(`p${pollId.slice(1)}`, 'revealed').ok);
      assert.ok(room.interactive.quiz.setPhase(pollId, 'open').ok);
      room.interactive.lockOthers({ kind: 'quiz', id: pollId });
      room.interactive.setActiveQuiz(pollId);
      lag.reset();
      parentPort.postMessage({});
    } else if (op === 'check') {
      const state = room.interactive.getSnapshot();
      parentPort.postMessage({ audience: room.store.getAudienceCount(), counts: state.polls[pollId].counts,
        quiz: state.quizzes[`q${pollId.slice(1)}`], loopMax: round(lag.max / 1e6) });
    } else if (op === 'close') {
      lag.disable();
      await server.close();
      parentPort.postMessage({});
      parentPort.close();
    }
  });
  parentPort.postMessage({ deckId: id, port: server.app.server.address().port });
}

function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = p => round(sorted[Math.ceil(sorted.length * p) - 1]);
  return { n: sorted.length, p50: at(.5), p95: at(.95), p99: at(.99), max: at(1) };
}

async function measure(dir, limit) {
  const worker = new Worker(new URL(import.meta.url), { workerData: dir,
    env: { PUBLIC_URL: '', CUESTAGE_WEB_DIR: path.join(dir, 'no-static') },
    resourceLimits: { maxOldGenerationSizeMb: 384 } });
  let failure, peak, closing = false;
  const stop = err => { failure ??= err; };
  worker.on('error', stop);
  worker.on('exit', code => { if (!closing) stop(new Error(`Server exited ${code}`)); });
  const read = () => once(worker, 'message', { signal: AbortSignal.timeout(8000) }).then(([data]) => data);
  function command(op, pollId) {
    const response = read();
    worker.postMessage({ op, pollId });
    return response;
  }
  const sockets = [];
  const dropping = new Set();
  const start = now();
  function guard() {
    if (failure) throw failure;
    peak = Math.max(peak, process.memoryUsage.rss() / MiB);
    assert.ok(peak < 1024 && os.freemem() > 1536 * MiB, 'memory stop');
    assert.ok(now() - start < 90000, 'time budget');
  }
  async function until(condition, label) {
    const end = now() + 5000;
    while (!condition()) {
      guard();
      assert.ok(now() < end, `Timeout: ${label}`);
      await sleep(10);
    }
    guard();
  }
  async function reconnect(n, pollId) {
    const quizId = `q${n}`;
    const group = sockets.filter((_, i) => i % 5 === 0);
    const size = group.length;
    const remaining = n - size;
    async function answer(event, payload, expectedRejection) {
      for (let i = 0; i < size; i += 20) {
        guard();
        if (i) await sleep(100);
        await Promise.all(group.slice(i, i + 20).map(async (socket, j) => {
          const res = await socket.timeout(5000).emitWithAck(event, payload(i + j));
          assert.equal(res.ok, !expectedRejection);
          if (expectedRejection) assert.match(res.message, expectedRejection);
        }));
      }
    }
    async function check(audience) {
      const state = await command('check', pollId);
      assert.equal(state.audience, audience);
      assert.deepEqual(state.counts, [n / 2, n / 2]);
      assert.equal(state.quiz.phase, 'open');
      assert.deepEqual(state.quiz.counts, [size / 2, size / 2]);
      assert.ok(state.loopMax < 1000, 'reconnect latency stop');
    }
    await answer('poll:vote', i => ({ pollId, optionIndex: i % 2 }));
    await command('quiz', quizId);
    await answer('quiz:answer', i => ({ quizId, optionIndex: i % 2 }));
    await check(n);
    const latest = new Map();
    for (const socket of sockets) socket.on('session:snapshot', state => {
      latest.set(socket, state.audienceCount);
      if (state.audienceCount > n || state.audienceCount < remaining ||
          state.interactive.polls[pollId]?.totalVotes !== n) stop(new Error('Invalid reconnect counters'));
    });
    const matches = count => latest.size === count && [...latest.values()].every(value => value === count);
    const cut = now();
    for (const socket of group) {
      dropping.add(socket);
      socket.io.engine.close(); // Drop the transport; keep auth, disable automatic retries.
    }
    await until(() => !dropping.size && matches(remaining), 'audience after drop');
    const dropMs = round(now() - cut);
    await check(remaining);
    latest.clear();
    const restored = [];
    let sent;
    for (let i = 0; i < size; i++) {
      if (i && i % 10 === 0) { await sleep(150); guard(); }
      const t = sent = now();
      const socket = group[i];
      socket.once('audience:choices', choices => {
        if (choices.polls[pollId] !== i % 2 || choices.quizzes[quizId] !== i % 2) stop(new Error('Lost choice'));
        else restored.push(now() - t);
      });
      socket.connect();
    }
    await until(() => restored.length === size && matches(n), 'restored choices and audience');
    const returnMs = round(now() - sent);
    const restore = distribution(restored);
    assert.ok(restore.p95 < 2000 && dropMs < 2000 && returnMs < 2000, 'slow reconnect');
    await check(n);
    // Open polls allow changing a vote (upsert); replay must not increment totals.
    // Here the poll is already revealed and the quiz is still open, one answer per identity.
    await answer('poll:vote', () => ({ pollId, optionIndex: 1 }), /закрыт/i);
    await answer('quiz:answer', () => ({ quizId, optionIndex: 1 }), /уже ответили/i);
    await check(n);
    for (const socket of sockets) socket.off('session:snapshot');
    return { remaining, dropMs, restore, returnMs, replayedPoll: size, rejectedQuiz: size, rejectedClosedPoll: size };
  }
  try {
    const { port, deckId } = await read();
    const url = `http://${host}:${port}`;
    for (const n of steps.slice(0, steps.indexOf(limit) + 1)) {
      const pollId = `p${n}`;
      const joined = [], acks = [], delivered = new Set(), present = new Set();
      const expected = n - sockets.length;
      peak = 0;
      guard();
      await command('open', pollId);
      const onState = (socket, state) => {
        if (state.audienceCount === n) present.add(socket);
        const poll = state.interactive.polls[pollId];
        if (poll?.totalVotes === n && poll.counts.length === 2 && poll.counts.every(c => c === n / 2)) delivered.add(socket);
      };
      for (const socket of sockets) socket.on('session:snapshot', state => onState(socket, state));
      const begin = now();
      while (sockets.length < n) {
        guard();
        for (let i = 0; i < 10; i++) {
          const name = `guest-${sockets.length}`;
          const t = now();
          const socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false,
            timeout: 5000, auth: { deckId, role: 'audience', qaPaging: true, name, audienceId: name } });
          sockets.push(socket);
          socket.on('connect_error', stop);
          socket.on('disconnect', reason => { if (!closing && !dropping.delete(socket)) stop(new Error(reason)); });
          socket.once('session:snapshot', () => joined.push(now() - t));
          socket.on('session:snapshot', state => onState(socket, state));
        }
        if (sockets.length < n) await sleep(150);
      }
      await until(() => joined.length === expected && present.size === n, 'join/count');
      const join = distribution(joined);
      const rampMs = round(now() - begin);
      assert.ok(join.p95 < 2000, 'slow joins');
      let lastSent;
      for (let i = 0; i < n; i++) {
        if (i && i % 20 === 0) { await sleep(100); guard(); }
        const t = lastSent = now();
        sockets[i].timeout(5000).emit('poll:vote', { pollId, optionIndex: i % 2 }, (error, res) => {
          if (error || !res?.ok) stop(error ?? new Error('Rejected vote'));
          else acks.push(now() - t);
        });
      }
      await until(() => acks.length === n && delivered.size === n, 'votes/replication');
      const convergeMs = round(now() - lastSent);
      const result = await command('results', pollId);
      const ack = distribution(acks);
      assert.deepEqual(result.counts, [n / 2, n / 2]);
      assert.equal(result.audience, n);
      assert.ok(ack.p95 < 1000 && convergeMs < 2000 && result.loopMax < 1000, 'latency stop');
      for (const socket of sockets) socket.off('session:snapshot');
      const recovery = await reconnect(n, pollId);
      console.log(JSON.stringify({ n, rampMs, join, ack, convergeMs, delivered: delivered.size,
        ...result, recovery, processPeakMiB: round(peak) }));
      await sleep(1000);
      guard();
    }
  } finally {
    closing = true;
    for (const socket of sockets) socket.disconnect();
    try { if (worker.threadId !== -1) await command('close'); }
    finally { await worker.terminate(); }
  }
}

if (isMainThread) {
  const limit = Number(process.argv[2] ?? 100);
  assert.ok(steps.includes(limit) && process.argv.length <= 3, 'Usage: node scripts/load/audience.mjs [100|500|1000]');
  assert.ok(os.freemem() > 1536 * MiB, 'Insufficient free RAM');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'corestudio-load-'));
  try { await measure(dir, limit); }
  finally {
    assert.equal(fs.realpathSync(dir), path.join(fs.realpathSync(os.tmpdir()), path.basename(dir)));
    fs.rmSync(dir, { recursive: true, maxRetries: 3 });
  }
} else await serve(workerData);

import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { io } from "socket.io-client";
import { startPresentationServer } from "../apps/server/dist/index.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-ready-"));
const server = await startPresentationServer({
  port: 0, host: "127.0.0.1", directorPin: "9981", teamMode: false,
  dbPath: path.join(dir, "state.sqlite"), uploadsDir: path.join(dir, "uploads")
});
const base = `http://127.0.0.1:${server.app.server.address().port}`;
const sockets = [];
const retries = [];
const leaks = [];

function receive(socket, event, match = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Missing ${event}`)), 5000);
    function listener(value) {
      if (!match(value)) return;
      clearTimeout(timer);
      socket.off(event, listener);
      resolve(value);
    }
    socket.on(event, listener);
  });
}

async function deck(title) {
  const res = await fetch(`${base}/api/studio/decks`, {
    method: "POST", headers: { "content-type": "application/json", "x-user-login": "alice" },
    body: JSON.stringify({ title, isPublic: true })
  });
  assert.ok(res.ok);
  return (await res.json()).deck.id;
}

function open(role, deckId) {
  const socket = io(base, {
    transports: ["websocket"], reconnection: false,
    auth: { role, deckId, name: "Visitor", pin: role === "director" ? "9981" : undefined }
  });
  sockets.push(socket);
  socket.on("preload:retry", (...args) => retries.push([socket.id, args]));
  if (role !== "director") socket.on("preload:screens", payload => leaks.push(payload));
  return socket;
}

try {
  const [a, b] = await Promise.all([deck("One"), deck("Two")]);
  const first = open("stage", a), second = open("stage", a), viewer = open("audience", a), other = open("stage", b);
  await Promise.all(sockets.map(socket => receive(socket, "session:snapshot")));
  const director = open("director", a), otherDirector = open("director", b);
  const [initial, elsewhere] = await Promise.all([director, otherDirector].map(s => receive(s, "preload:screens")));
  assert.deepEqual(initial.map(s => s.id).sort(), [first.id, second.id].sort());
  assert.ok(initial.every(s => s.progress === null));
  assert.deepEqual(elsewhere, [{ id: other.id, progress: null }]);
  otherDirector.on("preload:screens", screens => {
    if (screens.some(s => s.id !== other.id)) leaks.push(screens);
  });

  const final = { total: 40, loaded: 39, failed: 1 };
  const received = receive(director, "preload:screens", screens => screens.some(s => s.progress?.loaded === 39));
  for (const socket of [viewer, first]) socket.emit("preload:check").emit("preload:retry");
  for (const socket of [viewer, director]) socket.emit("preload:progress", final);
  for (const loaded of [-1, 0.3, 41, "0", 40]) second.emit("preload:progress", { ...final, loaded });
  for (let loaded = 0; loaded < 40; ++loaded) {
    first.emit("preload:progress", { ...final, loaded, id: second.id, deckId: b, privateUrl: "must not leave device" });
  }
  const report = await received;
  assert.deepEqual(report.find(s => s.id === first.id), { id: first.id, progress: final });
  assert.deepEqual(report.find(s => s.id === second.id), { id: second.id, progress: null });
  assert.equal(report.length, 2);
  assert.deepEqual(retries, []);
  const late = open("director", a);
  assert.deepEqual(await receive(late, "preload:screens"), report);
  director.emit("preload:check");
  assert.deepEqual(await receive(director, "preload:screens"), report);
  const retry = Promise.all([first, second].map(s => receive(s, "preload:retry")));
  director.emit("preload:retry", { deckId: b });
  await retry;
  first.disconnect();
  assert.deepEqual(await receive(director, "preload:screens", s => s.length === 1), [{ id: second.id, progress: null }]);
  second.disconnect();
  assert.deepEqual(await receive(director, "preload:screens"), []);
  assert.deepEqual(retries.map(([id]) => id).sort(), report.map(s => s.id).sort());
  assert.ok(retries.every(([, args]) => !args.length));
  assert.deepEqual(leaks, []);
  console.log("PASS: screen progress, role and deck isolation, retry, late director and disconnect cleanup");
} finally {
  for (const socket of sockets) socket.disconnect();
  await server.close();
  fs.rmSync(dir, { recursive: true, force: true });
}

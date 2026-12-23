import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { io } from "socket.io-client";
import { startPresentationServer } from "../apps/server/dist/index.js";

// MPEG-1 Layer III silent frames, 128 kbps at 44.1 kHz, with an empty ID3v2 tag.
const frame = Buffer.alloc(417);
frame.set([0xff, 0xfb, 0x90, 0xc0]);
const audio = Buffer.concat([Buffer.from("49443304000000000000", "hex"), frame, frame, frame]);
const form = (data, name = "music.mp3", type = "audio/mpeg") => {
  const body = new FormData();
  body.set("file", new Blob([data], { type }), name);
  return body;
};

for (const teamMode of [false, true]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-music-"));
  const uploadsDir = path.join(dir, "uploads");
  const token = randomBytes(32).toString("base64url");
  const server = await startPresentationServer({
    port: 0, host: "127.0.0.1", teamMode, directorPin: "8735", bootstrapToken: token,
    dbPath: path.join(dir, "state.sqlite"), uploadsDir
  });
  const base = `http://127.0.0.1:${server.app.server.address().port}`;
  let owner = { "x-user-login": "owner" };
  async function api(route, method = "GET", body, headers = owner, status = 200) {
    const json = body !== undefined && !(body instanceof FormData);
    const res = await fetch(base + route, { headers: json ? { ...headers, "content-type": "application/json" } : headers,
      method, body: json ? JSON.stringify(body) : body, signal: AbortSignal.timeout(15000) });
    assert.equal(res.status, status, `${method} ${route}: ${res.status} expected ${status}`);
    return res;
  }
  async function login(route, credentials) {
    const res = await api("/api/auth/" + route, "POST", credentials, {});
    const auth = { cookie: res.headers.get("set-cookie").split(";")[0] };
    for (const step of [1, 2, 3]) await api("/api/onboarding/progress", "POST", { step }, auth);
    return auth;
  }
  const create = async auth => (await (await api("/api/studio/decks", "POST", { title: "Music" }, auth)).json()).deck.id;
  try {
    const password = randomBytes(24).toString("hex");
    if (teamMode) owner = await login("bootstrap", { token, login: "owner", displayName: "Owner", password });
    const id = await create(owner);
    const studio = `/api/studio/decks/${id}`, curtain = `/api/decks/${id}/curtain`;
    const get = async () => (await api(studio)).json();
    const patch = async (patch, status = 200) => api(studio + "/save", "POST", { baseVersion: (await get()).version, patch }, owner, status);
    await api("/api/uploads", "POST", form(audio), {}, 401);
    await api("/api/uploads", "POST", form(audio.subarray(0, 100)), owner, 400);
    await api("/api/uploads", "POST", { mimeType: "audio/mpeg", dataBase64: Buffer.from("garbage").toString("base64") }, owner, 400);
    if (teamMode) await api("/api/uploads", "POST", form(Buffer.alloc(20 * 1024 * 1024 + 1)), owner, 400);
    await api("/api/uploads", "POST", form(randomBytes(5000)), owner, 400);
    assert.deepEqual(fs.readdirSync(uploadsDir), []);
    // An interrupted download still plays: the last frame may be cut, trailing tags may be unknown.
    const song = Buffer.concat(Array(10).fill(frame));
    await api("/api/uploads", "POST", form(song.subarray(0, -200)));
    await api("/api/uploads", "POST", form(Buffer.concat([song, Buffer.from("LYRICSBEGIN...LYRICS200")])));
    const file = await (await api("/api/uploads", "POST", form(audio))).json();
    assert.equal(file.mimeType, "audio/mpeg");
    assert.equal(file.size, audio.length);
    const musicUrl = file.url;
    assert.match(musicUrl, /^\/uploads\/[\da-f-]+\.mp3$/);
    const range = await api(musicUrl, "GET", undefined, { ...owner, Range: "bytes=10-13" }, 206);
    assert.equal(range.headers.get("content-type"), "audio/mpeg");
    assert.deepEqual(Buffer.from(await range.arrayBuffer()), frame.subarray(0, 4));
    for (const value of [-1, 101, "10", null]) await api(curtain, "PUT", { musicVolume: value }, owner, 403);
    for (const value of ["/uploads/missing.mp3", "https://example.org/song.mp3", "/uploads/logo.png"]) {
      await api(studio + "/meta", "PATCH", { curtain: { musicUrl: value } }, owner, 403);
    }
    await patch([{ op: "set", path: ["curtain", "audienceLogoUrl"], value: musicUrl }], 403);
    await patch([{ op: "set", path: ["curtain", "audienceBackgroundUrl"], value: musicUrl }], 403);
    await patch([{ op: "set", path: ["curtain", "musicUrl"], value: musicUrl }]);
    await api(studio + "/meta", "PATCH", { curtain: { musicVolume: 100 } });
    assert.equal((await get()).deck.curtain.musicVolume, 100);
    await api(curtain, "PUT", { musicVolume: 0 });
    const saved = await get();
    assert.equal(saved.deck.curtain.musicUrl, musicUrl);
    assert.equal(saved.deck.curtain.musicVolume, 0);
    await api(studio + "/save", "POST", { baseVersion: saved.version, deck: saved.deck, metaDirty: true });
    assert.equal((await get()).deck.curtain.musicUrl, musicUrl);
    const archive = await (await api(studio + "/package")).arrayBuffer();
    const copy = await (await api("/api/studio/decks/import-package", "POST", form(archive, "copy.cuestage.zip", "application/zip"))).json();
    const imported = await (await api(`/api/studio/decks/${copy.deck.id}`)).json();
    assert.notEqual(imported.deck.curtain.musicUrl, musicUrl);
    assert.deepEqual(Buffer.from(await (await api(imported.deck.curtain.musicUrl)).arrayBuffer()), audio);
    if (teamMode) {
      const invite = await (await api("/api/admin/users", "POST", { login: "member", role: "member", displayName: "Member" })).json();
      const other = await login("accept", { token: invite.token, password });
      const otherId = await create(other);
      await api(`/api/decks/${otherId}/curtain`, "PUT", { musicUrl }, other, 403);
      await api(`/api/studio/decks/${otherId}/meta`, "PATCH", { curtain: { musicUrl } }, other, 403);
      await api(musicUrl, "GET", undefined, other, 404);
      await api(studio + "/share", "PUT", { sharedWith: ["member"] });
      await api(musicUrl, "GET", undefined, other);
      await api(studio + "/share", "PUT", { sharedWith: [] });
      await api(musicUrl, "GET", undefined, other, 404);
      await api(musicUrl, "HEAD", undefined, {}, 404);
    }
    await api(studio + "/broadcast/start", "POST", {});
    const phone = await (await api(`/api/decks/${id}/public`, "GET", undefined, {})).json();
    assert.ok(!("musicUrl" in phone.curtain) && !("musicVolume" in phone.curtain));
    const stage = io(base, { auth: { role: "stage", deckId: id }, transports: ["websocket"], reconnection: false });
    try {
      const [deck] = await once(stage, "deck:updated", { signal: AbortSignal.timeout(5000) });
      assert.equal(deck.curtain.musicUrl, musicUrl);
      const update = once(stage, "deck:updated", { signal: AbortSignal.timeout(5000) });
      await api(curtain, "PUT", { musicVolume: 42 });
      assert.equal((await update)[0].curtain.musicVolume, 42);
    } finally { stage.disconnect(); }
    await api(musicUrl, "HEAD", undefined, {});
    await patch([{ op: "unset", path: ["curtain", "musicUrl"] }]);
    assert.ok(!("musicUrl" in (await get()).deck.curtain));
    if (teamMode) await api(musicUrl, "HEAD", undefined, {}, 404);
    await api(curtain, "PUT", { musicUrl });
    await api(curtain, "PUT", { musicUrl: "" });
    assert.ok(!(await get()).deck.curtain.musicUrl);
    console.log(`PASS ${teamMode ? "team" : "classic"}: MP3 validation, range, attachment, updates, stage, phone and removal`);
  } finally {
    await server.close();
    assert.equal(path.dirname(fs.realpathSync(dir)), fs.realpathSync(os.tmpdir()));
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

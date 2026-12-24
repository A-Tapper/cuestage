// Exercise the production team server even on a clean checkout with no private kit.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { io } from "socket.io-client";
import { toStudioDeck } from "@annual/shared";

const build = fileURLToPath(new URL("../apps/web/team-dist/", import.meta.url));
const file = "brand/originals/catalog.json";
const publicBuild = path.resolve(build, "../dist");
assert(!existsSync(path.join(publicBuild, file)), "The public build contains the private catalog");

async function readSources(dir, pattern) {
  const parts = [];
  for (const name of await readdir(dir, { recursive: true })) {
    if (pattern.test(name)) parts.push(await readFile(path.join(dir, name), "utf8"));
  }
  return parts.join("\n");
}
if (existsSync(path.join(build, file))) {
  const data = JSON.parse(await readFile(path.join(build, file), "utf8"));
  const texts = new Set(Object.values(data).flatMap(m => m.slots
    .filter(s => s.type === "text" && s.value.length > 15).map(s => s.value)));
  // Some labels are also literals in the public editor and layout guide.
  const sources = await Promise.all(["apps/web/src", "packages/shared/src"].map(folder =>
    readSources(fileURLToPath(new URL("../" + folder, import.meta.url)), /\.tsx?$/)));
  const privateTexts = [...texts].filter(text => !sources.some(source => source.includes(text)));
  for (const dir of [build, publicBuild]) {
    if (!existsSync(dir)) continue;
    const js = await readSources(path.join(dir, "assets"), /\.js$/);
    const found = privateTexts.filter(text => js.includes(text));
    console.log("%s: %d non-public captions checked, %d matches in JavaScript", path.basename(dir), privateTexts.length, found.length);
    assert.equal(found.length, 0);
  }
}

const root = await mkdtemp(path.join(tmpdir(), "cuestage-privacy-"));
const web = path.join(root, "web");
const opts = { port: 0, host: "127.0.0.1", teamMode: true, dbPath: path.join(root, "test.sqlite"),
  uploadsDir: path.join(root, "uploads"), bootstrapToken: randomBytes(32).toString("base64url") };
const catalog = {
  B40: {
    nodes: [{ tag: "h1", slot: "title", children: ["REPLACED_TITLE"] }],
    slots: [{ key: "title", type: "text", value: "REPLACED_TITLE" }], steps: 0
  },
  B52: {
    nodes: [{ tag: "img", slot: "img1", attrs: { src: "/brand/originals/used.png" } }],
    slots: [{ key: "img1", type: "image", value: "/brand/originals/used.png" }], steps: 0
  },
  B01: { nodes: ["UNRELATED_SAMPLE"], slots: [], steps: 0 },
};
await mkdir(path.join(web, "brand/originals"), { recursive: true });
await writeFile(path.join(web, file), JSON.stringify(catalog));
for (const name of ["used", "unused"]) await writeFile(path.join(web, "brand/originals", name + ".png"), name);
process.env.CUESTAGE_WEB_DIR = web;
delete process.env.PUBLIC_URL;
const { startPresentationServer } = await import("../apps/server/dist/index.js");
const server = await startPresentationServer(opts);
const base = "http://127.0.0.1:" + server.app.server.address().port;
const sockets = [];
async function request(route, status, body, headers = {}) {
  const res = await fetch(base + route, { method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  assert.equal(res.status, status, route + " HTTP " + res.status);
  return res;
}
function open(role, deckId) {
  const socket = io(base, { transports: ["websocket"], auth: { role, deckId, name: "Test" },
    reconnection: false, forceNew: true });
  sockets.push(socket);
  return socket;
}
function wait(socket, name) {
  return once(socket, name, { signal: AbortSignal.timeout(5000) }).then(([payload]) => payload);
}
try {
  await request("/" + file, 404);
  const credentials = { login: "editor", password: randomBytes(32).toString("base64url") };
  const bootstrap = await request("/api/auth/bootstrap", 200, { ...credentials, displayName: "Editor", token: opts.bootstrapToken });
  const headers = { Cookie: bootstrap.headers.get("set-cookie").split(";")[0] };
  for (const step of [1, 2, 3]) await request("/api/onboarding/progress", 200, { step }, headers);
  assert.deepEqual(await (await request("/" + file, 200, undefined, headers)).json(), catalog);
  const config = toStudioDeck({ format: "cuestage-local-1", title: "Check", design: "brand", theme: "royal-violet",
    slides: ["B40", "B52"].map(id => ({ id, kind: "story", title: "Current title", body: "OLD_BODY",
      items: ["OLD_BULLET"], designLayout: id, notes: "PRIVATE_NOTES", comment: "" })) }, true);
  assert.doesNotMatch(JSON.stringify(config), /OLD_/);
  // Simulate an older Studio record. Neither viewer channel may send the previous copy.
  Object.assign(config.slides[0].data, { lead: "OLD_BODY", highlights: ["OLD_BULLET"], imageUrl: "/uploads/old.png" });
  const invalid = structuredClone(config);
  invalid.slides[0].data.templateValues = { n7: "40%", n8: "30%", n9: "20%", n10: "20%" };
  await request("/api/studio/decks/import-json", 400, { config: invalid }, headers);
  const imported = await request("/api/studio/decks/import-json", 200, { config }, headers);
  const { deck: { id } } = await imported.json();
  const ref = { Referer: base + "/stage/" + id };
  const live = "/api/studio/decks/" + id + "/broadcast/";
  await request(live + "start", 200, {}, headers);
  await request("/" + file, 404, undefined, ref);
  await request("/brand/originals/unused.png", 404, undefined, ref);
  await request("/brand/originals/used.png", 200, undefined, ref);
  const room = server.broadcastManager.getRoomIfLoaded(id);
  const original = server.deckStore.getRawConfigById.bind(server.deckStore);
  let reads = 0;
  server.deckStore.getRawConfigById = (...args) => { reads++; return original(...args); };
  for (let i = 0; i < 200; i++) room.store.getSnapshot();
  const stage = open("stage", id);
  const audience = open("audience", id);
  const [assets, visible, mobile] = await Promise.all([
    wait(stage, "stage:originals"), wait(stage, "deck:updated"), wait(audience, "deck:updated")
  ]);
  assert.deepEqual(Object.keys(assets).sort(), ["B40", "B52"]);
  assert.doesNotMatch(JSON.stringify(assets), /UNRELATED_SAMPLE|REPLACED_TITLE/);
  assert.equal(visible.slides[0].data.headline, "Current title");
  const phone = await (await request("/api/decks/" + id + "/public", 200)).json();
  assert.deepEqual(phone, mobile);
  assert.doesNotMatch(JSON.stringify(phone), /Current title|templateValues/);
  assert.doesNotMatch(JSON.stringify([visible, mobile]), /PRIVATE_NOTES|OLD_|old.png/);
  assert.equal(reads, 0, "Unchanged snapshots and viewer joins must reuse the room revision");
  const updated = wait(audience, "deck:updated");
  const patch = await fetch(base + "/api/studio/decks/" + id + "/meta", {
    method: "PATCH", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ title: "Changed" })
  });
  assert.equal(patch.status, 200);
  assert.equal((await updated).title, "Changed");
  assert.equal(room.views.team.title, "Changed");
  await request(live + "stop", 200, {}, headers);
  await request("/brand/originals/used.png", 404, undefined, ref);
  // Undo by a co-editor brings back a colleague's picture, but only in the deck that had it.
  const invited = await (await request("/api/admin/users", 200, { login: "bob", displayName: "Bob", role: "member" }, headers)).json();
  const joined = await request("/api/auth/accept", 200, { token: invited.token, password: randomBytes(32).toString("base64url") });
  const bob = { Cookie: joined.headers.get("set-cookie").split(";")[0] };
  for (const step of [1, 2, 3]) await request("/api/onboarding/progress", 200, { step }, bob);
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const upload = async () => (await (await request("/api/uploads", 200,
    { filename: "p.png", mimeType: "image/png", dataBase64: png }, headers)).json()).url;
  const [url, secret] = [await upload(), await upload()];
  const picture = { id: "pic", productId: null, layout: "media", speakerNotes: "", data: { headline: "Photo", imageUrl: url } };
  const text = { id: "txt", productId: null, layout: "chapter", speakerNotes: "", data: { milestone: "Text" } };
  const importDeck = async (slides, who) => (await (await request("/api/studio/decks/import-json", 200,
    { config: { title: "Undo", slides } }, who)).json()).deck.id;
  const deckUrl = "/api/studio/decks/" + await importDeck([picture, text], headers);
  const share = sharedWith => fetch(base + deckUrl + "/share", { method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ sharedWith }) });
  assert.equal((await share(["bob"])).status, 200);
  const save = async (status, patch, who = bob, target = deckUrl) => {
    const { version } = await (await request(target, 200, undefined, headers)).json();
    await request(target + "/save", status, { baseVersion: version, exactVersion: true, patch }, who);
  };
  await save(200, [{ op: "remove", list: "slides", id: "pic" }]);
  await save(200, [{ op: "add", list: "slides", item: picture, after: null }]);
  await save(200, [{ op: "remove", list: "slides", id: "pic" }]);
  const other = "/api/studio/decks/" + await importDeck([text], bob);
  const { version: otherVersion } = await (await request(other, 200, undefined, bob)).json();
  await request(other + "/save", 403, { baseVersion: otherVersion, exactVersion: true,
    patch: [{ op: "add", list: "slides", item: picture, after: null }] }, bob);
  // A filename in the notes reaches the history but is not an attachment.
  await save(200, [{ op: "set", path: ["slides", "txt", "speakerNotes"], value: secret }]);
  await save(200, [{ op: "set", path: ["slides", "txt", "speakerNotes"], value: "" }]);
  await save(403, [{ op: "add", list: "slides", item: { ...picture, data: { headline: "", imageUrl: secret } }, after: null }]);
  assert.equal((await share([])).status, 200);
  await save(403, [{ op: "add", list: "slides", item: picture, after: null }]);

  // A session in use is extended once a day together with its cookie. An expired one is not.
  const handle = new DatabaseSync(opts.dbPath);
  try {
    const DAY = 24 * 3600_000;
    const setExpiry = handle.prepare("UPDATE team_sessions SET expires = ? WHERE login = 'bob'");
    const expiry = () => Number(handle.prepare("SELECT expires FROM team_sessions WHERE login = 'bob'").get().expires);
    setExpiry.run(Date.now() + 3600_000);
    const renewed = await request("/api/studio/decks", 200, undefined, bob);
    assert.ok(expiry() > Date.now() + 13 * DAY);
    assert.ok(renewed.headers.get("set-cookie")?.startsWith(bob.Cookie + ";"));
    assert.match(renewed.headers.get("set-cookie"), /Max-Age=1209600/);
    const extended = expiry();
    assert.equal((await request("/api/studio/decks", 200, undefined, bob)).headers.get("set-cookie"), null);
    assert.equal(expiry(), extended);
    setExpiry.run(Date.now() - 1);
    await request("/api/studio/decks", 401, undefined, bob);
    assert.ok(expiry() < Date.now());
  } finally {
    handle.close();
  }
  console.log("PASS: undo with a colleague's picture, session extension");
  // Successful logins at one office must not spend the failed-login allowance.
  for (let i = 0; i < 42; i++) await request("/api/auth/login", 200, credentials);
  // Malformed requests are still limited and do not block a different login on the same IP.
  for (let i = 0; i < 40; i++) await request("/api/auth/login", 401, {});
  await request("/api/auth/login", 429, {});
  await request("/api/auth/login", 200, credentials);
  console.log("PASS: protected originals, live asset scope, stale slides, phone payloads, room cache, office login limits");
} finally {
  sockets.forEach(socket => socket.disconnect());
  await server.close();
  await rm(root, { recursive: true, force: true });
}

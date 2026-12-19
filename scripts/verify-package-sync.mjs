import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import JSZip from "jszip";
import { startPresentationServer } from "../apps/server/dist/index.js";

const run = promisify(execFile);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-pkg-sync-"));
const dbPath = path.join(tmpDir, "test.sqlite");
const uploadsDir = path.join(tmpDir, "uploads");
const bootstrapToken = randomBytes(32).toString("base64url");
const PNG_1X1_B64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const MP4_HDR_B64 = Buffer.from("000000186674797069736f6d", "hex").toString("base64");

let srv;
try {
  srv = await startPresentationServer({
    port: 0,
    host: "127.0.0.1",
    dbPath,
    uploadsDir,
    teamMode: true,
    bootstrapToken
  });
  const base = `http://127.0.0.1:${srv.app.server.address().port}`;

  async function req(p, { method = "GET", cookie = "", bearer = "", body } = {}) {
    const res = await fetch(base + p, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const setCookie = res.headers.get("set-cookie")?.split(";")[0] || cookie;
    const json = await res.json().catch(() => null);
    return { status: res.status, cookie: setCookie, json };
  }

  // 1. Bootstrap admin + complete onboarding + issue MCP token
  const boot = await req("/api/auth/bootstrap", {
    method: "POST",
    body: { token: bootstrapToken, login: "alice", displayName: "Алиса", password: "StrongPassword!2026" }
  });
  assert.equal(boot.status, 200);
  const cookie = boot.cookie;
  for (const step of [1, 2, 3]) {
    assert.equal((await req("/api/onboarding/progress", { method: "POST", cookie, body: { step } })).status, 200);
  }
  const tokRes = await req("/api/auth/mcp-token", { method: "POST", cookie, body: {} });
  assert.equal(tokRes.status, 200);
  const mcpToken = tokRes.json.token;

  // 2. Upload image & video, create deck referencing both
  const imgUp = await req("/api/uploads", {
    method: "POST",
    cookie,
    body: { filename: "pic.png", mimeType: "image/png", dataBase64: PNG_1X1_B64 }
  });
  const vidUp = await req("/api/uploads", {
    method: "POST",
    cookie,
    body: { filename: "clip.mp4", mimeType: "video/mp4", dataBase64: MP4_HDR_B64 }
  });
  assert.equal(imgUp.status, 200);
  assert.equal(vidUp.status, 200);

  const deckRes = await req("/api/studio/decks", {
    method: "POST",
    cookie,
    body: { title: "Пакетный проект", isPublic: false }
  });
  const deckId = deckRes.json.deck.id;
  const added = await req(`/api/studio/decks/${deckId}/slides`, {
    method: "POST",
    cookie,
    body: {
      productId: null,
      slides: [
        {
          layout: "canvas",
          speakerNotes: "Заметка",
          data: {
            headline: "Слайд с видео и картинкой",
            backgroundMode: "video",
            backgroundVideoUrl: vidUp.json.url,
            elements: [{ id: "img-1", type: "image", x: 10, y: 10, w: 200, h: 100, imageUrl: imgUp.json.url }]
          }
        }
      ]
    }
  });
  assert.equal(added.status, 200);

  // 3. Export .cuestage.zip via REST
  const pkgRes = await fetch(`${base}/api/studio/decks/${deckId}/package`, { headers: { cookie } });
  assert.equal(pkgRes.status, 200);
  const zipBuf = Buffer.from(await pkgRes.arrayBuffer());
  const zip = await JSZip.loadAsync(zipBuf);
  const manifest = JSON.parse(await zip.file("manifest.json").async("string"));
  assert.equal(manifest.format, "cuestage-package-1");
  assert.equal(manifest.sourceDeckId, deckId);
  assert.equal(manifest.mediaCount, 2);
  const deckJsonStr = await zip.file("deck.json").async("string");
  assert.ok(!deckJsonStr.includes("/uploads/"), "deck.json inside package must rewrite /uploads/ to media/");
  assert.equal(Object.keys(zip.files).filter((k) => k.startsWith("media/") && !zip.files[k].dir).length, 2);

  // 4. Import package as new deck -> restores both files with fresh UUIDs + ACL
  const formNew = new FormData();
  formNew.append("file", new Blob([zipBuf], { type: "application/zip" }), "demo.cuestage.zip");
  const impNewRes = await fetch(`${base}/api/studio/decks/import-package`, {
    method: "POST",
    headers: { cookie },
    body: formNew
  });
  const impNew = await impNewRes.json();
  assert.equal(impNewRes.status, 200);
  assert.equal(impNew.ok, true);
  assert.equal(impNew.importedMedia, 2);
  assert.notEqual(impNew.deck.id, deckId);

  const loadedNew = await req(`/api/studio/decks/${impNew.deck.id}`, { cookie });
  const newCanvas = loadedNew.json.deck.slides.find((s) => s.layout === "canvas");
  assert.ok(newCanvas?.data.backgroundVideoUrl?.startsWith("/uploads/"));
  assert.notEqual(newCanvas.data.backgroundVideoUrl, vidUp.json.url);
  assert.ok(newCanvas?.data.elements?.[0]?.imageUrl?.startsWith("/uploads/"));
  assert.notEqual(newCanvas.data.elements[0].imageUrl, imgUp.json.url);

  // 5. Update existing deck in-place via import-package + targetDeckId
  const beforeVer = (await req(`/api/studio/decks/${deckId}`, { cookie })).json.version;
  const formUpd = new FormData();
  formUpd.append("file", new Blob([zipBuf], { type: "application/zip" }), "upd.cuestage.zip");
  formUpd.append("targetDeckId", deckId);
  formUpd.append("title", "Обновлённый из пакета");
  const impUpdRes = await fetch(`${base}/api/studio/decks/import-package`, {
    method: "POST",
    headers: { cookie },
    body: formUpd
  });
  const impUpd = await impUpdRes.json();
  assert.equal(impUpdRes.status, 200);
  assert.equal(impUpd.updated, true);
  assert.equal(impUpd.deck.id, deckId);
  assert.equal(impUpd.deck.title, "Обновлённый из пакета");
  assert.ok(impUpd.version > beforeVer);

  // 6. Update existing deck in-place via import-json + targetDeckId
  const jsonUpd = await req("/api/studio/decks/import-json", {
    method: "POST",
    cookie,
    body: {
      targetDeckId: deckId,
      title: "Обновлённый из JSON",
      config: loadedNew.json.deck
    }
  });
  assert.equal(jsonUpd.status, 200);
  assert.equal(jsonUpd.json.updated, true);
  assert.equal(jsonUpd.json.deck.id, deckId);
  assert.equal(jsonUpd.json.deck.title, "Обновлённый из JSON");

  // 7. Test sync.mjs CLI pull & push using MCP Bearer token
  const pulledPath = path.join(tmpDir, "pulled.cuestage.zip");
  const env = { ...process.env, CUESTAGE_URL: base, CUESTAGE_TOKEN: mcpToken };
  const pullOut = await run(process.execPath, ["scripts/cuestage-sync.mjs", "pull", deckId, pulledPath], { env });
  const pullJson = JSON.parse(pullOut.stdout.trim());
  assert.equal(pullJson.ok, true);
  assert.equal(fs.existsSync(pulledPath), true);

  const pushOut = await run(process.execPath, ["scripts/cuestage-sync.mjs", "push", pulledPath, deckId], { env });
  const pushJson = JSON.parse(pushOut.stdout.trim());
  assert.equal(pushJson.ok, true);
  assert.equal(pushJson.updated, true);
  assert.equal(pushJson.deckId, deckId);
  assert.equal(pushJson.importedMedia, 2);

  console.log("PASS: .cuestage.zip export/import, in-place update (zip & json), and sync.mjs CLI pull/push OK");
} finally {
  await srv?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

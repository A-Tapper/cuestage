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
  let base = `http://127.0.0.1:${srv.app.server.address().port}`;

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

  // A package that import would refuse is not exported. The sparse file takes no disk space.
  const videoPath = path.join(uploadsDir, path.basename(vidUp.json.url));
  const videoSize = fs.statSync(videoPath).size;
  fs.truncateSync(videoPath, 201 * 1024 * 1024);
  const tooBig = await fetch(`${base}/api/studio/decks/${deckId}/package`, { headers: { cookie } });
  if (tooBig.status === 200) await tooBig.body.cancel();
  assert.equal(tooBig.status, 413);
  assert.match((await tooBig.json()).error, /больше 200 МБ/);
  fs.truncateSync(videoPath, videoSize);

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

  // Videos larger than a direct upload come from PPTX. They must survive a round trip, .mov included.
  const bigVideo = Buffer.concat([Buffer.from(MP4_HDR_B64, "base64"), randomBytes(25 * 1024 * 1024)]);
  const pptx = new JSZip();
  const relationships = (list) => `<Relationships>${list.map(([id, type, target]) =>
    `<Relationship Id="${id}" Type="x/${type}" Target="${target}"/>`).join("")}</Relationships>`;
  const video = (id) => `<p:pic><p:nvPicPr><p:cNvPr id="2" name="v"/><p:nvPr><a:videoFile r:link="${id}"/></p:nvPr></p:nvPicPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm></p:spPr></p:pic>`;
  pptx.file("ppt/presentation.xml", `<p:presentation><p:sldIdLst><p:sldId r:id="s"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`);
  pptx.file("ppt/_rels/presentation.xml.rels", relationships([["s", "slide", "slides/slide1.xml"]]));
  pptx.file("ppt/slides/slide1.xml", `<p:sld><p:cSld><p:spTree>${video("a")}${video("b")}</p:spTree></p:cSld></p:sld>`);
  pptx.file("ppt/slides/_rels/slide1.xml.rels", relationships([["a", "video", "../media/a.mp4"], ["b", "video", "../media/b.mov"]]));
  pptx.file("ppt/media/a.mp4", bigVideo);
  pptx.file("ppt/media/b.mov", Buffer.from("quicktime clip"));
  const pptxForm = new FormData();
  pptxForm.append("file", new Blob([await pptx.generateAsync({ type: "nodebuffer" })]), "video.pptx");
  const previewRes = await fetch(`${base}/api/studio/import-pptx/preview`, { method: "POST", headers: { cookie }, body: pptxForm });
  const preview = await previewRes.json();
  assert.equal(previewRes.status, 200, preview.error);
  const pptxCanvas = preview.slides[0].canvasSlide;
  const videoUrls = (slide) => slide.data.elements.filter((e) => e.type === "video").map((e) => e.mediaUrl);
  assert.deepEqual(videoUrls(pptxCanvas).map((u) => path.extname(u)), [".mp4", ".mov"]);
  const videoDeck = (await req("/api/studio/decks", { method: "POST", cookie, body: { title: "Видео" } })).json.deck.id;
  assert.equal((await req(`/api/studio/decks/${videoDeck}/slides`, { method: "POST", cookie,
    body: { productId: null, slides: [pptxCanvas] } })).status, 200);
  const videoPkg = await (await fetch(`${base}/api/studio/decks/${videoDeck}/package`, { headers: { cookie } })).arrayBuffer();
  const videoZip = await JSZip.loadAsync(videoPkg);
  videoZip.file("media/notes.exe", "x");
  const videoForm = new FormData();
  videoForm.append("file", new Blob([await videoZip.generateAsync({ type: "nodebuffer" })]), "video.cuestage.zip");
  const videoImp = await fetch(`${base}/api/studio/decks/import-package`, { method: "POST", headers: { cookie }, body: videoForm });
  const videoRes = await videoImp.json();
  assert.equal(videoImp.status, 200, videoRes.error);
  assert.equal(videoRes.importedMedia, 2);
  assert.deepEqual(videoRes.skippedMedia, ["media/notes.exe"]);
  const videoSlides = (await req(`/api/studio/decks/${videoRes.deck.id}`, { cookie })).json.deck.slides;
  const [mp4Url, movUrl] = videoUrls(videoSlides.find((s) => s.layout === "canvas"));
  const fetchMedia = async (url) => {
    const res = await fetch(base + url, { headers: { cookie } });
    assert.equal(res.status, 200);
    return [res.headers.get("content-type"), Buffer.from(await res.arrayBuffer())];
  };
  const [mp4Type, mp4Bytes] = await fetchMedia(mp4Url);
  assert.equal(mp4Type, "video/mp4");
  assert.ok(mp4Bytes.equals(bigVideo));
  assert.deepEqual(await fetchMedia(movUrl), ["video/quicktime", Buffer.from("quicktime clip")]);

  // 5. Update existing deck in-place via import-package + targetDeckId
  const beforeVer = (await req(`/api/studio/decks/${deckId}`, { cookie })).json.version;
  assert.equal(manifest.sourceVersion, beforeVer);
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

  // A stale archive must not overwrite edits or leave any extracted files behind.
  const uri = `/api/studio/decks/${deckId}`;
  const saved = (await req(uri, { cookie })).json;
  const canvas = saved.deck.slides.find(s => s.layout === "canvas");
  canvas.data.headline = "Новая правка коллеги";
  const edit = await req(uri + "/save", { cookie, method: "POST", body: {
    baseVersion: saved.version, deck: saved.deck, dirtySlideIds: [canvas.id]
  } });
  assert.equal(edit.status, 200);
  const baseVersion = edit.json.version;
  const filesBefore = fs.readdirSync(uploadsDir);
  async function upload(bytes, target) {
    const body = new FormData();
    body.append("file", new Blob([bytes]), "test.cuestage.zip");
    if (target) body.append("targetDeckId", target);
    return fetch(base + "/api/studio/decks/import-package", { method: "POST", headers: { cookie }, body });
  }
  assert.equal((await upload(zipBuf, deckId)).status, 409);
  assert.equal((await upload(zipBuf, impNew.deck.id)).status, 409);
  const legacy = await zip.remove("manifest.json").generateAsync({ type: "nodebuffer" });
  assert.equal((await upload(legacy, deckId)).status, 409);
  assert.deepEqual(fs.readdirSync(uploadsDir), filesBefore);
  assert.equal((await upload(legacy)).status, 200);
  for (const stale of [undefined, saved.version]) {
    const rejected = await req("/api/studio/decks/import-json", { method: "POST", cookie,
      body: { config: loadedNew.json.deck, targetDeckId: deckId, baseVersion: stale } });
    assert.equal(rejected.status, 409);
  }
  const retained = (await req(uri, { cookie })).json;
  assert.equal(retained.version, baseVersion);
  assert.equal(retained.deck.slides.find(s => s.id === canvas.id).data.headline, canvas.data.headline);

  // 6. Update existing deck in-place via import-json + targetDeckId
  const jsonUpd = await req("/api/studio/decks/import-json", {
    method: "POST",
    cookie,
    body: {
      targetDeckId: deckId,
      baseVersion,
      title: "Обновлённый из JSON",
      config: loadedNew.json.deck
    }
  });
  assert.equal(jsonUpd.status, 200);
  assert.equal(jsonUpd.json.updated, true);
  assert.equal(jsonUpd.json.deck.id, deckId);
  assert.equal(jsonUpd.json.deck.title, "Обновлённый из JSON");

  // A deck that Studio could not save, open or broadcast is refused, and nothing is stored.
  const good = { title: "Файл", slides: [{ id: "a", productId: null, layout: "chapter", speakerNotes: "", data: { milestone: "x" } }] };
  const second = extra => ({ ...good, slides: [...good.slides, { id: "b", productId: null, speakerNotes: "", ...extra }] });
  const cases = [
    [{ ...good, polls: { p: { question: "?", options: ["1", "2"] } } }, /Опрос «p»/],
    [{ ...good, polls: { p: null } }, /Опрос «p»: нет данных/],
    [{ ...good, year: "2026" }, /Год/],
    [second({ layout: "canvas" }), /Слайд 2: нет данных/],
    [second({ layout: "hero" }), /Слайд 2: нет данных/],
    [second({ id: "a", layout: "chapter", data: {} }), /Слайды 1 и 2/],
    [second({ layout: "timeline", data: { items: "нет" } }), /Слайд 2: поле items/]
  ];
  const importJson = body => req("/api/studio/decks/import-json", { method: "POST", cookie, body });
  const listIds = async () => (await req("/api/studio/decks", { cookie })).json.decks.map(d => d.id).sort();
  const idsBefore = await listIds();
  const target = (await req(uri, { cookie })).json;
  for (const [config, message] of cases) {
    const refused = await importJson({ config });
    assert.equal(refused.status, 400, JSON.stringify(config));
    assert.match(refused.json.error, message);
    if (config.year) continue; // An update already converts the year.
    const update = await importJson({ config, targetDeckId: deckId, baseVersion: target.version });
    assert.equal(update.status, 400, JSON.stringify(config));
    assert.match(update.json.error, message);
  }
  assert.deepEqual(await listIds(), idsBefore);
  assert.deepEqual((await req(uri, { cookie })).json, target);
  const accepted = await importJson({ config: second({ layout: "timeline", data: { headline: "План", progressiveSteps: true } }) });
  assert.equal(accepted.status, 200);
  const acceptedDeck = (await req(`/api/studio/decks/${accepted.json.deck.id}`, { cookie })).json;
  assert.deepEqual(acceptedDeck.deck.slides[1].data.items, []);
  // Nothing from the demo deck may appear in a file that did not ask for it.
  assert.equal(acceptedDeck.deck.subtitle, "");
  assert.equal(acceptedDeck.deck.curtain.title, good.title);
  assert.deepEqual([acceptedDeck.deck.products, acceptedDeck.deck.speakers], [[], []]);
  const editable = await req(`/api/studio/decks/${accepted.json.deck.id}/save`, { method: "POST", cookie, body: {
    baseVersion: acceptedDeck.version, exactVersion: true, patch: [{ op: "set", path: ["title"], value: "Правка" }] } });
  assert.equal(editable.status, 200);

  // 7. Test sync.mjs CLI pull & push using MCP Bearer token
  const pulledPath = path.join(tmpDir, "pulled.cuestage.zip");
  const env = { ...process.env, CUESTAGE_URL: base, CUESTAGE_TOKEN: mcpToken };
  const pullOut = await run(process.execPath, ["scripts/cuestage-sync.mjs", "pull", deckId, pulledPath], { env });
  const pullJson = JSON.parse(pullOut.stdout.trim());
  assert.equal(pullJson.ok, true);
  assert.equal(fs.existsSync(pulledPath), true);

  // A second pull must not replace an archive the agent has edited.
  const pulledBytes = fs.readFileSync(pulledPath);
  fs.writeFileSync(pulledPath, "local edit");
  await assert.rejects(run(process.execPath, ["scripts/cuestage-sync.mjs", "pull", deckId, pulledPath], { env }),
    (err) => err.code === 1 && err.stderr.includes(pulledPath) && err.stderr.includes("не изменён"));
  assert.equal(fs.readFileSync(pulledPath, "utf8"), "local edit");
  fs.writeFileSync(pulledPath, pulledBytes);
  // The personal key must not go out over plain HTTP. The .invalid host never resolves.
  for (const args of [["pull", deckId, path.join(tmpDir, "http.zip")], ["push", pulledPath]]) {
    await assert.rejects(run(process.execPath, ["scripts/cuestage-sync.mjs", ...args],
      { env: { ...env, CUESTAGE_URL: "http://studio.invalid" } }), /CUESTAGE_URL должен использовать HTTPS/);
  }

  const pushOut = await run(process.execPath, ["scripts/cuestage-sync.mjs", "push", pulledPath, deckId], { env });
  const pushJson = JSON.parse(pushOut.stdout.trim());
  assert.equal(pushJson.ok, true);
  assert.equal(pushJson.updated, true);
  assert.equal(pushJson.deckId, deckId);
  assert.equal(pushJson.importedMedia, 2);
  await assert.rejects(run(process.execPath, ["scripts/cuestage-sync.mjs", "push", pulledPath, deckId], { env }), /409/);

  const history = (await req(uri + "/history", { cookie })).json;
  assert.equal(history.version, pushJson.version);
  assert.equal(history.revisions[0].version, pushJson.version - 1);
  assert.ok(history.revisions.some(r => r.version === baseVersion));
  assert.ok(!JSON.stringify(history).includes("speakerNotes"));
  const restore = (v, expected, who = cookie) => req(uri + "/history/" + v + "/restore", {
    method: "POST", cookie: who, body: { baseVersion: expected }
  });
  assert.equal((await restore(baseVersion, baseVersion)).status, 409);
  assert.equal((await restore(999, history.version)).status, 404);
  const invite = await req("/api/admin/users", { method: "POST", cookie,
    body: { login: "bob", displayName: "Боб", role: "member" } });
  const member = await req("/api/auth/accept", { method: "POST",
    body: { token: invite.json.token, password: "MemberPassword!2026" } });
  for (const step of [1, 2, 3]) {
    assert.equal((await req("/api/onboarding/progress", { method: "POST", cookie: member.cookie, body: { step } })).status, 200);
  }
  assert.equal((await req(uri + "/share", { method: "PUT", cookie, body: { sharedWith: ["bob"] } })).status, 200);
  assert.equal((await req(uri, { cookie: member.cookie })).status, 200);
  assert.equal((await req(uri + "/history", { cookie: member.cookie })).status, 403);
  assert.equal((await restore(baseVersion, history.version, member.cookie)).status, 403);
  assert.equal((await req(uri + "/broadcast/start", { cookie, method: "POST" })).status, 200);
  assert.equal((await restore(baseVersion, history.version)).status, 409);
  assert.equal((await req(uri + "/broadcast/stop", { cookie, method: "POST" })).status, 200);
  const filesBeforeCleanup = fs.readdirSync(uploadsDir);
  for (const age of ["24h", "-1", ""]) {
    await assert.rejects(run(process.execPath, ["scripts/cleanup-uploads.mjs", "--db", dbPath, "--uploads", uploadsDir,
      "--min-age-hours", age, "--apply"]), /--min-age-hours must be a number/);
  }
  assert.deepEqual(fs.readdirSync(uploadsDir), filesBeforeCleanup);
  await run(process.execPath, ["scripts/cleanup-uploads.mjs", "--db", dbPath, "--uploads", uploadsDir,
    "--min-age-hours", "0", "--apply"]);
  await srv.close();
  srv = undefined;
  srv = await startPresentationServer({ port: 0, host: "127.0.0.1", dbPath, uploadsDir, teamMode: true });
  base = `http://127.0.0.1:${srv.app.server.address().port}`;
  assert.deepEqual((await req(uri + "/history", { cookie })).json, history);
  const restored = await restore(baseVersion, history.version);
  assert.equal(restored.status, 200);
  assert.equal(restored.json.version, history.version + 1);
  const after = (await req(uri, { cookie })).json;
  assert.deepEqual(after.deck, retained.deck);
  assert.deepEqual(after.meta.sharedWith, ["bob"]);
  assert.equal((await fetch(base + canvas.data.backgroundVideoUrl, { headers: { cookie } })).status, 200);
  assert.equal((await restore(history.version, after.version)).status, 200);
  assert.equal((await req(uri, { cookie })).json.deck.title, "Обновлённый из JSON");
  console.log("PASS: stale imports, history, owner-only restore, attachment retention, undo restore");

  console.log("PASS: .cuestage.zip export/import, in-place update (zip & json), and sync.mjs CLI pull/push OK");
} finally {
  await srv?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

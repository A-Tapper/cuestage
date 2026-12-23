import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const reqRoot = createRequire(pathToFileURL(path.join(rootDir, "package.json")).href);
const reqServer = createRequire(pathToFileURL(path.join(rootDir, "apps/server/package.json")).href);
const { io } = reqRoot("socket.io-client");
const JSZip = reqServer("jszip");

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

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function buildSamplePptxBuffer() {
  const zip = new JSZip();
  const png1x1Base64 =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

  zip.file(
    "ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
</p:presentation>`
  );

  zip.file(
    "ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>`
  );

  zip.file(
    "ppt/slides/slide1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld>
    <p:spTree>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="600000" y="400000"/><a:ext cx="10000000" cy="900000"/></a:xfrm></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr sz="3600" b="1"/><a:t>Итоги облачной платформы</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Body"/><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="600000" y="1600000"/><a:ext cx="5500000" cy="4000000"/></a:xfrm></p:spPr>
        <p:txBody>
          <a:bodyPr/><a:lstStyle/>
          <a:p><a:r><a:rPr sz="2000"/><a:t>Скорость деплоя выросла в 3 раза</a:t></a:r></a:p>
          <a:p><a:r><a:rPr sz="2000"/><a:t>Доступность сервиса 99.98%</a:t></a:r></a:p>
        </p:txBody>
      </p:sp>
      <p:pic>
        <p:nvPicPr><p:cNvPr id="4" name="Pic"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rIdImg1"/></p:blipFill>
        <p:spPr><a:xfrm><a:off x="6500000" y="1600000"/><a:ext cx="4800000" cy="3600000"/></a:xfrm></p:spPr>
      </p:pic>
    </p:spTree>
  </p:cSld>
</p:sld>`
  );

  zip.file(
    "ppt/slides/_rels/slide1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>
  <Relationship Id="rIdNotes1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide1.xml"/>
</Relationships>`
  );

  zip.file(
    "ppt/notesSlides/notesSlide1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="2" name="Notes"/><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Не забудьте подчеркнуть SLA 99.98%</a:t></a:r></a:p></p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
</p:notes>`
  );

  zip.file("ppt/media/image1.png", Buffer.from(png1x1Base64, "base64"));
  return zip.generateAsync({ type: "nodebuffer" });
}

async function main() {
  const { startPresentationServer } = await import(
    pathToFileURL(path.join(rootDir, "apps/server/dist/index.js")).href
  );
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "annual-verify-"));
  const port = await getFreePort();
  const srv = await startPresentationServer({
    port,
    host: "127.0.0.1",
    dbPath: path.join(tmpDir, "db.sqlite"),
    uploadsDir: path.join(tmpDir, "uploads"),
    directorPin: "2026"
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  let sAlice = null;
  let sBob = null;

  try {
    // 1. Alice creates a private deck
    const createRes = await fetch(`${baseUrl}/api/studio/decks`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-login": "Alice" },
      body: JSON.stringify({ title: "Совместная преза", isPublic: false })
    });
    const created = await createRes.json();
    if (!createRes.ok || !created.deck?.id) throw new Error("Failed to create private deck");
    const deckId = created.deck.id;

    // 2. Bob cannot access private deck before sharing
    const bobDenied = await fetch(`${baseUrl}/api/studio/decks/${deckId}`, {
      headers: { "x-user-login": "bob" }
    });
    if (bobDenied.status !== 403) throw new Error(`Expected 403 for bob, got ${bobDenied.status}`);

    // 3. Alice shares with bob
    const shareRes = await fetch(`${baseUrl}/api/studio/decks/${deckId}/share`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "x-user-login": "alice" },
      body: JSON.stringify({ sharedWith: ["bob"] })
    });
    if (!shareRes.ok) throw new Error("Share failed");

    // 4. Bob can now load the deck
    const bobGet = await fetch(`${baseUrl}/api/studio/decks/${deckId}`, {
      headers: { "x-user-login": "bob" }
    });
    if (!bobGet.ok) throw new Error("Bob should have access after sharing");
    const bobPayload = await bobGet.json();
    const slide1 = bobPayload.deck.slides[0];
    const slide2 = bobPayload.deck.slides[1];
    if (!slide1 || !slide2) throw new Error("Starter deck must have >= 2 slides");

    // 5. Connect Alice and Bob via Studio WebSockets
    sAlice = io(baseUrl, { transports: ["websocket"], forceNew: true, auth: { role: "studio", login: "alice" } });
    sBob = io(baseUrl, { transports: ["websocket"], forceNew: true, auth: { role: "studio", login: "bob" } });

    await Promise.all([
      new Promise((r) => sAlice.once("connect", r)),
      new Promise((r) => sBob.once("connect", r))
    ]);

    let latestCollabs = [];
    const seenVersions = { alice: 0, bob: 0 };

    sAlice.on("studio:collaborators", (p) => {
      latestCollabs = p.collaborators;
    });
    sAlice.on("studio:version", (p) => { seenVersions.alice = p.version; });
    sBob.on("studio:version", (p) => { seenVersions.bob = p.version; });

    sAlice.emit("studio:join", { deckId });
    sBob.emit("studio:join", { deckId });
    await sleep(200);
    if (latestCollabs.length !== 2) {
      throw new Error(`Expected 2 collaborators, got ${latestCollabs.length}`);
    }

    // Simultaneous per-slide patches on different slides
    const studioApi = async (login, method, route, body) => {
      const res = await fetch(`${baseUrl}/api/studio/decks/${deckId}${route}`, {
        method,
        headers: { "Content-Type": "application/json", "x-user-login": login },
        body: body && JSON.stringify(body)
      });
      assert.equal(res.status, 200);
      return res.json();
    };
    const edits = await Promise.all([
      studioApi("alice", "PATCH", `/slides/${slide1.id}`, { data: { headline: "Правка Алисы" } }),
      studioApi("bob", "PATCH", `/slides/${slide2.id}`, { data: { milestone: "Правка Боба" } })
    ]);
    await sleep(250);

    // Each author learns about the other's edit through the revision and reloads the deck.
    const editedVersion = Math.max(...edits.map((e) => e.version));
    assert.deepEqual(seenVersions, { alice: editedVersion, bob: editedVersion });
    for (const login of ["alice", "bob"]) {
      const { deck } = await studioApi(login, "GET", "");
      assert.equal(deck.slides[0].data.headline, "Правка Алисы");
      assert.equal(deck.slides[1].data.milestone, "Правка Боба");
    }

    // 6. Test PPTX upload & parse preview
    const pptxBuf = await buildSamplePptxBuffer();
    const previewRes = await fetch(`${baseUrl}/api/studio/import-pptx/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-login": "alice" },
      body: JSON.stringify({
        filename: "CloudPlatform.pptx",
        dataBase64: pptxBuf.toString("base64"),
        generateExact: false
      })
    });
    const previewJson = await previewRes.json();
    if (!previewRes.ok || !previewJson.ok || previewJson.slides?.length !== 1) {
      throw new Error("PPTX preview failed: " + JSON.stringify(previewJson));
    }
    const pSlide = previewJson.slides[0];
    if (!pSlide.speakerNotes.includes("99.98%")) {
      throw new Error("Speaker notes were not extracted from PPTX");
    }
    if (pSlide.transformSlide.layout !== "showcase") {
      throw new Error(`Expected transform layout 'showcase' (1 img + 2 bullets), got ${pSlide.transformSlide.layout}`);
    }
    if (!pSlide.transformSlide.data.imageUrl?.startsWith("/uploads/")) {
      throw new Error("Embedded PPTX image was not extracted to /uploads/");
    }
    if (pSlide.canvasSlide.layout !== "canvas" || pSlide.canvasSlide.data.elements.length < 3) {
      throw new Error("Canvas slide elements not extracted properly");
    }

    // 7. Import parsed PPTX slides
    const { deck: importedDeck, version: importedVersion } = await studioApi("alice", "POST", "/slides", {
      productId: null,
      slides: [pSlide.transformSlide, pSlide.canvasSlide]
    });
    await sleep(250);
    assert.equal(seenVersions.bob, importedVersion);
    assert.equal(importedDeck.slides.length, 4);

    // Verify persistence in SQLite
    const persistedRes = await fetch(`${baseUrl}/api/studio/decks/${deckId}`, {
      headers: { "x-user-login": "bob" }
    });
    const persisted = await persistedRes.json();
    // Both imports are in General. Bob's chapter follows the whole General folder.
    const expected = [slide1.id, pSlide.transformSlide.id, pSlide.canvasSlide.id, slide2.id];
    for (const deck of [importedDeck, persisted.deck]) {
      assert.deepEqual(deck.slides.map(s => s.id), expected);
      assert.equal(deck.slides[0].data.headline, "Правка Алисы");
      assert.equal(deck.slides[3].data.milestone, "Правка Боба");
    }

    console.log("VERIFY_COLLAB_PPTX_OK", {
      collaborators: latestCollabs.map((c) => c.login),
      pptxTransformLayout: pSlide.transformSlide.layout,
      pptxCanvasElements: pSlide.canvasSlide.data.elements.length,
      extractedImageUrl: pSlide.transformSlide.data.imageUrl,
      extractedNotes: pSlide.speakerNotes,
      finalSlidesCount: persisted.deck.slides.length
    });
  } finally {
    sAlice?.disconnect();
    sBob?.disconnect();
    await srv.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("VERIFY FAILED:", err);
  process.exit(1);
});

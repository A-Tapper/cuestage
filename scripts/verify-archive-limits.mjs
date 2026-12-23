import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";

// The server runs in its own process: archives built below would hide its memory growth.
if (process.argv[2] === "serve") {
  const { startPresentationServer } = await import("../apps/server/dist/index.js");
  const srv = await startPresentationServer({ port: 0, host: "127.0.0.1", ...JSON.parse(process.argv[3]) });
  let start = 0;
  let peak = 0;
  const sample = () => { peak = Math.max(peak, process.memoryUsage.rss()); };
  setInterval(sample, 5);
  process.on("message", (message) => {
    if (message === "start") start = peak = process.memoryUsage.rss();
    sample();
    process.send(peak - start);
  });
  process.send(srv.app.server.address().port);
  await once(process, "disconnect");
  process.exit(0);
}

// The server spools uploads to os.tmpdir(): give it a private one so leftovers are visible.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-limits-"));
const spoolDir = path.join(tmpDir, "spool");
const uploadsDir = path.join(tmpDir, "uploads");
fs.mkdirSync(spoolDir);

const MB = 1024 * 1024;
const bootstrapToken = randomBytes(32).toString("base64url");
const rels = (target) => `<Relationships><Relationship Id="r" Type="x/image" Target="${target}"/></Relationships>`;

const pack = async (files) => {
  const zip = new JSZip();
  for (const [name, data] of Object.entries(files)) zip.file(name, data);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE", compressionOptions: { level: 1 } });
};
const pptx = (slide, extra = {}) => pack({
  "ppt/presentation.xml": `<p:presentation><p:sldIdLst><p:sldId r:id="r"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
  "ppt/_rels/presentation.xml.rels": rels("slides/slide1.xml"),
  "ppt/slides/slide1.xml": slide,
  ...extra
});
const picture = `<p:sld><p:cSld><p:spTree><p:pic><p:blipFill><a:blip r:embed="r"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="952500" cy="952500"/></a:xfrm></p:spPr></p:pic></p:spTree></p:cSld></p:sld>`;
const deck = JSON.stringify({ title: "x", slides: [{ id: "s", layout: "chapter", data: { milestone: "x" } }] });

/** Declares a small size for an entry that inflates to much more. */
function forgeSize(zip, name, size) {
  const at = zip.lastIndexOf(Buffer.from(name));
  assert.equal(zip.readUInt32LE(at - 46), 0x02014b50);
  zip.writeUInt32LE(size, at - 46 + 24);
  return zip;
}

const PPTX = "/api/studio/import-pptx/preview";
const FONTS = "/api/studio/fonts/upload";
const PACKAGE = "/api/studio/decks/import-package";
const slideRels = "ppt/slides/_rels/slide1.xml.rels";
const manyFiles = Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [`x/${i}`, ""]));
const cases = [
  ["slide XML over the cap", PPTX, "a.pptx", await pptx(`<p:sld>${" ".repeat(19 * MB)}</p:sld>`), /лимит 3 МБ/],
  ["huge PPTX media", PPTX, "b.pptx", await pptx(picture, { [slideRels]: rels("../media/image.png"), "ppt/media/image.png": Buffer.alloc(300 * MB) }), /лимит 200 МБ/],
  ["PPTX media with a forged size", PPTX, "c.pptx", forgeSize(await pptx(picture, { [slideRels]: rels("../media/image.png"), "ppt/media/image.png": Buffer.alloc(250 * MB) }), "ppt/media/image.png", 1000), /повреждён/],
  ["too many entries", PPTX, "d.pptx", await pptx(picture, manyFiles), /слишком много файлов/],
  ["huge font", FONTS, "e.zip", await pack({ "a.ttf": Buffer.alloc(300 * MB) }), /лимит 50 МБ/],
  ["huge package media", PACKAGE, "f.cuestage.zip", await pack({ "deck.json": deck, "media/a.png": Buffer.alloc(300 * MB) }), /лимит 200 МБ/],
  ["huge deck.json", PACKAGE, "g.cuestage.zip", await pack({ "deck.json": Buffer.alloc(65 * MB + 1, " "), "media/a.png": Buffer.from("x") }), /лимит 65 МБ/]
];

let srv;
try {
  srv = fork(process.argv[1], ["serve", JSON.stringify({
    dbPath: path.join(tmpDir, "test.sqlite"), uploadsDir, teamMode: true, bootstrapToken
  })], { env: { ...process.env, TMPDIR: spoolDir, TMP: spoolDir, TEMP: spoolDir } });
  const [port] = await once(srv, "message");
  const base = `http://127.0.0.1:${port}`;
  const memory = async (message) => {
    srv.send(message);
    return (await once(srv, "message"))[0];
  };
  let cookie = "";
  const post = (url, body) => fetch(base + url, {
    method: "POST",
    headers: { ...(cookie ? { cookie } : {}), ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }) },
    body: body instanceof FormData ? body : JSON.stringify(body)
  });
  const boot = await post("/api/auth/bootstrap", {
    token: bootstrapToken, login: "alice", displayName: "Алиса", password: "StrongPassword!2026"
  });
  assert.equal(boot.status, 200);
  cookie = boot.headers.get("set-cookie").split(";")[0];
  for (const step of [1, 2, 3]) assert.equal((await post("/api/onboarding/progress", { step })).status, 200);

  const check = async (name, send, message) => {
    await memory("start");
    const res = await send();
    const { error } = await res.json();
    const grown = Math.round((await memory("peak")) / MB);
    assert.ok(res.status >= 400 && res.status < 500, `${name}: HTTP ${res.status}`);
    assert.match(error, message, name);
    assert.ok(grown < 150, `${name}: RSS grew by ${grown} MB`);
    assert.deepEqual(fs.readdirSync(uploadsDir), [], `${name}: left files in uploads`);
    assert.deepEqual(fs.readdirSync(spoolDir), [], `${name}: left files in tmpdir`);
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
    console.log(`ok: ${name} (HTTP ${res.status}, RSS +${grown} MB)`);
  };
  for (const [name, url, filename, bytes, message] of cases) {
    await check(name, () => {
      const form = new FormData();
      form.append("file", new Blob([bytes]), filename);
      return post(url, form);
    }, message);
    if (url === PPTX) {
      await check(`${name}, base64`, () => post(url, { filename, dataBase64: bytes.toString("base64") }), message);
    }
  }
  console.log("PASS: oversized archives are rejected without memory growth or leftovers");

  // Exceed both the former 20 MiB deck limit and the 60 MiB PPTX XML budget.
  const imageUrl = "data:image/svg+xml;base64," + Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg"><!--${" ".repeat(3 * MB)}--></svg>`
  ).toString("base64");
  const slides = Array.from({ length: 15 }, (_, i) => ({
    id: `page-${i}`, layout: "canvas", productId: null,
    data: { headline: `Page ${i}`, elements: [{ id: `img-${i}`, type: "image", x: 0, y: 0, w: 200, h: 100, imageUrl }] }
  }));
  const published = await post("/api/studio/decks/import-json", { config: { title: "Large project", slides } });
  assert.equal(published.status, 200);
  const { deck: source } = await published.json();
  const exported = await fetch(`${base}/api/studio/decks/${source.id}/package`, { headers: { cookie } });
  assert.equal(exported.status, 200);
  const packageBlob = await exported.blob();
  for (const update of [false, true]) {
    const form = new FormData();
    form.append("file", packageBlob, "large.cuestage.zip");
    if (update) form.append("targetDeckId", source.id);
    const restored = await post(PACKAGE, form);
    const result = await restored.json();
    assert.equal(restored.status, 200, result.error);
    assert.equal(result.deck.id === source.id, update);
    assert.equal(result.deck.slidesCount, slides.length);
  }
  assert.deepEqual(fs.readdirSync(spoolDir), []);
  console.log("PASS: large inline-image projects round-trip as a copy and an update");
} finally {
  if (srv?.connected) {
    srv.disconnect();
    await once(srv, "exit");
  }
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

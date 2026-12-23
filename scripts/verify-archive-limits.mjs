import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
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
const slide = (content) => `<p:sld><p:cSld><p:spTree>${content}</p:spTree></p:cSld></p:sld>`;
const relation = (id, type, target) => `<Relationship Id="${id}" Type="x/${type}" Target="${target}"/>`;
/** `partOf(i)` is the relationship of slide i to a layout or a chart. */
const manySlides = (count, content, partOf, extra) => pack({
  "ppt/presentation.xml": `<p:presentation><p:sldIdLst>${Array.from({ length: count }, (_, i) => `<p:sldId r:id="s${i}"/>`).join("")}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`,
  "ppt/_rels/presentation.xml.rels": `<Relationships>${Array.from({ length: count }, (_, i) => relation(`s${i}`, "slide", `slides/s${i}.xml`)).join("")}</Relationships>`,
  ...Object.fromEntries(Array.from({ length: count }, (_, i) => [
    [`ppt/slides/s${i}.xml`, slide(content)],
    [`ppt/slides/_rels/s${i}.xml.rels`, `<Relationships>${partOf(i)}</Relationships>`]
  ]).flat()),
  ...extra
});
const chart = `<c:chartSpace><c:chart><c:plotArea><c:barChart><c:ser><c:val><c:numLit><c:pt idx="99999"><c:v>1</c:v></c:pt></c:numLit></c:val></c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>`;
const chartFrame = `<p:graphicFrame><a:graphic><a:graphicData><c:chart r:id="c"/></a:graphicData></a:graphic></p:graphicFrame>`;
const shape = `<p:sp><p:spPr><a:xfrm><a:off x="1" y="1"/><a:ext cx="952500" cy="952500"/></a:xfrm></p:spPr></p:sp>`;
const layoutXml = (content) => `<p:sldLayout><p:cSld><p:spTree>${content}</p:spTree></p:cSld></p:sldLayout>`;
/** A PDF with empty pages. Poppler rebuilds the missing cross-reference table. */
const pdf = (width, height, pages = 1) => Buffer.from(
  `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count ${pages}/Kids[${
    Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(" ")}]>>endobj\n${
    Array.from({ length: pages }, (_, i) => `${i + 3} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${width} ${height}]>>endobj\n`).join("")
  }trailer<</Root 1 0 R>>\n`);
const manyFiles = Object.fromEntries(Array.from({ length: 10_001 }, (_, i) => [`x/${i}`, ""]));
const cases = [
  ["slide XML over the cap", PPTX, "a.pptx", await pptx(`<p:sld>${" ".repeat(19 * MB)}</p:sld>`), /лимит 3 МБ/],
  ["huge PPTX media", PPTX, "b.pptx", await pptx(picture, { [slideRels]: rels("../media/image.png"), "ppt/media/image.png": Buffer.alloc(300 * MB) }), /лимит 200 МБ/],
  ["PPTX media with a forged size", PPTX, "c.pptx", forgeSize(await pptx(picture, { [slideRels]: rels("../media/image.png"), "ppt/media/image.png": Buffer.alloc(250 * MB) }), "ppt/media/image.png", 1000), /повреждён/],
  ["too many entries", PPTX, "d.pptx", await pptx(picture, manyFiles), /слишком много файлов/],
  ["one chart point used by 400 frames", PPTX, "h.pptx", await manySlides(1, chartFrame.repeat(400), () => relation("c", "chart", "../charts/c.xml"),
    { "ppt/charts/c.xml": chart }), /слишком много текста и данных/],
  ["heavy layout on 100 slides", PPTX, "i.pptx", await manySlides(100, "", () => relation("l", "slideLayout", "../l/l.xml"),
    { "ppt/l/l.xml": layoutXml(shape.repeat(5000)) }), /слишком много объектов/],
  ["long text in a layout of 300 slides", PPTX, "k.pptx", await manySlides(300, "", () => relation("l", "slideLayout", "../l/l.xml"),
    { "ppt/l/l.xml": layoutXml(`<p:sp><p:txBody><a:p>${`<a:r><a:t>${"x".repeat(1_300_000)}</a:t></a:r>`.repeat(2)}</a:p></p:txBody></p:sp>`) }),
    /слишком много текста и данных/],
  ["heavy layout for every slide", PPTX, "j.pptx", await manySlides(30, "", (i) => relation("l", "slideLayout", `../l/l${i}.xml`),
    Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`ppt/l/l${i}.xml`, layoutXml(`<x>${"<a/>".repeat(475_000)}</x>`)]))),
    /слишком много объектов/, 400],
  ["huge font", FONTS, "e.zip", await pack({ "a.ttf": Buffer.alloc(300 * MB) }), /лимит 50 МБ/],
  ["huge package media", PACKAGE, "f.cuestage.zip", await pack({ "deck.json": deck, "media/a.png": Buffer.alloc(300 * MB) }), /лимит 200 МБ/],
  ["huge deck.json", PACKAGE, "g.cuestage.zip", await pack({ "deck.json": Buffer.alloc(65 * MB + 1, " "), "media/a.png": Buffer.from("x") }), /лимит 65 МБ/]
];

let srv;
try {
  srv = fork(process.argv[1], ["serve", JSON.stringify({
    dbPath: path.join(tmpDir, "test.sqlite"), uploadsDir, teamMode: true, bootstrapToken
  })], { execArgv: ["--max-old-space-size=700"], env: { ...process.env, TMPDIR: spoolDir, TMP: spoolDir, TEMP: spoolDir } });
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

  const check = async (name, send, message, maxGrowth = 150) => {
    await memory("start");
    const res = await send();
    const { error } = await res.json();
    const grown = Math.round((await memory("peak")) / MB);
    assert.ok(res.status >= 400 && res.status < 500, `${name}: HTTP ${res.status}`);
    assert.match(error, message, name);
    assert.ok(grown < maxGrowth, `${name}: RSS grew by ${grown} MB`);
    assert.deepEqual(fs.readdirSync(uploadsDir), [], `${name}: left files in uploads`);
    assert.deepEqual(fs.readdirSync(spoolDir), [], `${name}: left files in tmpdir`);
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
    console.log(`ok: ${name} (HTTP ${res.status}, RSS +${grown} MB)`);
  };
  for (const [name, url, filename, bytes, message, maxGrowth] of cases) {
    await check(name, () => {
      const form = new FormData();
      form.append("file", new Blob([bytes]), filename);
      return post(url, form);
    }, message, maxGrowth);
    if (url === PPTX) {
      await check(`${name}, base64`, () => post(url, { filename, dataBase64: bytes.toString("base64") }), message, maxGrowth);
    }
  }
  console.log("PASS: oversized archives are rejected without memory growth or leftovers");

  if (spawnSync("pdftoppm", ["-v"]).error) {
    console.log("SKIP: PDF page limits, pdftoppm is not installed");
  } else {
    const sendPdf = (bytes) => post(PPTX, { filename: "a.pdf", dataBase64: bytes.toString("base64") });
    await check("PDF with 301 pages", () => sendPdf(pdf(100, 50, 301)), /больше 300 страниц/);
    for (const [size, expected] of [[[100, 5000], [52, 2560]], [[960, 540], [2560, 1440]]]) {
      const res = await sendPdf(pdf(...size));
      const preview = await res.json();
      assert.equal(res.status, 200, preview.error);
      assert.equal(preview.slides.length, 1);
      const png = path.join(uploadsDir, path.basename(preview.slides[0].exactSlide.data.backgroundImageUrl));
      const header = fs.readFileSync(png);
      const actual = [header.readUInt32BE(16), header.readUInt32BE(20)];
      assert.ok(actual.every((n, i) => Math.abs(n - expected[i]) <= 1), `${size}: ${actual}`);
      fs.rmSync(png);
    }
    console.log("PASS: PDF pages are bounded by their longer side and by count");
  }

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

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { startPresentationServer } from "../apps/server/dist/index.js";
import {
  extractPptxFontsFromXmlTexts,
  readFontFamiliesFromBuffer
} from "../apps/server/dist/import/fontRegistry.js";

function encodeUtf16Be(str) {
  const buf = Buffer.alloc(str.length * 2);
  for (let i = 0; i < str.length; i++) {
    buf.writeUInt16BE(str.charCodeAt(i), i * 2);
  }
  return buf;
}

function buildMinimalTtf(familyName) {
  const str1 = encodeUtf16Be(familyName);
  const str16 = encodeUtf16Be(familyName);
  const recordCount = 2;
  const storageOffset = 6 + recordCount * 12;
  const nameTable = Buffer.alloc(storageOffset + str1.length + str16.length);

  nameTable.writeUInt16BE(0, 0); // format
  nameTable.writeUInt16BE(recordCount, 2);
  nameTable.writeUInt16BE(storageOffset, 4);

  // Record 0: platform 3 (Windows), encoding 1 (Unicode BMP), lang 0x0409, nameID 1
  nameTable.writeUInt16BE(3, 6);
  nameTable.writeUInt16BE(1, 8);
  nameTable.writeUInt16BE(0x0409, 10);
  nameTable.writeUInt16BE(1, 12);
  nameTable.writeUInt16BE(str1.length, 14);
  nameTable.writeUInt16BE(0, 16);

  // Record 1: nameID 16 (Preferred Family)
  nameTable.writeUInt16BE(3, 18);
  nameTable.writeUInt16BE(1, 20);
  nameTable.writeUInt16BE(0x0409, 22);
  nameTable.writeUInt16BE(16, 24);
  nameTable.writeUInt16BE(str16.length, 26);
  nameTable.writeUInt16BE(str1.length, 28);

  str1.copy(nameTable, storageOffset);
  str16.copy(nameTable, storageOffset + str1.length);

  const sfntHeaderSize = 12 + 16; // 1 table
  const paddedNameLen = Math.ceil(nameTable.length / 4) * 4;
  const fontBuf = Buffer.alloc(sfntHeaderSize + paddedNameLen);

  fontBuf.writeUInt32BE(0x00010000, 0); // TTF sfnt version
  fontBuf.writeUInt16BE(1, 4); // numTables
  fontBuf.writeUInt16BE(16, 6); // searchRange
  fontBuf.writeUInt16BE(0, 8); // entrySelector
  fontBuf.writeUInt16BE(0, 10); // rangeShift

  fontBuf.write("name", 12, "ascii");
  fontBuf.writeUInt32BE(0, 16); // checksum (unused)
  fontBuf.writeUInt32BE(sfntHeaderSize, 20); // offset
  fontBuf.writeUInt32BE(nameTable.length, 24); // length

  nameTable.copy(fontBuf, sfntHeaderSize);
  return fontBuf;
}

async function buildFontTestPptxBase64() {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`
  );
  zip.file(
    "ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`
  );
  zip.file(
    "ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>`
  );
  zip.file(
    "ppt/theme/theme1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Corp"><a:themeElements><a:fontScheme name="Corp"><a:majorFont><a:latin typeface="CueStage Corporate Sans"/><a:font script="Hans" typeface="SimSun"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>`
  );
  zip.file(
    "ppt/slides/slide1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9000000" cy="1000000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ru-RU"><a:latin typeface="CueStage Corporate Sans"/></a:rPr><a:t>Заголовок корпоративным шрифтом</a:t></a:r></a:p><a:p><a:r><a:rPr><a:latin typeface="+mj-lt"/></a:rPr><a:t>Плейсхолдер</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`
  );
  const buf = await zip.generateAsync({ type: "nodebuffer" });
  return buf.toString("base64");
}

// 1. Unit check OpenXML font extraction & OpenType parser
const ttfCorporate = buildMinimalTtf("CueStage Corporate Sans");
const parsedTtf = readFontFamiliesFromBuffer(ttfCorporate);
assert.equal(parsedTtf.valid, true);
assert.deepEqual(parsedTtf.families, ["CueStage Corporate Sans"]);

const extracted = extractPptxFontsFromXmlTexts([
  '<a:majorFont><a:latin typeface="CueStage Corporate Sans"/><a:font script="Hans" typeface="SimSun"/></a:majorFont><a:latin typeface="+mj-lt"/><a:latin typeface="Wingdings"/>'
]);
assert.deepEqual(extracted, ["CueStage Corporate Sans"]);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-fonts-verify-"));
let srv;
let teamSrv;

try {
  const fontsDir = path.join(tmpDir, "fonts");
  srv = await startPresentationServer({
    port: 0,
    host: "127.0.0.1",
    dbPath: path.join(tmpDir, "test.sqlite"),
    uploadsDir: path.join(tmpDir, "uploads"),
    fontsDir
  });
  const base = `http://127.0.0.1:${srv.app.server.address().port}`;
  const auth = { "x-user-login": "font_tester" };

  // 2. Check missing before upload
  const chk1 = await fetch(`${base}/api/studio/fonts/check`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth },
    body: JSON.stringify({ fonts: ["CueStage Corporate Sans", "CueStage Corporate Sans Bold", "CueStage Mono Sans"] })
  });
  assert.equal(chk1.status, 200);
  const chk1Json = await chk1.json();
  assert.ok(chk1Json.missing.includes("CueStage Corporate Sans"));
  assert.ok(chk1Json.missing.includes("CueStage Mono Sans"));

  // 3. Reject invalid non-font binary
  const badForm = new FormData();
  badForm.set("file", new Blob([Buffer.from("not a font")], { type: "application/octet-stream" }), "fake.ttf");
  const badRes = await fetch(`${base}/api/studio/fonts/upload`, {
    method: "POST",
    headers: auth,
    body: badForm
  });
  assert.equal(badRes.status, 400);

  // 4. Upload TTF + ZIP archive together (multi-file multipart override check!)
  const zipFonts = new JSZip();
  zipFonts.file("CueStageMonoSans-Regular.ttf", buildMinimalTtf("CueStage Mono Sans"));
  zipFonts.file("__MACOSX/._CueStageMonoSans-Regular.ttf", Buffer.from("junk"));
  const zipBuf = await zipFonts.generateAsync({ type: "nodebuffer" });

  const goodForm = new FormData();
  goodForm.append("checkFonts", JSON.stringify(["CueStage Corporate Sans", "CueStage Corporate Sans Bold", "CueStage Mono Sans"]));
  goodForm.append("file", new Blob([ttfCorporate], { type: "font/ttf" }), "CueStageCorporateSans-Regular.ttf");
  goodForm.append("file", new Blob([zipBuf], { type: "application/zip" }), "mono-pack.zip");

  const upRes = await fetch(`${base}/api/studio/fonts/upload`, {
    method: "POST",
    headers: auth,
    body: goodForm
  });
  assert.equal(upRes.status, 200, "Multi-file font + zip upload must succeed");
  const upJson = await upRes.json();
  assert.equal(upJson.ok, true);
  assert.ok(upJson.installedFamilies.includes("CueStage Corporate Sans"));
  assert.ok(upJson.installedFamilies.includes("CueStage Mono Sans"));
  assert.deepEqual(upJson.missing, [], "All checked fonts (including Bold variant) must now be available");
  assert.equal(fs.existsSync(path.join(fontsDir, ".fontconfig.conf")), true);

  // 5. Persistent GET /api/studio/fonts + subsequent check
  const listRes = await fetch(`${base}/api/studio/fonts`, { headers: auth });
  assert.equal(listRes.status, 200);
  const listJson = await listRes.json();
  assert.equal(listJson.customFonts.length, 2);

  // 6. PPTX preview import still works cleanly with fontsDir wired
  const pptxRes = await fetch(`${base}/api/studio/import-pptx/preview`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth },
    body: JSON.stringify({
      filename: "corp.pptx",
      dataBase64: await buildFontTestPptxBase64(),
      generateExact: false
    })
  });
  assert.equal(pptxRes.status, 200);
  const pptxJson = await pptxRes.json();
  assert.equal(pptxJson.ok, true);
  assert.equal(pptxJson.slides.length, 1);

  // 7. Team Mode auth check on font endpoints
  teamSrv = await startPresentationServer({
    port: 0,
    host: "127.0.0.1",
    teamMode: true,
    dbPath: ":memory:",
    uploadsDir: path.join(tmpDir, "team-uploads"),
    fontsDir: path.join(tmpDir, "team-fonts"),
    bootstrapToken: randomBytes(16).toString("hex")
  });
  const teamBase = `http://127.0.0.1:${teamSrv.app.server.address().port}`;
  assert.equal((await fetch(`${teamBase}/api/studio/fonts`)).status, 401);
  assert.equal((await fetch(`${teamBase}/api/studio/fonts/check`, { method: "POST", headers: { "Content-Type": "application/json" }, body: '{"fonts":[]}' })).status, 401);
  assert.equal((await fetch(`${teamBase}/api/studio/fonts/upload`, { method: "POST" })).status, 401);

  console.log("FONTS_VERIFY_OK", {
    installedFamilies: upJson.installedFamilies,
    customFontsCount: listJson.customFonts.length
  });
} finally {
  if (srv) await srv.close();
  if (teamSrv) await teamSrv.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

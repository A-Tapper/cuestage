import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attachReference, currentCanvas, isMovingMedia } from "@annual/shared";
import JSZip from "jszip";
import { parseUploadedPresentation } from "../apps/server/src/import/pptxImporter.js";
import { patchCanvasText, plainText } from "../apps/web/src/slides/layouts/CanvasText.js";
import { applyCanvasStyle } from "../apps/web/src/components/CanvasProperties.js";

const zip = new JSZip();
const rels = (...entries: string[][]) =>
  "<Relationships>" +
  entries
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="sample/${type}" Target="${target}"/>`)
    .join("") +
  "</Relationships>";
const xf = `<a:xfrm><a:off x="95250" y="190500"/><a:ext cx="952500" cy="952500"/></a:xfrm>`;
const text = `<a:p><a:r><a:t>001</a:t></a:r><a:br/><a:r><a:rPr b="1"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:rPr><a:t> test </a:t></a:r></a:p>
  <a:p><a:fld type="slidenum"><a:t>99</a:t></a:fld></a:p>`;
const picture = (id: string) =>
  `<p:pic><p:blipFill><a:blip r:embed="${id}"/><a:srcRect l="20000"/></p:blipFill><p:spPr>${xf}</p:spPr></p:pic>`;
const placeholder =
  '<p:nvSpPr><p:cNvPr id="9" name="Heading"/><p:nvPr><p:ph idx="1" type="title"/></p:nvPr></p:nvSpPr>';
zip.file(
  "ppt/presentation.xml",
  `<p:presentation firstSlideNum="7"><p:sldIdLst><p:sldId r:id="first"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`
);
zip.file("ppt/_rels/presentation.xml.rels", rels(["first", "slide", "/ppt/slides/slide2.xml"]));
zip.file(
  "ppt/slides/_rels/slide2.xml.rels",
  rels(
    ["layout", "slideLayout", "../slideLayouts/slideLayout1.xml"],
    ["img", "image", "../media/image.png"],
    ["graph", "chart", "../charts/chart1.xml"],
    ["speaker", "notesSlide", "../notesSlides/notesSlide1.xml"]
  )
);
zip.file(
  "ppt/notesSlides/notesSlide1.xml",
  `<p:notes><p:cSld><p:spTree><p:sp><p:txBody>${text}</p:txBody></p:sp></p:spTree></p:cSld></p:notes>`
);
zip.file(
  "ppt/slideLayouts/slideLayout1.xml",
  `<p:sldLayout><p:cSld><p:spTree><p:sp>${placeholder}<p:spPr>${xf}</p:spPr></p:sp></p:spTree></p:cSld></p:sldLayout>`
);
zip.file(
  "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
  rels(["master", "slideMaster", "../slideMasters/slideMaster1.xml"])
);
zip.file(
  "ppt/slideMasters/slideMaster1.xml",
  `<p:sldMaster><p:cSld><p:spTree><p:sp><p:spPr>${xf}<a:prstGeom prst="ellipse"/></p:spPr></p:sp></p:spTree></p:cSld>
  <p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="3000"><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle></p:txStyles></p:sldMaster>`
);
zip.file(
  "ppt/theme/theme1.xml",
  `<a:theme><a:clrScheme><a:accent1><a:srgbClr val="123456"/></a:accent1></a:clrScheme><a:majorFont><a:latin typeface="Example"/></a:majorFont></a:theme>`
);
zip.file(
  "ppt/media/image.png",
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  { base64: true }
);
const series = `<c:ser><c:val><c:numLit>${Array.from({ length: 12 }, (_, i) => `<c:pt idx="${i}"><c:v>${i}</c:v></c:pt>`).join("")}</c:numLit></c:val></c:ser>`;
zip.file(
  "ppt/charts/chart1.xml",
  `<c:chartSpace><c:chart><c:plotArea><c:barChart>${series}${series}</c:barChart></c:plotArea></c:chart></c:chartSpace>`
);
zip.file(
  "ppt/slides/slide2.xml",
  `<p:sld><p:cSld><p:spTree>
  <p:grpSp><p:grpSpPr><a:xfrm><a:off x="95250" y="0"/><a:ext cx="1905000" cy="1905000"/>
    <a:chOff x="95250" y="0"/><a:chExt cx="952500" cy="952500"/></a:xfrm></p:grpSpPr>${picture("img")}</p:grpSp>
  <p:sp>${placeholder}<p:txBody>${text}</p:txBody></p:sp>
  ${picture("missing")}
  <p:graphicFrame>${xf}<a:graphic><a:graphicData><c:chart r:id="graph"/></a:graphicData></a:graphic></p:graphicFrame>
  </p:spTree></p:cSld><p:timing/></p:sld>`
);

const uploadsDir = mkdtempSync(join(tmpdir(), "cuestage-canvas-"));
async function read() {
  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  return parseUploadedPresentation({ filename: "sample.pptx", buffer, uploadsDir });
}
try {
  const {
    slides: [slide]
  } = await read();
  const elements = slide.canvasSlide.data.elements;
  assert.deepEqual(
    elements.map((e) => e.type),
    ["shape", "image", "text", "image", "table"]
  );
  const [base, pic, heading, missing, chart] = elements;
  assert.equal(base.geometry, "ellipse");
  assert.deepEqual([pic.x, pic.y, pic.w, pic.h, pic.crop?.left], [10, 40, 200, 200, 0.2]);
  assert.match(pic.imageUrl!, /^\/uploads\//);
  assert.equal(heading.x, 10);
  assert.equal(heading.style?.fontFamily, "Example");
  assert.ok(Math.abs(heading.style!.fontSize! - 40) < 1e-8);
  assert.equal(heading.content, "001\n test \n7");
  assert.equal(slide.speakerNotes, "001\n test \n99");
  assert.equal(chart.chartKind, "bar");
  assert.equal(chart.rows?.length, 13);
  assert.deepEqual(chart.rows?.[12], ["12", "11", "11"]);
  assert.ok(slide.canvasIssues?.some((i) => i.elementId === missing.id && i.media === "image"));
  assert.ok(slide.canvasIssues?.some((i) => i.message.includes("Анимации")));
  const edited = patchCanvasText(heading, heading.content!.replace("001", "002"));
  const rich = edited.textBox!.paragraphs[0].runs.at(-1)!;
  assert.equal(rich.style.color, "#123456");
  assert.equal(rich.style.fontWeight, "bold");
  const replaced = patchCanvasText(heading, heading.content!.replace(" test ", "New"));
  assert.equal(replaced.textBox!.paragraphs[0].runs.at(-1)!.style.color, "#123456");
  const changed = applyCanvasStyle(heading, { ...heading.style, fontSize: 32 });
  assert.equal(changed.textBox!.paragraphs[0].runs.at(-1)!.style.color, "#123456");
  assert.equal(changed.textBox!.paragraphs[0].runs.at(-1)!.style.fontSize, 32);
  const old = heading.content!;
  for (let i = 0; i <= old.length; i++)
    for (let j = i; j <= old.length; j++)
      for (const insert of ["", "A", "\n", "B\nC"]) {
        const value = old.slice(0, i) + insert + old.slice(j);
        assert.equal(plainText(patchCanvasText(heading, value).textBox!), value);
      }
  // Embed real PNG bytes under the same numeric layer names as PowerPoint.
  const png = await zip.file("ppt/media/image.png")!.async("nodebuffer");
  for (const name of ["reference", "background", "slide-9-11-23-1-1"])
    zip.file("cuestage/v1/1/" + name + ".png", png);
  const layered = (await read()).slides[0].canvasSlide.data;
  const roundtrip = JSON.parse(JSON.stringify(layered));
  assert.ok(currentCanvas(roundtrip).pptxRender?.referenceUrl);
  const layer = layered.elements[2].pptxLayer!;
  assert.deepEqual([layer.dx, layer.dy, layer.w, layer.h], [1, 3, 1, 1]);
  const move = structuredClone(layered);
  move.elements[2].x += 20;
  const moved = currentCanvas(move);
  assert.equal(moved.pptxRender?.referenceUrl, undefined);
  assert.equal(moved.elements[2].pptxLayer?.url, layer.url);
  assert.equal(moved.pptxRender?.backgroundUrl, layered.pptxRender?.backgroundUrl);
  const edit = structuredClone(layered);
  Object.assign(edit.elements[2], patchCanvasText(edit.elements[2], "NEW"));
  const editedFrame = currentCanvas(edit);
  assert.ok(!editedFrame.pptxRender?.referenceUrl && !editedFrame.elements[2].pptxLayer);
  assert.ok(!currentCanvas({ ...layered, elements: layered.elements.slice(1) }).pptxRender?.referenceUrl);
  assert.ok(!currentCanvas({ ...layered, backgroundColor: "#123456" }).pptxRender?.backgroundUrl);
  const flat = attachReference(slide.canvasSlide.data, "PNG", "/uploads/source.png");
  const remapped = JSON.parse(JSON.stringify(flat).replaceAll(pic.imageUrl!, "/uploads/new.png"));
  assert.ok(currentCanvas(remapped).pptxRender?.referenceUrl);
  remapped.elements[1].imageUrl = "/uploads/replacement.png";
  assert.ok(!currentCanvas(remapped).pptxRender?.referenceUrl);
  assert.ok(isMovingMedia({ ...pic, imageUrl: "/uploads/demo.gif" }));
  assert.ok(isMovingMedia({ ...pic, type: "video" }));
  const run = (value: string) => `<a:r><a:t>${value}</a:t></a:r>`;
  zip.file(
    "ppt/slides/slide2.xml",
    `<p:sld><p:cSld><p:spTree>
    <p:sp>${placeholder}<p:txBody><a:p>${run("Итоги")}<a:br/>${run("квартала")}</a:p></p:txBody></p:sp>
    <p:sp><p:spPr>${xf}</p:spPr><p:txBody><a:p>${run("План ")}<a:fld type="datetime"><a:t>2026</a:t></a:fld></a:p>
      <a:p>${run("&#1042;&#xA0;год &#x1F600;&#xD800;")}</a:p><a:p>${run("Третий")}</a:p></p:txBody></p:sp>
    <p:graphicFrame>${xf}<a:graphic><a:graphicData><a:tbl><a:tr><a:tc><a:txBody><a:p>${run("А")}<a:br/>${run("Б")}</a:p></a:txBody></a:tc>
      <a:tc/><a:tc/></a:tr><a:tr><a:tc/><a:tc/><a:tc/></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>
    </p:spTree></p:cSld></p:sld>`
  );
  const [mixed] = (await read()).slides;
  assert.equal(mixed.sourceTitle, "Итоги квартала");
  assert.equal((mixed.transformSlide.data as { headline: string }).headline, "Итоги квартала");
  assert.equal((mixed.transformSlide.data as { beforeTitle: string }).beforeTitle, "Было");
  const mixedText = mixed.canvasSlide.data.elements.map((e) => e.content);
  assert.ok(mixedText.includes("Итоги\nквартала"));
  assert.ok(mixedText.includes("План 2026\nВ\u00a0год 😀\nТретий"));
  const withoutTable = (await zip.file("ppt/slides/slide2.xml")!.async("string")).replace(/<p:graphicFrame>[^]*<\/p:graphicFrame>/, "");
  zip.file("ppt/slides/slide2.xml", withoutTable);
  const relaid = JSON.stringify((await read()).slides[0].transformSlide.data);
  assert.ok(relaid.includes("План 2026") && relaid.includes("В\u00a0год 😀"), relaid);
  zip.remove("ppt/slides/slide2.xml");
  await assert.rejects(read, /не хватает файлов слайдов/);
  console.log("VERIFY_EDITABLE_CANVAS_OK");
} finally {
  rmSync(uploadsDir, { recursive: true, force: true });
}

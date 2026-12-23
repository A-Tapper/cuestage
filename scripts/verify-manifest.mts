import assert from "node:assert/strict";
import { attachReference, type PublicPresentationConfig } from "@annual/shared";
import { collectAssets } from "../apps/web/src/preload/manifest.ts";
import { replaceOriginals } from "../apps/web/src/handoff/originals.ts";

function collect(...slides: unknown[]) {
  return collectAssets({ slides, curtain: { audienceLogoUrl: "/uploads/audience.png" } } as PublicPresentationConfig);
}
const common = "/uploads/photo.jpg";
const movie = "/uploads/clip.MP4?v=3";
const foreign = "https://cdn.example.org/path?signature=abcd";
const files = collect(
  { layout: "bento", data: { items: [{ imageUrl: common }, { imageUrl: common }] } },
  { layout: "media", data: { imageUrl: movie } },
  { layout: "gallery", data: { items: [common, foreign, common, null, "/uploads/fifth.png"].map(url => ({ url })) } },
  { layout: "sandbox", data: { mode: "video", mediaUrl: movie } },
  { layout: "canvas", data: { backgroundVideoUrl: "/uploads/bg.webm", backgroundImageUrl: "/uploads/inactive.jpg", elements: [
    { type: "video", mediaUrl: movie, imageUrl: "/uploads/poster.webp" },
    { type: "image", imageUrl: common }, { type: "image", hidden: true, imageUrl: "/uploads/hidden.png" },
    { type: "embed", embedUrl: "https://example.org/frame" }, null
  ] } },
  { layout: "interactive", data: { style: { background: "video", backgroundVideoUrl: "/uploads/bg.webm", font: "system", side: "image", illustrationUrl: common } } },
  { layout: "quote", data: { avatarUrl: common }, backgroundImage: { url: "/uploads/bg.jpg" } },
  { layout: "canvas", backgroundImage: { url: "/uploads/bg.jpg" }, data: { elements: [], backgroundVideoUrl: "/uploads/hidden.mp4" } },
  { layout: "sandbox", data: { mode: "image", showContent: false, mediaUrl: "/uploads/hidden.png" } },
  { layout: "sandbox", data: { mode: "html", htmlCode: '<img src="/uploads/hidden.png">' } },
  { layout: "chapter", data: { imageUrl: foreign }, notes: "https://example.org/private" }
);
assert.deepEqual(files, [
  { url: common, kind: "image", slides: [0, 2, 4, 5, 6] },
  { url: movie, kind: "video", slides: [1, 3, 4] },
  { url: foreign, kind: "image", slides: [2, 10] },
  { url: "/uploads/bg.webm", kind: "video", slides: [4, 5] },
  { url: "/uploads/poster.webp", kind: "image", slides: [4] },
  { url: "/uploads/bg.jpg", kind: "image", slides: [6, 7] },
]);
assert.deepEqual(collect(...["javascript:alert(1)", "data:image/png;base64,abc", "blob:abc", "//bad.example/x", "/api/session", "/uploads/../api/private.png", "https://user:pass@bad.example/x"].map(imageUrl => ({ layout: "media", data: { imageUrl } }))), []);

const reference = attachReference({ elements: [], backgroundImageUrl: common }, "LibreOffice", "/uploads/frame.png", "/uploads/layer.png");
assert.deepEqual(collect({ layout: "canvas", data: reference }).map(f => f.url), ["/uploads/frame.png"]);
assert.deepEqual(collect({ layout: "canvas", data: { ...reference, backgroundImageUrl: "/uploads/new.jpg" } }).map(f => f.url), ["/uploads/new.jpg"]);

const template = { layout: "hero", design: "bets", designLayout: "cover-split", data: { imageUrl: "/uploads/dormant.png" } };
const edits = { ...template, data: { templateValues: { title: "/uploads/not-a-picture.jpg", img5: common } } };
const design = collect(template, edits, { layout: "anchor", design: "juicy", data: {} });
assert.deepEqual(design.filter(f => f.kind === "image").map(f => f.url), ["/brand/illus/day.svg", common, "/brand/illus/day.webp"]);
assert.deepEqual(design.filter(f => f.kind === "font"), [400, 500, 700].map(weight => ({
  url: `/brand/fonts/t-sans-${weight}.woff2`, kind: "font", family: "T-Sans", slides: [0, 1, 2]
})));
replaceOriginals({ "cover-split": { steps: 0, nodes: [{ tag: "img", slot: "img5", attrs: { src: "/brand/originals/base.png" } }], slots: [], masks: ["arrow"] } });
assert.deepEqual(collect(template, edits).filter(f => f.kind === "image"), [
  { url: "/brand/originals/base.png", kind: "image", slides: [0] },
  { url: "/brand/originals/arrow.png", kind: "image", slides: [0, 1] },
  { url: common, kind: "image", slides: [1] },
]);
console.log("Manifest: media, deduplication, safe URLs, PPTX, artwork, originals and fonts OK");

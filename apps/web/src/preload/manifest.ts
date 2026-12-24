import {
  currentCanvas, getOriginalLayout, isMovingMedia, ORIGINAL_BINDINGS,
  type OriginalNode, type PublicPresentationConfig, type Slide
} from "@annual/shared";
import { slidePicture, uploadedMedia } from "../design-system/stageAppearance";
import { artworkUrl, sampleArt } from "../handoff/artwork";
import { designArt } from "../handoff/coverArt";
import { neutralPictures } from "../handoff/neutral";
import { iconUrl, masters } from "../handoff/originals";
import { isVideoMediaUrl } from "../slides/layouts/StyledMedia";

export type Asset = { url: string; kind: "image" | "video" | "audio" | "font"; slides: number[]; family?: string };
type Add = (url?: string, kind?: Asset["kind"]) => void;

// Only URLs from actual media slots. Never crawl notes, HTML, iframes, QR links or socket state.
// A signed external URL must stay intact. Data/blob URLs are already local.
function resource(value?: string) {
  if (typeof value !== "string") return;
  const url = value.trim();
  if (!url || /[\s\\]/.test(url) || !/^(?:https?:\/\/|\/(?:uploads|brand)\/)/i.test(url)) return;
  try {
    const parsed = new URL(url, "https://local.invalid");
    if (parsed.username || parsed.password) return;
    if (url.startsWith("/") || parsed.origin === globalThis.location?.origin) {
      if (!/^\/(?:uploads|brand)\/(?:[\w-]+\/)*[\w.-]+\.(?:png|jpe?g|gif|webp|svg|avif|bmp|mp4|webm|mov|m4v|woff2)$/i.test(parsed.pathname)) return;
      return parsed.pathname + parsed.search;
    }
    return url.split("#", 1)[0];
  } catch { return; }
}

function fonts(add: Add) {
  if (sampleArt) return; // the sample build strips these @font-face declarations
  for (const weight of [400, 500, 700]) add(`/brand/fonts/t-sans-${weight}.woff2`, "font");
}

function canvas(slide: Extract<Slide, { layout: "canvas" }>, picture: boolean, add: Add) {
  const data = currentCanvas({ ...slide.data, elements: (slide.data.elements ?? []).filter(Boolean) });
  const render = data.pptxRender?.disabled ? undefined : data.pptxRender;
  const reference = !picture && !data.elements.some(isMovingMedia) && render?.referenceUrl;
  if (reference) add(reference);
  if (!picture && data.showBackground !== false) {
    const mode = data.backgroundMode ?? (data.backgroundVideoUrl ? "video" : data.backgroundHtmlCode ? "html" : "image");
    if (!reference) add(render?.backgroundUrl || (mode === "image" ? data.backgroundImageUrl : undefined));
    if (mode === "video") add(data.backgroundVideoUrl, "video");
  }
  if (reference) return;
  for (const el of data.elements) {
    if (el.hidden) continue;
    if (render && el.pptxLayer?.url) add(el.pptxLayer.url);
    else if (el.type === "image") add(el.imageUrl);
    else if (el.type === "video" && el.mediaUrl) {
      add(el.mediaUrl, "video");
      add(el.imageUrl); // poster
    } else if (el.type === "text" || el.type === "table" || el.type === "shape") {
      const brand = (style?: { fontFamily?: string }) => style?.fontFamily?.toLowerCase() === "t-sans";
      if (brand(el.style) || el.cellStyles?.some(row => row.some(brand)) ||
          el.textBox?.paragraphs.some(p => p.runs.some(run => brand(run.style)))) fonts(add);
    }
  }
}

function original(id: string, edits: Record<string, string> | undefined, add: Add) {
  const master = masters[id];
  if (!master) {
    for (const url of neutralPictures(id, ORIGINAL_BINDINGS[id].keys, edits)) add(url);
    return;
  }
  function visit(node: OriginalNode) {
    if (typeof node === "string") return;
    if (node.tag === "img") {
      const edit = node.slot ? edits?.[node.slot] : undefined;
      if (edit === "" || edit?.startsWith("data:image/")) return;
      add(uploadedMedia(edit) || node.attrs?.src);
    }
    node.children?.forEach(visit);
  }
  master.nodes.forEach(visit);
  for (const key of master.masks ?? []) add(iconUrl(key));
}

// Match HandoffStory's cover, quiz, illustrated lists and four-window grid.
function artwork(slide: Slide, add: Add) {
  const design = slide.design;
  if (!design) return;
  const juicy = design === "juicy";
  const art = (key: string) => add(artworkUrl(key));
  if (slide.layout === "anchor" && juicy) art("illus/day");
  if (slide.layout === "chapter" && design === "brand" && slide.data.imageUrl) art("logo-yellow");
  const quiz = slide.layout === "hero" && slide.data.quizCorrectIndex !== undefined;
  const image = (slide.layout === "hero" || slide.layout === "showcase") && slide.data.imageUrl;
  const count = (() => {
    switch (slide.layout) {
      case "hero": return slide.data.highlights?.filter(t => t?.trim()).length ?? 0;
      case "showcase": return slide.data.features?.filter(t => t?.trim()).length ?? 0;
      case "timeline": case "bento": return slide.data.items?.length ?? 0;
      case "columns": return slide.data.columns?.length ?? 0;
      case "kpi": return slide.data.metrics?.length ?? 0;
      case "summary": return slide.data.goals?.length ?? 0;
    }
  })();
  if (count === undefined) return;
  if (quiz) {
    if (!image) art(juicy ? "illus/rehearsal" : "spot/question");
  } else if (!count) {
    if (slide.designLayout === "section" && !image) {
      if (design === "brand") art("pattern-light");
    } else if (slide.designLayout === "poster") {
      if (!image) art(juicy ? "illus/hunter" : "pattern");
      if (!juicy) art("logo-violet");
    } else if (slide.designLayout !== "statement") {
      const text = "headline" in slide.data ? slide.data.headline ?? "" : "";
      if (!image) art(/связ|сим-карт|мобайл|безлимит|тариф|интернет/iu.test(text) ? "3d/sim-infinity" : designArt[design]);
      if (design === "brand" || (design === "bets" && !image)) art("logo-yellow");
    }
  } else if (juicy && count <= 4 && !image) {
    if (slide.layout === "bento" && slide.data.items.some(t => t?.imageUrl)) return;
    const rows = slide.designLayout === "list" || slide.layout === "timeline" || slide.layout === "showcase" ||
      (slide.designLayout !== "tiles" && slide.layout === "hero");
    const windows = count === 4 && (slide.layout === "hero" ? slide.data.highlights.every(t => t.length <= 32) :
      slide.layout === "bento" && slide.data.items.every((t, i) => t && !t.value && (!t.tag || t.tag === "0" + (i + 1)) &&
        (t.title?.length ?? 0) <= 32 && (t.detail?.length ?? 0) <= 65));
    if (rows || windows) ["illus/inbox", "illus/prep", "illus/portrait", "illus/guides"].slice(0, count).forEach(art);
  }
}

export function collectAssets(deck: PublicPresentationConfig): Asset[] {
  const assets = new Map<string, Asset>();
  const music = deck.curtain?.musicUrl;
  if (music && /^\/uploads\/[\w-]+\.mp3$/i.test(music)) assets.set(music, {url:music,kind:"audio",slides:[]});
  deck.slides.forEach((slide, index) => {
    if (!slide?.data) return;
    const add: Add = (value, kind = "image") => {
      const url = resource(value);
      if (!url) return;
      const item = assets.get(url);
      if (!item) assets.set(url, { url, kind, slides: [index], ...(kind === "font" && { family: "T-Sans" }) });
      else if (item.slides[item.slides.length - 1] !== index) item.slides.push(index);
    };
    const picture = slidePicture(slide);
    add(picture?.url);
    const handoff = slide.design && Object.hasOwn(designArt, slide.design) && slide.layout !== "interactive" &&
      slide.layout !== "canvas" && slide.layout !== "sandbox" && !(slide.layout === "showcase" && !slide.data.imageUrl &&
        (slide.data.mockupStats?.length || slide.data.mockupPoints?.length));
    if (handoff || (slide.layout === "interactive" && !slide.data.style?.font)) fonts(add);
    if (handoff) {
      if (slide.layout === "hero" && slide.data.quizCorrectIndex === undefined && slide.designLayout &&
          getOriginalLayout(slide.designLayout)?.packId === slide.design) {
        original(slide.designLayout, slide.data.templateValues, add);
        return;
      }
      artwork(slide, add);
    }
    switch (slide.layout) {
      case "canvas": canvas(slide, !!picture, add); break;
      case "hero": case "chapter": case "showcase": add(slide.data.imageUrl); break;
      case "quote": add(slide.data.avatarUrl); break;
      case "media": add(slide.data.imageUrl, !handoff && isVideoMediaUrl(slide.data.imageUrl) ? "video" : "image"); break;
      case "bento": slide.data.items?.forEach(item => add(item?.imageUrl)); break;
      case "gallery": slide.data.items?.slice(0, handoff ? undefined : 4).forEach(item => add(item?.url)); break;
      case "sandbox": {
        const { mode, mediaUrl, showContent } = slide.data;
        if (showContent !== false && (mode === "video" || mode === "image")) add(mediaUrl, mode);
        break;
      }
      case "interactive": {
        const style = slide.data.style;
        if (style?.background === "video") add(uploadedMedia(style.backgroundVideoUrl), "video");
        if (style?.side === "image") add(uploadedMedia(style.illustrationUrl) || artworkUrl(
          slide.design === "juicy" && slide.data.interactiveType !== "quiz-results" ? "illus/rehearsal" : "spot/question"));
        break;
      }
    }
  });
  return [...assets.values()];
}

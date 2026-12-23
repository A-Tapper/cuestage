import type { CanvasElement, CanvasSlideData, Slide } from "../types/deck.js";

// The keys are drawing cache tags, never access controls. Avoid storing a
// second copy of the user's text. Media paths are remapped by package import.
function tag(value: unknown): string {
  const json = JSON.stringify(value);
  let a = 5381,
    b = 0;
  for (let i = 0; i < json.length; i++) {
    a = Math.imul(a, 33) ^ json.charCodeAt(i);
    b = (Math.imul(b, 31) + json.charCodeAt(i)) | 0;
  }
  return json.length + "-" + (a >>> 0).toString(36) + "-" + (b >>> 0).toString(36);
}

export function inkKey(el: CanvasElement) {
  const { pptxLayer, id, name, x, y, zIndex, hidden, locked, groupId, imageUrl, ...ink } = el;
  return tag(ink);
}

export function backgroundKey(data: CanvasSlideData) {
  return tag([
    data.backgroundColor,
    data.backgroundMode,
    data.imageFit,
    data.mediaStyle,
    data.backgroundVideoUrl,
    data.backgroundHtmlCode,
    data.showBackground
  ]);
}

export function frameKey(data: CanvasSlideData) {
  return tag([
    backgroundKey(data),
    data.showHeadline && data.headline,
    data.elements.map((el) => [el.x, el.y, el.zIndex, el.hidden, inkKey(el), Boolean(el.imageUrl)])
  ]);
}

export function isMovingMedia(el: CanvasElement) {
  return (
    el.type === "video" ||
    el.type === "embed" ||
    el.type === "html" ||
    /\.gif(?:$|[?#])/i.test(el.imageUrl ?? "")
  );
}

export function attachReference(
  data: CanvasSlideData,
  source: NonNullable<CanvasSlideData["pptxRender"]>["source"],
  referenceUrl: string,
  backgroundUrl?: string
): CanvasSlideData {
  const imageSources = Object.fromEntries(
    data.elements.flatMap((el) => (el.imageUrl && !el.pptxLayer ? [[el.id, el.imageUrl]] : []))
  );
  return {
    ...data,
    pptxRender: {
      source,
      referenceUrl,
      backgroundUrl,
      imageSources,
      backgroundSource: data.backgroundImageUrl,
      frameKey: frameKey(data),
      backgroundKey: backgroundKey(data)
    }
  };
}

// Drop outdated images from saved data, shared decks and downloadable packages.
// The undo stack still owns the untouched version. Moving a layer preserves its ink.
export function currentCanvas(data: CanvasSlideData): CanvasSlideData {
  const render = data.pptxRender;
  if (!render) return data;
  const backgroundOK =
    render.backgroundKey === backgroundKey(data) && data.backgroundImageUrl === render.backgroundSource;
  let changed = false;
  const elements = data.elements.map((el) => {
    const layer = el.pptxLayer;
    if (!layer || (layer.sourceUrl === el.imageUrl && layer.key === inkKey(el) && !isMovingMedia(el)))
      return el;
    changed = true;
    const { pptxLayer, ...rest } = el;
    return rest;
  });
  const referenceOK =
    !changed &&
    backgroundOK &&
    (!render.referenceUrl ||
      (render.frameKey === frameKey(data) &&
        data.elements.every((el) => el.pptxLayer || render.imageSources?.[el.id] === el.imageUrl)));
  if (!changed && referenceOK && backgroundOK) return data;
  return {
    ...data,
    elements,
    pptxRender: {
      ...render,
      referenceUrl: referenceOK ? render.referenceUrl : undefined,
      imageSources: referenceOK ? render.imageSources : undefined,
      backgroundUrl: backgroundOK ? render.backgroundUrl : undefined,
      backgroundSource: backgroundOK ? render.backgroundSource : undefined
    }
  };
}

export function currentSlide(slide: Slide): Slide {
  if (slide.layout !== "canvas" || !slide.data.pptxRender) return slide;
  const data = currentCanvas(slide.data);
  return data === slide.data ? slide : { ...slide, data };
}

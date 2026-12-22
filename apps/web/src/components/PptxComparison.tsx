import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PptxPreviewSlide } from "@annual/shared";
import { CanvasSlideLayout } from "../slides/layouts/CanvasSlideLayout";
import { captureStyles, frameImage, prepareMarkup, width, height } from "../exports/capture";

type Canvas = PptxPreviewSlide["canvasSlide"];
type Comparison = { mask: string; changed: number };

async function capture(stage: HTMLElement) {
  const cache = new Map<string, Promise<string>>();
  const copy = stage.cloneNode(true) as HTMLElement;
  copy.style.transform = "none";
  const css = await captureStyles(cache);
  await document.fonts.ready;
  await prepareMarkup(copy, cache, false);
  return frameImage(copy, css, 1);
}

async function compare(stage: HTMLElement, reference: string, slide: Canvas): Promise<Comparison> {
  const surface = document.createElement("canvas");
  surface.width = width;
  surface.height = height;
  const ctx = surface.getContext("2d", { willReadFrequently: false })!;
  async function pixels(url: string) {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(width / img.naturalWidth, height / img.naturalHeight);
    const w = img.naturalWidth * scale,
      h = img.naturalHeight * scale;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, (width - w) / 2, (height - h) / 2, w, h);
    return ctx.getImageData(0, 0, width, height).data;
  }
  const a = await pixels(reference);
  const elements = slide.data.elements
    .filter((el) => !el.hidden)
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
  const render = slide.data.pptxRender;
  let b: Uint8ClampedArray;
  if (
    render?.backgroundUrl &&
    !render.disabled &&
    elements.every((el) => el.pptxLayer) &&
    !slide.data.showHeadline
  ) {
    // Match the browser compositor at native resolution. A software canvas
    // requested with willReadFrequently rounds translucent edges differently.
    const images = await Promise.all(
      [render.backgroundUrl, ...elements.map((el) => el.pptxLayer!.url)].map(async (url) => {
        const img = new Image();
        img.src = url;
        await img.decode();
        return img;
      })
    );
    ctx.fillStyle = slide.data.backgroundColor || "#fff";
    ctx.fillRect(0, 0, width, height);
    const bg = images[0];
    ctx.drawImage(bg, Math.round((width - bg.naturalWidth) / 2), Math.round((height - bg.naturalHeight) / 2));
    elements.forEach((el, i) => {
      const layer = el.pptxLayer!;
      ctx.drawImage(
        images[i + 1],
        Math.round(el.x + layer.dx),
        Math.round(el.y + layer.dy),
        layer.w,
        layer.h
      );
    });
    b = ctx.getImageData(0, 0, width, height).data;
  } else {
    b = await pixels(await capture(stage));
  }
  let changed = 0;
  const mask = ctx.createImageData(width, height);
  for (let i = 0; i < a.length; i += 4) {
    const delta = Math.max(
      Math.abs(a[i] - b[i]),
      Math.abs(a[i + 1] - b[i + 1]),
      Math.abs(a[i + 2] - b[i + 2])
    );
    if (!delta) continue;
    changed++;
    mask.data[i] = 255;
    mask.data[i + 2] = 72;
    mask.data[i + 3] = Math.min(245, 70 + delta * 3);
  }
  ctx.putImageData(mask, 0, 0);
  return { changed, mask: surface.toDataURL() };
}

export function PptxComparison({ slide, reference }: { slide: Canvas; reference?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  const [mode, setMode] = useState<"layers" | "original" | "diff">("layers");
  const [result, setResult] = useState<Comparison | "error">();
  const render = slide.data.pptxRender;
  // Always compare the independently rendered layers, never the flattened
  // first frame with itself. No screen captures or pixel data leave the page.
  const layers = render
    ? { ...slide, data: { ...slide.data, pptxRender: { ...render, referenceUrl: undefined } } }
    : slide;
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setResult(undefined);
    if (!reference || !stage.current) return;
    let active = true;
    compare(stage.current, reference, slide).then(
      (value) => {
        if (active) setResult(value);
      },
      () => {
        if (active) setResult("error");
      }
    );
    return () => {
      active = false;
    };
  }, [slide, reference]);
  return (
    <div className="space-y-2">
      {reference && (
        <div className="flex flex-wrap gap-3">
          {(["original", "layers", "diff"] as const).map((id, i) => (
            <button
              type="button"
              key={id}
              disabled={id === "diff" && (!result || result === "error")}
              aria-pressed={mode === id}
              className="min-h-9 px-2 rounded-lg disabled:opacity-40 aria-pressed:text-amber-300 hover:underline"
              onClick={() => setMode(id)}
            >
              {["Эталон", "Отдельные слои", "Различия"][i]}
            </button>
          ))}
        </div>
      )}
      <div ref={box} className="relative w-full aspect-video overflow-hidden bg-white">
        <div
          ref={stage}
          className="stage-surface-root pointer-events-none"
          style={{
            display: "flex",
            width,
            height,
            transformOrigin: "top left",
            transform: "scale(" + scale + ")"
          }}
        >
          <CanvasSlideLayout slide={layers} />
        </div>
        {mode === "original" && reference && (
          <img
            className="absolute inset-0 w-full h-full object-contain bg-white"
            src={reference}
            alt="Эталон"
          />
        )}
        {mode === "diff" && result && result !== "error" && (
          <img
            className="absolute inset-0 w-full h-full"
            src={result.mask}
            alt="Отличающиеся пиксели выделены красным"
          />
        )}
      </div>
      {reference && (
        <p className="text-slate-300" role="status">
          {!result
            ? "Сравниваем слои с эталоном…"
            : result === "error"
              ? "Сравнение недоступно. Проверьте слайд визуально."
              : "Слои и эталон при 1280 × 720 · различаются " +
                result.changed.toLocaleString("ru-RU") +
                " из 921 600 пикселей."}
        </p>
      )}
    </div>
  );
}

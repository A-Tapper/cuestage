import { useMemo, useState } from "react";
import type { CanvasElementStyle, PptxPreviewSlide } from "@annual/shared";
import { attachReference, currentCanvas, isMovingMedia } from "@annual/shared";
import { PptxComparison } from "./PptxComparison";
import { ImageUploader } from "./ImageUploader";

type Preview = PptxPreviewSlide;
type Canvas = Preview["canvasSlide"];

function mapFonts(slide: Canvas, visit: (style: CanvasElementStyle) => void) {
  for (const el of slide.data.elements) {
    if (el.style) visit(el.style);
    el.textBox?.paragraphs.forEach((p) => p.runs.forEach((r) => visit(r.style)));
    el.cellStyles?.forEach((row) => row.forEach(visit));
  }
}

// document.fonts.check also succeeds for unknown system families. Compare
// against two distinct fallbacks to catch local fonts unavailable in this browser.
function available(name: string) {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return false;
  function width(font: string) {
    ctx!.font = "48px " + font;
    return ctx!.measureText("Wim01ИЖ.,@").width;
  }
  return ["monospace", "serif"].some((base) => width(JSON.stringify(name) + "," + base) !== width(base));
}

export function useCanvasReview(slides: Preview[]) {
  const [fonts, setFonts] = useState(new Map<string, string>());
  const [accepted, setAccepted] = useState("");
  const names = new Set<string>();
  slides.forEach((p) =>
    mapFonts(p.canvasSlide, (s) => {
      if (s.fontFamily) names.add(s.fontFamily);
    })
  );
  const key = JSON.stringify([...names].sort());
  const missing = useMemo(() => (JSON.parse(key) as string[]).filter((n) => !available(n)), [key]);
  const options = useMemo(
    () => ["Arial", "Calibri", "Verdana", "Georgia", "Times New Roman", "Courier New"].filter(available),
    []
  );
  const media = slides.some((p) => p.canvasIssues?.some((i) => i.media));
  const warnings = slides.filter((p) => p.canvasIssues?.some((i) => !i.media));
  const review = JSON.stringify(warnings.map((p) => p.index));
  const blocked = media || missing.some((n) => !fonts.get(n)) || (warnings.length > 0 && accepted !== review);
  function substitute(slide: Canvas) {
    if (!fonts.size) return { ...slide, data: currentCanvas(slide.data) };
    const copy = structuredClone(slide);
    mapFonts(copy, (s) => {
      const replacement = s.fontFamily && fonts.get(s.fontFamily);
      if (replacement) s.fontFamily = replacement === "system" ? undefined : replacement;
    });
    copy.data = currentCanvas(copy.data);
    return copy;
  }
  return {
    blocked,
    substitute,
    reset() {
      setFonts(new Map());
      setAccepted("");
    },
    controls: slides.length > 0 && (
      <div className="text-xs text-slate-300 space-y-2">
        {missing.length > 0 && (
          <div className="space-y-2">
            <p>
              Эти шрифты недоступны в браузере. Установите их и откройте файл заново или выберите замену для
              выбранных слайдов.
            </p>
            {missing.map((name) => (
              <label key={name} className="flex items-center gap-2 text-amber-200">
                {name}
                <select
                  className="min-h-9 rounded-lg border px-2 py-1"
                  value={fonts.get(name) || ""}
                  onChange={(e) => setFonts(new Map(fonts).set(name, e.target.value))}
                >
                  <option value="">Выберите замену</option>
                  {options.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                  <option value="system">Системный без засечек</option>
                </select>
              </label>
            ))}
          </div>
        )}
        {media && (
          <p className="text-amber-200">
            Добавьте недостающие файлы у соответствующих слайдов, смените формат или снимите отметку.
          </p>
        )}
        {warnings.length > 0 && (
          <label className="flex items-center gap-2 min-h-9 text-amber-200">
            <input
              type="checkbox"
              checked={accepted === review}
              onChange={(e) => setAccepted(e.target.checked ? review : "")}
            />
            Принимаю перечисленные отличия на слайдах {warnings.map((p) => p.index + 1).join(", ")}
          </label>
        )}
      </div>
    )
  };
}

export function PptxCanvasReview({
  preview,
  substitute,
  authHeaders,
  onRepair
}: {
  preview: Preview;
  substitute: (slide: Canvas) => Canvas;
  authHeaders: Record<string, string>;
  onRepair: (change: (p: Preview) => Preview) => void;
}) {
  const [open, setOpen] = useState(false);
  const slide = useMemo(() => substitute(preview.canvasSlide), [preview.canvasSlide, substitute]);
  const render = slide.data.pptxRender;
  const reference =
    preview.canvasSlide.data.pptxRender?.referenceUrl ?? preview.exactSlide?.data.backgroundImageUrl;
  const [adding, setAdding] = useState(false);
  const count = slide.data.elements.filter((el) => el.pptxLayer).length;
  const live = slide.data.elements.some(isMovingMedia);
  const active = !!render?.referenceUrl && !render.disabled && !live;
  return (
    <div className="basis-full min-w-0 text-xs space-y-2">
      <div className="text-slate-300">
        {reference ? (
          <>
            {render?.source ?? "Копия"} ·{" "}
            {count
              ? "Раздельных слоёв — " + count
              : "Только снимок слайда. После правки весь слайд отрисует CoreStudio."}
            {live && " Для воспроизведения медиа используются отдельные объекты."}
            {render?.referenceUrl && !live && (
              <label className="block mt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => {
                    const disabled = !e.target.checked;
                    onRepair((p) => ({
                      ...p,
                      canvasSlide: {
                        ...p.canvasSlide,
                        data: {
                          ...p.canvasSlide.data,
                          pptxRender: { ...p.canvasSlide.data.pptxRender!, disabled }
                        }
                      }
                    }));
                  }}
                />{" "}
                Сохранять вид оригинала
              </label>
            )}
          </>
        ) : (
          "Нет эталона. Для сравнения добавьте PNG слайда или загрузите копию со слоями PowerPoint."
        )}
      </div>
      {preview.canvasIssues?.map(({ message, elementId, media }, i) => (
        <div className="text-amber-200" key={elementId ?? i}>
          {message}
          {media && elementId && (
            <ImageUploader
              authHeaders={authHeaders}
              uploadOnly
              acceptVideo={media === "video"}
              label={media === "video" ? "Добавить видео" : "Добавить изображение"}
              onChangeUrl={(url) => {
                if (!url) return;
                onRepair((p) => {
                  const data = { ...p.canvasSlide.data };
                  if (elementId === "background") data.backgroundImageUrl = url;
                  else
                    data.elements = data.elements.map((el) =>
                      el.id !== elementId
                        ? el
                        : media === "video"
                          ? { ...el, mediaUrl: url }
                          : { ...el, imageUrl: url }
                    );
                  return {
                    ...p,
                    canvasSlide: { ...p.canvasSlide, data },
                    canvasIssues: p.canvasIssues?.filter((x) => x.elementId !== elementId)
                  };
                });
              }}
            />
          )}
        </div>
      ))}
      <button
        type="button"
        className="min-h-9 text-amber-300 hover:underline"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Скрыть слайд" : "Посмотреть слайд"}
      </button>
      {render?.source !== "PowerPoint" && (
        <button
          type="button"
          className="ml-3 min-h-9 text-slate-200 hover:underline"
          onClick={() => setAdding(!adding)}
        >
          {adding ? "Отмена" : "Добавить эталон PNG"}
        </button>
      )}
      {adding && (
        <ImageUploader
          uploadOnly
          pngOnly
          authHeaders={authHeaders}
          label={"PNG слайда " + (preview.index + 1) + " из PowerPoint"}
          onChangeUrl={(url) => {
            if (!url) return;
            onRepair((p) => ({
              ...p,
              canvasSlide: { ...p.canvasSlide, data: attachReference(p.canvasSlide.data, "PNG", url) }
            }));
            setAdding(false);
            setOpen(true);
          }}
        />
      )}
      {open && <PptxComparison slide={slide} reference={reference} />}
    </div>
  );
}

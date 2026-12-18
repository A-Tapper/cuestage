import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import type { CanvasElement, Slide } from "@annual/shared";
import { getImageFitClass } from "./imageFitClass";

interface CanvasSlideLayoutProps {
  slide: Extract<Slide, { layout: "canvas" }>;
  interactive?: boolean;
  selectedElementId?: string | null;
  onSelectElement?: (elementId: string | null) => void;
  onUpdateElement?: (elementId: string, patch: Partial<CanvasElement>) => void;
}

export function CanvasSlideLayout({
  slide,
  interactive = false,
  selectedElementId,
  onSelectElement,
  onUpdateElement
}: CanvasSlideLayoutProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const {
    backgroundColor,
    backgroundMode,
    backgroundImageUrl,
    backgroundVideoUrl,
    backgroundHtmlCode,
    imageFit,
    showBackground,
    showHeadline,
    headline,
    elements
  } = slide.data;

  const resolvedBgMode =
    backgroundMode ?? (backgroundVideoUrl ? "video" : backgroundHtmlCode ? "html" : "image");
  const resolvedShowBg = showBackground !== false;
  const resolvedFit = imageFit ?? "contain";

  const sorted = [...elements]
    .filter((el) => !el.hidden)
    .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

  const startDrag = (
    e: ReactPointerEvent<HTMLElement>,
    el: CanvasElement,
    mode: "move" | "resize"
  ) => {
    if (!interactive || !onUpdateElement) return;
    e.stopPropagation();
    e.preventDefault();
    onSelectElement?.(el.id);

    const container = rootRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const scaleX = rect.width > 0 ? 1280 / rect.width : 1;
    const scaleY = rect.height > 0 ? 720 / rect.height : 1;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origX = el.x;
    const origY = el.y;
    const origW = el.w;
    const origH = el.h;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startClientX) * scaleX;
      const dy = (ev.clientY - startClientY) * scaleY;
      if (mode === "move") {
        onUpdateElement(el.id, {
          x: Math.round(Math.max(-200, Math.min(1240, origX + dx))),
          y: Math.round(Math.max(-120, Math.min(680, origY + dy)))
        });
      } else {
        onUpdateElement(el.id, {
          w: Math.round(Math.max(36, Math.min(1280, origW + dx))),
          h: Math.round(Math.max(24, Math.min(720, origH + dy)))
        });
      }
    };

    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  return (
    <div
      ref={rootRef}
      onPointerDown={() => {
        if (interactive) onSelectElement?.(null);
      }}
      className="relative w-full h-full overflow-hidden flex-1"
      style={{ backgroundColor: backgroundColor || undefined }}
    >
      {resolvedShowBg && resolvedBgMode === "image" && backgroundImageUrl && (
        <img
          src={backgroundImageUrl}
          alt={headline || "Фон слайда"}
          draggable={false}
          style={{ objectFit: resolvedFit }}
          className={`absolute inset-0 w-full h-full ${getImageFitClass(resolvedFit)} pointer-events-none`}
        />
      )}

      {resolvedShowBg && resolvedBgMode === "video" && backgroundVideoUrl && (
        <video
          key={backgroundVideoUrl}
          src={backgroundVideoUrl}
          autoPlay
          loop
          muted
          playsInline
          style={{ objectFit: resolvedFit }}
          className={`absolute inset-0 w-full h-full bg-black ${getImageFitClass(resolvedFit)} pointer-events-none`}
        />
      )}

      {resolvedShowBg && resolvedBgMode === "html" && backgroundHtmlCode && (
        <iframe
          sandbox=""
          srcDoc={backgroundHtmlCode}
          title={headline || "HTML-фон"}
          className="absolute inset-0 w-full h-full border-0 bg-transparent"
          style={{ pointerEvents: interactive ? "none" : "auto" }}
        />
      )}

      {Boolean(showHeadline) && Boolean(headline?.trim()) && (
        <div className="absolute top-6 left-10 right-10 z-20 pointer-events-none">
          <h2 className="text-[36px] font-black tracking-tight leading-tight st-text drop-shadow-sm">
            {headline}
          </h2>
        </div>
      )}

      {sorted.map((el) => {
        const isSelected = interactive && selectedElementId === el.id;
        const st = el.style ?? {};
        const alignClass =
          st.align === "center"
            ? "text-center justify-center"
            : st.align === "right"
              ? "text-right justify-end"
              : "text-left justify-start";

        return (
          <div
            key={el.id}
            onPointerDown={(e) => startDrag(e, el, "move")}
            className={`absolute overflow-hidden ${
              interactive ? "cursor-move select-none" : ""
            } ${isSelected ? "ring-2 ring-amber-400 shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" : ""}`}
            style={{
              left: el.x,
              top: el.y,
              width: el.w,
              height: el.h,
              zIndex: el.zIndex ?? 1,
              backgroundColor: st.backgroundColor || undefined,
              borderColor: st.borderColor || undefined,
              borderWidth: st.borderWidth ? `${st.borderWidth}px` : undefined,
              borderStyle: st.borderWidth ? "solid" : undefined,
              borderRadius: st.borderRadius !== undefined ? `${st.borderRadius}px` : undefined,
              opacity: st.opacity ?? 1
            }}
          >
            {(el.type === "text" || el.type === "shape") && (
              <div
                className={`w-full h-full px-3 py-2 flex items-start whitespace-pre-line leading-snug ${alignClass}`}
                style={{
                  color: st.color || "var(--st-text)",
                  fontSize: `${st.fontSize ?? 24}px`,
                  fontWeight:
                    st.fontWeight === "black" ? 900 : st.fontWeight === "bold" ? 700 : 400,
                  fontStyle: st.fontStyle === "italic" ? "italic" : "normal"
                }}
              >
                {el.content || ""}
              </div>
            )}

            {el.type === "image" &&
              (el.imageUrl ? (
                <img
                  src={el.imageUrl}
                  alt=""
                  draggable={false}
                  style={{ objectFit: el.imageFit ?? "contain" }}
                  className={`w-full h-full ${getImageFitClass(el.imageFit ?? "contain")}`}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs st-muted border border-dashed st-border">
                  Выберите изображение
                </div>
              ))}

            {el.type === "video" &&
              (el.mediaUrl ? (
                <video
                  key={el.mediaUrl}
                  src={el.mediaUrl}
                  autoPlay
                  loop
                  muted
                  playsInline
                  style={{ objectFit: el.imageFit ?? "contain" }}
                  className={`w-full h-full bg-black ${getImageFitClass(el.imageFit ?? "contain")}`}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs st-muted border border-dashed st-border">
                  Загрузите видео (MP4/WebM)
                </div>
              ))}

            {el.type === "html" &&
              (el.htmlCode ? (
                <iframe
                  sandbox=""
                  srcDoc={el.htmlCode}
                  title="HTML-блок"
                  className="w-full h-full border-0 bg-transparent"
                  style={{ pointerEvents: interactive ? "none" : "auto" }}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs st-muted border border-dashed st-border">
                  Вставьте HTML-код
                </div>
              ))}

            {el.type === "embed" &&
              (el.embedUrl ? (
                <iframe
                  src={el.embedUrl}
                  title="Встроенный фрейм"
                  allow="fullscreen"
                  className="w-full h-full border-0 bg-white"
                  style={{ pointerEvents: interactive ? "none" : "auto" }}
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-xs st-muted border border-dashed st-border">
                  Укажите URL iframe
                </div>
              ))}

            {el.type === "table" && el.rows && (
              <div className="w-full h-full overflow-hidden">
                <table className="w-full h-full border-collapse text-left">
                  <tbody>
                    {el.rows.map((row, rIdx) => (
                      <tr
                        key={rIdx}
                        className={rIdx === 0 ? "font-bold" : ""}
                        style={{
                          backgroundColor: rIdx === 0 ? "rgba(255,255,255,0.08)" : undefined
                        }}
                      >
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className="border px-2.5 py-1.5 align-middle whitespace-pre-line"
                            style={{
                              borderColor: st.borderColor || "var(--st-border)",
                              color: st.color || "var(--st-text)",
                              fontSize: `${st.fontSize ?? 16}px`
                            }}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {isSelected && (
              <div
                onPointerDown={(e) => startDrag(e, el, "resize")}
                title="Потяните, чтобы изменить размер"
                className="absolute bottom-0 right-0 w-4 h-4 bg-amber-400 border border-slate-950 rounded-tl cursor-nwse-resize z-50"
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

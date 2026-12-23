import { currentCanvas, isMovingMedia } from "@annual/shared";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { CanvasElement, Slide } from "@annual/shared";
import { StyledMedia } from "./StyledMedia";
import { embedSrc, EMBED_SANDBOX } from "../embed";
import { CanvasText, patchCanvasText, textStyle } from "./CanvasText";
import { CanvasChart } from "./CanvasChart";
import { slidePicture } from "../../design-system/stageAppearance";

interface CanvasSlideLayoutProps {
  slide: Extract<Slide, { layout: "canvas" }>;
  interactive?: boolean;
  selectedElementId?: string | null;
  onSelectElement?: (elementId: string | null) => void;
  onUpdateElement?: (elementId: string, patch: Partial<CanvasElement>) => void;
  onDeleteElement?: (elementId: string) => void;
  onDuplicateElement?: (elementId: string) => void;
}

interface SnapGuide {
  axis: "x" | "y";
  pos: number;
}

const SNAP_THRESHOLD = 8;

export function CanvasSlideLayout({
  slide,
  interactive = false,
  selectedElementId,
  onSelectElement,
  onUpdateElement,
  onDeleteElement,
  onDuplicateElement
}: CanvasSlideLayoutProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [guides, setGuides] = useState<SnapGuide[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  const data = useMemo(
    () => currentCanvas({ ...slide.data, elements: slide.data.elements.filter(Boolean) }),
    [slide.data]
  );
  const [unavailable, setUnavailable] = useState<Set<string>>(new Set());
  const failed = (url: string) => setUnavailable((prev) => new Set(prev).add(url));
  const usable = (url?: string) => (url && !unavailable.has(url) ? url : undefined);
  const picture = slidePicture(slide);
  const render = data.pptxRender?.disabled ? undefined : data.pptxRender;
  // Hit targets and selection handles remain live above the static first frame.
  // Never cover playing media or an active text editor with that frame.
  const reference =
    !picture && !editingId && !data.elements.some(isMovingMedia) ? usable(render?.referenceUrl) : undefined;
  const cleanBackground = usable(render?.backgroundUrl);

  const {
    backgroundColor,
    backgroundMode,
    backgroundImageUrl,
    backgroundVideoUrl,
    backgroundHtmlCode,
    imageFit,
    mediaStyle,
    backgroundVideoOptions,
    allowBackgroundScripts,
    showBackground,
    showHeadline,
    headline,
    elements
  } = data;

  const resolvedBgMode =
    backgroundMode ?? (backgroundVideoUrl ? "video" : backgroundHtmlCode ? "html" : "image");
  const resolvedShowBg = !picture && showBackground !== false;
  const resolvedFit = imageFit ?? "contain";

  const visibleElements = elements.filter((el) => !el.hidden);
  const sorted = [...visibleElements].sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));

  useEffect(() => {
    if (!interactive || !selectedElementId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        editingId ||
        (target instanceof Element &&
          target.closest("input,textarea,select,[contenteditable=true],dialog")) ||
        document.querySelector("dialog[open]")
      ) {
        return;
      }
      const selected = elements.find((el) => el.id === selectedElementId);
      if (!selected) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "d") {
        if (onDuplicateElement) {
          e.preventDefault();
          onDuplicateElement(selected.id);
        }
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && onDeleteElement) {
        e.preventDefault();
        onDeleteElement(selected.id);
        return;
      }
      const step = e.shiftKey ? 16 : 2;
      if (e.key === "ArrowLeft" && onUpdateElement) {
        e.preventDefault();
        onUpdateElement(selected.id, { x: Math.max(-200, selected.x - step) });
      } else if (e.key === "ArrowRight" && onUpdateElement) {
        e.preventDefault();
        onUpdateElement(selected.id, { x: Math.min(1240, selected.x + step) });
      } else if (e.key === "ArrowUp" && onUpdateElement) {
        e.preventDefault();
        onUpdateElement(selected.id, { y: Math.max(-120, selected.y - step) });
      } else if (e.key === "ArrowDown" && onUpdateElement) {
        e.preventDefault();
        onUpdateElement(selected.id, { y: Math.min(680, selected.y + step) });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    interactive,
    selectedElementId,
    editingId,
    elements,
    onUpdateElement,
    onDeleteElement,
    onDuplicateElement
  ]);

  const startDrag = (e: ReactPointerEvent<HTMLElement>, el: CanvasElement, mode: "move" | "resize") => {
    if (!interactive || !onUpdateElement || editingId === el.id || !e.isPrimary || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelectElement?.(el.id);

    const container = rootRef.current;
    if (!container) return;
    const { currentTarget, pointerId } = e;
    currentTarget.setPointerCapture(pointerId);
    const rect = container.getBoundingClientRect();
    // A framed slide has padding and optional rails inside the 1280×720 stage.
    const scaleX = rect.width > 0 ? container.offsetWidth / rect.width : 1;
    const scaleY = rect.height > 0 ? container.offsetHeight / rect.height : 1;

    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origX = el.x;
    const origY = el.y;
    const origW = el.w;
    const origH = el.h;

    const otherXTargets = [0, 640, 1280];
    const otherYTargets = [0, 360, 720];
    for (const other of visibleElements) {
      if (other.id === el.id) continue;
      otherXTargets.push(other.x, other.x + other.w / 2, other.x + other.w);
      otherYTargets.push(other.y, other.y + other.h / 2, other.y + other.h);
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = (ev.clientX - startClientX) * scaleX;
      const dy = (ev.clientY - startClientY) * scaleY;
      if (mode === "move") {
        let nextX = Math.round(Math.max(-200, Math.min(1240, origX + dx)));
        let nextY = Math.round(Math.max(-120, Math.min(680, origY + dy)));
        const nextGuides: SnapGuide[] = [];

        if (!ev.altKey) {
          const xAnchors: Array<[number, number]> = [
            [nextX, 0],
            [nextX + origW / 2, origW / 2],
            [nextX + origW, origW]
          ];
          for (const target of otherXTargets) {
            let snapped = false;
            for (const [val, offset] of xAnchors) {
              if (Math.abs(val - target) <= SNAP_THRESHOLD) {
                nextX = Math.round(target - offset);
                nextGuides.push({ axis: "x", pos: target });
                snapped = true;
                break;
              }
            }
            if (snapped) break;
          }

          const yAnchors: Array<[number, number]> = [
            [nextY, 0],
            [nextY + origH / 2, origH / 2],
            [nextY + origH, origH]
          ];
          for (const target of otherYTargets) {
            let snapped = false;
            for (const [val, offset] of yAnchors) {
              if (Math.abs(val - target) <= SNAP_THRESHOLD) {
                nextY = Math.round(target - offset);
                nextGuides.push({ axis: "y", pos: target });
                snapped = true;
                break;
              }
            }
            if (snapped) break;
          }
        }
        setGuides(nextGuides);
        onUpdateElement(el.id, { x: nextX, y: nextY });
      } else {
        setGuides([]);
        onUpdateElement(el.id, {
          w: Math.round(Math.max(36, Math.min(1280, origW + dx))),
          h: Math.round(Math.max(24, Math.min(720, origH + dy)))
        });
      }
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      setGuides([]);
      currentTarget.removeEventListener("pointermove", onMove);
      currentTarget.removeEventListener("lostpointercapture", onUp);
    };

    currentTarget.addEventListener("pointermove", onMove);
    currentTarget.addEventListener("lostpointercapture", onUp);
  };

  return (
    <div
      ref={rootRef}
      onPointerDown={() => {
        if (interactive) {
          setEditingId(null);
          onSelectElement?.(null);
        }
      }}
      className="relative w-full h-full overflow-hidden flex-1"
      style={{ background: picture ? undefined : backgroundColor || undefined }}
    >
      {reference ? (
        <img
          src={reference}
          data-pptx-reference={render?.source}
          alt={headline || "Исходный слайд"}
          onError={() => failed(reference)}
          draggable={false}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none"
        />
      ) : cleanBackground && resolvedShowBg ? (
        <img
          src={cleanBackground}
          alt=""
          draggable={false}
          onError={() => failed(cleanBackground)}
          className="absolute inset-0 w-full h-full object-contain pointer-events-none"
        />
      ) : (
        resolvedShowBg &&
        resolvedBgMode === "image" &&
        backgroundImageUrl && (
          <StyledMedia
            kind="image"
            src={backgroundImageUrl}
            alt={headline || "Фон слайда"}
            fit={resolvedFit}
            mediaStyle={mediaStyle}
            className="absolute inset-0 w-full h-full"
            pointerEventsNone
          />
        )
      )}

      {resolvedShowBg && resolvedBgMode === "video" && backgroundVideoUrl && (
        <StyledMedia
          kind="video"
          src={backgroundVideoUrl}
          fit={resolvedFit}
          mediaStyle={mediaStyle}
          videoOptions={backgroundVideoOptions}
          slideId={slide.id}
          syncPlayback
          className="absolute inset-0 w-full h-full"
          pointerEventsNone={interactive}
        />
      )}

      {resolvedShowBg && resolvedBgMode === "html" && backgroundHtmlCode && (
        <iframe
          sandbox={allowBackgroundScripts ? "allow-scripts" : ""}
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
        const isEditing = interactive && editingId === el.id;
        const layer =
          !reference && render && !isEditing && usable(el.pptxLayer?.url) ? el.pptxLayer : undefined;
        const bitmap = !!reference || !!layer;
        const st = bitmap ? {} : (el.style ?? {});
        const crop = el.crop;
        const cropWidth = crop ? Math.max(0.001, 1 - crop.left - crop.right) : 1;
        const cropHeight = crop ? Math.max(0.001, 1 - crop.top - crop.bottom) : 1;
        const cropStyle = crop
          ? {
              position: "absolute" as const,
              width: 100 / cropWidth + "%",
              height: 100 / cropHeight + "%",
              maxWidth: "none",
              maxHeight: "none",
              left: (-crop.left * 100) / cropWidth + "%",
              top: (-crop.top * 100) / cropHeight + "%"
            }
          : undefined;
        const line = el.geometry === "line";
        const alignClass =
          st.align === "center"
            ? "text-center justify-center"
            : st.align === "right"
              ? "text-right justify-end"
              : "text-left justify-start";

        return (
          <div
            key={el.id}
            data-canvas-el={el.id}
            onPointerDown={(e) => startDrag(e, el, "move")}
            onDoubleClick={(e) => {
              if (!interactive || (el.type !== "text" && el.type !== "shape")) return;
              e.stopPropagation();
              onSelectElement?.(el.id);
              setEditingId(el.id);
            }}
            className={`absolute overflow-hidden ${
              interactive ? "cursor-move select-none" : ""
            } ${isSelected ? "ring-2 ring-amber-400 shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" : ""}`}
            style={{
              touchAction: interactive && editingId !== el.id ? "none" : undefined,
              left: el.x,
              top: el.y,
              width: el.w,
              height: el.h,
              transform:
                !bitmap && (el.rotation || el.flipH || el.flipV)
                  ? "rotate(" +
                    (el.rotation || 0) +
                    "deg) scale(" +
                    (el.flipH ? -1 : 1) +
                    "," +
                    (el.flipV ? -1 : 1) +
                    ")"
                  : undefined,
              overflow: bitmap || el.textBox || line ? "visible" : "hidden",
              clipPath: bitmap
                ? undefined
                : el.geometry === "triangle"
                  ? "polygon(50% 0,100% 100%,0 100%)"
                  : el.geometry === "diamond"
                    ? "polygon(50% 0,100% 50%,50% 100%,0 50%)"
                    : undefined,
              zIndex: el.zIndex ?? 1,
              background: st.backgroundColor || undefined,
              borderColor: st.borderColor || undefined,
              borderWidth: !line && st.borderWidth ? `${st.borderWidth}px` : undefined,
              borderStyle: st.borderWidth ? "solid" : undefined,
              borderRadius:
                !bitmap && el.geometry === "ellipse"
                  ? "50%"
                  : st.borderRadius !== undefined
                    ? `${st.borderRadius}px`
                    : undefined,
              opacity: st.opacity ?? 1
            }}
          >
            {layer && (
              <img
                src={layer.url}
                data-pptx-layer=""
                alt={el.content || el.name || ""}
                onError={() => failed(layer.url)}
                draggable={false}
                className="absolute max-w-none pointer-events-none"
                style={{
                  left: layer.dx,
                  top: layer.dy,
                  width: layer.w,
                  height: layer.h,
                  maxWidth: "none",
                  maxHeight: "none"
                }}
              />
            )}
            {!bitmap && (
              <>
                {line && (
                  <svg className="absolute inset-0 overflow-visible" width={el.w} height={el.h}>
                    <line
                      x2={el.w}
                      y2={el.h}
                      stroke={st.borderColor || "#000"}
                      strokeWidth={st.borderWidth || 1}
                    />
                  </svg>
                )}
                {(el.type === "text" || el.type === "shape") &&
                  (isEditing ? (
                    <textarea
                      autoFocus
                      value={el.content || ""}
                      onChange={(e) => onUpdateElement?.(el.id, patchCanvasText(el, e.target.value))}
                      onBlur={() => setEditingId(null)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      className={`w-full h-full px-3 py-2 bg-transparent resize-none outline-none leading-snug ${alignClass}`}
                      style={{
                        fontFamily: st.fontFamily,
                        padding: el.textBox?.padding.map((n) => n + "px").join(" "),
                        color: st.color || "var(--st-text)",
                        fontSize: `${st.fontSize ?? 24}px`,
                        fontWeight: st.fontWeight === "black" ? 900 : st.fontWeight === "bold" ? 700 : 400,
                        fontStyle: st.fontStyle === "italic" ? "italic" : "normal"
                      }}
                    />
                  ) : el.textBox ? (
                    <CanvasText element={el} />
                  ) : (
                    <div
                      className={`w-full h-full px-3 py-2 flex items-start whitespace-pre-line leading-snug ${alignClass}`}
                      style={{
                        color: st.color || "var(--st-text)",
                        fontSize: `${st.fontSize ?? 24}px`,
                        fontWeight: st.fontWeight === "black" ? 900 : st.fontWeight === "bold" ? 700 : 400,
                        fontStyle: st.fontStyle === "italic" ? "italic" : "normal"
                      }}
                    >
                      {el.content || ""}
                    </div>
                  ))}

                {el.type === "image" &&
                  (el.imageUrl ? (
                    <StyledMedia
                      kind="image"
                      src={el.imageUrl}
                      extraTransform={cropStyle}
                      alt=""
                      fit={el.imageFit ?? "contain"}
                      mediaStyle={el.mediaStyle}
                      className="relative w-full h-full"
                      pointerEventsNone
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs st-muted border border-dashed st-border">
                      Выберите изображение
                    </div>
                  ))}

                {el.type === "video" &&
                  (el.mediaUrl ? (
                    <StyledMedia
                      kind="video"
                      src={el.mediaUrl}
                      poster={el.imageUrl}
                      extraTransform={cropStyle}
                      fit={el.imageFit ?? "contain"}
                      mediaStyle={el.mediaStyle}
                      videoOptions={el.videoOptions}
                      slideId={slide.id}
                      syncPlayback
                      className="relative w-full h-full"
                      pointerEventsNone={interactive}
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs st-muted border border-dashed st-border">
                      Загрузите видео (MP4/WebM)
                    </div>
                  ))}

                {el.type === "html" &&
                  (el.htmlCode ? (
                    <iframe
                      sandbox={el.allowScripts ? "allow-scripts" : ""}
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
                  (embedSrc(el.embedUrl) ? (
                    <iframe
                      src={embedSrc(el.embedUrl)}
                      sandbox={EMBED_SANDBOX}
                      referrerPolicy="no-referrer"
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

                {el.type === "table" && el.chartKind && (
                  <div style={{ width: "100%", height: "100%", color: st.color || "#242424" }}>
                    <CanvasChart element={el} />
                  </div>
                )}
                {el.type === "table" && !el.chartKind && el.rows && (
                  <div className="w-full h-full overflow-hidden">
                    <table
                      className="w-full h-full border-collapse text-left"
                      style={{ tableLayout: el.columnWidths ? "fixed" : undefined }}
                    >
                      {el.columnWidths && (
                        <colgroup>
                          {el.columnWidths.map((width, i) => (
                            <col
                              key={i}
                              style={{
                                width:
                                  (width /
                                    Math.max(
                                      1,
                                      el.columnWidths!.reduce((a, b) => a + b, 0)
                                    )) *
                                    100 +
                                  "%"
                              }}
                            />
                          ))}
                        </colgroup>
                      )}
                      <tbody>
                        {el.rows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={rIdx === 0 ? "font-bold" : ""}
                            style={{
                              height: el.rowHeights?.[rIdx],
                              backgroundColor:
                                rIdx === 0
                                  ? st.color && /^#([0-5]|6[0-9a-f])/i.test(st.color)
                                    ? "rgba(91,54,223,0.06)"
                                    : "rgba(255,255,255,0.08)"
                                  : undefined
                            }}
                          >
                            {row.map((cell, cIdx) => (
                              <td
                                key={cIdx}
                                className="border px-2.5 py-1.5 align-middle whitespace-pre-line"
                                style={{
                                  borderColor: st.borderColor || "var(--st-border)",
                                  color: st.color || "var(--st-text)",
                                  fontSize: `${st.fontSize ?? 16}px`,
                                  ...(el.cellStyles?.[rIdx]?.[cIdx] && textStyle(el.cellStyles[rIdx][cIdx])),
                                  textAlign: el.cellStyles?.[rIdx]?.[cIdx]?.align,
                                  backgroundColor: el.cellStyles?.[rIdx]?.[cIdx]?.backgroundColor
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
              </>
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

      {interactive &&
        guides.map((g, i) =>
          g.axis === "x" ? (
            <div
              key={`gx-${i}`}
              className="absolute top-0 bottom-0 w-px bg-amber-400/90 pointer-events-none z-[100]"
              style={{ left: g.pos }}
            />
          ) : (
            <div
              key={`gy-${i}`}
              className="absolute left-0 right-0 h-px bg-amber-400/90 pointer-events-none z-[100]"
              style={{ top: g.pos }}
            />
          )
        )}
    </div>
  );
}

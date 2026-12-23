import { currentCanvas, isMovingMedia } from "@annual/shared";
import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { CanvasElement, Slide } from "@annual/shared";
import { StyledMedia } from "./StyledMedia";
import { embedSrc, EMBED_SANDBOX } from "../embed";
import { CanvasText, patchCanvasText, textStyle } from "./CanvasText";
import { CanvasChart } from "./CanvasChart";
import { slidePicture } from "../../design-system/stageAppearance";
import { useCanvasComposition } from "../../canvas/CanvasComposition";
import { anchors, bounds, clampDelta, snap, translate } from "../../canvas/composition";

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
  const context = useCanvasComposition();
  const composition = interactive && context?.slideId === slide.id ? context : null;
  const setStage = composition?.setStage;
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !setStage) return;
    const observer = new ResizeObserver(() => {
      if (root.offsetWidth && root.offsetHeight) setStage({ x: 0, y: 0, w: root.offsetWidth, h: root.offsetHeight });
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [setStage]);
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
  const sorted = [...visibleElements].sort((a, b) => (a.zIndex ?? 1) - (b.zIndex ?? 1));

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
      if (!selected || selected.locked || selected.hidden || e.defaultPrevented || e.altKey) return;

      if (composition) {
        const c = composition;
        if (!c.ids.has(selected.id)) return;
        const step = e.shiftKey ? 16 : 2;
        const modifier = e.ctrlKey || e.metaKey;
        const key = e.key.toLowerCase();
        if (modifier && key === "g") {
          if (e.shiftKey || c.selected.length > 1) c.group(!e.shiftKey);
        } else if (modifier && key === "d") c.duplicate();
        else if (key === "delete" || key === "backspace") c.remove();
        else if (key === "escape") c.choose([]);
        else if (["arrowleft", "arrowright", "arrowup", "arrowdown"].includes(key)) {
          const dx = key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
          const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
          const box = bounds(c.members);
          c.change(`nudge:${selected.id}`, translate(c.members,
            clampDelta(box, c.stage, "x", dx), clampDelta(box, c.stage, "y", dy)));
        } else return;
        e.preventDefault();
        return;
      }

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
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    interactive,
    composition,
    selectedElementId,
    editingId,
    elements,
    onUpdateElement,
    onDeleteElement,
    onDuplicateElement
  ]);

  const startDrag = (e: ReactPointerEvent<HTMLElement>, el: CanvasElement, mode: "move" | "resize") => {
    if (!interactive || !onUpdateElement || editingId === el.id || !e.isPrimary || e.button !== 0) return;
    if (el.locked || composition?.locked.has(el.id)) return;
    e.stopPropagation();
    e.preventDefault();
    if (editingId) setEditingId(null);
    rootRef.current?.focus({ preventScroll: true });
    const layer = composition?.all.find(l => l.items.some(i => i.id === el.id));
    const alreadySelected = composition?.ids.has(el.id);
    if (composition && layer) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        composition.pick(layer, true);
        return;
      }
      if (!alreadySelected) composition.pick(layer);
    } else onSelectElement?.(el.id);
    const moving = composition && alreadySelected ? composition.members : layer?.items ?? [el];
    const box = bounds(moving);
    const movingIds = new Set(moving.map(i => i.id));
    const gesture = `drag:${el.id}:${e.timeStamp}`;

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
    const origW = el.w;
    const origH = el.h;

    const stage = { x: 0, y: 0, w: container.offsetWidth, h: container.offsetHeight };
    const otherXTargets = anchors(stage, "x");
    const otherYTargets = anchors(stage, "y");
    for (const other of visibleElements) {
      if (movingIds.has(other.id)) continue;
      otherXTargets.push(...anchors(other, "x"));
      otherYTargets.push(...anchors(other, "y"));
    }

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const dx = (ev.clientX - startClientX) * scaleX;
      const dy = (ev.clientY - startClientY) * scaleY;
      if (mode === "move") {
        const magnet = !ev.altKey && composition?.magnet !== false;
        const x = snap(box, "x", Math.round(dx), magnet ? otherXTargets : []);
        const y = snap(box, "y", Math.round(dy), magnet ? otherYTargets : []);
        const nextGuides: SnapGuide[] = [];
        const moveX = clampDelta(box, stage, "x", x.delta);
        const moveY = clampDelta(box, stage, "y", y.delta);
        if (x.pos !== undefined && moveX === x.delta) nextGuides.push({ axis: "x", pos: x.pos });
        if (y.pos !== undefined && moveY === y.delta) nextGuides.push({ axis: "y", pos: y.pos });
        setGuides(nextGuides);
        if (composition) composition.change(gesture, translate(moving, moveX, moveY));
        else onUpdateElement(el.id, { x: el.x + moveX, y: el.y + moveY });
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
      tabIndex={interactive ? -1 : undefined}
      onPointerDown={() => {
        if (interactive) {
          setEditingId(null);
          if (composition) composition.choose([]);
          else onSelectElement?.(null);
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
        const locked = el.locked || composition?.locked.has(el.id);
        const isSelected = interactive && !locked && (composition ? composition.ids.has(el.id) : selectedElementId === el.id);
        const isEditing = interactive && !locked && editingId === el.id;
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
              if (!interactive || locked || (el.type !== "text" && el.type !== "shape")) return;
              e.stopPropagation();
              if (composition) composition.choose([el.id]);
              else onSelectElement?.(el.id);
              setEditingId(el.id);
            }}
            className={`absolute overflow-hidden ${
              interactive ? "cursor-move select-none" : ""
            } ${isSelected ? "ring-2 ring-amber-400 shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" : ""}`}
            style={{
              touchAction: interactive && editingId !== el.id ? "none" : undefined,
              pointerEvents: interactive && locked ? "none" : undefined,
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
            {isSelected && (composition?.members.length ?? 1) === 1 && (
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

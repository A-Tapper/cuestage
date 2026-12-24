import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  getSlideMaxStep,
  type Product,
  type PresentationSnapshot,
  type PublicPresentationConfig,
  type Slide
} from "@annual/shared";
import { usesHandoff } from "../handoff/HandoffSlide";
import { StyledMedia, VideoFrame, type VideoMode } from "../slides/layouts/StyledMedia";
import { SlideBoundary } from "../slides/SlideBoundary";
import { embedSrc, EMBED_SANDBOX } from "../slides/embed";
import { StageCurtain } from "./StageCurtain";
import { titleAttributes } from "./slideText";
import { pictureTone, slidePicture, stageAppearance } from "./stageAppearance";
import { ActivityBackdrop } from "../interactive/LiveAppearance";

interface StageCanvasProps {
  deck: PublicPresentationConfig;
  snapshot: PresentationSnapshot;
  overrideSlide?: Slide;
  overrideStepIndex?: number;
  showZoomSafe?: boolean;
  enableCurtain?: boolean;
  thumbnail?: boolean;
  videoMode?: VideoMode;
  /** Export copies only .stage-surface-root, so full-screen media must be drawn inside it. */
  capture?: boolean;
  slotRemainingSec?: number | null;
  children: ReactNode;
  qaOverlay?: ReactNode;
}

export function StageCanvas(props: StageCanvasProps) {
  const slide = props.overrideSlide ?? props.deck.slides[props.snapshot.currentSlideIndex] ?? props.deck.slides[0];
  const mode = props.thumbnail ? "still" : props.videoMode ?? "local";
  return <SlideBoundary slide={slide} className="relative w-full aspect-video">
    <VideoFrame.Provider value={{ mode, command: props.snapshot.videoPlayback }}>
      <Stage {...props} />
    </VideoFrame.Provider>
  </SlideBoundary>;
}

function Stage({
  deck,
  snapshot,
  overrideSlide,
  overrideStepIndex,
  showZoomSafe = false,
  enableCurtain = true,
  thumbnail = false,
  capture = false,
  videoMode,
  slotRemainingSec = null,
  children,
  qaOverlay
}: StageCanvasProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  const slide: Slide | undefined =
    overrideSlide ?? deck.slides[snapshot.currentSlideIndex] ?? deck.slides[0];
  const product: Product | undefined = slide?.productId
    ? deck.products.find((p) => p.id === slide.productId)
    : undefined;

  const { theme, background, liveBackground, liveAccent, accentInk } = stageAppearance(slide, product);
  const picture = slidePicture(slide);
  const tone = picture ? pictureTone(picture, slide, theme.text) : 0;
  const maxStep = getSlideMaxStep(slide);
  const activeStep = overrideStepIndex ?? snapshot.currentStepIndex;

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      // clientWidth is rounded; a frame 820.47px wide would leave a dark hairline beside the slide.
      const width = parseFloat(getComputedStyle(el).width);
      if (width > 0) setScale(width / 1280);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const stageVars: CSSProperties = {
    "--live-accent-ink": liveAccent ? accentInk : undefined,
    "--st-bg": theme.bg,
    "--st-surface": theme.surface,
    "--st-surface-subtle": theme.surfaceSubtle,
    "--st-border": theme.border,
    "--st-text": theme.text,
    "--st-muted": theme.textMuted,
    "--p-accent": theme.accent,
    "--p-accent-text": theme.accentText,
    "--p-accent-soft": theme.accentSoft,
    "--p-accent-border": theme.accentBorder,
    "--p-accent-glow": theme.accentGlow,
    "--p-accent-glow-strong": theme.accentGlowStrong
  } as CSSProperties;

  const polarityClass = theme.polarity === "light" ? "stage-polarity-light" : "stage-polarity-dark";
  const resolvedBgStyle = deck.zoomCleanMode || picture
    ? "clean"
    : slide?.bgStyle ?? (background ? "clean" : product?.bgStyle ?? deck.bgStyle ?? "glow");
  const glowClass = `stage-bg-${resolvedBgStyle}`;
  const isHandoffOrInteractive = usesHandoff(slide) || slide?.layout === "interactive";
  const isSandboxOrCanvas = slide?.layout === "sandbox" || slide?.layout === "canvas";
  const isFullBleed = isHandoffOrInteractive || (isSandboxOrCanvas && Boolean(slide.data.fullBleed));
  const showHeader = isSandboxOrCanvas
    ? slide.data.showHeader ?? !Boolean(slide.data.fullBleed)
    : !isHandoffOrInteractive;
  const showFooter = isSandboxOrCanvas
    ? slide.data.showFooter ?? !Boolean(slide.data.fullBleed)
    : !isHandoffOrInteractive;

  const canvasBgMode =
    slide?.layout === "canvas"
      ? slide.data.backgroundMode ??
        (slide.data.backgroundVideoUrl
          ? "video"
          : slide.data.backgroundHtmlCode
            ? "html"
            : "image")
      : "image";
  const canvasHasBgContent =
    slide?.layout === "canvas" &&
    (canvasBgMode === "image"
      ? Boolean(slide.data.backgroundImageUrl)
      : canvasBgMode === "video"
        ? Boolean(slide.data.backgroundVideoUrl)
        : Boolean(slide.data.backgroundHtmlCode));
  const isNativeCanvasFullscreen =
    slide?.layout === "canvas" &&
    !picture &&
    Boolean(slide.data.fullBleed) &&
    !showHeader &&
    !showFooter &&
    !Boolean(slide.data.showHeadline) &&
    slide.data.showBackground !== false &&
    canvasHasBgContent &&
    slide.data.elements.every((el) => !el || Boolean(el.hidden));

  const sandboxShowFrame =
    slide?.layout === "sandbox" ? slide.data.showFrame ?? !Boolean(slide.data.fullBleed) : true;
  const sandboxShowHeadline =
    slide?.layout === "sandbox" &&
    (slide.data.showHeadline ?? !Boolean(slide.data.fullBleed)) &&
    Boolean(slide.data.headline?.trim());
  const sandboxShowCaption =
    slide?.layout === "sandbox" &&
    (slide.data.showCaption ?? !Boolean(slide.data.fullBleed)) &&
    Boolean(slide.data.caption?.trim());
  const sandboxHasContent =
    slide?.layout === "sandbox" &&
    (slide.data.mode === "image" || slide.data.mode === "video"
      ? Boolean(slide.data.mediaUrl)
      : slide.data.mode === "html"
        ? Boolean(slide.data.htmlCode)
        : Boolean(embedSrc(slide.data.embedUrl)));
  const isNativeSandboxFullscreen =
    slide?.layout === "sandbox" &&
    !picture &&
    Boolean(slide.data.fullBleed) &&
    !showHeader &&
    !showFooter &&
    !sandboxShowFrame &&
    !sandboxShowHeadline &&
    !sandboxShowCaption &&
    slide.data.showContent !== false &&
    sandboxHasContent;

  const mediaOnly = Boolean(isNativeCanvasFullscreen || isNativeSandboxFullscreen);
  const nativeFullscreen = mediaOnly && !capture;
  // Native players sit beside the transformed stage. Keep StyledMedia's internal
  // z-index inside its own layer, below the curtain, QR, and blackout overlays.
  const nativeMediaClass = "absolute inset-0 w-full h-full isolate";
  const nativeFit =
    slide?.layout === "canvas" || slide?.layout === "sandbox"
      ? slide.data.imageFit ?? "contain"
      : "contain";

  const formatSlot = (sec: number) => {
    const abs = Math.abs(sec);
    const m = String(Math.floor(abs / 60)).padStart(2, "0");
    const s = String(abs % 60).padStart(2, "0");
    return sec < 0 ? `-${m}:${s}` : `${m}:${s}`;
  };

  return (
    <div
      ref={viewportRef}
      data-stage-fullscreen={nativeFullscreen || isFullBleed ? "true" : "false"}
      className="relative w-full aspect-video overflow-hidden bg-[#050814] select-none"
      style={
        nativeFullscreen && isSandboxOrCanvas && slide?.data.backgroundColor
          ? { backgroundColor: slide.data.backgroundColor }
          : undefined
      }
    >
      {nativeFullscreen && slide?.layout === "canvas" && (
        <>
          {canvasBgMode === "image" && slide.data.backgroundImageUrl && (
            <StyledMedia
              kind="image"
              src={slide.data.backgroundImageUrl}
              alt={slide.data.headline || "Слайд"}
              fit={nativeFit}
              mediaStyle={slide.data.mediaStyle}
              className={nativeMediaClass}
              pointerEventsNone
            />
          )}
          {canvasBgMode === "video" && slide.data.backgroundVideoUrl && (
            <StyledMedia
              kind="video"
              src={slide.data.backgroundVideoUrl}
              fit={nativeFit}
              mediaStyle={slide.data.mediaStyle}
              videoOptions={slide.data.backgroundVideoOptions}
              slideId={slide.id}
              syncPlayback
              className={nativeMediaClass}
            />
          )}
          {canvasBgMode === "html" && slide.data.backgroundHtmlCode && (
            <iframe
              key={slide.id}
              sandbox={slide.data.allowBackgroundScripts ? "allow-scripts" : ""}
              srcDoc={slide.data.backgroundHtmlCode}
              title={slide.data.headline || "HTML-фон"}
              className="absolute inset-0 w-full h-full border-0 bg-transparent"
            />
          )}
        </>
      )}

      {nativeFullscreen && slide?.layout === "sandbox" && (
        <>
          {slide.data.mode === "image" && slide.data.mediaUrl && (
            <StyledMedia
              kind="image"
              src={slide.data.mediaUrl}
              alt={slide.data.headline || "Изображение"}
              fit={nativeFit}
              mediaStyle={slide.data.mediaStyle}
              className={nativeMediaClass}
              pointerEventsNone
            />
          )}
          {slide.data.mode === "video" && slide.data.mediaUrl && (
            <StyledMedia
              kind="video"
              src={slide.data.mediaUrl}
              fit={nativeFit}
              mediaStyle={slide.data.mediaStyle}
              videoOptions={slide.data.videoOptions}
              slideId={slide.id}
              syncPlayback
              className={nativeMediaClass}
            />
          )}
          {slide.data.mode === "html" && slide.data.htmlCode && (
            <iframe
              key={slide.id}
              sandbox={slide.data.allowScripts ? "allow-scripts" : ""}
              srcDoc={slide.data.htmlCode}
              title={slide.data.headline || "HTML-блок"}
              className="absolute inset-0 w-full h-full border-0 bg-transparent"
            />
          )}
          {slide.data.mode === "embed" && embedSrc(slide.data.embedUrl) && (
            <iframe
              key={slide.id}
              src={embedSrc(slide.data.embedUrl)}
              sandbox={EMBED_SANDBOX}
              referrerPolicy="no-referrer"
              title={slide.data.headline || "Встроенный фрейм"}
              allow="fullscreen"
              className="absolute inset-0 w-full h-full border-0 bg-white"
            />
          )}
        </>
      )}

      <div
        data-picture-background={picture ? true : undefined}
        data-live-background={liveBackground || undefined}
        data-live-accent={liveAccent || undefined}
        className={`stage-surface-root ${polarityClass} ${glowClass} absolute top-0 left-0 w-[1280px] h-[720px] origin-top-left overflow-hidden flex flex-col ${
          nativeFullscreen ? "pointer-events-none" : ""
        }`}
        style={{
          ...stageVars,
          transform: `scale(${scale})`,
          ...(nativeFullscreen
            ? { background: "transparent", backgroundColor: "transparent", backgroundImage: "none" }
            : mediaOnly
              ? { background: (isSandboxOrCanvas && slide.data.backgroundColor) || "#050814" }
              : {})
        }}
      >
        {picture && <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
          <img key={picture.url} alt="" draggable={false} src={picture.url} className="w-full h-full"
            style={{objectFit: picture.fit === "contain" || picture.fit === "fill" ? picture.fit : "cover"}} />
          {tone !== 0 && <div className="absolute inset-0"
            style={{backgroundColor: tone < 0 ? "black" : "white", opacity: Math.abs(tone)/100}}/>}
        </div>}
        {!picture && slide?.layout === "interactive" && slide.data.style &&
          <ActivityBackdrop style={slide.data.style} ink={theme.text} still={thumbnail || videoMode === "still"} />}
        {!mediaOnly && <div className="stage-dots absolute inset-0 pointer-events-none" />}

        {/* Airy minimal top line (clear of Zoom top-right camera corner) */}
        {showHeader && (
          <header className="relative z-10 h-[52px] px-16 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3 text-xs tracking-widest uppercase">
              <span className="w-2 h-2 rounded-full st-accent-bg" />
              <span className="st-muted font-semibold">{deck.title}</span>
              {product && (
                <>
                  <span className="st-muted opacity-50">/</span>
                  <span className="st-accent-text font-semibold">
                    {product.code} · {product.name}
                  </span>
                </>
              )}
            </div>
            <div className="w-[285px]" />
          </header>
        )}

        {/* Main Slide Canvas */}
        <div
          {...titleAttributes(slide?.titleStyle)}
          className={
            isFullBleed
              ? "relative z-10 flex-1 min-h-0 flex flex-col overflow-hidden"
              : "relative z-10 flex-1 min-h-0 px-16 py-3 flex flex-col overflow-hidden"
          }
        >
          {nativeFullscreen ? null : children}
        </div>

        {/* Featured Q&A Overlay */}
        {qaOverlay ? <div className="pointer-events-auto contents">{qaOverlay}</div> : null}

        {/* Minimalist Progress Rail + Micro-step indicator */}
        {showFooter && (
          <footer className="relative z-10 h-[44px] px-16 flex items-center gap-4 shrink-0">
            {slotRemainingSec !== null && (
              <div
                className={`px-2.5 py-0.5 rounded-md text-xs font-mono font-bold tabular st-card-subtle ${
                  slotRemainingSec < 0
                    ? "text-rose-400 border-rose-400/50"
                    : slotRemainingSec < 120
                      ? "text-amber-400"
                      : "st-text"
                }`}
              >
                ⏱ {formatSlot(slotRemainingSec)}
              </div>
            )}

            <div className="flex-1 flex items-center gap-2">
              {deck.products.map((prod) => {
                const isCurrent = product?.id === prod.id;
                const isPast = product
                  ? prod.index < product.index
                  : snapshot.currentSlideIndex > deck.slides.length - 3;
                return (
                  <div key={prod.id} className="flex-1 h-[3px] rounded-full overflow-hidden st-track">
                    <div
                      className={`h-full rounded-full transition-all duration-400 ${
                        isCurrent ? "st-accent-bg" : ""
                      }`}
                      style={{
                        width: isCurrent || isPast ? "100%" : "0%",
                        backgroundColor:
                          isPast && !isCurrent
                            ? theme.polarity === "light"
                              ? "rgba(15, 23, 42, 0.30)"
                              : "rgba(255, 255, 255, 0.34)"
                            : undefined
                      }}
                    />
                  </div>
                );
              })}
            </div>

            {maxStep > 0 && (
              <div className="flex items-center gap-1 px-2">
                {Array.from({ length: maxStep + 1 }, (_, i) => (
                  <span
                    key={i}
                    className={`h-1.5 rounded-full transition-all ${
                      i === activeStep ? "w-4 st-accent-bg" : "w-1.5 st-track"
                    }`}
                  />
                ))}
              </div>
            )}

            <div className="text-[11px] tabular st-muted shrink-0 font-mono">
              {String(snapshot.currentSlideIndex + 1).padStart(2, "0")} / {String(deck.slides.length).padStart(2, "0")}
            </div>
          </footer>
        )}

        {/* Theatrical Curtain Overlay */}
        {enableCurtain && (
          <StageCurtain
            curtain={deck.curtain}
            open={snapshot.curtainOpen}
            effect={snapshot.curtainEffect}
          />
        )}

        {/* Zoom Safe Area Guide */}
        {showZoomSafe && (
          <div className="absolute top-[18px] right-[22px] w-[276px] h-[156px] rounded-xl border-2 border-dashed border-amber-400 bg-amber-500/15 backdrop-blur-[1px] z-50 flex flex-col items-center justify-center text-center px-4 pointer-events-none">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-300 bg-black/70 px-2.5 py-1 rounded-md">
              Zoom: видео спикера (Safe Area)
            </div>
            <div className="text-[11px] text-amber-100 bg-black/55 px-2 py-0.5 rounded mt-1.5">
              Ключевой контент не перекрывается
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useRef, type CSSProperties } from "react";
import type { ImageFitMode, MediaTreatment, VideoPlaybackOptions } from "@annual/shared";
import { usePresentationStore } from "../../store/presentationStore";

export interface StyledMediaProps {
  kind: "image" | "video";
  src: string;
  poster?: string;
  alt?: string;
  fit?: ImageFitMode;
  mediaStyle?: MediaTreatment;
  videoOptions?: VideoPlaybackOptions;
  slideId?: string;
  syncPlayback?: boolean;
  className?: string;
  pointerEventsNone?: boolean;
  extraTransform?: CSSProperties;
}

export function isVideoMediaUrl(url?: string): boolean {
  return Boolean(url && /\.(mp4|webm|mov|m4v)(\?.*)?$/i.test(url));
}

function buildFeatherMask(edgeFeatherPct: number): CSSProperties {
  const pct = Math.max(0, Math.min(35, edgeFeatherPct));
  if (pct <= 0) return {};
  const end = 100 - pct;
  const hGrad = `linear-gradient(to right, transparent 0%, black ${pct}%, black ${end}%, transparent 100%)`;
  const vGrad = `linear-gradient(to bottom, transparent 0%, black ${pct}%, black ${end}%, transparent 100%)`;
  return {
    WebkitMaskImage: `${hGrad}, ${vGrad}`,
    WebkitMaskComposite: "source-in",
    maskImage: `${hGrad}, ${vGrad}`,
    maskComposite: "intersect"
  };
}

export function StyledMedia({
  kind,
  src,
  poster,
  alt = "",
  fit = "contain",
  mediaStyle,
  videoOptions,
  slideId,
  syncPlayback = false,
  className = "absolute inset-0 w-full h-full",
  pointerEventsNone = false,
  extraTransform
}: StyledMediaProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const bgVideoRef = useRef<HTMLVideoElement>(null);
  const cmd = usePresentationStore((s) => (syncPlayback ? s.snapshot?.videoPlayback : null));

  const backdrop = mediaStyle?.backdrop ?? "none";
  const blendMode = mediaStyle?.blendMode ?? "normal";
  const edgeFeather = mediaStyle?.edgeFeather ?? 0;
  const cropZoom = Math.max(1, Math.min(1.5, mediaStyle?.cropZoom ?? 1));
  const radius = Math.max(0, Math.min(48, mediaStyle?.radius ?? 0));

  const autoplay = videoOptions?.autoplay ?? true;
  const loop = videoOptions?.loop ?? true;
  const muted = videoOptions?.muted ?? true;
  const controls = videoOptions?.controls ?? false;

  useEffect(() => {
    if (!syncPlayback || kind !== "video" || !cmd || !slideId || cmd.slideId !== slideId) return;
    const apply = (el: HTMLVideoElement | null) => {
      if (!el) return;
      if (cmd.restart) el.currentTime = 0;
      if (cmd.playing) void el.play().catch(() => {});
      else el.pause();
    };
    apply(videoRef.current);
    apply(bgVideoRef.current);
  }, [syncPlayback, kind, cmd?.nonce, cmd?.slideId, cmd?.playing, cmd?.restart, slideId]);

  const containerBg =
    backdrop === "dark"
      ? "#050814"
      : backdrop === "light"
        ? "#ffffff"
        : backdrop === "custom"
          ? mediaStyle?.backdropColor || "#0f172a"
          : undefined;

  const zoomTransform =
    extraTransform?.transform
      ? cropZoom > 1
        ? `${extraTransform.transform} scale(${cropZoom})`
        : extraTransform.transform
      : cropZoom > 1
        ? `scale(${cropZoom})`
        : undefined;

  const fgStyle: CSSProperties = {
    ...extraTransform,
    objectFit: fit,
    mixBlendMode: blendMode !== "normal" ? blendMode : undefined,
    transform: zoomTransform,
    ...buildFeatherMask(edgeFeather)
  };

  const containerStyle: CSSProperties = {
    backgroundColor: containerBg,
    borderRadius: radius > 0 ? `${radius}px` : undefined
  };

  const peClass = pointerEventsNone || (kind === "video" && !controls) ? "pointer-events-none" : "";

  return (
    <div
      data-media-backdrop={backdrop}
      data-media-blend={blendMode}
      className={`${className} overflow-hidden flex items-center justify-center`}
      style={containerStyle}
    >
      {backdrop === "blur" &&
        (kind === "video" ? (
          <video
            ref={bgVideoRef}
            key={`bg-${src}`}
            src={src}
            autoPlay={autoplay}
            loop={loop}
            muted
            playsInline
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover scale-115 blur-2xl saturate-125 brightness-[0.62] pointer-events-none"
          />
        ) : (
          <img
            src={src}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="absolute inset-0 w-full h-full object-cover scale-115 blur-2xl saturate-125 brightness-[0.62] pointer-events-none"
          />
        ))}

      {kind === "video" ? (
        <video
          ref={videoRef}
          poster={poster}
          key={src}
          src={src}
          autoPlay={autoplay}
          loop={loop}
          muted={muted}
          controls={controls}
          playsInline
          style={fgStyle}
          className={`relative z-10 w-full h-full ${peClass}`}
        />
      ) : (
        <img
          src={src}
          alt={alt}
          draggable={false}
          decoding="async"
          style={fgStyle}
          className={`relative z-10 w-full h-full ${peClass}`}
        />
      )}
    </div>
  );
}

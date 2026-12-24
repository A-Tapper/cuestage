import { createContext, useContext, useLayoutEffect, useRef, type CSSProperties } from "react";
import type { ImageFitMode, MediaTreatment, VideoPlaybackOptions, PresentationSnapshot } from "@annual/shared";

export type VideoMode = "local" | "output" | "monitor" | "still";
export const VideoFrame = createContext<{mode: VideoMode; command?: PresentationSnapshot["videoPlayback"]}>({mode:"local"});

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
  const { mode, command } = useContext(VideoFrame);
  const cmd = syncPlayback && slideId && command?.slideId === slideId ? command : null;

  const backdrop = mediaStyle?.backdrop ?? "none";
  const blendMode = mediaStyle?.blendMode ?? "normal";
  const edgeFeather = mediaStyle?.edgeFeather ?? 0;
  const cropZoom = Math.max(1, Math.min(1.5, mediaStyle?.cropZoom ?? 1));
  const radius = Math.max(0, Math.min(48, mediaStyle?.radius ?? 0));

  const autoplay = videoOptions?.autoplay ?? true;
  const loop = videoOptions?.loop ?? true;
  const silent = mode === "monitor" || mode === "still";
  const muted = silent || (videoOptions?.muted ?? true);
  const controls = !silent && (videoOptions?.controls ?? false);

  const playing = mode !== "still" && (cmd?.playing ?? autoplay);
  const restarted = useRef<number | undefined>(undefined);
  useLayoutEffect(() => {
    if (kind !== "video") return;
    const players = [videoRef.current, bgVideoRef.current];
    for (const el of players) {
      if (!el) continue;
      if (cmd?.restart && restarted.current !== cmd.nonce) el.currentTime = 0;
      if (playing) void el.play().catch(() => {});
      else el.pause();
    }
    restarted.current = cmd?.nonce;
    // Capture the actual nodes: refs may already point to the next slide on cleanup.
    return () => { for (const el of players) el?.pause(); };
  }, [kind, src, slideId, backdrop, playing, cmd?.nonce, cmd?.restart]);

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
      {backdrop === "blur" && !(kind === "video" && mode === "still") &&
        (kind === "video" ? (
          <video
            ref={bgVideoRef}
            key={`bg-${src}`}
            src={src}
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
          preload={mode === "still" ? "metadata" : "auto"}
          poster={poster}
          key={src}
          src={src}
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

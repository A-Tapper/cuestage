import type { Product, Slide } from "@annual/shared";
import { Code2, Film, Globe, ImageIcon } from "lucide-react";
import { StyledMedia } from "./StyledMedia";
import { embedSrc, EMBED_SANDBOX } from "../embed";
import { slidePicture } from "../../design-system/stageAppearance";

interface Props {
  slide: Extract<Slide, { layout: "sandbox" }>;
  product: Product | undefined;
}

export function SandboxLayout({ slide, product }: Props) {
  const {
    mode,
    mediaUrl,
    imageFit,
    mediaStyle,
    videoOptions,
    allowScripts,
    embedUrl,
    htmlCode,
    headline,
    caption,
    backgroundColor,
    fullBleed,
    showFrame,
    showHeadline,
    showCaption,
    showContent
  } = slide.data;
  const resolvedFit = imageFit ?? "contain";
  const isFullBleed = Boolean(fullBleed);
  const resolvedShowFrame = showFrame ?? !isFullBleed;
  const resolvedShowHeadline = (showHeadline ?? !isFullBleed) && Boolean(headline?.trim());
  const resolvedShowCaption = (showCaption ?? !isFullBleed) && Boolean(caption?.trim());
  const resolvedShowContent = showContent !== false;

  return (
    <div
      className={`flex-1 h-full min-h-0 overflow-hidden flex flex-col justify-between ${
        isFullBleed ? "p-0 gap-0" : "py-2 gap-3"
      }`}
      style={backgroundColor && !slidePicture(slide) ? { backgroundColor } : undefined}
    >
      {resolvedShowHeadline && (
        <div className={`max-w-[820px] shrink-0 ${isFullBleed ? "px-10 pt-5 pb-2 relative z-10" : ""}`}>
          <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
            {product ? `${product.code} · ${product.name} · Свободный холст` : "Свободный холст"}
          </span>
          <h2 className="text-[38px] font-black tracking-tight leading-tight mt-0.5 st-text">
            {headline}
          </h2>
        </div>
      )}

      {resolvedShowContent ? (
        <div
          className={
            resolvedShowFrame
              ? "flex-1 min-h-0 w-full st-card p-2 rounded-3xl overflow-hidden flex flex-col"
              : "flex-1 min-h-0 w-full overflow-hidden flex flex-col"
          }
        >
          <div
            className={`relative flex-1 min-h-0 w-full overflow-hidden flex items-center justify-center ${
              resolvedShowFrame ? "rounded-[18px]" : ""
            }`}
          >
            {mode === "video" &&
              (mediaUrl ? (
                <StyledMedia
                  kind="video"
                  src={mediaUrl}
                  fit={resolvedFit}
                  mediaStyle={mediaStyle}
                  videoOptions={videoOptions}
                  slideId={slide.id}
                  syncPlayback
                  className="absolute inset-0 w-full h-full"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 st-muted text-sm">
                  <Film className="w-10 h-10 st-accent-text opacity-70" />
                  <span>Загрузите MP4/WebM видео</span>
                </div>
              ))}

            {mode === "image" &&
              (mediaUrl ? (
                <StyledMedia
                  kind="image"
                  src={mediaUrl}
                  alt={headline || "Изображение"}
                  fit={resolvedFit}
                  mediaStyle={mediaStyle}
                  className="absolute inset-0 w-full h-full"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 st-muted text-sm">
                  <ImageIcon className="w-10 h-10 st-accent-text opacity-70" />
                  <span>Загрузите изображение или мем для свободного холста</span>
                </div>
              ))}

            {mode === "embed" &&
              (embedSrc(embedUrl) ? (
                <iframe
                  src={embedSrc(embedUrl)}
                  sandbox={EMBED_SANDBOX}
                  referrerPolicy="no-referrer"
                  title={headline || "Встроенный фрейм"}
                  className="absolute inset-0 w-full h-full bg-white border-0"
                  allow="fullscreen"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 st-muted text-sm">
                  <Globe className="w-10 h-10 st-accent-text opacity-70" />
                  <span>Укажите URL прототипа Figma или дашборда</span>
                </div>
              ))}

            {mode === "html" &&
              (htmlCode ? (
                <iframe
                  sandbox={allowScripts ? "allow-scripts" : ""}
                  srcDoc={htmlCode}
                  title={headline || "HTML-блок"}
                  className="absolute inset-0 w-full h-full bg-transparent border-0"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 st-muted text-sm">
                  <Code2 className="w-10 h-10 st-accent-text opacity-70" />
                  <span>Вставьте HTML-фрагмент в редакторе</span>
                </div>
              ))}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0" />
      )}

      {resolvedShowCaption && (
        <p
          className={`text-center text-sm st-muted max-w-[820px] mx-auto shrink-0 ${
            isFullBleed ? "px-8 py-2 relative z-10" : ""
          }`}
        >
          {caption}
        </p>
      )}
    </div>
  );
}

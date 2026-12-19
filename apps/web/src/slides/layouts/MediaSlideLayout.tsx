import type { Product, Slide } from "@annual/shared";
import { ImageIcon, ZoomIn } from "lucide-react";
import { StyledMedia, isVideoMediaUrl } from "./StyledMedia";

interface Props {
  slide: Extract<Slide, { layout: "media" }>;
  product: Product | undefined;
  stepIndex: number;
}

export function MediaSlideLayout({ slide, product, stepIndex }: Props) {
  const focusPoints = slide.data.focusPoints ?? [];
  const activeFocus = stepIndex > 0 ? focusPoints[stepIndex - 1] : undefined;
  const topTag =
    slide.data.tag !== undefined
      ? slide.data.tag
      : product
        ? `${product.code} · ${product.name}`
        : "Визуал";

  const transformStyle = activeFocus
    ? {
        transformOrigin: `${activeFocus.x}% ${activeFocus.y}%`,
        transform: `scale(${activeFocus.scale})`,
        transition: "transform 0.4s cubic-bezier(0.22, 1, 0.36, 1)"
      }
    : {
        transformOrigin: "50% 50%",
        transform: "scale(1)",
        transition: "transform 0.4s cubic-bezier(0.22, 1, 0.36, 1)"
      };

  return (
    <div className="flex-1 flex flex-col justify-between py-2 gap-3 min-h-0">
      <div className="flex items-end justify-between gap-6 max-w-[820px] shrink-0">
        <div>
          {topTag.trim() && (
            <span className="text-xs uppercase tracking-widest font-semibold st-accent-text block">
              {topTag}
            </span>
          )}
          <h2 className="text-[36px] font-black tracking-tight leading-tight mt-0.5 st-text whitespace-pre-line">
            {slide.data.headline}
          </h2>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center min-h-0 relative">
        {slide.data.imageUrl ? (
          <div className="relative w-full h-full rounded-3xl overflow-hidden st-card p-1.5">
            <div className="w-full h-full rounded-[18px] overflow-hidden relative flex items-center justify-center">
              {isVideoMediaUrl(slide.data.imageUrl) ? (
                <StyledMedia
                  kind="video"
                  src={slide.data.imageUrl}
                  fit={slide.data.imageFit ?? "contain"}
                  mediaStyle={slide.data.mediaStyle}
                  slideId={slide.id}
                  syncPlayback
                  extraTransform={transformStyle}
                  className="absolute inset-0 w-full h-full"
                />
              ) : (
                <StyledMedia
                  kind="image"
                  src={slide.data.imageUrl}
                  alt={slide.data.headline}
                  fit={slide.data.imageFit ?? "contain"}
                  mediaStyle={slide.data.mediaStyle}
                  extraTransform={transformStyle}
                  className="absolute inset-0 w-full h-full"
                />
              )}

              {activeFocus && (
                <div className="absolute bottom-4 left-4 right-4 flex justify-center pointer-events-none">
                  <div className="st-card px-5 py-2.5 flex items-center gap-3 shadow-2xl">
                    <ZoomIn className="w-4 h-4 st-accent-text shrink-0" />
                    <div className="text-sm font-bold st-text">{activeFocus.label}</div>
                    {activeFocus.caption && (
                      <div className="text-sm st-muted border-l st-border pl-3">
                        {activeFocus.caption}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="w-full h-full rounded-3xl border border-dashed st-border flex flex-col items-center justify-center gap-3 st-muted">
            <ImageIcon className="w-12 h-12 st-accent-text opacity-60" />
            <div className="text-base font-medium st-text">
              Загрузите изображение в конструкторе
            </div>
            <div className="text-xs st-muted">
              Поддерживаются режимы: целиком, растянуть или обрезать + точки зума
            </div>
          </div>
        )}
      </div>

      {slide.data.caption && !activeFocus && (
        <p className="text-center text-base st-muted max-w-[820px] mx-auto shrink-0">
          {slide.data.caption}
        </p>
      )}
    </div>
  );
}

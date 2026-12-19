import type { Product, Slide } from "@annual/shared";
import { StyledMedia } from "./StyledMedia";

interface Props {
  slide: Extract<Slide, { layout: "hero" }>;
  product: Product | undefined;
  stepIndex: number;
}

export function HeroOverviewLayout({ slide, product, stepIndex }: Props) {
  const hasImg = Boolean(slide.data.imageUrl);
  const spotlightActive = Boolean(slide.data.progressiveSteps) && stepIndex > 0;
  const visibleHighlights = slide.data.highlights.filter((h) => h.trim().length > 0);
  const textSize = visibleHighlights.length >= 5 ? "text-[16px]" : "text-[18px]";

  return (
    <div className="flex-1 grid grid-cols-12 gap-10 items-center py-2">
      <div className={`${hasImg ? "col-span-7" : "col-span-11"} space-y-6`}>
        <div className="space-y-3">
          {(slide.data.badge?.trim() || product) && (
            <div className="flex items-center gap-3">
              {slide.data.badge?.trim() && (
                <span className="st-pill px-4 py-1 text-xs font-semibold uppercase tracking-widest">
                  {slide.data.badge}
                </span>
              )}
              {product && (
                <span className="text-xs st-muted font-medium">
                  {product.code} · {product.name}
                </span>
              )}
            </div>
          )}
          <h2 className="text-[52px] font-black tracking-tight leading-[1.06] st-text whitespace-pre-line">
            {slide.data.headline}
          </h2>
          {slide.data.lead?.trim() && (
            <p className="text-[21px] st-muted leading-relaxed max-w-[760px] font-light whitespace-pre-line">
              {slide.data.lead}
            </p>
          )}
        </div>

        {visibleHighlights.length > 0 && (
          <div
            className={`grid ${
              hasImg || visibleHighlights.length <= 1
                ? "grid-cols-1 gap-3"
                : "grid-cols-2 gap-x-10 gap-y-4"
            } pt-2`}
          >
            {visibleHighlights.map((item, idx) => {
              const focused = spotlightActive && stepIndex - 1 === idx;
              const dimmed = spotlightActive && !focused;
              return (
                <div
                  key={idx}
                  className="flex items-start gap-3.5 py-1.5 transition-opacity duration-300"
                  style={{ opacity: dimmed ? 0.25 : 1 }}
                >
                  <span className="w-2.5 h-2.5 rounded-full st-accent-bg shrink-0 mt-2.5" />
                  <p className={`${textSize} font-medium st-text leading-snug`}>{item}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {hasImg && slide.data.imageUrl && (
        <div className="col-span-5 pt-6">
          <div className="st-card p-2 rounded-3xl overflow-hidden">
            <StyledMedia
              kind="image"
              src={slide.data.imageUrl}
              alt={slide.data.headline}
              fit={slide.data.imageFit ?? "contain"}
              mediaStyle={slide.data.mediaStyle}
              className="relative w-full h-[430px] rounded-[18px]"
            />
          </div>
        </div>
      )}
    </div>
  );
}

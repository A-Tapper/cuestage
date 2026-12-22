import type { Product, Slide } from "@annual/shared";
import { getImageFitClass } from "./imageFitClass";

interface Props {
  slide: Extract<Slide, { layout: "chapter" }>;
  product: Product | undefined;
}

export function ChapterDividerLayout({ slide, product }: Props) {
  const fitClass = getImageFitClass(slide.data.imageFit);
  const headline = slide.data.headline ?? product?.name ?? "";
  const milestone = slide.data.milestone?.trim();
  const tagline = product?.tagline?.trim();
  return (
    <div className="flex-1 flex flex-col justify-center py-4 relative">
      <div className="grid grid-cols-12 gap-10 items-center">
        <div className={`${slide.data.imageUrl ? "col-span-7" : "col-span-10"} space-y-6`}>
          <div className="flex items-center gap-3">
            <span className="st-pill px-4 py-1.5 text-xs font-semibold uppercase tracking-widest">
              {product ? `Раздел ${product.code}` : "Глава"}
            </span>
            {slide.data.statusLabel && (
              <span className="text-xs font-medium st-accent-text">
                {slide.data.statusLabel}
              </span>
            )}
          </div>

          <div>
            <div className="st-chapter-num tabular text-[96px] leading-none">
              {product?.code ?? "00"}
            </div>
            {headline.trim() && <h2 className="text-[74px] font-black tracking-tight leading-[1.02] mt-2 st-text">
              {headline}
            </h2>}
            {tagline && tagline !== "Описание раздела" && tagline !== headline.trim() && tagline !== milestone &&
              <p className="st-muted text-[24px] leading-snug mt-4 max-w-[660px] font-light">{tagline}</p>}
          </div>

          {milestone && milestone !== headline.trim() && (
            <div
              className="pt-4 border-l-2 pl-5 max-w-[620px]"
              style={{ borderColor: "var(--p-accent)" }}
            >
              <div className="text-[11px] uppercase tracking-widest font-semibold st-accent-text">
                Главная веха
              </div>
              <p className="text-[20px] leading-snug font-medium st-text mt-1 whitespace-pre-line">
                {slide.data.milestone}
              </p>
            </div>
          )}
        </div>

        {slide.data.imageUrl && (
          <div className="col-span-5 pt-6">
            <div className="st-card p-2 rounded-3xl overflow-hidden">
              <img
                src={slide.data.imageUrl}
                alt={product?.name ?? ""}
                className={`w-full h-[420px] rounded-[18px] ${fitClass}`}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

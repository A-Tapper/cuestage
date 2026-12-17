import type { Product, Slide } from "@annual/shared";
import { Sparkles } from "lucide-react";

interface Props {
  slide: Extract<Slide, { layout: "summary" }>;
  product: Product | undefined;
}

export function SummaryNextYearLayout({ slide, product }: Props) {
  const goals = slide.data.goals;
  const count = goals.length;

  const badgeText =
    slide.data.badge !== undefined
      ? slide.data.badge
      : slide.data.isFinale
        ? "Горизонт 2027"
        : product
          ? `${product.code} · ${product.name} · Планы`
          : "";

  const gridClass =
    count <= 1
      ? "grid-cols-1 max-w-[780px] gap-5"
      : count === 2
        ? "grid-cols-2 gap-5"
        : count === 3
          ? "grid-cols-3 gap-5"
          : count === 4
            ? "grid-cols-2 gap-4"
            : count <= 6
              ? "grid-cols-3 gap-4"
              : "grid-cols-4 gap-3.5";

  const cardPad =
    count <= 1
      ? "p-7"
      : count === 2
        ? "p-6"
        : count <= 4
          ? "p-5"
          : count <= 6
            ? "p-4"
            : "p-3.5";

  const titleClass =
    count <= 4
      ? "text-[19px]"
      : count <= 6
        ? "text-[17px]"
        : "text-[15px]";

  const detailClass =
    count <= 4
      ? "text-sm"
      : count <= 6
        ? "text-[13px]"
        : "text-[12px]";

  return (
    <div className="flex-1 flex flex-col justify-between py-2 gap-4 min-h-0">
      <div className="max-w-[880px] space-y-1.5 shrink-0">
        {badgeText.trim() && (
          <span className="st-pill px-3.5 py-1 text-xs font-semibold uppercase tracking-wider inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            {badgeText}
          </span>
        )}
        <h2
          className={`${count >= 7 ? "text-[38px]" : "text-[44px]"} font-black tracking-tight leading-tight st-text whitespace-pre-line`}
        >
          {slide.data.headline}
        </h2>
        {slide.data.subtitle?.trim() && (
          <p className="text-[18px] st-muted whitespace-pre-line">{slide.data.subtitle}</p>
        )}
      </div>

      <div className={`grid ${gridClass} my-auto min-h-0`}>
        {goals.map((g, idx) => (
          <div key={idx} className={`st-card ${cardPad} flex items-start gap-3.5 min-h-0`}>
            {g.quarter?.trim() && (
              <span className="st-pill px-2.5 py-1 text-xs font-bold shrink-0 mt-0.5">
                {g.quarter}
              </span>
            )}
            <div className="min-w-0">
              <h3 className={`${titleClass} font-bold st-text leading-snug`}>{g.title}</h3>
              {g.detail?.trim() && (
                <p className={`${detailClass} st-muted mt-1 leading-relaxed whitespace-pre-line`}>
                  {g.detail}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>

      {slide.data.closingNote?.trim() && (
        <div className="st-card-subtle px-6 py-3 text-[16px] font-medium st-accent-text text-center shrink-0 whitespace-pre-line">
          {slide.data.closingNote}
        </div>
      )}
    </div>
  );
}

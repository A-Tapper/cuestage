import type { Product, Slide } from "@annual/shared";

interface Props {
  slide: Extract<Slide, { layout: "timeline" }>;
  product: Product | undefined;
  stepIndex: number;
}

export function TimelineLayout({ slide, product, stepIndex }: Props) {
  const items = slide.data.items;
  const count = items.length;
  const spotlightActive = Boolean(slide.data.progressiveSteps) && stepIndex > 0;

  const gridClass =
    count <= 1
      ? "grid-cols-1 max-w-[660px] gap-5"
      : count === 2
        ? "grid-cols-2 gap-6"
        : count === 3
          ? "grid-cols-3 gap-5"
          : count === 4
            ? "grid-cols-4 gap-5"
            : "grid-cols-3 gap-4";

  const cardPad = count >= 5 ? "p-4" : "p-6";

  return (
    <div className="flex-1 flex flex-col justify-between py-2 gap-4 min-h-0">
      <div className="max-w-[780px] shrink-0">
        <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
          {product ? `${product.code} · ${product.name}` : "Хронология"}
        </span>
        <h2 className="text-[44px] font-black tracking-tight leading-tight mt-1 st-text whitespace-pre-line">
          {slide.data.headline}
        </h2>
      </div>

      <div className={`grid ${gridClass} my-auto pt-2`}>
        {items.map((item, idx) => {
          const focused = spotlightActive && stepIndex - 1 === idx;
          const dimmed = spotlightActive && !focused;
          return (
            <div
              key={idx}
              className={`st-card ${cardPad} flex flex-col justify-between gap-3.5 relative`}
              style={{
                opacity: dimmed ? 0.25 : 1,
                transform: focused ? "scale(1.03)" : "scale(1)",
                borderColor: focused ? "var(--p-accent)" : undefined
              }}
            >
              <div className="flex items-center justify-between">
                {item.quarter?.trim() ? (
                  <span className="st-pill px-3 py-1 text-xs font-bold uppercase tracking-wider">
                    {item.quarter}
                  </span>
                ) : (
                  <span />
                )}
                {item.done && (
                  <span className="text-xs font-semibold st-accent-text">✓</span>
                )}
              </div>
              <div className="space-y-2">
                <h3 className={`${count >= 5 ? "text-[17px]" : "text-[20px]"} font-bold st-text leading-snug`}>
                  {item.title}
                </h3>
                {item.detail?.trim() && (
                  <p className={`${count >= 5 ? "text-[13px]" : "text-sm"} st-muted leading-relaxed whitespace-pre-line`}>
                    {item.detail}
                  </p>
                )}
              </div>
              <div className="h-1.5 w-full rounded-full st-track overflow-hidden">
                <div
                  className={`h-full st-accent-bg rounded-full ${
                    item.done === false ? "w-1/3 opacity-35" : "w-full"
                  }`}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

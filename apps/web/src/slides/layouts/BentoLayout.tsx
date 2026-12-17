import type { Product, Slide } from "@annual/shared";

interface Props {
  slide: Extract<Slide, { layout: "bento" }>;
  product: Product | undefined;
  stepIndex: number;
}

export function BentoLayout({ slide, product, stepIndex }: Props) {
  const items = slide.data.items;
  const count = items.length;
  const spotlightActive = slide.data.spotlightSteps !== false && stepIndex > 0;
  const focusedIdx = spotlightActive ? stepIndex - 1 : -1;

  const colsClass =
    count <= 1
      ? "grid-cols-1 max-w-[780px]"
      : count === 2
        ? "grid-cols-2 gap-6"
        : count === 3
          ? "grid-cols-3 gap-5"
          : count === 4
            ? "grid-cols-2 gap-5"
            : count <= 6
              ? "grid-cols-3 gap-4"
              : "grid-cols-4 gap-3.5";

  const cardPad =
    count <= 1
      ? "p-8"
      : count === 2
        ? "p-7"
        : count <= 4
          ? "p-6"
          : count <= 6
            ? "p-5"
            : "p-4";

  const titleClass =
    count <= 1
      ? "text-[28px]"
      : count === 2
        ? "text-[24px]"
        : count <= 4
          ? "text-[22px]"
          : count <= 6
            ? "text-[19px]"
            : "text-[17px]";

  const detailClass =
    count <= 1
      ? "text-[17px]"
      : count === 2
        ? "text-[16px]"
        : count <= 4
          ? "text-[15px]"
          : count <= 6
            ? "text-[14px]"
            : "text-[13px]";

  const valueClass =
    count <= 4
      ? "text-[28px]"
      : count <= 6
        ? "text-[24px]"
        : "text-[21px]";

  return (
    <div className="flex-1 flex flex-col justify-between py-2 gap-5 min-h-0">
      <div className="max-w-[820px] shrink-0">
        <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
          {product ? `${product.code} · ${product.name}` : "Обзор"}
        </span>
        <h2 className="text-[42px] font-black tracking-tight leading-tight mt-1 st-text whitespace-pre-line">
          {slide.data.headline}
        </h2>
        {slide.data.subtitle?.trim() && (
          <p className="text-base st-muted mt-1 whitespace-pre-line">{slide.data.subtitle}</p>
        )}
      </div>

      <div className={`grid ${colsClass} flex-1 items-stretch min-h-0`}>
        {items.map((item, idx) => {
          const isFocused = focusedIdx === idx;
          const isDimmed = spotlightActive && !isFocused;

          return (
            <div
              key={idx}
              className={`st-card ${cardPad} flex flex-col justify-between gap-3 min-h-0`}
              style={{
                opacity: isDimmed ? 0.22 : 1,
                filter: isDimmed ? "grayscale(0.85)" : "none",
                transform: isFocused ? "scale(1.025)" : "scale(1)",
                borderColor: isFocused ? "var(--p-accent)" : undefined
              }}
            >
              <div className="flex items-center justify-between gap-2">
                {item.tag?.trim() ? (
                  <span className="st-pill px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider">
                    {item.tag}
                  </span>
                ) : (
                  <span />
                )}
                {item.value?.trim() && (
                  <span className={`${valueClass} font-black tabular st-accent-text leading-none`}>
                    {item.value}
                  </span>
                )}
              </div>

              <div>
                <h3 className={`${titleClass} font-bold st-text leading-snug`}>{item.title}</h3>
                {item.detail?.trim() && (
                  <p className={`${detailClass} st-muted mt-1.5 leading-relaxed whitespace-pre-line`}>
                    {item.detail}
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

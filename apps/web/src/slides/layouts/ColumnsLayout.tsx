import type { Product, Slide } from "@annual/shared";

interface Props {
  slide: Extract<Slide, { layout: "columns" }>;
  product: Product | undefined;
  stepIndex: number;
}

export function ColumnsLayout({ slide, product, stepIndex }: Props) {
  const cols = slide.data.columns.slice(0, 4);
  const count = cols.length;
  const spotlightActive = Boolean(slide.data.spotlightSteps) && stepIndex > 0;
  const focusedIdx = spotlightActive ? stepIndex - 1 : -1;

  const colsClass =
    count <= 1
      ? "grid-cols-1 max-w-[760px] gap-6"
      : count === 2
        ? "grid-cols-2 gap-6"
        : count === 3
          ? "grid-cols-3 gap-5"
          : "grid-cols-4 gap-4";

  const compact = count >= 4;

  return (
    <div className="flex-1 flex flex-col justify-between py-2 gap-5 min-h-0">
      <div className="max-w-[860px] shrink-0">
        <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
          {product ? `${product.code} · ${product.name}` : "Структура"}
        </span>
        <h2 className="text-[40px] font-black tracking-tight leading-tight mt-1 st-text whitespace-pre-line">
          {slide.data.headline}
        </h2>
        {slide.data.subtitle?.trim() && (
          <p className="text-base st-muted mt-1 whitespace-pre-line">{slide.data.subtitle}</p>
        )}
      </div>

      <div className={`grid ${colsClass} flex-1 min-h-0 items-stretch`}>
        {cols.map((col, idx) => {
          const isFocused = focusedIdx === idx;
          const isDimmed = spotlightActive && !isFocused;
          const visiblePoints = col.points.filter((pt) => pt.trim().length > 0);

          return (
            <div
              key={idx}
              className={`st-card ${compact ? "p-5" : "p-6"} flex flex-col justify-between gap-4 min-h-0`}
              style={{
                opacity: isDimmed ? 0.24 : 1,
                filter: isDimmed ? "grayscale(0.85)" : "none",
                transform: isFocused ? "scale(1.02)" : "scale(1)",
                borderColor: isFocused ? "var(--p-accent)" : undefined
              }}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono font-bold st-accent-text">
                    {col.badge?.trim() || `0${idx + 1}`}
                  </span>
                  {col.accentTag?.trim() && (
                    <span className="st-pill px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider">
                      {col.accentTag}
                    </span>
                  )}
                </div>

                <div>
                  <h3 className={`${compact ? "text-xl" : "text-2xl"} font-black st-text leading-snug`}>
                    {col.title}
                  </h3>
                  {col.metric?.trim() && (
                    <div
                      className={`${
                        compact ? "text-[28px]" : "text-[36px]"
                      } font-black tabular st-accent-text leading-none mt-2`}
                    >
                      {col.metric}
                    </div>
                  )}
                </div>
              </div>

              <ul className="space-y-2.5 pt-4 border-t st-border flex-1">
                {visiblePoints.map((pt, pIdx) => (
                  <li
                    key={pIdx}
                    className={`flex items-start gap-2.5 ${
                      compact ? "text-[14px]" : "text-[15px]"
                    } st-muted leading-snug`}
                  >
                    <span className="w-2 h-2 rounded-full st-accent-bg mt-1.5 shrink-0" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );
}

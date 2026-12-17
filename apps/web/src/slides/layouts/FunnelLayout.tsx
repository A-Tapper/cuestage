import type { Product, Slide } from "@annual/shared";

interface Props {
  slide: Extract<Slide, { layout: "funnel" }>;
  product: Product | undefined;
  stepIndex: number;
}

export function FunnelLayout({ slide, product, stepIndex }: Props) {
  const progressive = slide.data.progressiveSteps !== false;
  const stages = slide.data.stages.slice(0, 7);
  const compact = stages.length >= 6;

  return (
    <div className="flex-1 flex flex-col justify-between py-2 gap-5 min-h-0">
      <div className="max-w-[860px] shrink-0">
        <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
          {product ? `${product.code} · ${product.name}` : "Воронка"}
        </span>
        <h2 className="text-[40px] font-black tracking-tight leading-tight mt-1 st-text">
          {slide.data.headline}
        </h2>
        {slide.data.subtitle && (
          <p className="text-base st-muted mt-1">{slide.data.subtitle}</p>
        )}
      </div>

      <div className={`st-card p-6 flex-1 flex flex-col justify-center ${compact ? "gap-2.5" : "gap-3.5"} min-h-0`}>
        {stages.map((stage, idx) => {
          const widthPct = Math.max(10, Math.min(100, Number(stage.percent) || 0));
          const isStepFocused = progressive && stepIndex > 0 && idx === stepIndex - 1;
          const isFuture = progressive && stepIndex > 0 && idx >= stepIndex;

          return (
            <div
              key={idx}
              className="flex items-center gap-4 transition-all duration-300"
              style={{
                opacity: isFuture ? 0.22 : 1,
                transform: isStepFocused ? "translateX(6px)" : "none"
              }}
            >
              <div className="w-[240px] shrink-0">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono st-accent-text font-bold">
                    0{idx + 1}
                  </span>
                  <span className="text-base font-bold st-text truncate">
                    {stage.label}
                  </span>
                </div>
                {stage.note && (
                  <div className="text-xs st-muted truncate pl-6 mt-0.5">{stage.note}</div>
                )}
              </div>

              <div className={`flex-1 ${compact ? "h-10" : "h-12"} rounded-xl bg-black/15 border st-border overflow-hidden relative flex items-center px-3`}>
                <div
                  className="absolute inset-y-0 left-0 rounded-xl transition-all duration-500"
                  style={{
                    width: `${widthPct}%`,
                    background: "var(--p-accent-soft)",
                    borderRight: "3px solid var(--p-accent)"
                  }}
                />
                <div className="relative z-10 w-full flex items-center justify-between gap-3">
                  <span className="text-lg font-black tabular st-text">{stage.value}</span>
                  <div className="flex items-center gap-2">
                    {stage.conversion && (
                      <span className="st-pill px-2.5 py-0.5 text-xs font-bold tabular">
                        {stage.conversion}
                      </span>
                    )}
                    <span className="text-xs font-mono st-muted tabular w-10 text-right">
                      {Math.round(widthPct)}%
                    </span>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

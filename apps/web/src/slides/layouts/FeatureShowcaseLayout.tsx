import type { Product, Slide } from "@annual/shared";
import { StyledMedia } from "./StyledMedia";

interface Props {
  slide: Extract<Slide, { layout: "showcase" }>;
  product: Product | undefined;
  stepIndex: number;
}

export function FeatureShowcaseLayout({ slide, product, stepIndex }: Props) {
  const pts = slide.data.mockupPoints ?? [20, 38, 55, 78, 95];
  const maxPt = Math.max(...pts, 100);
  const pathPoints = pts.map((v, i) => {
    const x = Math.round((i / Math.max(1, pts.length - 1)) * 460);
    const y = Math.round(120 - (v / maxPt) * 105);
    return `${x} ${y}`;
  });
  const linePath = `M ${pathPoints.join(" L ")}`;
  const areaPath = `${linePath} L 460 130 L 0 130 Z`;
  const gradId = `grad-${slide.id}`;
  const spotlightActive = Boolean(slide.data.progressiveSteps) && stepIndex > 0;
  const visibleFeatures = slide.data.features.filter((f) => f.trim().length > 0);
  const compact = visibleFeatures.length >= 5;

  return (
    <div className="flex-1 grid grid-cols-12 gap-9 items-center py-2">
      <div className="col-span-6 space-y-6">
        <div>
          <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
            {product ? `${product.code} · ${product.name}` : "Демонстрация"}
          </span>
          <h2 className="text-[42px] font-black tracking-tight leading-tight mt-1.5 st-text">
            {slide.data.headline}
          </h2>
        </div>

        <div className={compact ? "space-y-3" : "space-y-4"}>
          {visibleFeatures.map((f, i) => {
            const focused = spotlightActive && stepIndex - 1 === i;
            const dimmed = spotlightActive && !focused;
            return (
              <div
                key={i}
                className="flex items-start gap-4 transition-all duration-300"
                style={{ opacity: dimmed ? 0.25 : 1 }}
              >
                <div className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 text-slate-950 st-accent-bg mt-0.5">
                  {i + 1}
                </div>
                <p className={`${compact ? "text-[17px]" : "text-[19px]"} leading-snug font-normal st-text`}>{f}</p>
              </div>
            );
          })}
        </div>

        {slide.data.impact?.trim() && (
          <div className="pt-3 border-l-2 pl-4" style={{ borderColor: "var(--p-accent)" }}>
            <div className="text-[11px] uppercase tracking-widest font-semibold st-accent-text">
              Результат
            </div>
            <div className="text-[17px] font-medium mt-0.5 st-text whitespace-pre-line">{slide.data.impact}</div>
          </div>
        )}
      </div>

      <div className="col-span-6 pt-6">
        {slide.data.imageUrl ? (
          <div className="st-card p-2 rounded-3xl overflow-hidden">
            <StyledMedia
              kind="image"
              src={slide.data.imageUrl}
              alt={slide.data.headline}
              fit={slide.data.imageFit ?? "contain"}
              mediaStyle={slide.data.mediaStyle}
              className="relative w-full h-[440px] rounded-[18px]"
            />
          </div>
        ) : (
          <div className="st-card overflow-hidden">
            <div className="border-b st-border px-4 py-2.5 flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full st-track" />
                <span className="w-2.5 h-2.5 rounded-full st-track" />
                <span className="w-2.5 h-2.5 rounded-full st-track" />
              </div>
              {slide.data.mockupTitle?.trim() && <div className="text-xs st-muted font-mono">
                {slide.data.mockupTitle}
              </div>}
              {slide.data.mockupVersion?.trim() && <span className="text-[11px] font-semibold st-accent-text">
                {slide.data.mockupVersion}
              </span>}
            </div>

            <div className="p-5 space-y-4">
              {slide.data.mockupStats && slide.data.mockupStats.length > 0 && (
                <div className="grid grid-cols-3 gap-3">
                  {slide.data.mockupStats.map((st, idx) => (
                    <div key={idx} className="st-card-subtle p-3">
                      <div className="text-[11px] st-muted">{st.label}</div>
                      <div
                        className={`text-lg font-bold tabular mt-1 ${
                          idx === 2 ? "st-accent-text" : "st-text"
                        }`}
                      >
                        {st.value}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="st-card-subtle p-4">
                <svg viewBox="0 0 460 130" className="w-full h-[140px]" preserveAspectRatio="none">
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--p-accent)" stopOpacity="0.32" />
                      <stop offset="100%" stopColor="var(--p-accent)" stopOpacity="0.01" />
                    </linearGradient>
                  </defs>
                  <line x1="0" y1="35" x2="460" y2="35" stroke="currentColor" strokeOpacity="0.08" strokeDasharray="4 4" />
                  <line x1="0" y1="80" x2="460" y2="80" stroke="currentColor" strokeOpacity="0.08" strokeDasharray="4 4" />
                  <path d={areaPath} fill={`url(#${gradId})`} />
                  <path d={linePath} fill="none" stroke="var(--p-accent)" strokeWidth="4" strokeLinecap="round" />
                </svg>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

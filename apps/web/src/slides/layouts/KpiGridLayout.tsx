import type { Product, Slide } from "@annual/shared";
import { AnimatedMetric } from "../../design-system/AnimatedMetric";
import { slideText } from "../../design-system/slideText";

interface Props {
  slide: Extract<Slide, { layout: "kpi" }>;
  product: Product | undefined;
  animate: boolean;
}

export function KpiGridLayout({ slide, product, animate }: Props) {
  const metrics = slide.data.metrics;
  const count = metrics.length;
  const hasQuarters = Boolean(slide.data.quarters && slide.data.quarters.length > 0);
  const hasSummary = Boolean(slide.data.summaryText && slide.data.summaryText.trim());

  const gridClass =
    count <= 1
      ? "grid-cols-1 max-w-[560px] gap-6"
      : count === 2
        ? "grid-cols-2 gap-6"
        : count === 3
          ? "grid-cols-3 gap-5"
          : count === 4
            ? "grid-cols-4 gap-5"
            : "grid-cols-3 gap-4";

  const cardClass =
    count <= 1
      ? "p-8 min-h-[210px]"
      : count === 2
        ? "p-7 min-h-[200px]"
        : count === 3
          ? "p-7 min-h-[190px]"
          : count === 4
            ? "p-6 min-h-[180px]"
            : "p-5 min-h-[136px]";

  const valueClass =
    count <= 1
      ? "text-[76px]"
      : count === 2
        ? "text-[66px]"
        : count === 3
          ? "text-[58px]"
          : count === 4
            ? "text-[52px]"
            : "text-[42px]";

  return (
    <div className="flex-1 flex flex-col justify-center gap-6 py-2 min-h-0">
      <div className="max-w-[780px] shrink-0">
        <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
          {product ? `${product.code} · ${product.name}` : "Ключевые показатели"}
        </span>
        <h2 data-kpi="headline" className="text-[44px] font-black tracking-tight leading-tight mt-1 st-text whitespace-pre-line">
          {slide.data.headline}
        </h2>
      </div>

      <div className={`grid ${gridClass}`}>
        {metrics.map((m, idx) => (
          <div key={idx} className={`st-card ${cardClass} flex flex-col justify-between`}>
            <div className="space-y-1">
              {m.label?.trim() && <div data-kpi={`metrics.${idx}.label`} style={slideText(m.textStyles?.title)} className="text-sm st-muted font-medium">{m.label}</div>}
              {m.delta?.trim() && (
                <div data-kpi={`metrics.${idx}.delta`} style={slideText(m.textStyles?.tag)} className="text-xs st-accent-text font-semibold">{m.delta}</div>
              )}
            </div>
            {m.value?.trim() && <div data-kpi={`metrics.${idx}.value`} style={slideText(m.textStyles?.value)}
              className={`tabular font-black ${valueClass} leading-none mt-3 ${
                idx === 0 ? "st-accent-text" : "st-text"
              }`}
            >
              {animate ? <AnimatedMetric value={m.value} /> : m.value}
            </div>}
          </div>
        ))}
      </div>

      {(hasSummary || hasQuarters) && (
        <div className="st-card-subtle px-7 py-5 grid grid-cols-12 gap-6 items-center shrink-0">
          {hasSummary && (
            <div className={hasQuarters ? "col-span-6" : "col-span-12"}>
              <p data-kpi="summaryText" className="text-[17px] st-text leading-relaxed font-normal whitespace-pre-line">
                {slide.data.summaryText}
              </p>
            </div>
          )}
          {hasQuarters && slide.data.quarters && (
            <div
              className={`${
                hasSummary ? "col-span-6 pl-6 border-l st-border" : "col-span-12"
              } flex items-end gap-4`}
            >
              {slide.data.quarters.map((q, i) => (
                <div key={`${q.label}-${i}`} className="flex-1 flex flex-col items-center gap-1.5">
                  <div className="w-full h-[74px] flex items-end justify-center px-2">
                    <div
                      className={`w-full rounded-t-md transition-all duration-500 ${
                        i === slide.data.quarters!.length - 1 ? "st-accent-bg" : "st-track"
                      }`}
                      style={{
                        height: `${Math.max(4, Math.min(100, Number(q.value) || 0))}%`,
                        opacity: i === slide.data.quarters!.length - 2 ? 0.72 : undefined
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-1.5 text-xs">
                    <span data-kpi={`quarters.${i}.label`} className="font-semibold st-text">{q.label}</span>
                    <span className="st-muted tabular">{q.value}%</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

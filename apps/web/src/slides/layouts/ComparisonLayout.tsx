import type { Product, Slide } from "@annual/shared";
import { ArrowRight } from "lucide-react";

interface Props {
  slide: Extract<Slide, { layout: "comparison" }>;
  product: Product | undefined;
  stepIndex: number;
}

export function ComparisonLayout({ slide, product, stepIndex }: Props) {
  const isToggle = slide.data.displayMode === "toggle";
  const showAfter = stepIndex >= 1;
  const rows = slide.data.rows;
  const count = rows.length;

  if (isToggle) {
    const gridClass =
      count <= 1
        ? "grid-cols-1 max-w-[640px] gap-5"
        : count === 2
          ? "grid-cols-2 gap-6"
          : count === 3
            ? "grid-cols-3 gap-5"
            : count === 4
              ? "grid-cols-2 gap-5"
              : "grid-cols-3 gap-4";

    const cardPad = count >= 5 ? "p-5" : "p-7";
    const valueClass = count >= 5 ? "text-[42px]" : "text-[54px]";

    return (
      <div className="flex-1 flex flex-col justify-between py-2 gap-5 min-h-0">
        <div className="flex flex-wrap items-end justify-between gap-4 shrink-0">
          <div className="max-w-[700px]">
            <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
              {product ? `${product.code} · ${product.name}` : "Сравнение состояний"}
            </span>
            <h2 className="text-[42px] font-black tracking-tight leading-tight mt-1 st-text whitespace-pre-line">
              {slide.data.headline}
            </h2>
          </div>

          <div className="st-card-subtle p-1.5 flex items-center gap-1.5">
            <div
              className={`px-4 py-1.5 rounded-xl text-sm font-bold transition-all ${
                !showAfter ? "st-accent-bg text-slate-950" : "st-muted"
              }`}
            >
              {slide.data.beforeTitle}
            </div>
            <div
              className={`px-4 py-1.5 rounded-xl text-sm font-bold transition-all ${
                showAfter ? "st-accent-bg text-slate-950" : "st-muted"
              }`}
            >
              {slide.data.afterTitle}
            </div>
          </div>
        </div>

        <div className={`grid ${gridClass} flex-1 items-stretch min-h-0`}>
          {rows.map((r, idx) => (
            <div
              key={idx}
              className={`st-card ${cardPad} flex flex-col justify-between`}
              style={{ borderColor: showAfter ? "var(--p-accent-border)" : undefined }}
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-lg font-bold st-text">{r.metric}</span>
                {showAfter && r.delta?.trim() && (
                  <span className="st-pill px-3 py-1 text-xs font-bold tabular">{r.delta}</span>
                )}
              </div>

              <div className="mt-4">
                <div className="text-xs uppercase tracking-wider st-muted mb-1">
                  {showAfter ? slide.data.afterTitle : slide.data.beforeTitle}
                </div>
                <div
                  className={`${valueClass} font-black tabular leading-none transition-all duration-300 ${
                    showAfter ? "st-accent-text" : "st-muted"
                  }`}
                >
                  {showAfter ? r.after : r.before}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col justify-between py-2 min-h-0">
      <div className="max-w-[780px] shrink-0">
        <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
          {product ? `${product.code} · ${product.name}` : "Сравнение"}
        </span>
        <h2 className="text-[44px] font-black tracking-tight leading-tight mt-1 st-text whitespace-pre-line">
          {slide.data.headline}
        </h2>
      </div>

      <div className="st-card overflow-hidden my-auto">
        <div className="grid grid-cols-12 px-7 py-4 border-b st-border text-xs uppercase tracking-wider font-semibold st-muted">
          <div className="col-span-4">Метрика</div>
          <div className="col-span-3">{slide.data.beforeTitle}</div>
          <div className="col-span-3 st-accent-text">{slide.data.afterTitle}</div>
          <div className="col-span-2 text-right">Изменение</div>
        </div>
        <div className="divide-y st-border">
          {rows.map((r, idx) => (
            <div
              key={idx}
              className={`grid grid-cols-12 px-7 ${count > 4 ? "py-3.5" : "py-5"} items-center`}
            >
              <div className="col-span-4 text-[18px] font-semibold st-text">{r.metric}</div>
              <div className="col-span-3 text-[17px] st-muted tabular">{r.before}</div>
              <div className="col-span-3 text-[19px] font-bold st-text tabular flex items-center gap-2">
                <ArrowRight className="w-4 h-4 st-accent-text shrink-0" />
                <span>{r.after}</span>
              </div>
              <div className="col-span-2 text-right">
                {r.delta?.trim() && (
                  <span className="st-pill px-3 py-1 text-xs font-bold tabular">{r.delta}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

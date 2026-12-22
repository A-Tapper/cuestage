import type { Product, Slide } from "@annual/shared";
import { SvgLines } from "./SvgLines";

interface Props {
  slide: Extract<Slide, { layout: "chart" }>;
  product: Product | undefined;
}

const DONUT_PALETTE = [
  "var(--p-accent)",
  "#38BDF8",
  "#10B981",
  "#A855F7",
  "#F43F5E",
  "#EAB308",
  "#14B8A6",
  "#F97316"
];

export function ChartLayout({ slide, product }: Props) {
  const { headline, subtitle, chartType, unit, primaryLabel, secondaryLabel, points, callout } =
    slide.data;
  const safePoints = points.slice(0, 8);
  const maxVal = Math.max(
    1,
    ...safePoints.map((p) => Math.max(Number(p.value) || 0, Number(p.secondaryValue) || 0))
  );
  const hasSecondary = safePoints.some((p) => p.secondaryValue !== undefined);
  const totalValue = safePoints.reduce((acc, p) => acc + Math.max(0, Number(p.value) || 0), 0);

  return (
    <div className="flex-1 flex flex-col justify-between py-2 gap-4 min-h-0">
      <div className="flex items-end justify-between gap-6 shrink-0">
        <div className="max-w-[780px]">
          <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
            {product ? `${product.code} · ${product.name}` : "Аналитика"}
          </span>
          <h2 className="text-[40px] font-black tracking-tight leading-tight mt-1 st-text">
            {headline}
          </h2>
          {subtitle && <p className="text-base st-muted mt-1">{subtitle}</p>}
        </div>

        {(primaryLabel || secondaryLabel) && chartType !== "donut" && (
          <div className="flex items-center gap-4 text-xs font-semibold st-muted shrink-0 pb-1">
            {primaryLabel && (
              <span className="flex items-center gap-1.5 st-text">
                <span className="w-3 h-3 rounded-sm st-accent-bg inline-block" />
                {primaryLabel}
              </span>
            )}
            {hasSecondary && secondaryLabel && (
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-slate-400/45 inline-block" />
                {secondaryLabel}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="st-card p-6 flex-1 min-h-0 flex flex-col justify-between gap-3">
        {chartType === "bar" && (
          <div className="flex-1 min-h-0 flex flex-col justify-end pt-4">
            <div className="flex-1 flex items-end gap-5 px-4 pb-2 border-b st-border min-h-0">
              {safePoints.map((pt, idx) => {
                const h1 = Math.max(4, ((Number(pt.value) || 0) / maxVal) * 100);
                const h2 =
                  pt.secondaryValue !== undefined
                    ? Math.max(4, ((Number(pt.secondaryValue) || 0) / maxVal) * 100)
                    : null;

                return (
                  <div key={idx} className="flex-1 h-full flex flex-col items-center justify-end gap-2">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-lg font-black tabular st-accent-text">
                        {pt.value}
                        {unit ? ` ${unit}` : ""}
                      </span>
                      {pt.tag && (
                        <span className="st-pill px-2 py-0.5 text-[10px] font-bold uppercase">
                          {pt.tag}
                        </span>
                      )}
                    </div>
                    <div className="w-full flex-1 flex items-end justify-center gap-2 max-w-[110px]">
                      <div
                        className="flex-1 rounded-t-xl transition-all duration-500 st-accent-bg"
                        style={{ height: `${h1}%` }}
                      />
                      {h2 !== null && (
                        <div
                          className="w-[38%] rounded-t-lg transition-all duration-500 bg-slate-400/35"
                          style={{ height: `${h2}%` }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex gap-5 px-4 pt-2.5 shrink-0">
              {safePoints.map((pt, idx) => (
                <div key={idx} className="flex-1 text-center text-sm font-bold st-text truncate">
                  {pt.label}
                </div>
              ))}
            </div>
          </div>
        )}

        {chartType === "line" && (
          <div className="flex-1 min-h-0 flex flex-col">
            <svg viewBox="0 0 960 320" className="w-full flex-1 min-h-0 overflow-visible">
              <defs>
                <linearGradient id={`chartArea-${slide.id}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--p-accent)" stopOpacity="0.34" />
                  <stop offset="100%" stopColor="var(--p-accent)" stopOpacity="0.01" />
                </linearGradient>
              </defs>
              {[0.25, 0.5, 0.75, 1].map((t) => {
                const y = 260 - t * 220;
                return (
                  <line
                    key={t}
                    x1="40"
                    y1={y}
                    x2="920"
                    y2={y}
                    stroke="var(--st-border)"
                    strokeDasharray="4 6"
                  />
                );
              })}
              {safePoints.length > 0 && (() => {
                const stepX = safePoints.length > 1 ? 840 / (safePoints.length - 1) : 0;
                const coords = safePoints.map((pt, i) => ({
                  x: safePoints.length > 1 ? 60 + i * stepX : 480,
                  y: 260 - ((Number(pt.value) || 0) / maxVal) * 210,
                  pt
                }));
                const linePts = coords.map((c) => `${c.x},${c.y}`).join(" ");
                const areaPts = `60,260 ${linePts} ${coords[coords.length - 1].x},260`;
                const secCoords = hasSecondary
                  ? safePoints.map((pt, i) => ({
                      x: safePoints.length > 1 ? 60 + i * stepX : 480,
                      y: 260 - ((Number(pt.secondaryValue ?? 0) || 0) / maxVal) * 210
                    }))
                  : [];

                return (
                  <>
                    {safePoints.length > 1 && (
                      <polygon points={areaPts} fill={`url(#chartArea-${slide.id})`} />
                    )}
                    {secCoords.length > 1 && (
                      <polyline
                        fill="none"
                        stroke="var(--st-muted)"
                        strokeOpacity="0.45"
                        strokeWidth="3"
                        strokeDasharray="7 6"
                        points={secCoords.map((c) => `${c.x},${c.y}`).join(" ")}
                      />
                    )}
                    {safePoints.length > 1 && (
                      <polyline
                        fill="none"
                        stroke="var(--p-accent)"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        points={linePts}
                      />
                    )}
                    {coords.map((c, idx) => (
                      <g key={idx}>
                        <circle
                          cx={c.x}
                          cy={c.y}
                          r="7"
                          fill="var(--st-bg)"
                          stroke="var(--p-accent)"
                          strokeWidth="3.5"
                        />
                        <text
                          x={c.x}
                          y={c.y - 16}
                          textAnchor="middle"
                          fill="var(--p-accent-text)"
                          fontSize="16"
                          fontWeight="800"
                        >
                          <SvgLines x={c.x} fromBottom text={String(c.pt.value) + (unit ? " " + unit : "")}/>
                        </text>
                        <text
                          x={c.x}
                          y="296"
                          textAnchor="middle"
                          fill="var(--st-text)"
                          fontSize="15"
                          fontWeight="700"
                        >
                          <SvgLines x={c.x} text={c.pt.label}/>
                        </text>
                      </g>
                    ))}
                  </>
                );
              })()}
            </svg>
          </div>
        )}

        {chartType === "donut" && (
          <div className="flex-1 min-h-0 grid grid-cols-12 gap-8 items-center">
            <div className="col-span-5 flex items-center justify-center relative">
              <svg viewBox="0 0 240 240" className="w-[260px] h-[260px] -rotate-90">
                <circle
                  cx="120"
                  cy="120"
                  r="86"
                  fill="none"
                  stroke="var(--st-border)"
                  strokeWidth="30"
                />
                {(() => {
                  const r = 86;
                  const c = 2 * Math.PI * r;
                  let offset = 0;
                  return safePoints.map((pt, idx) => {
                    const val = Math.max(0, Number(pt.value) || 0);
                    const frac = totalValue > 0 ? val / totalValue : 0;
                    const len = frac * c;
                    const el = (
                      <circle
                        key={idx}
                        cx="120"
                        cy="120"
                        r={r}
                        fill="none"
                        stroke={DONUT_PALETTE[idx % DONUT_PALETTE.length]}
                        strokeWidth="30"
                        strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
                        strokeDashoffset={-offset}
                      />
                    );
                    offset += len;
                    return el;
                  });
                })()}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <div className="text-[11px] uppercase tracking-widest st-muted">Итого</div>
                <div className="text-3xl font-black tabular st-text">
                  {totalValue}
                  {unit ? ` ${unit}` : ""}
                </div>
              </div>
            </div>

            <div className="col-span-7 space-y-2.5">
              {safePoints.map((pt, idx) => {
                const pct =
                  totalValue > 0 ? Math.round(((Number(pt.value) || 0) / totalValue) * 100) : 0;
                return (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-4 px-4 py-2.5 rounded-xl border st-border"
                    style={{ background: "var(--st-surface-subtle)" }}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0"
                        style={{ backgroundColor: DONUT_PALETTE[idx % DONUT_PALETTE.length] }}
                      />
                      <span className="text-base font-bold st-text truncate">{pt.label}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-base font-black tabular st-accent-text">
                        {pt.value}
                        {unit ? ` ${unit}` : ""}
                      </span>
                      <span className="st-pill px-2.5 py-0.5 text-xs font-bold tabular w-12 text-center">
                        {pct}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {callout && (
          <div
            className="rounded-xl px-4 py-2.5 text-sm font-semibold st-accent-text border flex items-center justify-between shrink-0"
            style={{
              background: "var(--p-accent-soft)",
              borderColor: "var(--p-accent-border)"
            }}
          >
            <span>{callout}</span>
          </div>
        )}
      </div>
    </div>
  );
}

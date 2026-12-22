import type { ChartData, ChartPoint } from "@annual/shared";
import "./chart.css";

const fmt = new Intl.NumberFormat("ru-RU", {maximumSignificantDigits: 12});
const palette = ["var(--v)", "var(--y)", "var(--lil)", "var(--ink)", "#7769d1", "#ffee96", "#2b1d86", "#8d80e3"];
const caption = (p: ChartPoint) => [p.label, p.tag].filter(Boolean).join(" · ");
const size = (px: number) => px / 19.2 + "cqw";
const percent = (n: number) => n + "%";
const delay = (i: number) => (.48 + i * .09) + "s";

function Donut({points, unit, primaryLabel, callout}: ChartData) {
  const sum = points.reduce((n, p) => n + Math.max(0, p.value), 0);
  const format = (n: number) => fmt.format(n) + (unit ? (unit === "%" ? "" : " ") + unit : "");
  let start = 0;
  const segments = points.map((p, i) => {
    const from = start;
    start += 100 * Math.max(0, p.value) / (sum || 1);
    return palette[i % palette.length] + " " + from + "% " + start + "%";
  });
  const largest = points.reduce((a, b) => b.value > a.value ? b : a);
  // A percentage in the centre identifies the leading category only for a complete distribution.
  const lead = unit === "%" && Math.abs(sum - 100) <= .5 && points.every(p => p.value >= 0);
  const total = fmt.format(lead ? largest.value : sum) + (unit === "%" ? "%" : "");
  const description = lead ? (largest.label.length <= 32 ? largest.label : "Максимальная доля") : ["Всего", unit === "%" ? "" : unit].filter(Boolean).join(", ");
  return <div className="ho-chart ho-pie ho-up" data-dense={points.length + Number(!!callout) + Number(!!primaryLabel) > 5 || undefined}>
    <div className="ho-disc">
      <div className="ho-ring ho-pop">
        <i style={{background: sum ? "conic-gradient(" + segments.join(",") + ")" : "#dedce5"}} />
        <div><strong style={{fontSize: `min(18cqi, ${86 / total.length}cqi)`}}>{total}</strong>
          <span>{description}</span></div>
      </div>
    </div>
    <div className="ho-key">
      {primaryLabel && <b>{primaryLabel}</b>}
      {points.map((p, i) => <div className="ho-slice" data-major={p === largest && sum > 0 || undefined} key={i}>
        <i style={{background: palette[i % palette.length]}} />
        <span>{caption(p)}</span><b>{format(p.value)}</b></div>)}
      {callout && <div className="ho-insight">{callout}</div>}
    </div>
  </div>;
}

export function HandoffChart({ data }: {data: ChartData}) {
  const {points, chartType, callout, primaryLabel, secondaryLabel} = data;
  const unit = data.unit?.trim();
  if (!points.length) return null;
  if (chartType === "donut") return <Donut {...data} unit={unit} />;

  const line = chartType === "line";
  const n = points.length;
  const secondary = points.some(p => p.secondaryValue !== undefined);
  const values = points.flatMap(p => p.secondaryValue === undefined ? [p.value] : [p.value, p.secondaryValue]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const labelLength = Math.max(...points.map(p => caption(p).length));
  const horizontal = !line && !secondary && min >= 0 && labelLength > 15;
  const wide = horizontal || secondary && n > 5 || n * labelLength > 100 || data.headline.length > 68;
  const floor = line ? min : Math.min(0, min);
  const ceil = line ? max : Math.max(0, max);
  // Reserve an outer band for labels, including at the negative extreme.
  const bottom = line || min < 0 ? 84 : 100;
  const top = ceil === 0 && !line ? 0 : 15;
  const y = (v: number) => floor === ceil ? (line ? 50 : bottom) :
    bottom - (bottom - top) * (v - floor) / (ceil - floor);
  const base = y(0);
  const x = (i: number) => 100 * (i + .5) / n;
  const format = (v: number) => fmt.format(v) + (unit === "%" ? "%" : "");
  const digits = Math.max(...values.map(v => format(v).length));
  const slot = (wide ? 1580 : 880) / n / (secondary && !line ? 2 : 1);
  const font = Math.min(34, slot * 1.4 / digits);
  const series = secondary ? ["value", "secondaryValue"] as const : ["value"] as const;
  return <div className={"ho-chart ho-" + (line ? "line" : "bars") + (wide ? " ho-wide" : "")}>
    <div className="ho-graph ho-up">
      {(primaryLabel?.trim() || (secondary && secondaryLabel?.trim()) || unit && unit !== "%") && <div className="ho-legend">
        {primaryLabel?.trim() && <span>{primaryLabel}</span>}
        {secondary && secondaryLabel?.trim() && <span>{secondaryLabel}</span>}
        {unit && unit !== "%" && <b>{unit}</b>}
      </div>}
      {horizontal ? <div className="ho-rank" style={{paddingRight:size(digits * 24 + 28)}}>
        {points.map((p, i) => <div key={i}>
          <span>{caption(p)}</span>
          <div><i style={{width:percent(100 * p.value / (max || 1)), animationDelay:delay(i)}} />
            <strong>{format(p.value)}</strong></div>
        </div>)}
      </div> : <>
        <div className="ho-plot" style={{fontSize: size(font)}}>
          {line ? <>
            {[15, 38, 61, 84].map(t => <i key={t} className="ho-guide" style={{top: percent(t)}} />)}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {series.map(key => <path key={key} className={"ho-stroke ho-" + key}
                vectorEffect="non-scaling-stroke"
                d={points.map((p, i) => {
                  const value = p[key];
                  if (value === undefined) return "";
                  return (points[i-1]?.[key] === undefined ? "M" : "L") + x(i) + "," + y(value);
                }).join(" ")} />)}
            </svg>
          </> : <i className="ho-guide" style={{top: percent(base)}} />}
          {points.map((p, i) => <div className="ho-column" key={i}>
            {series.map((key, j) => {
              const v = p[key];
              if (v === undefined) return null;
              // Place the label outside a valley instead of covering the two adjacent segments.
              const valley = !secondary && i > 0 && i + 1 < n && v < points[i-1].value && v < points[i+1].value;
              const below = line ? (j ? v <= p.value : valley || v < (p.secondaryValue ?? v)) : v < 0;
              const paired = !line && p.secondaryValue !== undefined;
              const left = !paired ? "50%" : j ? "72%" : "28%";
              const top = percent(y(v));
              const color = secondary || line ? j ? "var(--lil)" : "var(--v)" :
                i === n - 1 ? "var(--y)" : i >= Math.floor(n * .6) ? "var(--v)" : "var(--lil)";
              return <div key={key}>
                {line ? <i className="ho-point" style={{left, top, borderColor:color}} /> :
                  <i className="ho-bar" style={{left, top:percent(Math.min(y(v),base)), height:percent(Math.abs(y(v)-base)),
                    width:paired ? "40%" : "calc(100% - 1.25cqw)", background:color, transformOrigin:v < 0 ? "top" : "bottom",
                    animationDelay:delay(i)}} />}
                <strong style={{left, top}} className={below ? "ho-under" : ""}>{format(v)}</strong>
              </div>;
            })}
          </div>)}
        </div>
        <div className="ho-axis" style={{fontSize:size(n * labelLength > 90 ? 22 : 26)}}>
          {points.map((p, i) => <span key={i}>{caption(p)}</span>)}
        </div>
      </>}
    </div>
    {callout && <div className="ho-insight ho-up">{callout}</div>}
  </div>;
}

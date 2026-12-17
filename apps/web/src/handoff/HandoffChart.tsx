import type { ChartData } from "@annual/shared";

const palette = ["#5848C3", "#FFDD2D", "#BAB3EC", "#2B1D86", "#7769D1", "#FFEE96", "#1F1B2E", "#8D80E3"];
const fmt = new Intl.NumberFormat("ru-RU", {maximumSignificantDigits: 12});

export function HandoffChart({ data }: {data: ChartData}) {
  const {points, chartType, unit = "", callout} = data;
  const format = (v: number) => fmt.format(v) + (!unit || unit === "%" ? "" : " ") + unit;
  if (!points.length) return null;

  if (chartType === "donut") {
    const sum = points.reduce((n, p) => n + Math.max(0, p.value), 0);
    let start = 0;
    const segments = points.map((p, i) => {
      const from = start;
      start += 100 * Math.max(0, p.value) / (sum || 1);
      return palette[i % palette.length] + " " + from + "% " + start + "%";
    });
    return <div className="ho-chart ho-up">
      <div className="ho-pie">
        <div className="ho-ring" style={{background: sum ? "conic-gradient(" + segments.join(",") + ")" : "#ede8f6"}}>
          <strong>{format(sum)}</strong>
        </div>
        <div className="ho-key">
          {points.map((p, i) => <div key={i}><i style={{background: palette[i % palette.length]}} />
            <span>{[p.label, p.tag].filter(Boolean).join(" · ")}</span><b>{format(p.value)}</b></div>)}
        </div>
      </div>
      {callout && <div className="ho-note">{callout}</div>}
    </div>;
  }

  const line = chartType === "line";
  const secondary = points.some(p => p.secondaryValue !== undefined);
  const values = points.flatMap(p => p.secondaryValue === undefined ? [p.value] : [p.value, p.secondaryValue]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const floor = line && max > min ? min : Math.min(0, min);
  const ceil = line && max > min ? max : Math.max(0, max);
  const y = (v: number) => 85 - 68 * (v - floor) / (ceil - floor || 1);
  const base = y(0);
  const x = (i: number) => 100 * (i + .5) / points.length;
  const labels = Math.max(...values.map(v => format(v).length));
  const font = Math.max(22, Math.min(36, 2420 / points.length / labels / (secondary && !line ? 2 : 1)));
  const series = secondary ? ["value", "secondaryValue"] as const : ["value"] as const;
  return <div className="ho-chart ho-up">
    {(secondary || data.primaryLabel) && <div className="ho-legend">
      <span>{data.primaryLabel || "1"}</span>
      {secondary && <span>{data.secondaryLabel || "2"}</span>}
    </div>}
    <div className="ho-plot" style={{fontSize: font / 19.2 + "cqw"}}>
      {line ? <>
        {[17, 34, 51, 68, 85].map(top => <i key={top} className="ho-guide" style={{top: top + "%"}} />)}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {series.map(key => (
            <path key={key} pathLength="1" className={"ho-stroke ho-" + key}
              d={points.map((p, i) => {
                const value = p[key];
                if (value === undefined) return "";
                return (points[i-1]?.[key] === undefined ? "M" : "L") + x(i) + "," + y(value);
              }).join(" ")} />
          ))}
        </svg>
      </> : <i className="ho-guide" style={{top: base + "%"}} />}
      {points.map((p, i) => <div className="ho-column" key={i}>
        {series.map((key, j) => {
          const v = p[key];
          if (v === undefined) return null;
          const bottomLabel = line ? secondary && (j ? v <= p.value : v < (p.secondaryValue ?? v)) : v < 0;
          const left = line || !secondary ? "50%" : j ? "72%" : "28%";
          const top = y(v) + "%";
          const color = j ? "var(--lil)" : !line && !secondary && i === points.length - 1 ? "var(--y)" : "var(--v)";
          return <div key={key}>
            {line ? <i className="ho-point" style={{left, top, borderColor: color}} /> :
              <i className="ho-bar" style={{left, top: Math.min(y(v),base) + "%", height: Math.abs(y(v)-base) + "%",
                width: secondary ? "41%" : "76%", background: color, transformOrigin: v < 0 ? "top" : "bottom",
                animationDelay: (.4 + .09 * i) + "s"}} />}
            <strong style={{left, top}} className={bottomLabel ? "ho-under" : ""}>{format(v)}</strong>
          </div>;
        })}
      </div>)}
    </div>
    <div className="ho-axis">
      {points.map((p, i) => <span key={i}>{[p.label, p.tag].filter(Boolean).join(" · ")}</span>)}
    </div>
    {callout && <div className="ho-note">{callout}</div>}
  </div>;
}

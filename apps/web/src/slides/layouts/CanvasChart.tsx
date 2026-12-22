import type { CanvasElement } from "@annual/shared";
import { SvgLines } from "./SvgLines";

export function CanvasChart({ element }: { element: CanvasElement }) {
  const { w, h, rows = [], chartKind, chartColors = [] } = element;
  const [header, ...data] = rows;
  if (!header || !data.length) return null;
  const palette = ["#4472c4", "#ed7d31", "#a5a5a5", "#ffc000", "#70ad47", "#5b9bd5"];
  const color = (i: number) => chartColors[i] || palette[i % palette.length];
  const series = header.slice(1).map((_, i) => data.map((row) => Number(row[i + 1]?.replace(",", ".")) || 0));
  const size = Math.max(9, Math.min(w / 30, h / 16, 18));
  const lines = (text?: string) => text?.split("\n").length || 1;
  const legend = size * (2.2 + (lines(header[0]) - 1) * 1.1);
  const top = legend + size * (.8 + (Math.max(1, ...header.slice(1).map(lines)) - 1) * 1.1);
  const bottom = Math.max(top, h - size * (2 + (Math.max(1, ...data.map(r => lines(r[0]))) - 1) * 1.1));
  const max = Math.max(0, ...series.map((values) => values.reduce((a, b) => Math.max(a, b), 0)));
  const min = Math.min(0, ...series.map((values) => values.reduce((a, b) => Math.min(a, b), 0)));
  const y = (n: number) => top + ((max - n) / (max - min || 1)) * (bottom - top);
  const step = w / data.length;
  const circular = chartKind === "pie" || chartKind === "donut";
  let legendLines = 0;
  const labelY = circular ? data.map(row => {
    const position = top + legendLines * size * 1.25;
    legendLines += lines(row[0]);
    return position;
  }) : [];
  const sum = series[0]?.reduce((a, b) => a + Math.abs(b), 0) || 1;
  let progress = 0;
  return (
    <svg
      width="100%"
      height="100%"
      viewBox={"0 0 " + w + " " + h}
      style={{ fontFamily: "Arial", fontSize: size }}
    >
      <text fill="currentColor" textAnchor="middle" x={w / 2} y={size}>
        <SvgLines x={w / 2} text={header[0] ?? ""}/>
      </text>
      {circular ? (
        <>
          {series[0]?.map((v, i) => {
            const fraction = Math.abs(v) / sum;
            const start = progress;
            progress += fraction;
            const r = Math.min(w / 4, (bottom - top) / 2);
            const stroke = chartKind === "pie" ? r : r * 0.5;
            return (
              <g key={i}>
                <circle
                  transform={"translate(" + w * 0.32 + " " + (top + bottom) / 2 + ") rotate(-90)"}
                  r={r - stroke / 2}
                  fill="none"
                  stroke={color(i)}
                  strokeWidth={stroke}
                  pathLength={1}
                  strokeDasharray={fraction + " " + (1 - fraction)}
                  strokeDashoffset={-start}
                />
                <text x={w * 0.63} y={labelY[i]} fill={color(i)}>
                  <SvgLines x={w * 0.63} text={[data[i][0], v].filter(t => t !== "").join(" · ")}/>
                </text>
              </g>
            );
          })}
        </>
      ) : (
        <>
          <line x2={w} y1={y(0)} y2={y(0)} stroke="currentColor" />
          {data.map((r, i) => (
            <text key={i} x={(i + 0.5) * step} y={h - size * 0.5} textAnchor="middle" fill="currentColor">
              <SvgLines x={(i + 0.5) * step} text={r[0] ?? ""} fromBottom/>
            </text>
          ))}
          {series.map((values, j) => (
            <g key={j} fill={color(j)}>
              <text x={(w * (j + 0.5)) / series.length} y={legend} textAnchor="middle">
                <SvgLines x={(w * (j + 0.5)) / series.length} text={header[j + 1] ?? ""}/>
              </text>
              {chartKind === "line" ? (
                <polyline
                  strokeWidth={2}
                  fill="none"
                  stroke={color(j)}
                  points={values.map((v, i) => (i + 0.5) * step + "," + y(v)).join(" ")}
                />
              ) : (
                values.map((v, i) => (
                  <rect
                    key={i}
                    x={step * (i + 0.1 + (0.8 * j) / series.length)}
                    y={Math.min(y(v), y(0))}
                    width={(step * 0.8) / series.length}
                    height={Math.abs(y(v) - y(0))}
                  />
                ))
              )}
            </g>
          ))}
        </>
      )}
    </svg>
  );
}

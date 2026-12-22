// SVG <text> needs an explicit baseline and reset of x for each new line.
export function SvgLines({text, x, fromBottom = false}: {text: string; x: number; fromBottom?: boolean}) {
  const lines = text.split(/\r?\n/);
  if (lines.length === 1) return text;
  return <>{lines.map((line, i) => <tspan key={i} x={x}
    dy={((i ? 1 : fromBottom ? 1 - lines.length : 0) * 1.1) + "em"}>{line || "\u00a0"}</tspan>)}</>;
}

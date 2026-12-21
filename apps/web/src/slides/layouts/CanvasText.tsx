import type { CSSProperties } from "react";
import type { CanvasElement, CanvasElementStyle, CanvasParagraph } from "@annual/shared";

type TextBox = NonNullable<CanvasElement["textBox"]>;
export const plainText = (box: TextBox) =>
  box.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n");

// Reapply an input edit to just the affected range. A plain textarea should
// never flatten the colours, font sizes or paragraphs outside that edit.
export function patchCanvasText(el: CanvasElement, content: string): Partial<CanvasElement> {
  const box = el.textBox;
  if (!box?.paragraphs.length) return { content };
  const old = plainText(box);
  let start = 0,
    tail = 0;
  while (start < old.length && old[start] === content[start]) start++;
  while (
    tail < Math.min(old.length, content.length) - start &&
    old[old.length - tail - 1] === content[content.length - tail - 1]
  )
    tail++;
  const paragraphs: CanvasParagraph[] = [];
  let at = 0,
    inserted = false;
  const begin = (p: CanvasParagraph) => paragraphs.push({ ...p, runs: [] });
  const append = (text: string, style: CanvasElementStyle) => {
    const runs = paragraphs[paragraphs.length - 1].runs;
    const prev = runs[runs.length - 1];
    if (prev?.style === style) prev.text += text;
    else if (text || !prev) runs.push({ text, style });
  };
  box.paragraphs.forEach((p, i) => {
    if (!i || at < start || at >= old.length - tail) begin(p);
    if (i) at++;
    for (const [j, run] of p.runs.entries()) {
      const end = at + run.text.length;
      if (at < start) append(run.text.slice(0, start - at), run.style);
      // Replacing a whole run should inherit its own style, even when
      // the selection starts exactly at the end of the preceding run.
      const boundary = end === start && (j === p.runs.length - 1 || old.length - tail === start);
      if (!inserted && (end > start || boundary)) {
        content
          .slice(start, content.length - tail)
          .split("\n")
          .forEach((line, j) => {
            if (j) begin(p);
            append(line, run.style);
          });
        inserted = true;
      }
      if (end > old.length - tail) append(run.text.slice(Math.max(0, old.length - tail - at)), run.style);
      if (!paragraphs[paragraphs.length - 1].runs.length) append("", run.style);
      at = end;
    }
  });
  return { content, textBox: { ...box, paragraphs } };
}

export function textStyle(st: CanvasElementStyle): CSSProperties {
  // A browser strike sits near the optical centre of uppercase letters.
  // PowerPoint draws it lower, through the x-height, including on wrapped lines.
  const strike = st.decoration?.includes("line-through");
  return {
    fontFamily: st.fontFamily ? JSON.stringify(st.fontFamily) + ", sans-serif" : undefined,
    fontSize: st.fontSize,
    fontStyle: st.fontStyle,
    fontWeight: st.fontWeight === "black" ? 900 : st.fontWeight,
    letterSpacing: st.letterSpacing,
    color: st.color,
    textDecoration: st.decoration?.replace("line-through", "").trim(),
    textDecorationThickness: ".045em",
    backgroundImage: strike ? "linear-gradient(currentColor,currentColor)" : undefined,
    backgroundRepeat: "no-repeat",
    backgroundPosition: "0 61%",
    backgroundSize: "100% max(1px, .045em)"
  };
}

export function CanvasText({ element }: { element: CanvasElement }) {
  const box = element.textBox!;
  const paragraphs =
    plainText(box) === (element.content ?? "")
      ? box.paragraphs
      : (patchCanvasText(element, element.content ?? "").textBox?.paragraphs ?? []);
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent:
          box.vertical === "middle" ? "center" : box.vertical === "bottom" ? "flex-end" : "flex-start",
        padding: box.padding.map((v) => v + "px").join(" "),
        whiteSpace: box.nowrap ? "pre" : "pre-wrap",
        wordBreak: "normal",
        overflowWrap: "normal",
        letterSpacing: "normal",
        textTransform: "none"
      }}
    >
      {paragraphs.map((p, i) => {
        const size = p.runs[0]?.style.fontSize || element.style?.fontSize || 16;
        return (
          <div
            key={i}
            style={{
              flex: "none",
              position: "relative",
              fontSize: size,
              marginLeft: p.left,
              // Compensate for subpixel baseline rounding and proportional leading.
              top: p.fixedHeight ? 0 : 1 + size * (0.01 + ((p.lineHeight ?? 1.2) - 1.2) * 0.5),
              textAlign: p.align,
              textIndent: p.bullet ? 0 : p.indent,
              paddingTop: p.before,
              paddingBottom: i === paragraphs.length - 1 ? 0 : p.after,
              lineHeight: p.fixedHeight ? p.fixedHeight + "px" : p.lineHeight
            }}
          >
            {p.bullet && (
              <span style={{ ...textStyle(p.runs[0]?.style ?? {}), position: "absolute", left: p.indent }}>
                {p.bullet}
              </span>
            )}
            {p.runs.map((r, j) => (
              <span key={j} style={textStyle(r.style)}>
                {r.text}
              </span>
            ))}
            {!p.runs.some((r) => r.text) && <br />}
          </div>
        );
      })}
    </div>
  );
}

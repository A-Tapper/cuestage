import type PptxGenJS from "pptxgenjs";

const pxPerInch = 96;
const pointPerPx = 72 / pxPerInch;

export type EditableLine = { text: string; options: PptxGenJS.TextPropsOptions & { transparency: number } };

function transformText(text: string, transform: string): string {
  if (transform === "uppercase") return text.toUpperCase();
  if (transform === "lowercase") return text.toLowerCase();
  if (transform === "capitalize") return text.replace(/\p{L}+/gu, (word) => word[0].toUpperCase() + word.slice(1));
  return text;
}

function measuredLines(node: Text): { text: string; rect: DOMRect }[] {
  const range = document.createRange();
  range.selectNodeContents(node);
  if (range.getClientRects().length <= 1) {
    return [{ text: node.data.trim(), rect: range.getBoundingClientRect() }];
  }

  const lines: { text: string; rect: DOMRect }[] = [];
  let start = 0;
  let lastTop: number | undefined;
  let offset = 0;
  const store = (end: number) => {
    range.setStart(node, start);
    range.setEnd(node, end);
    const text = node.data.slice(start, end).trim();
    if (text) lines.push({ text, rect: range.getBoundingClientRect() });
  };

  for (const character of node.data) {
    range.setStart(node, offset);
    range.setEnd(node, offset + character.length);
    const rect = range.getBoundingClientRect();
    if (rect.width > 0) {
      if (lastTop !== undefined && Math.abs(lastTop - rect.top) > 2) {
        store(offset);
        start = offset;
      }
      lastTop = rect.top;
    }
    offset += character.length;
  }
  store(node.length);
  return lines;
}

function metrics(parent: HTMLElement, stage: HTMLElement) {
  let opacity = 1;
  let scale = 1;
  const clips = [stage.getBoundingClientRect()];
  for (let element: HTMLElement | null = parent; element; element = element.parentElement) {
    const style = getComputedStyle(element);
    opacity *= Number(style.opacity);
    if (opacity === 0 || style.visibility !== "visible" || style.filter !== "none" || style.mixBlendMode !== "normal") return;
    if (style.clipPath !== "none" || style.maskImage !== "none") return;
    if (style.transform !== "none") {
      const matrix = new DOMMatrixReadOnly(style.transform);
      if (!matrix.is2D || matrix.b || matrix.c || matrix.a <= 0 || matrix.a !== matrix.d) return;
      scale *= matrix.a;
    }
    if (style.overflowX !== "visible" && style.overflowY !== "visible") clips.push(element.getBoundingClientRect());
    if (element === stage) break;
  }
  return { opacity, scale, clips };
}

function fontName(family: string): string {
  const first = family.split(",")[0].trim().replace(/^['"]|['"]$/g, "");
  if (["T-Sans", "sans-serif", "system-ui", "ui-sans-serif", "-apple-system"].includes(first)) return "Arial";
  if (["serif", "ui-serif"].includes(first)) return "Times New Roman";
  if (["monospace", "ui-monospace"].includes(first)) return "Courier New";
  return first;
}

export function extractEditableText(stage: HTMLElement, clone: HTMLElement): EditableLine[] {
  const live = document.createTreeWalker(stage, NodeFilter.SHOW_TEXT);
  const staticCopy = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT);
  const origin = stage.getBoundingClientRect();
  const pixel = document.createElement("canvas");
  pixel.width = pixel.height = 1;
  const ctx = pixel.getContext("2d", { willReadFrequently: true })!;
  const result: EditableLine[] = [];
  const hide: Text[] = [];

  for (let node = live.nextNode(); node; node = live.nextNode()) {
    const target = staticCopy.nextNode() as Text;
    const textNode = node as Text;
    const parent = textNode.parentElement;
    if (!textNode.data.trim() || !(parent instanceof HTMLElement) || parent.closest("svg,video,.ho-ribbon")) continue;
    const geometry = metrics(parent, stage);
    if (!geometry) continue;

    const style = getComputedStyle(parent);
    if (style.writingMode !== "horizontal-tb" || style.backgroundClip === "text" || style.textOverflow === "ellipsis") continue;
    const clamp = style.getPropertyValue("-webkit-line-clamp");
    if (clamp && clamp !== "none") continue;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = style.getPropertyValue("-webkit-text-fill-color") || style.color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    if (!a) continue;
    const color = [r, g, b].map((channel) => channel.toString(16).padStart(2, "0")).join("");
    const lines = measuredLines(textNode);
    // Keep clipped, vertical, and decorative text in the background when Office cannot match it.
    if (!lines.length || lines.some(({ rect }) => rect.width <= 0 || geometry.clips.some((clip) =>
      rect.left < clip.left - 2 || rect.right > clip.right + 2 || rect.top < clip.top - 2 || rect.bottom > clip.bottom + 2,
    ))) continue;

    const fontSize = parseFloat(style.fontSize) * geometry.scale;
    for (const { text, rect } of lines) {
      const left = rect.left - origin.left;
      const top = rect.top - origin.top;
      const value = transformText(text, style.textTransform);
      const family = fontName(style.fontFamily);
      const bold = Number(style.fontWeight) >= 650;
      // A browser-only brand font falls back differently across PowerPoint and Impress.
      // Constrain each native run to the space occupied by the original line.
      ctx.font = (bold ? "bold " : "") + fontSize + 'px "' + family + '"';
      const target = ctx.measureText(value).width;
      const fitted = fontSize * Math.min(1, rect.width / Math.max(1, target));
      result.push({
        text: value,
        options: {
          x: left / pxPerInch,
          y: top / pxPerInch,
          w: Math.min(origin.width - left, Math.max(rect.width + fontSize, rect.width * 1.18)) / pxPerInch,
          h: Math.max(rect.height, fontSize * 1.18) / pxPerInch,
          fontFace: family,
          fontSize: fitted * pointPerPx,
          color,
          transparency: (1 - geometry.opacity * a / 255) * 100,
          bold,
          italic: style.fontStyle !== "normal",
          charSpacing: 0,
          margin: 0,
          valign: "middle",
          wrap: false,
        },
      });
    }
    hide.push(target);
  }

  for (const node of hide) {
    const span = document.createElement("span");
    span.style.cssText = "color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important";
    node.replaceWith(span);
    span.append(node);
  }
  return result;
}

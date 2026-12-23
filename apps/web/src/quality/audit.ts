import { checkPresentation, currentCanvas, type CanvasElement, type PublicPresentationConfig, type Slide } from "@annual/shared";

export type Finding = ReturnType<typeof checkPresentation>[number] & {
  action?: { label: string; apply: () => Slide };
};

// WCAG relative luminance. Do not guess at gradients, alpha, or theme variables.
function luminance(value?: string) {
  if (!value || !/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(value)) return;
  const hex = value.length === 4 ? value.slice(1).replace(/./g, "$&$&") : value.slice(1);
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const channel = parseInt(hex.slice(i * 2, i * 2 + 2), 16) / 255;
    return sum + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  }, 0);
}

function wordCount(value: unknown): number {
  if (typeof value === "string") return /^(data:|https?:|\/uploads\/)/.test(value) ? 0 : value.match(/\S+/gu)?.length ?? 0;
  if (!value || typeof value !== "object") return 0;
  return Object.entries(value).reduce((n, [key, v]) =>
    n + (/^(?:id|style|.*Url|.*Code|.*Options|.*Color|pptx.*|.*Style|.*Fit|.*Mode|notes)$/i.test(key) ? 0 : wordCount(v)), 0);
}

export function audit(deck: PublicPresentationConfig, overflow?: (el: CanvasElement) => boolean) {
  const findings: Finding[] = checkPresentation(deck);
  for (const slide of deck.slides) {
    const warn = (code: string, message: string, action?: Finding["action"]) =>
      findings.push({ slideId: slide.id, severity: "warning", code, message, action });
    const words = slide.layout !== "canvas" ? wordCount(slide.data) :
      slide.data.elements.reduce((n, el) => n + (el && !el.hidden ? wordCount(el.content || el.rows) : 0), 0);
    if (words > 80) warn("word-count", `Много текста (около ${words} слов). Перенесите подробности на другой слайд или в заметки.`);
    if (slide.layout !== "canvas") continue;
    const data = slide.data;
    const plain = !data.backgroundImageUrl && !data.backgroundVideoUrl && !data.backgroundHtmlCode && !data.pptxRender;
    for (const el of data.elements) {
      if (!el || el.hidden) continue;
      const name = el.name || el.content?.slice(0, 30) || el.id;
      if ((el.type === "image" && !el.imageUrl && !el.pptxLayer) || (el.type === "video" && !el.mediaUrl)) {
        findings.push({ slideId: slide.id, severity: "error", code: "empty-media", message: `${name}: не выбран файл.` });
      }
      if (!(el.type === "text" || el.type === "shape") || !el.content?.trim()) continue;
      const action = (label: string, patch: Partial<CanvasElement>) => el.locked || el.groupId || el.pptxLayer || el.textBox || data.pptxRender ? undefined : {
        label, apply: (): Slide => ({ ...slide, data: currentCanvas({ ...data,
          elements: data.elements.map(item => item === el ? { ...item, ...patch } : item) }) })
      };
      const angle = (el.rotation ?? 0) * Math.PI / 180;
      const w = Math.abs(Math.cos(angle)) * el.w + Math.abs(Math.sin(angle)) * el.h;
      const h = Math.abs(Math.sin(angle)) * el.w + Math.abs(Math.cos(angle)) * el.h;
      const left = el.x + (el.w - w) / 2, top = el.y + (el.h - h) / 2;
      if (left < -0.5 || top < -0.5 || left + w > 1280.5 || top + h > 720.5) {
        warn("bounds", `${name}: текстовая рамка выходит за границы сцены.`,
          !angle && data.fullBleed && w <= 1280 && h <= 720 ? action("Внести в кадр", {
            x: Math.max(0, Math.min(1280 - w, left)), y: Math.max(0, Math.min(720 - h, top))
          }) : undefined);
      }
      const style = el.style ?? {};
      const size = style.fontSize ?? 24;
      const min = el.textBox?.paragraphs.reduce((n, p) => p.runs.reduce((m, r) => Math.min(m, r.style.fontSize ?? size), n), size) ?? size;
      if (min < 18) warn("small", `${name}: шрифт ${Math.round(min)} px. Для зала лучше от 18 px.`);
      if (!el.textBox && overflow?.(el)) warn("overflow", `${name}: текст может не поместиться в рамку. Увеличьте её или сократите текст.`);
      const fg = luminance(style.color), bg = luminance(style.backgroundColor ?? (plain ? data.backgroundColor : undefined));
      if (fg === undefined || bg === undefined) continue;
      const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      if (ratio < (min >= 24 ? 3 : 4.5)) {
        const dark = bg > 0.179;
        warn("contrast", `${name}: низкий контраст с заданным фоном (${ratio.toFixed(1)}:1).`,
          action(dark ? "Чёрный текст" : "Белый текст", { style: { ...style, color: dark ? "#000000" : "#ffffff" } }));
      }
    }
  }
  return findings;
}

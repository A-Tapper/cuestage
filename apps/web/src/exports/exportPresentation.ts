import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { blockingFigureIssue, getOriginalLayout, type PublicPresentationConfig } from "@annual/shared";
import { ExportFrame, framesFor } from "./ExportFrame";
import { captureStyles, frameImage, height, prepareMarkup, width } from "./capture";
import { htmlWriter } from "./html";
import { extractEditableText } from "./powerpointText";

export type ExportFormat = "html" | "pdf" | "pptx";

function download(file: Blob, title: string, format: ExportFormat) {
  const name = title.replace(/[\u0000-\u001f<>:"/\\|?*]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${name || "Презентация"}.${format}`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export async function exportPresentation(
  format: ExportFormat,
  deck: PublicPresentationConfig,
  onProgress?: (progress: number) => void,
  includeSteps = true,
  editableText = true,
): Promise<void> {
  const issue = blockingFigureIssue(deck);
  if (issue) throw new Error(issue);
  const frames = framesFor(deck).filter(frame => format === "html" || includeSteps ||
    frame.step === (getOriginalLayout(deck.slides[frame.slideIndex].designLayout) ? frame.maxStep : 0));
  if (!frames.length) throw new Error("Добавьте хотя бы один слайд для экспорта.");
  onProgress?.(0);

  const cache = new Map<string, Promise<string>>();
  const css = await captureStyles(cache);
  await Promise.allSettled(Array.from(document.fonts, (font) => font.load()));
  const html = format === "html" ? htmlWriter(deck.title, css) : undefined;
  const pdf = format === "pdf" ? new (await import("jspdf")).jsPDF({
    orientation: "landscape", unit: "pt", format: [width * 0.75, height * 0.75], compress: true,
  }) : undefined;
  pdf?.setProperties({ title: deck.title });
  const pptx = format === "pptx" ? new (await import("pptxgenjs")).default() : undefined;
  if (pptx) {
    pptx.layout = "LAYOUT_WIDE";
    pptx.title = deck.title;
    pptx.author = "CueStage";
  }

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = `position:fixed;left:-${width * 2}px;top:0;width:${width}px;height:${height}px;pointer-events:none`;
  document.body.append(host);
  const root = createRoot(host);

  try {
    for (const [index, frame] of frames.entries()) {
      flushSync(() => root.render(createElement(ExportFrame, { deck, frame, key: index, editableText:format==="pptx" && editableText })));
      const stage = host.querySelector<HTMLElement>(".stage-surface-root");
      if (!stage) throw new Error("Не удалось собрать слайд для экспорта.");
      const markup = stage.cloneNode(true) as HTMLElement;
      const stageStyle = getComputedStyle(stage);
      markup.style.fontFamily = stageStyle.fontFamily;
      markup.style.lineHeight = stageStyle.lineHeight;
      markup.style.fontSize = stageStyle.fontSize;
      markup.style.transform = "none";
      const editable = pptx && editableText ? extractEditableText(stage, markup) : [];

      await prepareMarkup(markup, cache, format === "html");
      if (html) {
        html.add(markup, frame);
      } else {
        const png = await frameImage(markup, css);
        if (pdf) {
          if (index > 0) pdf.addPage();
          pdf.addImage(png, "PNG", 0, 0, width * 0.75, height * 0.75, undefined, "FAST");
        }
        if (pptx) {
          const slide = pptx.addSlide();
          slide.addImage({ data: png, x: 0, y: 0, w: width / 96, h: height / 96 });
          editable.forEach(({ text, options }) => slide.addText(text, options));
        }
      }
      onProgress?.(0.9 * (index + 1) / frames.length);
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    }

    const file = html?.finish() ?? pdf?.output("blob") ?? await pptx?.write({ outputType: "blob", compression: true });
    if (!(file instanceof Blob)) throw new Error("Не удалось сохранить файл презентации.");
    download(file, deck.title, format);
    onProgress?.(1);
  } finally {
    root.unmount();
    host.remove();
  }
}

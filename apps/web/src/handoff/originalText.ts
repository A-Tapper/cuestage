// Measure the original line box in design pixels before replacing its content.
// Scaled thumbnails, the presenter, the projector and the export use the same limits.
export function setOriginalText(root: HTMLElement, edits: Record<string, string>) {
  const replacements = new Map<Element, string>();
  const targets = new Set<HTMLElement>();
  for (const field of root.querySelectorAll<HTMLElement | SVGElement>("[data-field]")) {
    const key = field.dataset.field!;
    if (!Object.hasOwn(edits, key) || field.tagName === "IMG") continue;
    replacements.set(field, edits[key]);
    if (!(field instanceof HTMLElement) || field.closest(".j-band")) continue;
    const block = field.closest<HTMLElement>("h1,h2,h3,p,li,th,td,blockquote") ?? field;
    if (getComputedStyle(block).display !== "inline") targets.add(block);
  }
  const boxes = [...targets].map(block => {
    const style = getComputedStyle(block);
    const font = parseFloat(style.fontSize);
    return {
      block, width: Math.max(block.offsetWidth, block.scrollWidth),
      height: Math.max(block.offsetHeight, block.scrollHeight),
      leading: parseFloat(style.lineHeight) / font, font, min: Math.min(14, font), max: font,
    };
  }).filter(box => box.width && box.height);
  for (const [field, text] of replacements) {
    field.textContent = text;
    if (!text.trim()) field.setAttribute("hidden", "");
    if (text.includes("\n") && field instanceof HTMLElement) field.style.whiteSpace = "pre-line";
    if (text.includes("\n") && field instanceof SVGTextContentElement) {
      const x = field.getAttribute("x") ?? field.closest("text")?.getAttribute("x") ?? "0";
      field.replaceChildren(...text.split("\n").map((line, index) => {
        const span = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
        span.setAttribute("x", x);
        if (index) span.setAttribute("dy", "1.1em");
        span.textContent = line || "\u00a0";
        return span;
      }));
    }
  }
  // Search for the largest fitting font. Batch reads before writes so changing
  // a slide with dozens of labels doesn't trigger one reflow per field.
  let pending = boxes;
  for (let pass = 0; pass < 9 && pending.length; pass++) {
    pending = pending.filter(box => {
      const { block, width, height } = box;
      const fits = Math.max(block.offsetHeight, block.scrollHeight) <= height + 1 &&
        Math.max(block.offsetWidth, block.scrollWidth) <= width + 1;
      if (!pass && fits) return false;
      if (fits) box.min = box.font;
      else box.max = box.font;
      return true;
    });
    for (const box of pending) {
      box.font = pass === 8 ? box.min : (box.min + box.max) / 2;
      box.block.style.fontSize = box.font + "px";
      if (Number.isFinite(box.leading)) box.block.style.lineHeight = String(box.leading);
      box.block.style.overflowWrap = "anywhere";
    }
  }
}

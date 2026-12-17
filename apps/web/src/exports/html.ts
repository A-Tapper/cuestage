import { height, width } from "./capture";
import type { Frame } from "./ExportFrame";

const viewerCss = `
  html, body { margin: 0; height: 100%; }
  body { display: grid; grid-template-rows: minmax(0, 1fr) auto; background: #121217; color: #efeff2; }
  #viewer { display: grid; place-items: center; min-width: 0; min-height: 0; overflow: hidden; }
  #frame { position: relative; overflow: hidden; }
  #frame > .stage-surface-root { transform: scale(var(--export-scale, 1)) !important; }
  #controls { display: flex; justify-content: center; align-items: center; gap: 10px; padding: 10px; font: 500 14px system-ui; }
  #controls button, #controls select { color: inherit; background: #292930; border: 1px solid #555560; border-radius: 6px; padding: 6px 12px; }
  #controls button:disabled { opacity: .38; }
  #count { min-width: 9em; text-align: center; }
  @media (max-width: 550px) { #controls { gap: 6px; } #controls button, #controls select { padding: 6px; } }
`;

const viewerScript = `
  const frames = Array.from(document.querySelectorAll('template[data-slide]'));
  const media = JSON.parse(document.getElementById('media').textContent);
  const viewer = document.getElementById('viewer');
  const frame = document.getElementById('frame');
  const prev = document.getElementById('previous');
  const next = document.getElementById('next');
  const pick = document.getElementById('pick');
  const count = document.getElementById('count');
  let position = 0;

  function resize() {
    const scale = Math.min(viewer.clientWidth / ${width}, viewer.clientHeight / ${height});
    frame.style.width = ${width} * scale + 'px';
    frame.style.height = ${height} * scale + 'px';
    frame.style.setProperty('--export-scale', scale);
  }

  function show(index) {
    position = Math.min(frames.length - 1, Math.max(0, index));
    const item = frames[position];
    const content = item.content.cloneNode(true);
    content.querySelectorAll('[data-export-media]').forEach((element) => {
      element.setAttribute('src', media[element.dataset.exportMedia]);
      element.removeAttribute('data-export-media');
    });
    frame.replaceChildren(content);
    count.textContent = item.dataset.maxStep > 0
      ? 'Шаг ' + (+item.dataset.step + 1) + ' / ' + (+item.dataset.maxStep + 1)
      : '';
    pick.value = item.dataset.slide;
    prev.disabled = position === 0;
    next.disabled = position === frames.length - 1;
    frame.querySelectorAll('video').forEach((video) => { video.muted = true; video.play().catch(() => {}); });
  }

  document.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest?.('select, video')) return;
    if (event.code === 'Space' && event.target.closest?.('button')) return;
    const forward = ['ArrowRight', 'ArrowDown', 'PageDown', 'Space'].includes(event.code);
    const back = ['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.code);
    if (forward) show(position + 1);
    else if (back) show(position - 1);
    else if (event.code === 'Home') show(0);
    else if (event.code === 'End') show(frames.length - 1);
    else return;
    event.preventDefault();
  });
  prev.addEventListener('click', () => show(position - 1));
  next.addEventListener('click', () => show(position + 1));
  pick.addEventListener('change', () => show(frames.findIndex((item) => item.dataset.slide === pick.value)));
  const full = document.getElementById('full');
  full.hidden = !document.fullscreenEnabled;
  full.addEventListener('click', () => {
    const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    change.catch(() => {});
  });
  new ResizeObserver(resize).observe(viewer);
  resize();
  show(0);
`;

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function htmlWriter(title: string, css: string) {
  const frames: string[] = [];
  const slideIndexes: number[] = [];
  const media = new Map<string, number>();
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (value) => value.toString(16).padStart(2, "0")).join("");

  return {
    add(markup: HTMLElement, frame: Frame) {
      for (const element of markup.querySelectorAll("img[src],video[src]")) {
        const source = element.getAttribute("src")!;
        if (!media.has(source)) media.set(source, media.size);
        element.setAttribute("data-export-media", String(media.get(source)));
        element.removeAttribute("src");
      }
      if (frame.step === 0) slideIndexes.push(frame.slideIndex);
      frames.push(`<template data-slide="${frame.slideIndex}" data-step="${frame.step}" data-max-step="${frame.maxStep}">${markup.outerHTML}</template>`);
    },
    finish() {
      const options = slideIndexes.map((index) => `<option value="${index}">Слайд ${index + 1} из ${slideIndexes.length}</option>`);
      const mediaJson = JSON.stringify([...media.keys()]).replaceAll("<", "\\u003c");
      return new Blob([
        `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
        <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
        <title>${escapeHtml(title)}</title><style>${(css + viewerCss).replace(/<\/style/gi, "<\\/style")}</style></head>
        <body><main id="viewer" aria-label="Презентация"><div id="frame"></div></main>
        <nav id="controls" aria-label="Управление презентацией"><button id="previous" type="button" aria-label="Назад">←</button>
        <select id="pick" aria-label="Номер слайда">${options.join("")}</select><span id="count" aria-live="polite"></span>
        <button id="next" type="button" aria-label="Далее">→</button><button id="full" type="button" aria-label="Во весь экран" hidden>⛶</button></nav>`,
        ...frames,
        `<script type="application/json" id="media">${mediaJson}</script><script nonce="${nonce}">${viewerScript}</script></body></html>`,
      ], { type: "text/html;charset=utf-8" });
    },
  };
}

export const width = 1280;
export const height = 720;
export const UNAVAILABLE_BLOCK = "Этот блок доступен в CoreStudio.";

export const freezeCss = `
  .stage-surface-root, .stage-surface-root * { animation: none !important; transition: none !important; }
`;

type AssetCache = Map<string, Promise<string>>;

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Не удалось прочитать медиа для экспорта."));
    reader.readAsDataURL(blob);
  });
}

function inlineAsset(source: string, base: string, cache: AssetCache): Promise<string> {
  const url = new URL(source, base);
  if (url.protocol === "data:") return Promise.resolve(source);
  if (!["http:", "https:", "blob:"].includes(url.protocol)) {
    throw new Error("Этот ресурс нельзя встроить в автономный файл.");
  }
  const existing = cache.get(url.href);
  if (existing) return existing;
  const task = (async () => {
    try {
      const response = await fetch(url, {
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error();
      return await readDataUrl(await response.blob());
    } catch {
      throw new Error("Не удалось загрузить медиа или шрифт для экспорта. Проверьте, что исходный файл доступен.");
    }
  })();
  cache.set(url.href, task);
  return task;
}

async function inlineCss(css: string, base: string, cache: AssetCache): Promise<string> {
  const matches = [...css.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)];
  const assets = await Promise.all(matches.map(async ([full, quoted, single, bare]) => {
    const source = (quoted ?? single ?? bare).trim();
    if (!source || source.startsWith("#")) return full;
    return `url("${await inlineAsset(source, base, cache)}")`;
  }));
  let index = 0;
  return css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi, () => assets[index++]);
}

export async function captureStyles(cache: AssetCache): Promise<string> {
  const styles = Array.from(document.styleSheets, async (sheet) => {
    let rules: CSSRule[];
    try {
      rules = Array.from(sheet.cssRules);
    } catch {
      return "";
    }
    const css = rules.filter((rule) => !(rule instanceof CSSImportRule)).map((rule) => rule.cssText).join("\n");
    return inlineCss(css, sheet.href || document.baseURI, cache);
  });
  return (await Promise.all(styles)).join("\n") + freezeCss;
}

function snapshotVideo(video: HTMLVideoElement): Promise<string> {
  return new Promise((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener("loadeddata", loaded);
      video.removeEventListener("error", fail);
      video.removeAttribute("src");
      video.load();
    };
    const fail = () => {
      cleanup();
      reject(new Error("Не удалось получить кадр видео для экспорта."));
    };
    const loaded = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext("2d")!.drawImage(video, 0, 0);
        const url = canvas.toDataURL("image/png");
        cleanup();
        resolve(url);
      } catch {
        fail();
      }
    };
    const timer = window.setTimeout(fail, 15000);
    video.addEventListener("loadeddata", loaded);
    video.addEventListener("error", fail);
    video.preload = "auto";
    video.load();
  });
}

export async function prepareMarkup(clone: HTMLElement, cache: AssetCache, offlineHtml: boolean): Promise<void> {
  for (const frame of clone.querySelectorAll("iframe")) {
    // An HTML background behind other blocks is dropped: a message there would run under their text.
    if (!frame.closest("[data-canvas-el]") && clone.querySelector("[data-canvas-el]")) continue;
    const note = document.createElement("div");
    note.className = `${frame.className} st-card flex items-center justify-center text-center text-lg st-muted`;
    note.textContent = UNAVAILABLE_BLOCK;
    frame.replaceWith(note);
  }
  clone.querySelectorAll("script,iframe,object,embed,link,style,meta").forEach((element) => element.remove());
  const elements = [clone, ...clone.querySelectorAll("*")];
  await Promise.all(elements.map(async (element) => {
    for (const attr of Array.from(element.attributes)) {
      if (/^on/i.test(attr.name) || ["srcdoc", "srcset", "ping", "action", "formaction"].includes(attr.name)) {
        element.removeAttribute(attr.name);
      }
      if (["href", "xlink:href"].includes(attr.name) && !attr.value.startsWith("#")) {
        element.removeAttribute(attr.name);
      }
    }

    const css = element.getAttribute("style");
    if (css?.includes("url(")) element.setAttribute("style", await inlineCss(css, document.baseURI, cache));

    if (element instanceof HTMLImageElement || element instanceof HTMLVideoElement) {
      const source = element.getAttribute("src");
      if (!source) return;
      const url = await inlineAsset(source, document.baseURI, cache);
      element.setAttribute("src", url);
      if (element instanceof HTMLVideoElement) {
        element.removeAttribute("autoplay");
        element.removeAttribute("poster");
        if (offlineHtml) {
          element.setAttribute("controls", "");
          element.setAttribute("muted", "");
          element.setAttribute("preload", "metadata");
        } else {
          const still = document.createElement("img");
          still.className = element.className;
          still.style.cssText = element.style.cssText;
          still.src = await snapshotVideo(element);
          element.replaceWith(still);
        }
      }
    } else {
      element.removeAttribute("src");
    }
  }));
}

export function frameImage(markup: HTMLElement, css: string, scale = 1.5): Promise<string> {
  const wrapper = document.createElement("div");
  wrapper.style.cssText = `position:relative;width:${width}px;height:${height}px;overflow:hidden`;
  const style = document.createElement("style");
  style.textContent = css;
  wrapper.append(style, markup);
  const body = new XMLSerializer().serializeToString(wrapper);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${body}</foreignObject></svg>`;
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onerror = () => reject(new Error("Браузер не смог отрисовать страницу экспорта."));
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = width * scale;
        canvas.height = height * scale;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        if (!ctx.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data[3]) {
          throw new Error();
        }
        resolve(canvas.toDataURL("image/png"));
      } catch {
        reject(new Error("Браузер не смог сохранить изображение слайда."));
      }
    };
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

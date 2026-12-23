import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

function findBrowserBinary() {
  if (process.env.CUESTAGE_EXPORT_BROWSER) return process.env.CUESTAGE_EXPORT_BROWSER;
  const candidates = [
    "/Applications/Comet.app/Contents/MacOS/Comet",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
  ];
  return candidates.find((p) => existsSync(p)) ?? candidates[0];
}

// Start the Vite web app first. Export fixtures contain no live deck or audience data.
const base = process.env.CUESTAGE_EXPORT_URL ?? "http://127.0.0.1:5498";
const binary = findBrowserBinary();
const output = resolve(process.env.CUESTAGE_EXPORT_OUTPUT ?? await mkdtemp(join(tmpdir(), "cuestage-exports-")));
const profile = await mkdtemp(join(tmpdir(), "cuestage-export-browser-"));
await mkdir(output, { recursive: true });

const browser = spawn(binary, [
  "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--disable-sync", "--password-store=basic",
  `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank",
], { stdio: "ignore" });
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function poll(task, label) {
  for (let i = 0; i < 160; i++) {
    try {
      const result = await task();
      if (result) return result;
    } catch {}
    await delay(150);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

try {
  const port = await poll(async () => (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0], "browser");
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const socket = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  const requests = [];
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Network.requestWillBeSent") requests.push(message.params.request.url);
    if (!pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });
  function cdp(method, params = {}) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function run(expression) {
    const result = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  }
  const screenshot = async (name) => {
    const { data } = await cdp("Page.captureScreenshot", { format: "png" });
    await writeFile(join(output, name), Buffer.from(data, "base64"));
  };

  await cdp("Page.enable");
  await cdp("Network.enable");
  await cdp("Page.setDownloadBehavior", { behavior: "allow", downloadPath: output });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 770, deviceScaleFactor: 1, mobile: false });
  await cdp("Page.navigate", { url: `${base}/offline.html` });
  await poll(() => run(`location.origin === ${JSON.stringify(base)} && document.readyState === 'complete'`), "Vite entry");
  await run(`(async () => {
    document.body.replaceChildren();
    document.documentElement.lang = 'ru';
    await import('/src/index.css?import');
    const { exportPresentation } = await import('/src/exports/exportPresentation.ts');
    const project = await import('/src/local/project.ts');
    const shared = await import('/@id/@annual/shared');
    const copy = structuredClone(project.demo);
    copy.title = 'Export fixture';
    copy.design = ${JSON.stringify(process.env.CUESTAGE_EXPORT_DESIGN ?? "bets")};
    if(copy.design==="classic") delete copy.design;
    copy.slides[0].notes = 'PRIVATE_SPEAKER_MARKER';
    copy.slides[0].comment = 'PRIVATE_COMMENT_MARKER';
    const canvas = document.createElement('canvas');
    canvas.width = 120; canvas.height = 80;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#dc4f69'; ctx.fillRect(0, 0, 120, 80);
    ctx.fillStyle = '#ffdc56'; ctx.fillRect(15, 15, 95, 20);
    const image = copy.slides.find((slide) => slide.kind === 'image');
    if (image) image.image = canvas.toDataURL('image/png');
    else copy.slides.push({...project.blank('image'), title:'Тест изображения',image:canvas.toDataURL('image/png')});
    if (copy.design) {
      const original = {juicy:"J11",brand:"B43",bets:"cover-split"}[copy.design];
      copy.slides.push({...copy.slides[0], id:"original-qa", designLayout:original,
        title:"Проверка оригинала", templateValues: copy.design === "brand" ? {
          series1:"20 18 21 22 24 25 29",series2:"11 15 14 17 21 22 25",
          series3:"10 8 9 8 12 14 16",series4:"3 5 8 4 6 4 12",
        } : {t1:"Демонстрация"} });
      for (const layout of ['poster', 'section', 'section']) {
        copy.slides.push({...copy.slides[0], id:'template-'+copy.slides.length, designLayout:layout});
      }
    }
    const deck = shared.toStudioDeck(copy, true, false);
    const blank = { productId: null, speakerNotes: '' };
    const picture = canvas.toDataURL('image/png');
    // An imported PDF page, a full-screen picture and blocks that only work in a browser.
    // Kept away from the end: the checks below read the last slides.
    const fullBleed = [
      { ...blank, id: 'pdf-page', layout: 'canvas', data: { fullBleed: true, elements: [], backgroundImageUrl: picture, imageFit: 'fill' } },
      { ...blank, id: 'full-picture', layout: 'sandbox', data: { mode: 'image', mediaUrl: picture, imageFit: 'fill', fullBleed: true } },
      { ...blank, id: 'embed-block', layout: 'canvas', data: { elements: [
        { id: 'site', type: 'embed', x: 100, y: 100, w: 900, h: 400, embedUrl: 'https://example.org/board' },
        { id: 'code', type: 'html', x: 100, y: 510, w: 500, h: 90, htmlCode: '<b>PRIVATE_BLOCK_MARKER</b>' }] } },
      { ...blank, id: 'html-page', layout: 'canvas', data: { fullBleed: true, elements: [], backgroundHtmlCode: '<b>PRIVATE_PAGE_MARKER</b>' } },
      { ...blank, id: 'full-embed', layout: 'sandbox', data: { mode: 'embed', embedUrl: 'https://example.org/board', fullBleed: true } },
    ];
    deck.slides.splice(1, 0, ...fullBleed);
    deck.stageKey = 'PRIVATE_STAGE_MARKER';
    deck.directorPin = 'PRIVATE_DIRECTOR_MARKER';
    deck.publicUrl = 'https://PRIVATE_URL_MARKER.invalid';
    const progress = [];
    for (const format of ['html', 'pdf', 'pptx']) await exportPresentation(format, deck, (p) => progress.push(p));
    await exportPresentation('pptx', { ...deck, title: 'Exact' }, p => progress.push(p), true, false);
    for (const format of ['pdf', 'pptx']) {
      await exportPresentation(format, { ...deck, title: 'Full bleed', slides: fullBleed }, (p) => progress.push(p), true, false);
    }
    if (progress.filter((p) => p === 1).length !== 6) throw Error('Incomplete export progress');
  })()`);

  const names = Object.fromEntries(["html", "pdf", "pptx"].map((ext) => [ext, join(output, `Export fixture.${ext}`)]));
  names.exact = join(output, "Exact.pptx");
  names.bleedPdf = join(output, "Full bleed.pdf");
  names.bleedPptx = join(output, "Full bleed.pptx");
  await poll(async () => (await Promise.all(Object.values(names).map((file) => readFile(file)))).every((file) => file.length > 0), "export files");
  const html = await readFile(names.html, "utf8");
  const expected = Array.from(html.matchAll(/<template data-slide=/g)).length;
  assert(expected >= 5);
  assert.match(html, /data:image\/png;base64,/);
  assert.doesNotMatch(html, /PRIVATE_.+?_MARKER/);
  const pdf = execFileSync("pdfinfo", [names.pdf], { encoding: "utf8" });
  assert.equal(Number(pdf.match(/Pages:\s+(\d+)/)[1]), expected);
  const pptxItems = execFileSync("unzip", ["-Z1", names.pptx], { encoding: "utf8" });
  const pptxSlides = pptxItems.split("\n").filter((file) => /^ppt\/slides\/slide\d+\.xml$/.test(file));
  assert.equal(pptxSlides.length, expected);
  const pptxText = execFileSync("unzip", ["-p", names.pptx, ...pptxSlides], { encoding: "utf8", maxBuffer: 5_000_000 });
  assert.match(pptxText, /<a:t>[^<]+<\/a:t>/);
  assert.doesNotMatch(pptxText, /PRIVATE_.+?_MARKER/);

  const exactItems = execFileSync("unzip", ["-Z1", names.exact], { encoding: "utf8" });
  const exactSlides = exactItems.split("\n").filter((file) => /^ppt\/slides\/slide\d+\.xml$/.test(file));
  assert.equal(exactSlides.length, expected);
  const exactXml = execFileSync("unzip", ["-p", names.exact, ...exactSlides], { encoding: "utf8", maxBuffer: 5_000_000 });
  assert.equal((exactXml.match(/<p:pic>/g) ?? []).length, expected);
  assert.doesNotMatch(exactXml, /<a:t>[^<]+<\/a:t>|PRIVATE_.+?_MARKER/);

  // Every full-screen page must hold its picture, or a message in place of a browser-only block.
  // Colours found in the middle of the page: the fixture picture is plain red there, a message has letters.
  const middle = (png) => run(`(async () => {
    const image = new Image();
    image.src = 'data:image/png;base64,${png.toString("base64")}';
    await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, 1280, 720);
    const { data } = ctx.getImageData(340, 340, 600, 100);
    const colors = new Set();
    for (let i = 0; i < data.length; i += 4) colors.add([data[i] >> 4, data[i + 1] >> 4, data[i + 2] >> 4].join());
    return [...colors];
  })()`);
  const pages = { pdf: [], pptx: [] };
  for (let page = 1; page <= 5; page++) {
    pages.pdf.push(execFileSync("pdftoppm", ["-png", "-r", "96", "-f", String(page), "-l", String(page), names.bleedPdf], { maxBuffer: 20_000_000 }));
    pages.pptx.push(execFileSync("unzip", ["-p", names.bleedPptx, `ppt/media/image-${page}-1.png`], { maxBuffer: 20_000_000 }));
  }
  for (const [format, images] of Object.entries(pages)) {
    const colors = await Promise.all(images.map(middle));
    assert.deepEqual(colors.slice(0, 2), [["13,4,6"], ["13,4,6"]], `${format}: full-screen picture`);
    assert(colors.slice(2).every((found) => found.length > 2), `${format}: message in place of a block`);
  }
  const htmlFrames = await run(`(() => {
    const page = new DOMParser().parseFromString(${JSON.stringify(html)}, 'text/html');
    return Array.from(page.querySelectorAll('template'), ({ content }) => [
      content.querySelectorAll('img[data-export-media]').length, content.textContent.split('Этот блок доступен в CoreStudio.').length - 1]);
  })()`);
  const from = htmlFrames.findIndex(([, blocks]) => blocks === 2) - 2;
  assert.deepEqual(htmlFrames.slice(from, from + 5), [[1, 0], [1, 0], [0, 2], [0, 1], [0, 1]]);

  // Leave the Vite page first, so its late requests are not counted against the offline file.
  await cdp("Page.navigate", { url: "about:blank" });
  await poll(() => run("location.href === 'about:blank'"), "blank page");
  requests.length = 0;
  await cdp("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  await cdp("Page.navigate", { url: pathToFileURL(names.html).href });
  await poll(() => run("location.protocol === 'file:' && document.querySelector('#frame')?.textContent?.includes('Первый вход')"), "autonomous HTML");
  await screenshot("html-first.png");
  const quiz = await run(`(() => {
    const templates = Array.from(document.querySelectorAll('template[data-step="0"]'));
    const quiz = templates.find((item) => item.content.textContent.includes('Квиз') || item.content.textContent.includes('выросла конверсия'));
    if (!quiz) return false;
    const select = document.querySelector('#pick');
    select.value = quiz.dataset.slide;
    select.dispatchEvent(new Event('change'));
    return document.querySelector('#frame').innerHTML;
  })()`);
  assert(quiz);
  await screenshot("html-question.png");
  await cdp("Input.dispatchKeyEvent", { type: "keyDown", code: "ArrowRight", key: "ArrowRight" });
  await cdp("Input.dispatchKeyEvent", { type: "keyUp", code: "ArrowRight", key: "ArrowRight" });
  assert.notEqual(await run("document.querySelector('#frame').innerHTML"), quiz);
  await screenshot("html-answer.png");
  if (process.env.CUESTAGE_EXPORT_DESIGN !== "classic") {
    const original = await run(`(async () => {
      const picker = document.querySelector('#pick');
      picker.value = Array.from(picker.options).at(-4).value;
      picker.dispatchEvent(new Event('change'));
      const slide = document.querySelector('#frame .ho-master');
      await Promise.all(Array.from(slide.querySelectorAll('img:not([hidden])'), img => img.decode()));
      return { id:slide.dataset.original, text:slide.textContent, width:slide.getBoundingClientRect().width };
    })()`);
    assert.ok(["J11","B43","cover-split"].includes(original.id));
    assert.match(original.text, /Проверка оригинала/i);
    assert.ok(original.width > 1000 && original.width <= 1281);
    await screenshot("html-original.png");
    const layouts = await run(`(async () => {
      const select = document.querySelector('#pick');
      const frame = document.querySelector('#frame');
      const result = [];
      for (const option of Array.from(select.options).slice(-3)) {
        select.value = option.value;
        select.dispatchEvent(new Event('change'));
        await Promise.all(Array.from(frame.querySelectorAll('img'), img => img.decode()));
        const number = frame.querySelector('.ho-section-number, .ho-section .ho-badge');
        result.push(number?.textContent.match(/[0-9]+/)?.[0] ?? (frame.querySelector('.ho-poster') ? 'poster' : 'missing'));
      }
      return result;
    })()`);
    assert.deepEqual(layouts, ["poster", "01", "02"]);
  }
  // Comet loads its own interface font into any page.
  assert.deepEqual(requests.filter((url) => /^https?:/.test(url) && !url.startsWith("https://frontend-cdn.perplexity.ai/")), []);
  socket.close();
  console.log(`Export verified for ${expected} frames in ${output}`);
} finally {
  browser.kill();
  await delay(350);
  await rm(profile, { recursive: true, force: true });
}

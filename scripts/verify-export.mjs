import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Start the Vite web app first. Export fixtures contain no live deck or audience data.
const base = process.env.CUESTAGE_EXPORT_URL ?? "http://127.0.0.1:5498";
const binary = process.env.CUESTAGE_EXPORT_BROWSER ?? "/Applications/Comet.app/Contents/MacOS/Comet";
const output = process.env.CUESTAGE_EXPORT_OUTPUT ?? await mkdtemp(join(tmpdir(), "cuestage-exports-"));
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
      for (const layout of ['poster', 'section', 'section']) {
        copy.slides.push({...copy.slides[0], id:'template-'+copy.slides.length, designLayout:layout});
      }
    }
    const deck = shared.toStudioDeck(copy, true, false);
    deck.stageKey = 'PRIVATE_STAGE_MARKER';
    deck.directorPin = 'PRIVATE_DIRECTOR_MARKER';
    deck.publicUrl = 'https://PRIVATE_URL_MARKER.invalid';
    const progress = [];
    for (const format of ['html', 'pdf', 'pptx']) await exportPresentation(format, deck, (p) => progress.push(p));
    await exportPresentation('pptx', { ...deck, title: 'Exact' }, p => progress.push(p), true, false);
    if (progress.filter((p) => p === 1).length !== 4) throw Error('Incomplete export progress');
  })()`);

  const names = Object.fromEntries(["html", "pdf", "pptx"].map((ext) => [ext, join(output, `Export fixture.${ext}`)]));
  names.exact = join(output, "Exact.pptx");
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
  assert(!requests.some((url) => /^https?:/.test(url)));
  socket.close();
  console.log(`Export verified for ${expected} frames in ${output}`);
} finally {
  browser.kill();
  await delay(350);
  await rm(profile, { recursive: true, force: true });
}

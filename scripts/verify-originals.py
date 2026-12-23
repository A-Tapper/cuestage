"""Render every installed template via Vite and replay every frame offline in Chrome.

Usage: python3 scripts/verify-originals.py http://127.0.0.1:5636 /tmp/cuestage --print-formats
Outputs can include internal artwork. Keep them outside the public repository.
"""
import argparse
import json
import re
import subprocess
import zipfile
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, Error

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("url", help="Local CoreStudio Vite URL")
parser.add_argument("destination", type=Path)
parser.add_argument("--sample", action="store_true", help="Expect only public schematic previews")
parser.add_argument("--print-formats", action="store_true", help="Also export PDF and exact PPTX. Requires pdfinfo.")
args = parser.parse_args()
if urlparse(args.url).hostname not in ("localhost", "127.0.0.1", "::1"):
    parser.error("Use a local development server")
out = args.destination.resolve()
out.mkdir(parents=True, exist_ok=True)
INIT = """async expected => {
  // Vite can append ?t=... after a rebuild. Import the exact module the editor
  // populated, otherwise we may inspect a separate, empty catalog instance.
  const source = performance.getEntriesByType("resource")
    .find(entry => new URL(entry.name).pathname === "/src/handoff/originals.ts");
  const {getOriginalSlots, masters} = await import(source?.name ?? '/src/handoff/originals.ts');
  const shared = await import('/@id/@annual/shared');
  if (Object.keys(masters).length !== expected) throw Error(`Expected ${expected} installed originals, got ${Object.keys(masters).length}`);
  const {exportPresentation} = await import('/src/exports/exportPresentation.ts');
  const {demo} = await import('/src/local/project.ts');
  window.previewPack = (id) => {
    const pack = shared.DESIGN_PACKS.find(p => p.id === id);
    const slides = pack.originals.map(item => ({
      id: item.id, kind: "story", designLayout: item.id,
      title: getOriginalSlots(item.id).find(s=>s.key==="title")?.value ?? item.name,
      notes: item.id + " · " + item.name + ". " + item.description + " " + item.avoid,
      body:"", items:[], comment:""
    }));
    return shared.localProjectSchema.parse({...demo, title:pack.name+" · "+slides.length, design:id, slides});
  };
  window.exportPack = (project,format) => exportPresentation(format,
     shared.toStudioDeck(project,true,false), undefined, false, false);
}"""
REPLAY = """async sample => {
  const slide = document.querySelector('#frame .ho-master');
  if (!slide || !slide.childElementCount) throw Error("Empty template");
  if (!sample && !slide.querySelector(".slide")) throw Error("Original missing: " + slide.dataset.original);
  await Promise.all(Array.from(slide.querySelectorAll('img:not([hidden])'), img => img.decode()));
  await document.fonts.ready;
  const frame = document.querySelector('#frame').getBoundingClientRect();
  const width = frame.width;
  if (frame.width > innerWidth + 1 || frame.height > innerHeight + 1 || width < 1) throw Error("Frame outside viewport");
  if (Math.abs(slide.getBoundingClientRect().width - width) > 1) throw Error("Wrong frame scale");
  for (const line of slide.querySelectorAll("polyline.draw")) {
    if (getComputedStyle(line).strokeDasharray !== "none") throw Error("Line has gaps");
  }
  return slide.dataset.original;
}"""

with sync_playwright() as pw:
    try:
        browser = pw.chromium.launch(channel="chrome")
    except Error:
        browser = pw.chromium.launch()
    page = browser.new_page(reduced_motion="reduce")
    page.goto(args.url.rstrip("/") + "/offline.html", wait_until="networkidle")
    page.evaluate(INIT, 0 if args.sample else 138)
    for style, count in (("juicy", 35), ("brand", 52), ("bets", 51)):
        project = page.evaluate("id => previewPack(id)", style)
        assert len(project["slides"]) == count
        (out / (style + ".cue.json")).write_text(json.dumps(project, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
        for fmt in (["html", "pdf", "pptx"] if args.print_formats else ["html"]):
            path = out / f"{style}.{fmt}"
            with page.expect_download(timeout=180000) as dl:
                page.evaluate("args => exportPack(...args)", [project, fmt])
            dl.value.save_as(path)
            if fmt == "pdf":
                info = subprocess.check_output(["pdfinfo", path], text=True)
                assert int(re.search(r"Pages:\s+(\d+)", info)[1]) == count
            if fmt == "pptx":
                with zipfile.ZipFile(path) as pptx:
                    assert len([s for s in pptx.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", s)]) == count
                    assert not pptx.testzip()
            print(style, fmt, count, flush=True)
        viewer = browser.new_page(viewport={"width": 1280, "height": 800})
        viewer.context.set_offline(True)
        viewer.goto((out / f"{style}.html").as_uri())
        frames = viewer.locator("template[data-slide]").evaluate_all("els => els.map(e => +e.dataset.slide)")
        assert set(frames) == set(range(count))
        for pos, index in enumerate(frames):
            if pos:
                viewer.locator("#next").click()
            assert viewer.evaluate(REPLAY, args.sample) == project["slides"][index]["id"]
        viewer.set_viewport_size({"width": 390, "height": 844})
        viewer.locator("#pick").select_option("0")
        # Give the resize handler a paint cycle. REPLAY checks both dimensions.
        # The offline file's CSP disallows the string eval used by wait_for_function.
        viewer.evaluate("() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))")
        for pos, index in enumerate(frames):
            if pos:
                viewer.locator("#next").click()
            assert viewer.evaluate(REPLAY, args.sample) == project["slides"][index]["id"]
        viewer.close()
        print("Offline desktop + mobile", style, len(frames), "frames per viewport", flush=True)
    browser.close()

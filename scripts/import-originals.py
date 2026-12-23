#!/usr/bin/env python3
"""Compile trusted local handoffs into private, offline CoreStudio masters.

Requires playwright (Python) and Chrome or Playwright Chromium. The source
decks are evaluated in an ephemeral, network-isolated browser. Only plain
text, allowlisted presentation nodes, scoped CSS and raster assets leave it.
Never distribute the output directory with the sample build.
"""
import argparse
import base64
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import unquote, urlsplit

from playwright.sync_api import sync_playwright, Error

DEFAULT_OUTPUT = Path(__file__).resolve().parents[1] / "apps/web/public/brand"
ORIGIN = "http://masters.invalid/"
TAGS = set("""section div span h1 h2 h3 p img em b i ol li br small svg path rect text
    mark s ul g circle table tbody tr th td kbd blockquote sup polygon line polyline colgroup col""".split())
ATTRS = set("""class style alt data-step data-layout width height viewBox d fill x y rx text-anchor
    font-family font-size font-weight transform cx cy r pathLength stroke stroke-dashoffset
    points stroke-width x1 x2 y1 y2 stroke-linejoin stroke-linecap""".split())
RASTER = {".png", ".webp", ".jpg", ".jpeg"}
RUNTIME = {"engine.js", "juicy.js", "shot.js", "demo.js", "theme.js", "video.js"}
ROOTS = {":root", "html", "body", '[data-theme="light"]'}
UNSAFE = re.compile(r"""[<>\\]|(?:url|image-set|expression)\s*\(|(?:javascript|file|https?|data):|/\*|@import""", re.I)


def local_file(roots, name):
    for root in roots:
        candidate = (root / name).resolve()
        if root in candidate.parents and candidate.is_file():
            return candidate
    raise FileNotFoundError(name)


def intercept(route, roots, entry):
    req = route.request
    if not req.url.startswith(ORIGIN) or req.method != "GET":
        return route.abort()
    name = unquote(urlsplit(req.url).path[1:])
    if name != entry and name not in RUNTIME and not (
            name.endswith(".css") or (name.startswith("assets/") and Path(name).suffix in RASTER | {".svg"})):
        return route.abort()
    try:
        file = local_file(roots, name)
    except FileNotFoundError:
        return route.abort()
    if name.endswith(".css") and name != "fonts/fonts.css":
        # CSSOM drops unresolved font shorthand when a later rule sets
        # font-variant-numeric. All three masters use the same font family.
        css = re.sub(r"var\(--(?:sans|serif|mono)\)", "'T-Sans', sans-serif", file.read_text(encoding="utf8"))
        return route.fulfill(content_type="text/css", body=css)
    route.fulfill(path=file, headers={"Content-Security-Policy":
        "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; font-src data:; base-uri 'none'; form-action 'none'"})


# Restore logical runs after the original engine split every word into nested
# animation spans. Retain em, br, SVG, inline typography and all step numbers.
SNAPSHOT = r"""async () => {
  const slides = Array.from(document.querySelectorAll("section.slide"));
  for (const slide of slides) {
    slide.classList.remove("reset","leaving");
    slide.classList.add("active");
    slide.querySelectorAll("aside,.notes,script,style,link,iframe").forEach(e=>e.remove());
  }
  await document.fonts.ready;
  for (const e of document.querySelectorAll("section.slide .wi,section.slide .w")) {
    if (e.classList.contains("wi") || e.querySelector(":scope > .wi")) e.replaceWith(...e.childNodes);
  }
  for (const e of document.querySelectorAll("section.slide use")) {
    const id = e.getAttribute("href");
    if (!/^#\w+$/.test(id)) throw Error("Unsupported use");
    const symbol = document.getElementById(id.slice(1));
    e.replaceWith(...Array.from(symbol.children, n=>n.cloneNode(true)));
  }
  document.querySelectorAll("section.slide [data-count][data-val]").forEach(e=>{
    e.textContent = new Intl.NumberFormat("ru-RU").format(+e.dataset.val) + (e.dataset.suffix || "");
  });
  function read(e) {
    if (e.nodeType === 3) return e.textContent;
    if (e.nodeType !== 1) return null;
    const tag = e.localName;
    const attrs = Object.fromEntries(e.getAttributeNames().map(k=>[k,e.getAttribute(k)]));
    if (tag==="video") attrs.src = "assets/cast/"+e.dataset.v+".webp";
    if (tag==="button") attrs.class = (attrs.class||"")+" orig-button";
    if (e.dataset.url && e.classList.contains("j-win")) {
      const label = document.createElement("span");
      label.className = "orig-address"; label.textContent = e.dataset.url; e.append(label);
    }
    return {tag:tag==="video"?"img":tag==="button"?"span":tag,attrs,
      children: Array.from(e.childNodes, read).filter(c=>c!==null)};
  }
  const nodes = slides.map(e=>{e.normalize();return read(e)});
  const rules = [];
  for (const sheet of document.styleSheets) {
    if (!sheet.href || sheet.href.endsWith("fonts.css")) continue;
    for (const r of sheet.cssRules) {
      if (!(r instanceof CSSStyleRule)) continue;
      const selectors = r.selectorText.split(",").map(s=>s.trim()).filter(s=>{
        if ([":root","html","body",'[data-theme="light"]'].includes(s)) return true;
        const base = s.replace(/::[\w-]+$/,"").replace(/:not\(\.shown\)|\.shown/g,"");
        return [...document.querySelectorAll(base)].some(el=>el.closest("section.slide"));
      });
      if (!selectors.length) continue;
      const style = r.style;
      for(const key of Array.from(style)) {
        if (/^(animation|transition|cursor|pointer-events)/.test(key)) style.removeProperty(key);
      }
      if (style.length) rules.push([selectors,style.cssText]);
    }
  }
  return {nodes,rules};
}"""

# Rasterize SVGs, including small CSS masks, with the browser image decoder.
# No source XML, event handlers or external references are copied.
RASTERIZE = """async ([uri,size]) => {
  const img = new Image(); img.src=uri; await img.decode();
  const c=document.createElement("canvas");
  c.width=size; c.height=Math.round(size * img.naturalHeight / img.naturalWidth);
  c.getContext("2d").drawImage(img,0,0,c.width,c.height);
  return c.toDataURL("image/png").split(",")[1];
}"""


class Assets:
    def __init__(self, target):
        self.target = target
        self.cache = {}

    def image(self, src):
        src = src.removeprefix(ORIGIN)
        if src.startswith("data:image/svg+xml,"):
            data = unquote(src.split(",", 1)[1]).encode()
            ext, size = ".svg", 128
        else:
            if not src.startswith("assets/"):
                raise ValueError("Nonlocal media: " + src[:64])
            path = local_file(self.roots, src)
            data, ext, size = path.read_bytes(), path.suffix.lower(), 1920
        key = hashlib.sha256(data).hexdigest()[:20]
        if key not in self.cache:
            if ext == ".svg":
                uri = "data:image/svg+xml;base64," + base64.b64encode(data).decode()
                data = base64.b64decode(self.page.evaluate(RASTERIZE, [uri, size]))
                ext = ".png"
            if ext not in RASTER:
                raise ValueError(ext)
            filename = key + ext
            (self.target / filename).write_bytes(data)
            self.cache[key] = "/brand/originals/" + filename
        return self.cache[key]


def scoped_css(theme, rules, assets):
    root = ".ho-orig-" + theme
    css = [root + " {font:16px/normal 'T-Sans',sans-serif;white-space:normal;letter-spacing:normal;"
           "text-align:left;overflow-wrap:normal;overflow:hidden;isolation:isolate;}",
           root + " :where(section,section *):where(:not(svg,svg *)) {all:revert;box-sizing:border-box;margin:0;padding:0;}"]
    for selectors, style in rules:
        scoped = []
        for sel in selectors:
            if sel in ROOTS:
                scoped.append(root)
            elif not sel.startswith((".notes", ".chrome", ".stage", "#", ".nav ", ".help ")):
                sel = re.sub(r"\bbutton\b", ".orig-button", sel).replace(" video", " img")
                sel = sel.replace(".j-band span", ".j-band > span")
                scoped.append(root + " " + sel.replace(".j-win::after", ".j-win .orig-address"))
        if not scoped:
            continue
        style = style.replace("content: attr(data-url);", "")
        pattern = r'url\("(data:image/svg\+xml,[^"]+)"\)'
        masks = re.findall(pattern, style)
        if UNSAFE.search(re.sub(pattern, "", style)):
            raise ValueError("Invalid CSS: " + style[:140])
        for mask in masks:
            style = style.replace(mask, assets.image(mask))
        css.append(", ".join(dict.fromkeys(scoped)) + " {" + style + "}")
    css.append(root + " {width:1920px;height:1080px;}")
    return "\n".join(css)


def clean(node, assets):
    if isinstance(node, str):
        # Preserve the teaching placeholders without importing contact details.
        node = re.sub(r"\+\d(?:[ ()-]*\d){9,14}", "+X XXX XXX-XX-XX", node)
        node = re.sub(r"[\w.+-]+@[\w.-]+\.\w+", "name@example.org", node)
        return re.sub(r"(?<!\w)@\w+\b", "@username", node)
    tag = node["tag"]
    if tag not in TAGS:
        raise ValueError(tag)
    attrs = {k: v for k, v in node["attrs"].items() if k in ATTRS and v}
    for name, value in attrs.items():
        if UNSAFE.search(value) or (name == "style" and re.search(r"[{}]", value)):
            raise ValueError((tag, name, value[:80]))
    if "style" in attrs:
        attrs["style"] = re.sub(r"animation[^:;]*:[^;]*;?", "", attrs["style"])
        if not attrs["style"]:
            del attrs["style"]
    if tag == "img":
        path = node["attrs"]["src"]
        if "logo-" in path:
            node["role"] = "Логотип"
        elif "/cast/" in path:
            node["role"] = "Персонаж"
        elif "/icons/" in path:
            node["role"] = "Значок"
        elif "pattern" in path:
            node["role"] = "Узор"
        attrs["src"] = assets.image(node["attrs"]["src"])
        attrs["alt"] = attrs.get("alt", "")
    node["attrs"] = attrs
    node["children"] = [clean(c, assets) for c in node["children"]]
    return node


def walk(node):
    yield node
    for child in node["children"]:
        if not isinstance(child, str):
            yield from walk(child)


NUMBER = re.compile(r"^[−+–-]?\d[\d\s.,]*(?:%|₽|×|[xх])?$")


def bind_graphics(key, elements, slots):
    # A series is bound only when the handoff supplies actual numeric labels.
    # A path without source values remains vector artwork.
    numbers = {s["key"]: s["value"] for s in slots if s["type"] == "number"}
    percentages = [k for k, v in numbers.items() if v.endswith("%")]
    sectors = iter(percentages)
    for parent in elements:
        for n in parent["children"]:
            if isinstance(n, str):
                continue
            a = n.get("attrs", {})
            style = a.get("style", "")
            if key == "donut" and "conic-gradient" in style:
                a.update({"data-value-slot": " ".join(percentages[-3:]), "data-value-prop": "conic-gradient"})
                continue
            prop = re.search(r"--([vhwp]):", style)
            if not prop:
                continue
            name = "--" + prop[1]
            if name == "--v" and n["tag"] == "circle":
                slot = next(sectors)
            elif key in {"J23", "B39", "B41", "B42", "bars", "hbars", "plan-fact", "funnel"}:
                container = parent if key in {"bars", "hbars"} else n
                slot = next((m["slot"] for m in walk(container) if m.get("slot") in numbers), None)
            else:
                continue
            if not slot:
                raise ValueError((key, style))
            a.update({"data-value-slot":slot, "data-value-prop":name})


def field_label(node, numeric, heading):
    tag = node["tag"]
    names = node["attrs"].get("class", "").split()
    if heading or tag in ("h1", "h2"):
        return "Продолжение заголовка"
    if "n" in names:
        return "Номер"
    if "j-kick" in names or "kicker" in names:
        return "Рубрика"
    if "j-lead" in names or "lead" in names:
        return "Подзаголовок"
    if "dl" in names:
        return "Изменение"
    if "ph-img" in names:
        return "Подпись заглушки"
    if "ptimer" in names:
        return "Время"
    if "orig-address" in names:
        return "Адрес в макете"
    if numeric:
        return "Значение"
    return {"h3":"Подзаголовок", "li":"Пункт", "th":"Заголовок таблицы", "td":"Ячейка",
            "text":"Подпись графика", "p":"Описание", "small":"Подпись", "em":"Акцент"}.get(tag, "Текст")


def simplify_ribbon(node, slot):
    # Keep one editable phrase. Repeated copies share the same field.
    parts = [x.strip() for x in slot["value"].split("✦") if x.strip()]
    for size in range(1, len(parts)):
        if parts[:size] * (len(parts) // size) != parts:
            continue
        slot["value"] = " ✦ ".join(parts[:size])
        field = node.pop("slot")
        node["children"] = []
        for _ in range(len(parts) // size):
            node["children"].extend([dict(tag="span", slot=field, children=[slot["value"]]), " ✦ "])
        break


def compile_slide(section, key_id):
    elements = list(walk(section))
    steps = max(int(n["attrs"].get("data-step", 0)) for n in elements)
    slots = []
    headings = [n for n in elements if n["tag"] in ("h1", "h2")]
    if not headings:
        headings = [n for n in elements if n["tag"] in ("blockquote", "h3")]
    main = {id(n) for n in walk(headings[0])} if headings else set()
    title = None
    for n in elements:
        if n["tag"] == "img":
            key = "img" + str(len(slots) + 1)
            n["slot"] = key
            slots.append(dict(key=key, type="image", label=n.pop("role", "Иллюстрация"), value=n["attrs"]["src"]))
        else:
            for i, c in enumerate(n["children"]):
                if not isinstance(c, str) or not c.strip() or not re.search(r"\w", c):
                    continue
                value = re.sub(r"[ \t\r\n]+", " ", c).strip()
                numeric = NUMBER.fullmatch(value) is not None
                kind, prefix = ("number", "n") if numeric else ("text", "t")
                key = prefix + str(len(slots) + 1)
                label = field_label(n, numeric, id(n) in main)
                if "✦" in value:
                    label = "Бегущая строка"
                slot = dict(key=key, type=kind, label=label, value=value)
                slots.append(slot)
                if id(n) in main and title is None:
                    title = slot
                if len(n["children"]) == 1:
                    n["slot"] = key
                else:
                    n["children"][i] = dict(tag="span", slot=key, children=[c])
    # Whitespace belongs to the structure, not the editable field value.
    for node in elements:
        if node.get("slot"):
            continue
        parts = []
        for child in node["children"]:
            if isinstance(child, dict) and child.get("slot") and "attrs" not in child:
                text = child["children"][0]
                if text[0].isspace():
                    parts.append(" ")
                child["children"][0] = text.strip()
                parts.append(child)
                if text[-1].isspace():
                    parts.append(" ")
            else:
                parts.append(child)
        node["children"] = parts
    if not title:
        title = next((s for s in slots if s["type"] == "text"), None)
    if title:
        for n in walk(section):
            if n.get("slot") == title["key"]:
                n["slot"] = "title"
        title.update(key="title", label="Заголовок", type="text")
        slots.insert(0, slots.pop(slots.index(title)))
    for n in elements:
        if "j-band" in n["attrs"].get("class", "").split():
            for child in n["children"]:
                if isinstance(child, dict) and child.get("slot"):
                    simplify_ribbon(child, next(s for s in slots if s["key"] == child["slot"]))
    counts = Counter(s["label"] for s in slots)
    seen = Counter()
    for slot in slots:
        label = slot["label"]
        if counts[label] > 1:
            seen[label] += 1
            slot["label"] = f"{label} {seen[label]}"
    bind_graphics(key_id, elements, slots)
    return dict(nodes=[section], slots=slots, steps=steps)


def build(browser, course, bets, dest):
    dest.mkdir(exist_ok=True, parents=True)
    catalog, css, assets = {}, [], Assets(dest)
    for theme, code, count, entry in (("juicy", "J", 35, "deck.html"),
                                       ("brand", "B", 52, "brand-deck.html"),
                                       ("bets", "", 51, "deck.html")):
        roots = [course / "kit/src"] if code else [bets / "src", bets]
        page = browser.new_page(viewport={"width": 1920, "height": 1080},
                                reduced_motion="reduce", service_workers="block")
        assets.page, assets.roots = page, roots
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.route("**/*", lambda r: intercept(r, roots, entry))
        page.goto(ORIGIN + entry + "?all")
        result = page.evaluate(SNAPSHOT)
        if errors or len(result["nodes"]) != count:
            raise RuntimeError((theme, errors, len(result["nodes"])))
        css.append(scoped_css(theme, result["rules"], assets))
        for index, node in enumerate(result["nodes"], 1):
            key = code + f"{index:02}" if code else node["attrs"]["data-layout"]
            if key in ("section", "statement"):
                key = "bets-" + key
            if key in catalog:
                raise ValueError(key)
            catalog[key] = compile_slide(clean(node, assets), key)
        page.close()
    for name, slide in catalog.items():
        nodes = list(walk(slide["nodes"][0]))
        keys = {s["key"] for s in slide["slots"]}
        linked = {v for n in nodes for v in n.get("attrs", {}).get("data-value-slot", "").split()}
        if (keys != {n["slot"] for n in nodes if "slot" in n} or not linked <= keys or
                len(keys) != len(slide["slots"]) or not keys):
            raise ValueError(f"{name}: inconsistent fields")
    (dest / "masters.css").write_text("\n".join(css) + "\n", encoding="utf-8")
    (dest / "catalog.json").write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(catalog)} masters, {len(assets.cache)} media files in {dest}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("course", type=Path)
    parser.add_argument("bets", type=Path)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    with sync_playwright() as pw:
        try:
            browser = pw.chromium.launch(channel="chrome")
        except Error:
            browser = pw.chromium.launch()
        build(browser, args.course.expanduser().resolve(), args.bets.expanduser().resolve(),
              args.output.expanduser().resolve() / "originals")

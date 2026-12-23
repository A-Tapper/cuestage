import { attachReference, inkKey, isMovingMedia } from "@annual/shared";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { XMLParser } from "fast-xml-parser";
import type {
  CanvasElement,
  CanvasElementStyle,
  CanvasParagraph,
  CanvasSlideData,
  PptxPreviewSlide
} from "@annual/shared";

type Xml = { tag: string; attr: Record<string, string>; children: Xml[]; value: string };
type Part = { root: Xml; rels: Map<string, string>; parts: Map<string, string> };
type Media = { url: string; kind: "image" | "gif" | "video" };
type Issues = NonNullable<PptxPreviewSlide["canvasIssues"]>;
type Palette = Record<string, string>;
const ordered = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: "",
  trimValues: false,
  parseTagValue: false,
  // Numeric character references are decoded only with this option.
  htmlEntities: true,
  ignoreDeclaration: true,
  ignorePiTags: true
});

// Keep drawing order, text fields, manual breaks and mixed runs in XML order.
function parse(text: string): Xml {
  function convert(item: Record<string, any>): Xml {
    const tag = Object.keys(item).find((k) => k !== ":@")!;
    const items: Record<string, any>[] = item[tag];
    return {
      tag: tag.split(":").pop()!,
      attr: item[":@"] ?? {},
      children: items.filter((e) => !("#text" in e)).map(convert),
      value: items.map((e) => e["#text"] ?? "").join("")
    };
  }
  // With trimValues disabled a UTF-8 BOM before the declaration can be a
  // separate #text node. Preserve whitespace in slide text, not the prolog.
  const nodes: Record<string, any>[] = ordered.parse(text.replace(/^\uFEFF/, ""));
  const root = nodes.find(node => Object.keys(node).some(key => key !== ":@" && Array.isArray(node[key])));
  if (!root) throw new Error("Не удалось прочитать PPTX: в XML отсутствует корневой элемент.");
  return convert(root);
}
const child = (n: Xml | undefined, t: string) => n?.children.find((x) => x.tag === t);
const all = (n: Xml | undefined, t: string) => n?.children.filter((x) => x.tag === t) ?? [];
function find(n: Xml | undefined, tag: string): Xml | undefined {
  if (!n || n.tag === tag) return n;
  for (const c of n.children) {
    const result = find(c, tag);
    if (result) return result;
  }
}
function merge(...nodes: (Xml | undefined)[]): Xml {
  const valid = nodes.filter((n): n is Xml => !!n);
  return {
    tag: "",
    value: "",
    attr: Object.assign({}, ...valid.map((n) => n.attr)),
    children: valid.reverse().flatMap((n) => n.children)
  };
}
const on = (v?: string) => v === "1" || v === "true";
const num = (v?: string, fallback = 0) => (v !== undefined && Number.isFinite(+v) ? +v : fallback);
const tree = (part?: Part) => child(child(part?.root, "cSld"), "spTree");
const placeholder = (sp?: Xml) => child(child(sp?.children[0], "nvPr"), "ph");
const transform = (sp?: Xml) => child(child(sp, "spPr"), "xfrm") ?? child(sp, "xfrm");

function color(fill: Xml | undefined, palette: Palette) {
  const node = fill?.children.find((n) => ["schemeClr", "srgbClr", "sysClr"].includes(n.tag));
  if (!node) return;
  const raw = node.tag === "schemeClr" ? palette[node.attr.val] : (node.attr.lastClr ?? node.attr.val);
  if (!raw || !/^[0-9a-f]{6}$/i.test(raw)) return;
  const alpha = num(child(node, "alpha")?.attr.val, 100000);
  return (
    "#" +
    raw +
    (alpha < 100000
      ? Math.round((Math.max(0, alpha) * 255) / 100000)
          .toString(16)
          .padStart(2, "0")
      : "")
  );
}

const paragraphTexts = (body?: Xml) =>
  all(body, "p").map((p) =>
    p.children.map((run) => (run.tag === "br" ? "\n" : (child(run, "t")?.value ?? ""))).join("")
  );

export function readSpeakerNotes(xml: string) {
  const shapeTree = child(child(parse(xml), "cSld"), "spTree");
  return all(shapeTree, "sp")
    .filter((sp) => !["sldImg", "sldNum"].includes(placeholder(sp)?.attr.type ?? ""))
    .map((sp) => paragraphTexts(child(sp, "txBody")).join("\n"))
    .filter((text) => text.trim())
    .join("\n");
}

type SlideText = { shapes: { type?: string; paragraphs: string[] }[]; tables: string[][][] };

/** Plain text for the re-layout mode, one line per paragraph. */
function readSlideText(container?: Xml, out: SlideText = { shapes: [], tables: [] }): SlideText {
  const lines = (body?: Xml) =>
    paragraphTexts(body).map((text) => text.replace(/\s*\n\s*/g, " ").trim()).filter(Boolean);
  for (const node of container?.children ?? []) {
    if (node.tag === "grpSp") readSlideText(node, out);
    else if (node.tag === "sp")
      out.shapes.push({ type: placeholder(node)?.attr.type, paragraphs: lines(child(node, "txBody")) });
    else if (node.tag === "graphicFrame") {
      const rows = all(find(node, "tbl"), "tr");
      if (rows.length)
        out.tables.push(rows.map((tr) => all(tr, "tc").map((tc) => lines(child(tc, "txBody")).join("\n"))));
    }
  }
  return out;
}

function readText(
  body: Xml,
  defaults: Xml,
  palette: Palette,
  scale: number,
  page: number,
  inset: number,
  props = merge(child(body, "bodyPr"))
) {
  const pt = scale * 12700;
  const fontScale = num(child(props, "normAutofit")?.attr.fontScale, 100000) / 100000;
  const paragraphs = all(body, "p").map((p, index): CanvasParagraph => {
    const direct = child(p, "pPr");
    const level = "lvl" + (1 + num(direct?.attr.lvl)) + "pPr";
    const styles = [child(defaults, "defPPr"), ...all(defaults, level).reverse(), direct];
    const pp = merge(...styles);
    const def = merge(...styles.map((n) => child(n, "defRPr")));
    const runs = p.children.filter((n) => ["r", "fld", "br"].includes(n.tag));
    if (!runs.length) runs.push(p);
    const items = runs.map((run) => {
      const rp = merge(def, child(run, run === p ? "endParaRPr" : "rPr"));
      const a = rp.attr;
      const font = child(rp, "latin")?.attr.typeface || "+mn-lt";
      const style: CanvasElementStyle = {
        fontFamily: font.startsWith("+") ? palette[font] || "Arial" : font,
        fontSize: (num(a.sz, 1800) / 100) * pt * fontScale,
        fontWeight: on(a.b) ? "bold" : "normal",
        fontStyle: on(a.i) ? "italic" : "normal",
        color: color(child(rp, "solidFill"), palette) || "#" + palette.tx1,
        letterSpacing: (num(a.spc) / 100) * pt,
        decoration:
          [a.strike && a.strike !== "noStrike" && "line-through", a.u && a.u !== "none" && "underline"]
            .filter(Boolean)
            .join(" ") || undefined
      };
      return {
        text:
          run.tag === "br"
            ? "\n"
            : run.attr.type === "slidenum"
              ? String(page)
              : (child(run, "t")?.value ?? ""),
        style
      };
    });
    const space = (tag: string) => {
      const prop = child(pp, tag);
      return (
        (num(child(prop, "spcPts")?.attr.val) / 100) * pt +
        (num(child(prop, "spcPct")?.attr.val) / 100000) * items[0].style.fontSize! * 1.2
      );
    };
    const bullet = pp.children.find((n) => ["buNone", "buChar", "buAutoNum"].includes(n.tag));
    const line = child(pp, "lnSpc");
    return {
      runs: items,
      align: pp.attr.algn === "ctr" ? "center" : pp.attr.algn === "r" ? "right" : "left",
      left: num(pp.attr.marL) * scale,
      indent: num(pp.attr.indent) * scale,
      bullet: bullet?.tag === "buAutoNum" ? num(bullet.attr.startAt, 1) + index + "." : bullet?.attr.char,
      before: index ? space("spcBef") : 0,
      after: space("spcAft"),
      lineHeight:
        ((props.attr.compatLnSpc === "0" ? 1.15 : 1.2) * num(child(line, "spcPct")?.attr.val, 100000)) /
        100000,
      fixedHeight: (num(child(line, "spcPts")?.attr.val) / 100) * pt || undefined
    };
  });
  const a = props.attr;
  const textBox: CanvasElement["textBox"] = {
    paragraphs,
    nowrap: a.wrap === "none",
    vertical: a.anchor === "ctr" ? "middle" : a.anchor === "b" ? "bottom" : "top",
    padding: [num(a.tIns, 45720), num(a.rIns, 91440), num(a.bIns, 45720), num(a.lIns, 91440)].map(
      (x) => x * scale + inset
    ) as [number, number, number, number]
  };
  return {
    textBox,
    content: paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n"),
    style: { ...paragraphs[0]?.runs[0]?.style, align: paragraphs[0]?.align }
  };
}

// Compose group coordinates before flattening each child into an editable layer.
type Frame = {
  sx: number;
  sy: number;
  x: number;
  y: number;
  angle: number;
  mirrorX: boolean;
  mirrorY: boolean;
};
function box(xf: Xml | undefined, frame: Frame) {
  const pos = child(xf, "off")?.attr,
    ext = child(xf, "ext")?.attr;
  const w = Math.max(0.01, num(ext?.cx) * frame.sx),
    h = Math.max(0.01, num(ext?.cy) * frame.sy);
  const x = (num(pos?.x) * frame.sx + w / 2) * (frame.mirrorX ? -1 : 1);
  const y = (num(pos?.y) * frame.sy + h / 2) * (frame.mirrorY ? -1 : 1);
  const a = (frame.angle * Math.PI) / 180;
  return {
    x: frame.x + Math.cos(a) * x - Math.sin(a) * y - w / 2,
    y: frame.y + Math.sin(a) * x + Math.cos(a) * y - h / 2,
    w,
    h,
    rotation: frame.angle + (num(xf?.attr.rot) / 60000) * (frame.mirrorX === frame.mirrorY ? 1 : -1),
    flipH: frame.mirrorX !== on(xf?.attr.flipH),
    flipV: frame.mirrorY !== on(xf?.attr.flipV)
  };
}
function group(xf: Xml | undefined, frame: Frame): Frame {
  const off = child(xf, "chOff")?.attr,
    ext = child(xf, "chExt")?.attr;
  if (!num(ext?.cx) || !num(ext?.cy)) return frame;
  const b = box(xf, frame);
  const sx = b.w / num(ext?.cx),
    sy = b.h / num(ext?.cy);
  const dx = (b.w / 2 + num(off?.x) * sx) * (b.flipH ? -1 : 1);
  const dy = (b.h / 2 + num(off?.y) * sy) * (b.flipV ? -1 : 1);
  const a = (b.rotation * Math.PI) / 180;
  return {
    sx,
    sy,
    angle: b.rotation,
    mirrorX: b.flipH,
    mirrorY: b.flipV,
    x: b.x + b.w / 2 - Math.cos(a) * dx + Math.sin(a) * dy,
    y: b.y + b.h / 2 - Math.sin(a) * dx - Math.cos(a) * dy
  };
}

function chartData(xml: string, palette: Palette, spendCells: (count: number) => void) {
  const root = parse(xml);
  const plot = find(root, "plotArea");
  const charts = plot?.children.filter((n) => n.tag.endsWith("Chart")) ?? [];
  const series = charts.flatMap((n) => all(n, "ser"));
  const values = (node?: Xml) => {
    const cache =
      find(node, "strCache") ?? find(node, "numCache") ?? find(node, "numLit") ?? find(node, "strLit");
    const result: string[] = [];
    for (const point of all(cache, "pt")) {
      const i = num(point.attr.idx, result.length);
      if (!Number.isInteger(i) || i < 0 || i >= 100000)
        throw new Error("Проверьте нумерацию точек диаграммы в PPTX. Разделите слишком большие диаграммы.");
      result[i] = child(point, "v")?.value ?? "";
    }
    return result;
  };
  if (!series.length) return;
  const labels = values(child(series[0], "cat") ?? child(series[0], "xVal"));
  const columns = series.map((s) => values(child(s, "val") ?? child(s, "yVal")));
  const length = columns.reduce((n, c) => Math.max(n, c.length), labels.length);
  if (!length) return;
  spendCells(length * (series.length + 1));
  const title = find(find(root, "title"), "t")?.value ?? find(find(root, "title"), "v")?.value ?? "";
  const names = series.map(
    (s, i) => values(child(s, "tx"))[0] ?? child(child(s, "tx"), "v")?.value ?? "Ряд " + (i + 1)
  );
  const rows = [
    [title, ...names],
    ...Array.from({ length }, (_, i) => [labels[i] ?? String(i + 1), ...columns.map((c) => c[i] ?? "")])
  ];
  const kinds: Record<string, CanvasElement["chartKind"]> = {
    barChart: "bar",
    lineChart: "line",
    pieChart: "pie",
    doughnutChart: "donut"
  };
  const chartKind = kinds[charts[0].tag];
  const chartColors = series.map(
    (s, i) => color(child(child(s, "spPr"), "solidFill"), palette) || "#" + palette["accent" + ((i % 6) + 1)]
  );
  return { rows, chartKind: charts.length === 1 ? chartKind : undefined, chartColors };
}

// Built objects take far more memory than their XML, and one layout or chart can be used many times.
const MAX_ELEMENTS = 40_000;
const MAX_CELLS = 400_000;
/** Characters in all finished slides: a long text or name in a layout is repeated on every slide that uses it. */
const MAX_CHARS = 20_000_000;
/** Tags in all layouts, masters and themes: their parsed trees stay in memory until the import ends. */
const MAX_CACHED_TAGS = 500_000;
const MAX_SLIDE_TAGS = 300_000;
const textSize = (value: unknown): number => typeof value === "string" ? value.length
  : value && typeof value === "object" ? Object.values(value).reduce((n: number, v) => n + textSize(v), 0) : 0;
const tooManyObjects = "В презентации слишком много объектов. Разделите её на несколько файлов и повторите импорт.";

export function createCanvasReader(
  archive: { readText(name: string): Promise<string | undefined>; listPaths(): string[] },
  saveMedia: (name: string) => Promise<Media | undefined>,
  width: number,
  height: number,
  firstNumber: number
) {
  const cache = new Map<string, Part>();
  let elementCount = 0;
  let cellCount = 0;
  let cachedTags = 0;
  let charCount = 0;
  const tooMuchText = "В презентации слишком много текста и данных. Разделите её на несколько файлов и повторите импорт.";
  /** Table and chart cells and text paragraphs; a run keeps its own style, so it weighs three. */
  const spendCells = (count: number) => {
    cellCount += count;
    if (cellCount > MAX_CELLS)
      throw new Error(tooMuchText);
  };
  const spendText = (body: Xml) => spendCells(all(body, "p")
    .reduce((n, p) => n + 1 + 3 * p.children.filter(c => ["r", "br", "fld"].includes(c.tag)).length, 0));
  // Only accept the helper's numeric slide/shape IDs. Never use document
  // content as a path or a command, and never invoke Office on the server.
  const inkFiles = new Map<string, { path: string; x: number; y: number; w: number; h: number }>();
  for (const path of archive.listPaths()) {
    const m = /^cuestage\/v1\/(\d+\/(?:slide|master|layout)-\d+)-(\d+)-(\d+)-(\d+)-(\d+)\.png$/.exec(path);
    if (!m) continue;
    const [x, y, w, h] = m.slice(2).map(Number);
    if (w && h && x + w <= 1280 && y + h <= 720) inkFiles.set(m[1], { path, x, y, w, h });
  }
  async function load(name?: string, source?: string): Promise<Part | undefined> {
    if (!name) return;
    if (cache.has(name)) return cache.get(name);
    const xml = source ?? (await archive.readText(name));
    if (!xml) return;
    const tags = xml.split("<").length;
    if (source ? tags > MAX_SLIDE_TAGS : (cachedTags += tags) > MAX_CACHED_TAGS) throw new Error(tooManyObjects);
    const part: Part = { root: parse(xml), rels: new Map(), parts: new Map() };
    const dir = path.posix.dirname(name);
    const rels = await archive.readText(path.posix.join(dir, "_rels", path.posix.basename(name) + ".rels"));
    if (rels)
      for (const { attr } of all(parse(rels), "Relationship")) {
        if (!attr.Target || attr.TargetMode === "External") continue;
        const target = path.posix.resolve("/", dir, attr.Target).slice(1);
        part.rels.set(attr.Id, target);
        part.parts.set(attr.Type?.split("/").pop() ?? "", target);
      }
    if (!source) cache.set(name, part);
    return part;
  }
  return async (name: string, xml: string, index: number) => {
    const slide = (await load(name, xml))!;
    const layout = await load(slide.parts.get("slideLayout"));
    const master = await load(layout?.parts.get("slideMaster"));
    const theme = await load(master?.parts.get("theme") ?? "ppt/theme/theme1.xml");
    const scale = Math.min(1280 / width, 720 / height);
    const frame: Frame = {
      sx: scale,
      sy: scale,
      x: (1280 - width * scale) / 2,
      y: (720 - height * scale) / 2,
      angle: 0,
      mirrorX: false,
      mirrorY: false
    };
    const palette: Palette = {
      dk1: "000000",
      lt1: "FFFFFF",
      dk2: "1F497D",
      lt2: "EEECE1",
      accent1: "4472C4",
      accent2: "ED7D31",
      accent3: "A5A5A5",
      accent4: "FFC000",
      accent5: "5B9BD5",
      accent6: "70AD47"
    };
    for (const entry of find(theme?.root, "clrScheme")?.children ?? []) {
      const a = entry.children[0]?.attr;
      const hex = a?.lastClr ?? a?.val;
      if (hex && /^[a-f0-9]{6}$/i.test(hex)) palette[entry.tag] = hex;
    }
    const aliases: Palette = {
      tx1: "dk1",
      bg1: "lt1",
      tx2: "dk2",
      bg2: "lt2",
      ...child(master?.root, "clrMap")?.attr,
      ...find(layout?.root, "overrideClrMapping")?.attr,
      ...find(slide.root, "overrideClrMapping")?.attr
    };
    for (const [key, ref] of Object.entries(aliases)) if (palette[ref]) palette[key] = palette[ref];
    palette["+mj-lt"] = child(find(theme?.root, "majorFont"), "latin")?.attr.typeface || "Arial";
    palette["+mn-lt"] = child(find(theme?.root, "minorFont"), "latin")?.attr.typeface || "Arial";
    const elements: CanvasElement[] = [];
    const sourceKeys = new Map<string, string>();
    const issues: Issues = [];
    const warned = new Set<string>();
    function warn(message: string, elementId?: string, media?: "image" | "video") {
      if (elementId || !warned.has(message)) issues.push({ message, elementId, media });
      warned.add(message);
    }
    // A slide can hold thousands of placeholders, so each lookup in the layout and the master is done once.
    const layoutPlaceholders = new Map<string, Xml>();
    for (const s of tree(layout)?.children ?? []) {
      const p = placeholder(s);
      if (p && !layoutPlaceholders.has(p.attr.idx ?? "0")) layoutPlaceholders.set(p.attr.idx ?? "0", s);
    }
    const masterPlaceholders = new Map<string, Xml | undefined>();
    const masterPlaceholder = (type: string) => {
      if (!masterPlaceholders.has(type)) masterPlaceholders.set(type, tree(master)?.children.find((s) => {
        const p = placeholder(s);
        return p && (p.attr.type === type || (type === "ctrTitle" && p.attr.type === "title") ||
          (["obj", "subTitle"].includes(type) && p.attr.type === "body"));
      }));
      return masterPlaceholders.get(type);
    };
    if (Math.abs(width / height - 16 / 9) > 0.001)
      warn("Пропорции исходного слайда отличаются от 16:9. Проверьте поля и фон.");
    if (slide.parts.has("slideLayout") && !layout)
      warn("Не найден макет. Восстановите его в PowerPoint и загрузите файл заново.");
    if (layout?.parts.has("slideMaster") && !master) warn("Отсутствует образец слайдов.");
    if (master?.parts.has("theme") && !theme) warn("Отсутствует тема PowerPoint. Проверьте цвета и шрифты.");
    if (child(slide.root, "timing") || child(slide.root, "transition")?.children.length)
      warn("Анимации и переходы PowerPoint не воспроизводятся на холсте.");
    if (slide.root.attr.show === "0")
      warn("Слайд был скрыт в PowerPoint. Снимите отметку, если он не нужен.");
    const layers = [master, layout, slide].filter((p): p is Part => !!p);
    const bgSource = layers
      .slice()
      .reverse()
      .find((p) => child(child(p.root, "cSld"), "bg"));
    const bg = child(child(bgSource?.root, "cSld"), "bg");
    const bgPr = child(bg, "bgPr");
    const data: CanvasSlideData = {
      elements,
      fullBleed: true,
      showHeader: false,
      showFooter: false,
      showHeadline: false,
      backgroundColor: color(child(bgPr, "solidFill") ?? child(bg, "bgRef"), palette) ?? "#" + palette.bg1,
      imageFit: "contain"
    };
    const image = async (part: Part, id?: string) => {
      const target = id && part.rels.get(id);
      return target ? saveMedia(target) : undefined;
    };
    if (bgSource && child(bgPr, "blipFill")) {
      const file = await image(bgSource, find(bgPr, "blip")?.attr["r:embed"]);
      if (file) data.backgroundImageUrl = file.url;
      else warn("Фон недоступен. Выберите изображение для фона.", "background", "image");
    }
    if (find(bgPr, "srcRect") || find(bgPr, "tile"))
      warn("Проверьте кадрирование и повторение фонового изображения.");
    if (child(bgPr, "gradFill") || child(bgPr, "pattFill"))
      warn("Проверьте градиент или узор фона. Заливка упрощена.");
    const walk = async (part: Part, container: Xml | undefined, frame: Frame) => {
      for (const sp of container?.children ?? []) {
        if (["nvGrpSpPr", "grpSpPr", "extLst"].includes(sp.tag)) continue;
        if (sp.tag === "grpSp") {
          await walk(part, sp, group(child(child(sp, "grpSpPr"), "xfrm"), frame));
          continue;
        }
        if (sp.tag === "AlternateContent") {
          const alt = child(sp, "Fallback") ?? child(sp, "Choice");
          warn("Альтернативное содержимое PowerPoint. Сверьте результат с оригиналом.");
          await walk(part, alt, frame);
          continue;
        }
        const ph = placeholder(sp);
        if (part !== slide && ph) continue;
        if (++elementCount > MAX_ELEMENTS)
          throw new Error(tooManyObjects);
        const parent = ph && layoutPlaceholders.get(ph.attr.idx ?? "0");
        const phType = ph?.attr.type ?? placeholder(parent)?.attr.type ?? "obj";
        const base = ph && masterPlaceholder(phType);
        const xf = transform(sp) ?? transform(parent) ?? transform(base);
        const nv = child(sp.children[0], "cNvPr");
        const label = nv?.attr.name || "Объект " + (elements.length + 1);
        const id = "el-" + randomUUID().slice(0, 12);
        const origin = part === master ? "master" : part === layout ? "layout" : "slide";
        if (nv?.attr.id && !(child(child(sp, "spPr"), "blipFill") && child(sp, "txBody"))) {
          sourceKeys.set(id, index + 1 + "/" + origin + "-" + nv.attr.id);
        }
        const el: CanvasElement = {
          id,
          name: label,
          type: "shape",
          ...box(xf, frame),
          zIndex: elements.length + 1,
          hidden: on(nv?.attr.hidden) || undefined
        };
        const pr = child(sp, "spPr");
        const shape = child(pr, "prstGeom")?.attr.prst ?? (sp.tag === "cxnSp" ? "line" : "rect");
        if (!xf) {
          if (ph && !find(sp, "t")) continue;
          warn(label + " — нет координат. Укажите положение на холсте.");
          Object.assign(el, { x: 40, y: 40, w: 360, h: 100 });
        }
        const geometry = (["ellipse", "line", "triangle", "diamond"] as const).find((g) => g === shape);
        el.geometry = geometry ?? "rect";
        if (
          (!geometry &&
            !["rect", "roundRect", "flowChartAlternateProcess", "straightConnector1"].includes(shape)) ||
          child(pr, "custGeom")
        )
          warn(label + " — нестандартный контур. На холсте он упрощён.");
        if (shape === "straightConnector1") el.geometry = "line";
        const radius =
          Math.min(el.w, el.h) *
          (shape === "roundRect"
            ? Math.max(0, Math.min(0.5, num(find(pr, "gd")?.attr.fmla?.split(" ")[1], 16667) / 100000))
            : shape === "flowChartAlternateProcess"
              ? 1 / 6
              : 0);
        const line = child(pr, "ln");
        const style = child(sp, "style");
        const stroke = child(line, "noFill")
          ? undefined
          : color(child(line, "solidFill") ?? child(style, "lnRef"), palette);
        const fill = child(pr, "noFill")
          ? undefined
          : color(child(pr, "solidFill") ?? child(style, "fillRef"), palette);
        el.style = {
          backgroundColor: fill,
          borderRadius: radius,
          borderColor: stroke,
          borderWidth: stroke ? num(line?.attr.w, 12700) * scale : 0
        };
        if (
          find(sp, "gradFill") ||
          find(sp, "pattFill") ||
          find(sp, "outerShdw") ||
          find(sp, "glow") ||
          find(sp, "scene3d") ||
          find(sp, "lumMod") ||
          find(sp, "tint") ||
          find(sp, "prstDash") ||
          find(sp, "headEnd") ||
          find(sp, "tailEnd")
        )
          warn(label + " — проверьте эффекты, заливку и контур.");
        if (find(sp, "hlinkClick") || find(sp, "hlinkMouseOver"))
          warn(label + " — действие по щелчку не перенесено.");
        if (sp.tag === "pic" || child(pr, "blipFill")) {
          const bf = child(sp, "blipFill") ?? child(pr, "blipFill");
          const video = find(sp, "videoFile") ?? find(sp, "media");
          const blip = child(bf, "blip");
          const file = await image(part, blip?.attr["r:embed"]);
          const movie = await image(part, video?.attr["r:link"] ?? video?.attr["r:embed"]);
          const crop = child(bf, "srcRect")?.attr;
          if (crop)
            el.crop = {
              left: num(crop.l) / 100000,
              top: num(crop.t) / 100000,
              right: num(crop.r) / 100000,
              bottom: num(crop.b) / 100000
            };
          el.imageFit = "fill";
          if (video || file?.kind === "video") {
            el.type = "video";
            el.mediaUrl = movie?.kind === "video" ? movie.url : file?.kind === "video" ? file.url : undefined;
            el.imageUrl = file?.kind !== "video" ? file?.url : undefined;
            if (!el.mediaUrl) warn(label + " — добавьте исходное видео.", id, "video");
          } else {
            el.type = "image";
            el.imageUrl = file?.url;
            if (!el.imageUrl)
              warn(
                label + " — отсутствует изображение или формат не поддерживается. Загрузите замену.",
                id,
                "image"
              );
          }
          if (video) warn(label + " — проверьте воспроизведение и звук видео.");
          if (find(sp, "audioFile")) warn(label + " — аудиодорожка не поддерживается.");
          if (find(sp, "svgBlip")) warn(label + " — для SVG используется встроенная копия изображения.");
          elements.push(el);
          if (!child(sp, "txBody")) continue;
          // A picture-filled shape can carry independently editable text.
          el.name = label + " · фон";
        }

        if (sp.tag === "graphicFrame") {
          const table = find(sp, "tbl");
          const ref = find(sp, "chart")?.attr["r:id"];
          if (table) {
            el.type = "table";
            const trs = all(table, "tr");
            const cells = trs.map((tr) =>
              all(tr, "tc").map((tc) => {
                const tb = child(tc, "txBody");
                spendCells(1);
                if (tb) spendText(tb);
                const txt = tb && readText(tb, merge(), palette, scale, index + firstNumber, 0);
                if (tc.attr.rowSpan || tc.attr.gridSpan) warn(label + " — проверьте объединённые ячейки.");
                return {
                  text: txt?.content ?? "",
                  style: {
                    ...txt?.style,
                    backgroundColor: color(child(child(tc, "tcPr"), "solidFill"), palette)
                  }
                };
              })
            );
            el.rows = cells.map((r) => r.map((c) => c.text));
            el.cellStyles = cells.map((r) => r.map((c) => c.style));
            el.columnWidths = all(child(table, "tblGrid"), "gridCol").map((c) => num(c.attr.w) * frame.sx);
            el.rowHeights = trs.map((r) => num(r.attr.h) * frame.sy);
            warn(label + " — проверьте стили таблицы и границы ячеек.");
          } else if (ref) {
            const target = part.rels.get(ref);
            const chart = target && (await archive.readText(target));
            const values = chart && chartData(chart, palette, spendCells);
            if (values) {
              Object.assign(el, values, { type: "table" });
              warn(
                label +
                  (values.chartKind
                    ? " — данные диаграммы доступны для правки. Сверьте оформление и оси."
                    : " — данные диаграммы перенесены в таблицу.")
              );
            } else {
              el.type = "image";
              warn(
                label + " — нет данных диаграммы. Вставьте их в PPTX или загрузите изображение.",
                id,
                "image"
              );
            }
          } else {
            el.type = "image";
            const fallback = await image(part, find(sp, "blip")?.attr["r:embed"]);
            el.imageUrl = fallback?.url;
            const kind = find(sp, "relIds") ? "SmartArt" : "встроенный объект";
            if (fallback) warn(label + " — " + kind + " перенесён как изображение.");
            else
              warn(
                label + " — " + kind + ". Преобразуйте его в фигуры в PowerPoint или загрузите изображение.",
                id,
                "image"
              );
          }
          elements.push(el);
          continue;
        }
        if (sp.tag !== "sp" && sp.tag !== "cxnSp") {
          elements.push({ ...el, type: "image", imageFit: "contain" });
          warn(
            label +
              " — неподдерживаемый тип " +
              sp.tag +
              ". Преобразуйте объект в фигуры или загрузите изображение.",
            id,
            "image"
          );
          continue;
        }
        const body = child(sp, "txBody");
        if (body) {
          spendText(body);
          const styles = child(master?.root, "txStyles");
          const masterStyle = child(
            styles,
            !ph
              ? "otherStyle"
              : ["title", "ctrTitle"].includes(phType)
                ? "titleStyle"
                : ["body", "obj"].includes(phType)
                  ? "bodyStyle"
                  : "otherStyle"
          );
          const bodies = [child(base, "txBody"), child(parent, "txBody"), body];
          const defaults = merge(masterStyle, ...bodies.map((b) => child(b, "lstStyle")));
          const bp = merge(...bodies.map((b) => child(b, "bodyPr")));
          if (
            find(body, "buAutoNum") ||
            find(body, "buBlip") ||
            find(body, "tabLst") ||
            find(body, "highlight") ||
            all(body, "p").some(
              (p) =>
                child(p, "pPr")?.attr.algn?.startsWith("just") ||
                all(p, "r").some((r) => num(child(r, "rPr")?.attr.baseline))
            )
          )
            warn(label + " — проверьте оформление текста, отступы и нумерацию.");
          if (
            (bp.attr.vert && bp.attr.vert !== "horz") ||
            num(bp.attr.numCol) > 1 ||
            find(body, "prstTxWarp")
          )
            warn(label + " — проверьте направление и раскладку текста.");
          const txt = readText(
            body,
            defaults,
            palette,
            scale,
            index + firstNumber,
            radius * (1 - Math.SQRT1_2),
            bp
          );
          if (txt.content.trim()) {
            const text: CanvasElement = { ...el, type: "text", ...txt, style: { ...el.style, ...txt.style } };
            if (el.type === "image" || el.type === "video") {
              text.id = "el-" + randomUUID().slice(0, 12);
              text.name = label;
              text.zIndex = elements.length + 1;
              text.style = txt.style;
              delete text.imageUrl;
              delete text.mediaUrl;
            }
            elements.push(text);
            continue;
          }
        }
        if (el.type === "shape") elements.push(el);
      }
    };
    for (const part of layers) {
      if (
        part === master &&
        [slide, layout].some((p) => ["0", "false"].includes(p?.root.attr.showMasterSp ?? ""))
      )
        continue;
      await walk(part, tree(part), frame);
    }
    if ((charCount += textSize([elements, issues])) > MAX_CHARS) throw new Error(tooMuchText);
    if (!elements.length && !data.backgroundImageUrl)
      warn("На слайде не найдены объекты. Проверьте оригинал.");
    const text = readSlideText(tree(slide));
    const prefix = "cuestage/v1/" + (index + 1) + "/";
    const reference = await saveMedia(prefix + "reference.png");
    if (reference) {
      const background = await saveMedia(prefix + "background.png");
      for (const el of elements) {
        if (isMovingMedia(el) || el.hidden) continue;
        const ink = inkFiles.get(sourceKeys.get(el.id) ?? "");
        if (!ink) continue;
        const frameImage = await saveMedia(ink.path);
        if (!frameImage) continue;
        el.pptxLayer = {
          url: frameImage.url,
          dx: frame.x + ink.x - el.x,
          dy: frame.y + ink.y - el.y,
          w: ink.w,
          h: ink.h,
          key: inkKey(el),
          sourceUrl: el.imageUrl
        };
      }
      const missing = elements.filter((el) => !el.hidden && !el.pptxLayer && !isMovingMedia(el));
      if (missing.length)
        warn(
          "Без отдельного слоя PowerPoint — " +
            missing.map((e) => e.name).join(", ") +
            ". После правки слайда проверьте эти объекты."
        );
      return { data: attachReference(data, "PowerPoint", reference.url, background?.url), issues, text };
    }
    return { data, issues, text };
  };
}

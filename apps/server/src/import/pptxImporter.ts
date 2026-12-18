import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import JSZip from "jszip";
import yauzl from "yauzl";
import { XMLParser } from "fast-xml-parser";
import {
  DESIGN_IDS,
  MOOD_THEMES,
  buildTransformDeckSystemPrompt,
  type AiDesignCatalogInput,
  type AiProviderType,
  type CanvasElement,
  type CanvasSlideData,
  type ChartPoint,
  type DesignId,
  type PptxImportMode,
  type PptxPreviewSlide,
  type Slide,
  type ThemeId
} from "@annual/shared";
import { requestAiJson, sanitizeCueStageSlide, type AiVisionImage } from "../ai/aiClient.js";
import {
  checkFontsAvailability,
  extractPptxFontsFromXmlTexts,
  getFontConfigEnv
} from "./fontRegistry.js";

const execFileAsync = promisify(execFile);

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: false,
  trimValues: false
});

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

// Single-concurrency queue so LibreOffice / Poppler never overload 1-vCPU / 859MB RAM VPS
let convertQueue: Promise<unknown> = Promise.resolve();
function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = convertQueue.then(fn, fn);
  convertQueue = next.catch(() => {});
  return next;
}

let cachedCaps: { checkedAt: number; hasSoffice: boolean; hasPdftoppm: boolean; sofficeCmd: string } | null =
  null;

async function commandExists(cmd: string, args: string[]): Promise<boolean> {
  try {
    await execFileAsync(cmd, args, { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export async function detectExactCapabilities(): Promise<{
  exactAvailable: boolean;
  pdfAvailable: boolean;
  hasSoffice: boolean;
  hasPdftoppm: boolean;
  sofficeCmd: string;
}> {
  if (cachedCaps && Date.now() - cachedCaps.checkedAt < 60_000) {
    return {
      exactAvailable: cachedCaps.hasSoffice && cachedCaps.hasPdftoppm,
      pdfAvailable: cachedCaps.hasPdftoppm,
      hasSoffice: cachedCaps.hasSoffice,
      hasPdftoppm: cachedCaps.hasPdftoppm,
      sofficeCmd: cachedCaps.sofficeCmd
    };
  }

  let hasSoffice = await commandExists("soffice", ["--version"]);
  let sofficeCmd = "soffice";
  if (!hasSoffice) {
    hasSoffice = await commandExists("libreoffice", ["--version"]);
    if (hasSoffice) sofficeCmd = "libreoffice";
  }
  const hasPdftoppm = await commandExists("pdftoppm", ["-v"]);

  cachedCaps = { checkedAt: Date.now(), hasSoffice, hasPdftoppm, sofficeCmd };
  return {
    exactAvailable: hasSoffice && hasPdftoppm,
    pdfAvailable: hasPdftoppm,
    hasSoffice,
    hasPdftoppm,
    sofficeCmd
  };
}

function uid(): string {
  return crypto.randomUUID().slice(0, 8);
}

interface DeckBinaryInput {
  filePath?: string;
  buffer?: Buffer;
}

function getInputByteSize(input: DeckBinaryInput): number {
  if (input.filePath) {
    try {
      return fs.statSync(input.filePath).size;
    } catch {
      return 0;
    }
  }
  return input.buffer?.length ?? 0;
}

function pickRenderWidth(input: DeckBinaryInput): string {
  return getInputByteSize(input) > 60 * 1024 * 1024 ? "1920" : "2560";
}

async function renderPdfPagesWithPdftoppm(
  pdftoppmCmd: string,
  pdfPath: string,
  outPrefix: string,
  targetWidth: string
): Promise<void> {
  try {
    await execFileAsync(
      pdftoppmCmd,
      ["-png", "-scale-to-x", targetWidth, "-scale-to-y", "-1", pdfPath, outPrefix],
      {
        timeout: 180_000,
        maxBuffer: 10 * 1024 * 1024
      }
    );
  } catch {
    await execFileAsync(pdftoppmCmd, ["-png", "-r", "200", pdfPath, outPrefix], {
      timeout: 180_000,
      maxBuffer: 10 * 1024 * 1024
    });
  }
}

interface PptxArchive {
  has(entryPath: string): boolean;
  listPaths(): string[];
  readText(entryPath: string): Promise<string | undefined>;
  extractToFile(entryPath: string, destPath: string): Promise<boolean>;
  close(): void;
}

function openZipFromFile(filePath: string): Promise<PptxArchive> {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true, autoClose: false }, (err, zipfile) => {
      if (err || !zipfile) {
        reject(err || new Error("Не удалось открыть PPTX-архив"));
        return;
      }
      const entries = new Map<string, yauzl.Entry>();
      let settled = false;

      const fail = (e: Error) => {
        if (settled) return;
        settled = true;
        try {
          zipfile.close();
        } catch {
          // ignore
        }
        reject(e);
      };

      zipfile.on("error", fail);
      zipfile.on("entry", (entry: yauzl.Entry) => {
        const norm = entry.fileName.replace(/\\/g, "/");
        if (!norm.endsWith("/")) {
          entries.set(norm, entry);
        }
        zipfile.readEntry();
      });
      zipfile.on("end", () => {
        if (settled) return;
        settled = true;
        zipfile.removeListener("error", fail);

        const openEntryStream = (entry: yauzl.Entry): Promise<NodeJS.ReadableStream> =>
          new Promise((resStream, rejStream) => {
            zipfile.openReadStream(entry, (streamErr, readStream) => {
              if (streamErr || !readStream) {
                rejStream(streamErr || new Error(`Не удалось прочитать ${entry.fileName}`));
                return;
              }
              resStream(readStream);
            });
          });

        resolve({
          has: (p) => entries.has(p),
          listPaths: () => Array.from(entries.keys()),
          readText: async (p) => {
            const entry = entries.get(p);
            if (!entry) return undefined;
            const stream = await openEntryStream(entry);
            const chunks: Buffer[] = [];
            let total = 0;
            for await (const chunk of stream) {
              const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
              total += buf.length;
              if (total > 20 * 1024 * 1024) {
                throw new Error(`XML-файл ${p} превышает лимит 20 МБ`);
              }
              chunks.push(buf);
            }
            return Buffer.concat(chunks).toString("utf8");
          },
          extractToFile: async (p, destPath) => {
            const entry = entries.get(p);
            if (!entry) return false;
            const stream = await openEntryStream(entry);
            await pipeline(stream, fs.createWriteStream(destPath));
            return true;
          },
          close: () => {
            try {
              zipfile.close();
            } catch {
              // ignore
            }
          }
        });
      });

      zipfile.readEntry();
    });
  });
}

async function openZipFromBuffer(buffer: Buffer): Promise<PptxArchive> {
  const zip = await JSZip.loadAsync(buffer);
  return {
    has: (p) => Boolean(zip.file(p)),
    listPaths: () => Object.keys(zip.files),
    readText: async (p) => zip.file(p)?.async("string"),
    extractToFile: async (p, destPath) => {
      const f = zip.file(p);
      if (!f) return false;
      const buf = await f.async("nodebuffer");
      await fs.promises.writeFile(destPath, buf);
      return true;
    },
    close: () => {}
  };
}

async function renderPdfToPngUploads(
  input: DeckBinaryInput,
  uploadsDir: string,
  pdftoppmCmd = "pdftoppm",
  onUpload?: (filename: string) => void
): Promise<string[]> {
  return runSerialized(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "annual-pdf-"));
    try {
      let pdfPath = input.filePath;
      if (!pdfPath) {
        if (!input.buffer) throw new Error("Отсутствует содержимое PDF");
        pdfPath = path.join(tmpDir, "deck.pdf");
        fs.writeFileSync(pdfPath, input.buffer);
      }
      const targetWidth = pickRenderWidth(input);
      const outPrefix = path.join(tmpDir, "page");
      await renderPdfPagesWithPdftoppm(pdftoppmCmd, pdfPath, outPrefix, targetWidth);
      const files = fs
        .readdirSync(tmpDir)
        .filter((f) => f.startsWith("page-") && f.endsWith(".png"))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

      const urls: string[] = [];
      for (const f of files) {
        const storedName = `${crypto.randomUUID()}.png`;
        fs.copyFileSync(path.join(tmpDir, f), path.join(uploadsDir, storedName));
        onUpload?.(storedName);
        urls.push(`/uploads/${storedName}`);
      }
      return urls;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
}

async function renderPptxExactToPngUploads(
  input: DeckBinaryInput,
  uploadsDir: string,
  sofficeCmd: string,
  onUpload?: (filename: string) => void,
  fontsDir?: string
): Promise<string[]> {
  return runSerialized(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "annual-pptx-exact-"));
    try {
      let pptxPath = input.filePath;
      if (!pptxPath) {
        if (!input.buffer) throw new Error("Отсутствует содержимое PPTX");
        pptxPath = path.join(tmpDir, "deck.pptx");
        fs.writeFileSync(pptxPath, input.buffer);
      }
      const loEnv = { ...process.env, HOME: tmpDir, ...(fontsDir ? getFontConfigEnv(fontsDir) : {}) };
      const loArgs = (convertTarget: string) => [
        "--headless",
        "--norestore",
        "--nolockcheck",
        `-env:UserInstallation=file://${path.join(tmpDir, "lo-profile")}`,
        "--convert-to",
        convertTarget,
        "--outdir",
        tmpDir,
        pptxPath
      ];
      const losslessPdfFilter =
        'pdf:impress_pdf_Export:{"UseLosslessCompression":{"type":"boolean","value":"true"},"ReduceImageResolution":{"type":"boolean","value":"false"}}';
      try {
        await execFileAsync(sofficeCmd, loArgs(losslessPdfFilter), {
          timeout: 180_000,
          maxBuffer: 10 * 1024 * 1024,
          env: loEnv
        });
      } catch {
        await execFileAsync(sofficeCmd, loArgs("pdf"), {
          timeout: 180_000,
          maxBuffer: 10 * 1024 * 1024,
          env: loEnv
        });
      }
      const pdfBaseName = path.basename(pptxPath, path.extname(pptxPath));
      let pdfPath = path.join(tmpDir, `${pdfBaseName}.pdf`);
      if (!fs.existsSync(pdfPath)) {
        const foundPdf = fs.readdirSync(tmpDir).find((f) => f.toLowerCase().endsWith(".pdf"));
        if (foundPdf) pdfPath = path.join(tmpDir, foundPdf);
      }
      if (!fs.existsSync(pdfPath)) {
        throw new Error("LibreOffice did not produce PDF");
      }
      const targetWidth = pickRenderWidth(input);
      const outPrefix = path.join(tmpDir, "page");
      await renderPdfPagesWithPdftoppm("pdftoppm", pdfPath, outPrefix, targetWidth);
      const files = fs
        .readdirSync(tmpDir)
        .filter((f) => f.startsWith("page-") && f.endsWith(".png"))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

      const urls: string[] = [];
      for (const f of files) {
        const storedName = `${crypto.randomUUID()}.png`;
        fs.copyFileSync(path.join(tmpDir, f), path.join(uploadsDir, storedName));
        onUpload?.(storedName);
        urls.push(`/uploads/${storedName}`);
      }
      return urls;
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
}

async function extractPdfPageTexts(input: DeckBinaryInput): Promise<string[]> {
  return runSerialized(async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "annual-pdf-txt-"));
    try {
      let pdfPath = input.filePath;
      if (!pdfPath) {
        if (!input.buffer) return [];
        pdfPath = path.join(tmpDir, "deck.pdf");
        fs.writeFileSync(pdfPath, input.buffer);
      }
      const { stdout } = await execFileAsync("pdftotext", ["-layout", pdfPath, "-"], {
        timeout: 60_000,
        maxBuffer: 16 * 1024 * 1024
      });
      return String(stdout || "")
        .split("\f")
        .map((page) => page.trim());
    } catch {
      return [];
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
}

function loadUploadAsDataUrl(
  uploadUrl: string | undefined,
  uploadsDir: string,
  maxBytes = 1_500_000
): AiVisionImage | null {
  if (!uploadUrl || !uploadUrl.startsWith("/uploads/")) return null;
  const fileName = path.basename(uploadUrl.slice("/uploads/".length));
  if (!fileName || fileName.includes("..")) return null;
  const fullPath = path.join(uploadsDir, fileName);
  try {
    if (!fs.existsSync(fullPath)) return null;
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size === 0 || stat.size > maxBytes) return null;
    const ext = path.extname(fileName).toLowerCase();
    const mimeType =
      ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : ext === ".webp"
          ? "image/webp"
          : ext === ".gif"
            ? "image/gif"
            : "image/png";
    const b64 = fs.readFileSync(fullPath).toString("base64");
    return {
      dataUrl: `data:${mimeType};base64,${b64}`,
      mimeType,
      label: fileName
    };
  } catch {
    return null;
  }
}
function normalizePosixPath(baseFile: string, target: string): string {
  const dir = path.posix.dirname(baseFile);
  return path.posix.normalize(path.posix.join(dir, target));
}

function extractColorFromNode(
  fillNode: Record<string, unknown> | undefined,
  schemeColors: Record<string, string>
): string | undefined {
  if (!fillNode || typeof fillNode !== "object") return undefined;
  const srgb = fillNode["a:srgbClr"] as Record<string, unknown> | undefined;
  if (srgb && typeof srgb["@_val"] === "string") {
    return `#${srgb["@_val"]}`;
  }
  const scheme = fillNode["a:schemeClr"] as Record<string, unknown> | undefined;
  if (scheme && typeof scheme["@_val"] === "string") {
    const key = scheme["@_val"];
    const alias =
      key === "tx1" ? "dk1" : key === "tx2" ? "dk2" : key === "bg1" ? "lt1" : key === "bg2" ? "lt2" : key;
    return schemeColors[alias] || schemeColors[key];
  }
  return undefined;
}

function parseThemeColors(themeXml: string | undefined): Record<string, string> {
  const defaults: Record<string, string> = {
    dk1: "#0F172A",
    lt1: "#FFFFFF",
    dk2: "#1E293B",
    lt2: "#F8FAFC",
    accent1: "#F59E0B",
    accent2: "#06B6D4",
    accent3: "#10B981",
    accent4: "#8B5CF6",
    accent5: "#F43F5E",
    accent6: "#3B82F6"
  };
  if (!themeXml) return defaults;
  try {
    const parsed = xmlParser.parse(themeXml) as Record<string, any>;
    const clrScheme = parsed?.["a:theme"]?.["a:themeElements"]?.["a:clrScheme"];
    if (!clrScheme) return defaults;
    for (const key of Object.keys(defaults)) {
      const node = clrScheme[`a:${key}`];
      const srgb = node?.["a:srgbClr"]?.["@_val"];
      const sysClr = node?.["a:sysClr"]?.["@_lastClr"];
      if (typeof srgb === "string") defaults[key] = `#${srgb}`;
      else if (typeof sysClr === "string") defaults[key] = `#${sysClr}`;
    }
  } catch {
    // ignore malformed theme
  }
  return defaults;
}

function collectTextsRecursive(node: unknown, out: string[]): void {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) collectTextsRecursive(item, out);
    return;
  }
  const obj = node as Record<string, unknown>;
  if ("a:t" in obj) {
    const val = obj["a:t"];
    if (typeof val === "string" || typeof val === "number") {
      out.push(String(val));
    } else if (Array.isArray(val)) {
      for (const v of val) {
        if (typeof v === "string" || typeof v === "number") out.push(String(v));
      }
    } else if (val && typeof val === "object" && "#text" in (val as any)) {
      out.push(String((val as any)["#text"]));
    }
  }
  for (const [k, v] of Object.entries(obj)) {
    if (k !== "a:t" && !k.startsWith("@_")) {
      collectTextsRecursive(v, out);
    }
  }
}

function parseParagraphsText(
  txBody: Record<string, any> | undefined,
  schemeColors: Record<string, string>,
  scale: number
): {
  text: string;
  paragraphs: string[];
  fontSize: number;
  bold: boolean;
  italic: boolean;
  color?: string;
  align: "left" | "center" | "right";
} {
  if (!txBody) {
    return { text: "", paragraphs: [], fontSize: 22, bold: false, italic: false, align: "left" };
  }
  const pList = asArray(txBody["a:p"]);
  const paragraphs: string[] = [];
  let maxSz = 0;
  let anyBold = false;
  let anyItalic = false;
  let firstColor: string | undefined;
  let align: "left" | "center" | "right" = "left";

  for (const p of pList) {
    const pAlgn = p?.["a:pPr"]?.["@_algn"];
    if (pAlgn === "ctr") align = "center";
    else if (pAlgn === "r") align = "right";

    const runs = asArray(p?.["a:r"]);
    const parts: string[] = [];
    for (const r of runs) {
      const rPr = r?.["a:rPr"];
      if (rPr) {
        const sz = Number(rPr["@_sz"]);
        if (Number.isFinite(sz) && sz > maxSz) maxSz = sz;
        if (rPr["@_b"] === "1" || rPr["@_b"] === true) anyBold = true;
        if (rPr["@_i"] === "1" || rPr["@_i"] === true) anyItalic = true;
        if (!firstColor) {
          firstColor = extractColorFromNode(rPr["a:solidFill"], schemeColors);
        }
      }
      const tVal = r?.["a:t"];
      if (typeof tVal === "string" || typeof tVal === "number") {
        parts.push(String(tVal));
      } else if (tVal && typeof tVal === "object" && "#text" in tVal) {
        parts.push(String(tVal["#text"]));
      }
    }
    if (runs.length === 0) {
      const fallback: string[] = [];
      collectTextsRecursive(p, fallback);
      if (fallback.length > 0) parts.push(fallback.join(""));
    }
    const line = parts.join("").trim();
    if (line) paragraphs.push(line);
  }

  const pt = maxSz > 0 ? maxSz / 100 : 18;
  const px = Math.max(12, Math.min(88, Math.round(pt * (scale * 12700) * 1.15)));
  return {
    text: paragraphs.join("\n"),
    paragraphs,
    fontSize: px,
    bold: anyBold,
    italic: anyItalic,
    color: firstColor,
    align
  };
}

interface ParsedChartInfo {
  chartType: "bar" | "line" | "donut";
  points: ChartPoint[];
  primaryLabel?: string;
  secondaryLabel?: string;
}

function parseChartXml(xmlStr: string): ParsedChartInfo | null {
  try {
    const parsed = xmlParser.parse(xmlStr) as Record<string, any>;
    const plotArea = parsed?.["c:chartSpace"]?.["c:chart"]?.["c:plotArea"];
    if (!plotArea) return null;

    let chartType: "bar" | "line" | "donut" = "bar";
    let chartNode =
      plotArea["c:barChart"] ||
      plotArea["c:bar3DChart"];
    if (!chartNode && (plotArea["c:lineChart"] || plotArea["c:areaChart"])) {
      chartType = "line";
      chartNode = plotArea["c:lineChart"] || plotArea["c:areaChart"];
    }
    if (!chartNode && (plotArea["c:pieChart"] || plotArea["c:doughnutChart"] || plotArea["c:pie3DChart"])) {
      chartType = "donut";
      chartNode = plotArea["c:pieChart"] || plotArea["c:doughnutChart"] || plotArea["c:pie3DChart"];
    }
    const firstChart = asArray(chartNode)[0];
    if (!firstChart) return null;

    const seriesList = asArray(firstChart["c:ser"]);
    if (seriesList.length === 0) return null;

    const extractVals = (cacheParent: any): string[] => {
      const pts = asArray(
        cacheParent?.["c:strRef"]?.["c:strCache"]?.["c:pt"] ||
          cacheParent?.["c:numRef"]?.["c:numCache"]?.["c:pt"] ||
          cacheParent?.["c:numLit"]?.["c:pt"] ||
          cacheParent?.["c:strLit"]?.["c:pt"]
      );
      return pts.map((p: any) => String(p?.["c:v"] ?? ""));
    };

    const s0 = seriesList[0];
    const s1 = seriesList[1];
    const labels = extractVals(s0?.["c:cat"]);
    const vals0 = extractVals(s0?.["c:val"]).map((v) => Number(v) || 0);
    const vals1 = s1 ? extractVals(s1?.["c:val"]).map((v) => Number(v) || 0) : [];

    const s0Name = extractVals(s0?.["c:tx"])[0] || s0?.["c:tx"]?.["c:v"];
    const s1Name = s1 ? extractVals(s1?.["c:tx"])[0] || s1?.["c:tx"]?.["c:v"] : undefined;

    const len = Math.min(8, Math.max(labels.length, vals0.length));
    if (len === 0) return null;

    const points: ChartPoint[] = [];
    for (let i = 0; i < len; i++) {
      points.push({
        label: labels[i] || `P${i + 1}`,
        value: vals0[i] ?? 0,
        secondaryValue: vals1.length > i ? vals1[i] : undefined
      });
    }

    return {
      chartType,
      points,
      primaryLabel: s0Name ? String(s0Name) : undefined,
      secondaryLabel: s1Name ? String(s1Name) : undefined
    };
  } catch {
    return null;
  }
}

interface SlideMediaAsset {
  url: string;
  kind: "image" | "gif" | "video";
  zipPath: string;
  originalName: string;
  altText?: string;
  posterUrl?: string;
  widthPct: number;
  heightPct: number;
  isRepeatedLogo?: boolean;
}

interface RawSlideArtifact {
  index: number;
  title: string;
  subtitle?: string;
  paragraphs: string[];
  images: string[];
  videos: string[];
  mediaAssets: SlideMediaAsset[];
  tables: string[][][];
  charts: ParsedChartInfo[];
  speakerNotes: string;
  canvasData: CanvasSlideData;
}

function collectSlideTreeNodes(
  container: Record<string, any> | undefined,
  out: { sp: any[]; pic: any[]; graphicFrame: any[] }
): void {
  if (!container || typeof container !== "object") return;
  for (const sp of asArray(container["p:sp"])) out.sp.push(sp);
  for (const pic of asArray(container["p:pic"])) out.pic.push(pic);
  for (const gf of asArray(container["p:graphicFrame"])) out.graphicFrame.push(gf);
  for (const grp of asArray(container["p:grpSp"])) {
    collectSlideTreeNodes(grp, out);
  }
}

function extractMediaRelId(node: unknown): string | undefined {
  if (!node || typeof node !== "object") return undefined;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = extractMediaRelId(item);
      if (found) return found;
    }
    return undefined;
  }
  const obj = node as Record<string, unknown>;
  for (const [k, v] of Object.entries(obj)) {
    if (k.endsWith(":videoFile") || k === "videoFile" || k.endsWith(":media") || k === "media") {
      for (const item of asArray(v)) {
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          const rid = rec["@_r:link"] || rec["@_r:embed"];
          if (typeof rid === "string" && rid.trim()) return rid.trim();
        }
      }
    }
    if (!k.startsWith("@_")) {
      const nested = extractMediaRelId(v);
      if (nested) return nested;
    }
  }
  return undefined;
}

function extractSlideMediaUrls(slide: Slide): string[] {
  const urls: string[] = [];
  const d = slide.data as unknown as Record<string, unknown>;
  if (typeof d.imageUrl === "string" && d.imageUrl) urls.push(d.imageUrl);
  if (typeof d.mediaUrl === "string" && d.mediaUrl) urls.push(d.mediaUrl);
  if (typeof d.backgroundImageUrl === "string" && d.backgroundImageUrl) urls.push(d.backgroundImageUrl);
  if (typeof d.backgroundVideoUrl === "string" && d.backgroundVideoUrl) urls.push(d.backgroundVideoUrl);
  if (Array.isArray(d.elements)) {
    for (const el of d.elements) {
      if (el && typeof el === "object") {
        const rec = el as { imageUrl?: unknown; mediaUrl?: unknown };
        if (typeof rec.imageUrl === "string" && rec.imageUrl) urls.push(rec.imageUrl);
        if (typeof rec.mediaUrl === "string" && rec.mediaUrl) urls.push(rec.mediaUrl);
      }
    }
  }
  if (Array.isArray(d.items)) {
    for (const it of d.items) {
      if (it && typeof it === "object") {
        const rec = it as { url?: unknown; imageUrl?: unknown };
        if (typeof rec.url === "string" && rec.url) urls.push(rec.url);
        if (typeof rec.imageUrl === "string" && rec.imageUrl) urls.push(rec.imageUrl);
      }
    }
  }
  if (
    slide.layout === "hero" &&
    d.templateValues &&
    typeof d.templateValues === "object" &&
    !Array.isArray(d.templateValues)
  ) {
    for (const [k, v] of Object.entries(d.templateValues as Record<string, unknown>)) {
      if (k.startsWith("img") && typeof v === "string" && v) {
        urls.push(v);
      }
    }
  }
  return urls;
}

function buildHeuristicTransformSlide(art: RawSlideArtifact): {
  slide: Slide;
  recommendedMode: PptxImportMode;
} {
  const id = `slide-imp-${uid()}`;
  const headline = art.title || `Слайд ${art.index + 1}`;
  const bullets = art.paragraphs.filter((p) => p !== headline && p.length > 0);

  // 0. Embedded Video -> native Sandbox video slide
  if (art.videos.length > 0) {
    return {
      recommendedMode: "transform",
      slide: {
        id,
        productId: null,
        layout: "sandbox",
        speakerNotes: art.speakerNotes,
        data: {
          headline,
          mode: "video",
          mediaUrl: art.videos[0],
          imageFit: "contain",
          caption: bullets[0]
        }
      }
    };
  }

  // 1. Embedded Chart -> native Chart slide
  if (art.charts.length > 0) {
    const ch = art.charts[0];
    return {
      recommendedMode: "transform",
      slide: {
        id,
        productId: null,
        layout: "chart",
        speakerNotes: art.speakerNotes,
        data: {
          headline,
          subtitle: bullets[0],
          chartType: ch.chartType,
          primaryLabel: ch.primaryLabel,
          secondaryLabel: ch.secondaryLabel,
          points: ch.points,
          callout: bullets[1]
        }
      }
    };
  }

  // 2. Table with >= 3 columns -> Comparison table
  if (art.tables.length > 0 && art.tables[0].length >= 2 && art.tables[0][0].length >= 3) {
    const tbl = art.tables[0];
    const header = tbl[0];
    const rows = tbl.slice(1, 7).map((row) => ({
      metric: row[0] || "",
      before: row[1] || "",
      after: row[2] || "",
      delta: row[3] || ""
    }));
    return {
      recommendedMode: "transform",
      slide: {
        id,
        productId: null,
        layout: "comparison",
        speakerNotes: art.speakerNotes,
        data: {
          headline,
          beforeTitle: header[1] || "Было",
          afterTitle: header[2] || "Стало",
          displayMode: "table",
          rows
        }
      }
    };
  }

  // 3. Multiple images (2..4) -> Gallery
  if (art.images.length >= 2) {
    return {
      recommendedMode: "transform",
      slide: {
        id,
        productId: null,
        layout: "gallery",
        speakerNotes: art.speakerNotes,
        data: {
          headline,
          subtitle: bullets[0],
          spotlightSteps: false,
          items: art.images.slice(0, 4).map((url, idx) => ({
            url,
            tag: `0${idx + 1}`,
            caption: bullets[idx] || "",
            fit: "contain"
          }))
        }
      }
    };
  }

  // 4. Single image + text -> Media or Showcase
  if (art.images.length === 1) {
    if (bullets.length <= 1) {
      return {
        recommendedMode: "transform",
        slide: {
          id,
          productId: null,
          layout: "media",
          speakerNotes: art.speakerNotes,
          data: {
            headline,
            imageUrl: art.images[0],
            imageFit: "contain",
            caption: bullets[0]
          }
        }
      };
    }
    return {
      recommendedMode: "transform",
      slide: {
        id,
        productId: null,
        layout: "showcase",
        speakerNotes: art.speakerNotes,
        data: {
          headline,
          features: bullets.slice(0, 5),
          imageUrl: art.images[0],
          imageFit: "contain"
        }
      }
    };
  }

  // 5. Quoted text -> Quote
  const quoted = bullets.find((b) => b.startsWith("«") || b.startsWith('"'));
  if (quoted && bullets.length <= 3) {
    return {
      recommendedMode: "transform",
      slide: {
        id,
        productId: null,
        layout: "quote",
        speakerNotes: art.speakerNotes,
        data: {
          eyebrow: headline !== quoted ? headline : "",
          quote: quoted.replace(/^[«"]|[»"]$/g, ""),
          author: bullets.find((b) => b !== quoted) || "Команда",
          imageFit: "contain"
        }
      }
    };
  }

  // 6. Hero metric / Anchor (single strong number/value)
  const metricMatches = bullets.filter((b) => /^[+×x-]?\d[\d\s.,]*(%|x|х|к|k|m|млн|млрд|мс|с|дн)?$/i.test(b.trim()));
  if (metricMatches.length === 1 && bullets.length <= 3) {
    return {
      recommendedMode: "transform",
      slide: {
        id,
        productId: null,
        layout: "anchor",
        speakerNotes: art.speakerNotes,
        data: {
          bigValue: metricMatches[0].trim(),
          headline,
          subtext: bullets.find((b) => b !== metricMatches[0])
        }
      }
    };
  }

  // 7. Quarter / Timeline pattern
  const quarterLines = bullets.filter((b) => /^(q[1-4]|202[4-8]|этап)/i.test(b.trim()));
  if (quarterLines.length >= 2) {
    return {
      recommendedMode: "transform",
      slide: {
        id,
        productId: null,
        layout: "timeline",
        speakerNotes: art.speakerNotes,
        data: {
          headline,
          progressiveSteps: false,
          items: bullets.slice(0, 6).map((line, i) => ({
            quarter: `0${i + 1}`,
            title: line.slice(0, 48),
            detail: line.length > 48 ? line : "",
            done: true
          }))
        }
      }
    };
  }

  // 8. Title slide (first slide with little body text)
  if (art.index === 0 && bullets.length <= 2) {
    return {
      recommendedMode: "transform",
      slide: {
        id,
        productId: null,
        layout: "anchor",
        speakerNotes: art.speakerNotes,
        data: {
          eyebrow: "ПРЕЗЕНТАЦИЯ",
          bigValue: "01",
          headline,
          subtext: bullets[0] || art.subtitle || ""
        }
      }
    };
  }

  // 9. Bento grid if 3..6 medium bullets, otherwise Hero overview
  if (bullets.length >= 3 && bullets.length <= 6 && bullets.every((b) => b.length < 140)) {
    return {
      recommendedMode: "transform",
      slide: {
        id,
        productId: null,
        layout: "bento",
        speakerNotes: art.speakerNotes,
        data: {
          headline,
          spotlightSteps: true,
          items: bullets.map((b, i) => {
            const colonIdx = b.indexOf(":");
            if (colonIdx > 2 && colonIdx < 36) {
              return {
                tag: `0${i + 1}`,
                title: b.slice(0, colonIdx).trim(),
                detail: b.slice(colonIdx + 1).trim()
              };
            }
            return {
              tag: `0${i + 1}`,
              title: b.slice(0, 42),
              detail: b.length > 42 ? b : ""
            };
          })
        }
      }
    };
  }

  return {
    recommendedMode: art.canvasData.elements.length > 6 ? "canvas" : "transform",
    slide: {
      id,
      productId: null,
      layout: "hero",
      speakerNotes: art.speakerNotes,
      data: {
        badge: "СЛАЙД",
        headline,
        lead: bullets[0] || art.subtitle || "",
        highlights: bullets.slice(bullets.length > 1 ? 1 : 0, 6),
        progressiveSteps: false
      }
    }
  };
}

interface AiDeckTransformResult {
  suggestedProductName?: string;
  recommendedThemeId?: ThemeId;
  recommendedDesign?: DesignId;
  deckStyleNotes?: string;
  aiApplied: boolean;
  aiTransformedCount: number;
  transformedSlides?: PptxPreviewSlide[];
  preservedMediaCount?: number;
  aiWarning?: string;
}

function formatSourceProvenance(indices: number[]): string {
  const unique = Array.from(new Set(indices)).sort((a, b) => a - b);
  if (unique.length === 0) return "";
  if (unique.length === 1) return `из сл. ${unique[0] + 1}`;
  const isContiguous = unique.every((v, i) => i === 0 || v === unique[i - 1] + 1);
  if (isContiguous) return `объединено: сл. ${unique[0] + 1}–${unique[unique.length - 1] + 1}`;
  return `из сл. ${unique.map((n) => n + 1).join(", ")}`;
}

function extractSlideHeadlineLabel(slide: Slide, fallback: string): string {
  const d = slide.data as unknown as Record<string, unknown>;
  const raw = d.headline || d.milestone || d.quote || fallback;
  return String(raw).slice(0, 120);
}

async function transformDeckWithAi(
  artifacts: RawSlideArtifact[],
  previews: PptxPreviewSlide[],
  uploadsDir: string,
  aiOpts: {
    provider: AiProviderType;
    apiKey: string;
    baseUrl?: string;
    model: string;
    customPrompt?: string;
    useVision?: boolean;
    allowRestructure?: boolean;
    sourceFileName?: string;
    preferredDesign?: string;
    designCatalog?: AiDesignCatalogInput;
  }
): Promise<AiDeckTransformResult> {
  const maxSlides = Math.min(artifacts.length, 40);
  const useVision = aiOpts.useVision !== false;
  const allowRestructure = aiOpts.allowRestructure !== false;
  const dynamicCatalog: AiDesignCatalogInput = {
    ...aiOpts.designCatalog,
    preferredDesign: aiOpts.preferredDesign ?? aiOpts.designCatalog?.preferredDesign
  };
  const enabledPackIds = dynamicCatalog.packs?.map((p) => p.id) ?? [...DESIGN_IDS];
  const systemPrompt = buildTransformDeckSystemPrompt(aiOpts.customPrompt, {
    allowRestructure,
    designCatalog: dynamicCatalog
  });

  let suggestedProductName: string | undefined;
  let recommendedThemeId: ThemeId | undefined;
  let recommendedDesign: DesignId | undefined =
    dynamicCatalog.preferredDesign &&
    dynamicCatalog.preferredDesign !== "auto" &&
    dynamicCatalog.preferredDesign !== "classic" &&
    enabledPackIds.includes(dynamicCatalog.preferredDesign)
      ? DESIGN_IDS.find((id) => id === dynamicCatalog.preferredDesign)
      : undefined;
  let deckStyleNotes: string | undefined;
  const outputPreviews: PptxPreviewSlide[] = [];
  const usedMediaUrlsAll = new Set<string>();
  let previousBatchTail = "";

  const hasAnyRenderOrMedia =
    useVision &&
    artifacts
      .slice(0, maxSlides)
      .some(
        (a, i) =>
          Boolean(previews[i]?.exactSlide?.data.backgroundImageUrl) ||
          a.mediaAssets.some((m) => !m.isRepeatedLogo)
      );
  const batchSize = hasAnyRenderOrMedia ? 6 : 12;

  try {
    for (let offset = 0; offset < maxSlides; offset += batchSize) {
      const sliceArts = artifacts.slice(offset, offset + batchSize);
      const batchImages: AiVisionImage[] = [];
      const MAX_VISION_IMAGES = 6;

      const dossier = sliceArts.map((a) => {
        const preview = previews.find((p) => p.index === a.index);
        const renderUrl = preview?.exactSlide?.data.backgroundImageUrl;
        const attachedLabels: string[] = [];

        if (useVision && batchImages.length < MAX_VISION_IMAGES) {
          if (renderUrl) {
            const img = loadUploadAsDataUrl(renderUrl, uploadsDir);
            if (img) {
              batchImages.push(img);
              attachedLabels.push(`Изображение #${batchImages.length}: полный вид слайда ${a.index}`);
            }
          } else {
            const primaryAsset =
              a.mediaAssets.find((m) => !m.isRepeatedLogo && (m.kind === "gif" || m.kind === "image")) ||
              a.mediaAssets.find((m) => !m.isRepeatedLogo && m.posterUrl);
            const assetVisualUrl = primaryAsset
              ? primaryAsset.kind === "video"
                ? primaryAsset.posterUrl
                : primaryAsset.url
              : undefined;
            if (assetVisualUrl) {
              const img = loadUploadAsDataUrl(assetVisualUrl, uploadsDir);
              if (img) {
                batchImages.push(img);
                attachedLabels.push(
                  `Изображение #${batchImages.length}: медиа из слайда ${a.index} (${primaryAsset?.kind === "video" ? `постер видео ${primaryAsset.url}` : primaryAsset?.url})`
                );
              }
            }
          }
        }

        const contentMedia = a.mediaAssets.filter((m) => !m.isRepeatedLogo);
        const reportedAssets = contentMedia.length > 0 ? contentMedia : a.mediaAssets;

        return {
          index: a.index,
          title: a.title,
          subtitle: a.subtitle,
          paragraphs: a.paragraphs.slice(0, 20),
          tables: a.tables.slice(0, 2).map((t) => t.slice(0, 8)),
          charts: a.charts.slice(0, 2),
          imageUrls: a.images.slice(0, 6),
          mediaAssets: reportedAssets.slice(0, 6).map((m) => ({
            url: m.url,
            kind: m.kind,
            originalName: m.originalName,
            altText: m.altText,
            widthPct: m.widthPct,
            heightPct: m.heightPct,
            isRepeatedLogo: Boolean(m.isRepeatedLogo)
          })),
          speakerNotes: a.speakerNotes ? a.speakerNotes.slice(0, 400) : "",
          visionAttachments: attachedLabels.length > 0 ? attachedLabels : undefined
        };
      });

      const userPrompt = `Файл презентации: ${aiOpts.sourceFileName || "presentation"}
Всего исходных слайдов: ${artifacts.length}. Сейчас обрабатывается пакет ${offset}..${offset + sliceArts.length - 1}.${
        previousBatchTail ? `\nКонтекст предыдущих слайдов: ${previousBatchTail}` : ""
      }
При наличии приложенных изображений (Vision) и \`mediaAssets\` (картинки, GIF, видео) обязательно переноси содержательные визуалы и раскрывай их контекст в заголовках/подписях/суфлёре.
Исходные слайды:
${JSON.stringify(dossier)}`;

      const rawJsonText = await requestAiJson({
        provider: aiOpts.provider,
        apiKey: aiOpts.apiKey,
        baseUrl: aiOpts.baseUrl,
        model: aiOpts.model,
        systemPrompt,
        userPrompt,
        images: batchImages.length > 0 ? batchImages : undefined,
        timeoutMs: 90_000
      });

      const parsed = JSON.parse(rawJsonText) as
        | {
            suggestedProductName?: unknown;
            recommendedThemeId?: unknown;
            recommendedDesign?: unknown;
            deckStyleNotes?: unknown;
            slides?: unknown[];
          }
        | unknown[];

      let slidesArr: unknown[] | null = null;
      if (Array.isArray(parsed)) {
        slidesArr = parsed;
      } else if (parsed && typeof parsed === "object") {
        if (!suggestedProductName && typeof parsed.suggestedProductName === "string" && parsed.suggestedProductName.trim()) {
          suggestedProductName = parsed.suggestedProductName.trim().slice(0, 50);
        }
        if (
          !recommendedThemeId &&
          typeof parsed.recommendedThemeId === "string" &&
          parsed.recommendedThemeId in MOOD_THEMES
        ) {
          recommendedThemeId = parsed.recommendedThemeId as ThemeId;
        }
        if (
          !recommendedDesign &&
          dynamicCatalog.preferredDesign !== "classic" &&
          typeof parsed.recommendedDesign === "string" &&
          enabledPackIds.includes(parsed.recommendedDesign)
        ) {
          recommendedDesign = DESIGN_IDS.find((id) => id === parsed.recommendedDesign);
        }
        if (!deckStyleNotes && typeof parsed.deckStyleNotes === "string" && parsed.deckStyleNotes.trim()) {
          deckStyleNotes = parsed.deckStyleNotes.trim().slice(0, 260);
        }
        if (Array.isArray(parsed.slides)) {
          slidesArr = parsed.slides;
        }
      }

      if (!Array.isArray(slidesArr)) {
        return {
          suggestedProductName,
          recommendedThemeId,
          recommendedDesign,
          deckStyleNotes,
          aiApplied: outputPreviews.length > 0,
          aiTransformedCount: outputPreviews.length,
          transformedSlides: outputPreviews.length > 0 ? outputPreviews : undefined,
          preservedMediaCount: usedMediaUrlsAll.size,
          aiWarning: "ИИ вернул неожиданный формат ответа — для оставшихся слайдов применена базовая эвристика."
        };
      }

      const batchIdxSet = new Set(sliceArts.map((a) => a.index));
      const batchImageUrls = new Set(sliceArts.flatMap((a) => a.images));
      const batchVideoUrls = new Set(sliceArts.flatMap((a) => a.videos));
      const batchOutputPreviews: PptxPreviewSlide[] = [];

      const pushOutputPreview = (slide: Slide, srcIndices: number[], fallbackTitle: string) => {
        const cleanSrc = Array.from(
          new Set(srcIndices.filter((n) => Number.isFinite(n) && batchIdxSet.has(n)))
        );
        if (cleanSrc.length === 0) cleanSrc.push(sliceArts[0].index);
        const primaryIdx = cleanSrc[0];
        const basePrev = previews.find((p) => p.index === primaryIdx) || previews[0];

        const clonedCanvas: PptxPreviewSlide["canvasSlide"] = {
          ...(JSON.parse(JSON.stringify(basePrev.canvasSlide)) as PptxPreviewSlide["canvasSlide"]),
          id: `slide-cvs-${uid()}`,
          speakerNotes: slide.speakerNotes
        };
        const clonedExact: PptxPreviewSlide["exactSlide"] = basePrev.exactSlide
          ? {
              ...(JSON.parse(JSON.stringify(basePrev.exactSlide)) as NonNullable<PptxPreviewSlide["exactSlide"]>),
              id: `slide-exact-${uid()}`,
              speakerNotes: slide.speakerNotes
            }
          : undefined;

        const outIdx = outputPreviews.length + batchOutputPreviews.length;
        const prov = formatSourceProvenance(cleanSrc);
        const headline = extractSlideHeadlineLabel(slide, fallbackTitle);

        for (const u of extractSlideMediaUrls(slide)) {
          usedMediaUrlsAll.add(u);
        }

        batchOutputPreviews.push({
          index: outIdx,
          sourceIndices: cleanSrc,
          sourceTitle: prov ? `${headline} (${prov})` : headline,
          speakerNotes: slide.speakerNotes,
          recommendedMode: "transform",
          transformSlide: slide,
          canvasSlide: clonedCanvas,
          exactSlide: clonedExact
        });
      };

      for (let i = 0; i < slidesArr.length; i++) {
        const item = slidesArr[i];
        if (!item || typeof item !== "object") continue;
        const obj = item as Record<string, unknown>;

        let srcIndices: number[] = [];
        if (Array.isArray(obj.sourceIndices)) {
          srcIndices = obj.sourceIndices.map(Number).filter((n) => Number.isFinite(n) && batchIdxSet.has(n));
        } else if (typeof obj.sourceIndex === "number" && batchIdxSet.has(obj.sourceIndex)) {
          srcIndices = [obj.sourceIndex];
        } else if (typeof obj.index === "number" && batchIdxSet.has(obj.index)) {
          srcIndices = [obj.index];
        }
        if (srcIndices.length === 0) {
          srcIndices = [sliceArts[Math.min(i, sliceArts.length - 1)].index];
        }

        const matchedArts = srcIndices
          .map((idx) => sliceArts.find((a) => a.index === idx))
          .filter((a): a is RawSlideArtifact => Boolean(a));
        const fallbackImgs = matchedArts.flatMap((a) =>
          a.mediaAssets.filter((m) => !m.isRepeatedLogo && m.kind !== "video").map((m) => m.url)
        );
        const fallbackVids = matchedArts.flatMap((a) => a.videos);

        const sanitized = sanitizeCueStageSlide(obj, outputPreviews.length + batchOutputPreviews.length, {
          id: `slide-ai-${uid()}`,
          productId: null,
          allowedImageUrls: batchImageUrls,
          fallbackImageUrls: fallbackImgs.length > 0 ? fallbackImgs : matchedArts.flatMap((a) => a.images),
          allowedVideoUrls: batchVideoUrls,
          fallbackVideoUrls: fallbackVids,
          enabledPackIds,
          preferredDesign: dynamicCatalog.preferredDesign || recommendedDesign,
          lenientTemplates: true
        });

        if (!sanitized.speakerNotes) {
          const combinedNotes = matchedArts.map((a) => a.speakerNotes).filter(Boolean).join("\n");
          if (combinedNotes) sanitized.speakerNotes = combinedNotes.slice(0, 1400);
        }

        pushOutputPreview(sanitized, srcIndices, matchedArts[0]?.title || `Слайд ${i + 1}`);
      }

      // Post-AI Media Safety Net: never lose any video, animated GIF, or prominent visual-only image
      for (const art of sliceArts) {
        const mustKeepAssets = art.mediaAssets.filter((m) => {
          if (usedMediaUrlsAll.has(m.url)) return false;
          if (m.kind === "video" || m.kind === "gif") return true;
          if (m.isRepeatedLogo) return false;
          return m.widthPct >= 30 && m.heightPct >= 30 && art.paragraphs.length <= 3;
        });

        for (const asset of mustKeepAssets) {
          const captionHint =
            asset.altText ||
            art.paragraphs.find((p) => p !== art.title) ||
            (asset.kind === "video" ? "Видеофрагмент из презентации" : undefined);
          const slideNotes =
            art.speakerNotes ||
            (captionHint
              ? `Прокомментируйте визуальный материал: ${captionHint}.`
              : `Обратите внимание аудитории на этот медиаматериал по теме «${art.title}».`);

          if (asset.kind === "video") {
            const vidSlide: Slide = {
              id: `slide-ai-vid-${uid()}`,
              productId: null,
              layout: "sandbox",
              speakerNotes: slideNotes,
              data: {
                headline: art.title || "Видео",
                mode: "video",
                mediaUrl: asset.url,
                imageFit: "contain",
                caption: captionHint
              }
            };
            pushOutputPreview(vidSlide, [art.index], art.title);
          } else {
            const mediaSlide: Slide = {
              id: `slide-ai-med-${uid()}`,
              productId: null,
              layout: "media",
              speakerNotes: slideNotes,
              data: {
                headline: art.title || "Визуал",
                tag: asset.kind === "gif" ? "GIF" : "ВИЗУАЛ",
                imageUrl: asset.url,
                imageFit: "contain",
                caption: captionHint
              }
            };
            pushOutputPreview(mediaSlide, [art.index], art.title);
          }
        }
      }

      if (batchOutputPreviews.length > 0) {
        previousBatchTail = batchOutputPreviews
          .slice(-2)
          .map((p) => p.sourceTitle)
          .join("; ");
      }
      outputPreviews.push(...batchOutputPreviews);
    }

    // Append heuristic fallback for remaining slides beyond 40 if any
    if (artifacts.length > maxSlides) {
      for (const prev of previews.slice(maxSlides)) {
        outputPreviews.push({
          ...prev,
          index: outputPreviews.length,
          sourceIndices: [prev.index]
        });
      }
    }

    const truncationWarning =
      artifacts.length > maxSlides
        ? `ИИ переработал первые ${maxSlides} из ${artifacts.length} слайдов; остальные разобраны эвристикой.`
        : undefined;

    return {
      suggestedProductName,
      recommendedThemeId,
      recommendedDesign,
      deckStyleNotes,
      aiApplied: outputPreviews.length > 0,
      aiTransformedCount: outputPreviews.length,
      transformedSlides: outputPreviews.length > 0 ? outputPreviews : undefined,
      preservedMediaCount: usedMediaUrlsAll.size,
      aiWarning: truncationWarning
    };
  } catch (err) {
    return {
      suggestedProductName,
      recommendedThemeId,
      recommendedDesign,
      deckStyleNotes,
      aiApplied: outputPreviews.length > 0,
      aiTransformedCount: outputPreviews.length,
      transformedSlides: outputPreviews.length > 0 ? outputPreviews : undefined,
      preservedMediaCount: usedMediaUrlsAll.size,
      aiWarning:
        err instanceof Error
          ? `ИИ-обработка не применена (${err.message}). Использована базовая эвристика.`
          : "ИИ-обработка не применена — использована базовая эвристика."
    };
  }
}

export async function parseUploadedPresentation(opts: {
  filename: string;
  buffer?: Buffer;
  filePath?: string;
  uploadsDir: string;
  fontsDir?: string;
  onUpload?: (filename: string) => void;
  generateExact?: boolean;
  aiApiKey?: string;
  aiProvider?: AiProviderType;
  aiBaseUrl?: string;
  aiModel?: string;
  aiCustomPrompt?: string;
  aiUseVision?: boolean;
  aiRestructureSlides?: boolean;
  aiDesign?: string;
  designCatalog?: AiDesignCatalogInput;
}): Promise<{
  suggestedProductName: string;
  recommendedThemeId?: ThemeId;
  recommendedDesign?: DesignId;
  deckStyleNotes?: string;
  aiApplied: boolean;
  aiTransformedCount: number;
  sourceSlideCount: number;
  preservedMediaCount?: number;
  capabilities: Awaited<ReturnType<typeof detectExactCapabilities>>;
  slides: PptxPreviewSlide[];
  aiWarning?: string;
  missingFonts?: string[];
}> {
  if (!opts.filePath && (!opts.buffer || opts.buffer.length === 0)) {
    throw new Error("Пустой файл презентации");
  }
  const binaryInput: DeckBinaryInput = { filePath: opts.filePath, buffer: opts.buffer };
  const caps = await detectExactCapabilities();
  const baseName = path.basename(opts.filename || "presentation", path.extname(opts.filename || ""));
  const ext = path.extname(opts.filename || "").toLowerCase();

  // Direct PDF upload path
  if (ext === ".pdf") {
    if (!caps.pdfAvailable) {
      throw new Error("На сервере не найден pdftoppm для конвертации PDF в слайды");
    }
    const pageUrls = await renderPdfToPngUploads(binaryInput, opts.uploadsDir, "pdftoppm", opts.onUpload);
    if (pageUrls.length === 0) {
      throw new Error("Не удалось извлечь страницы из PDF");
    }
    const pageTexts = await extractPdfPageTexts(binaryInput);

    const pdfArtifacts: RawSlideArtifact[] = pageUrls.map((url, idx) => {
      const rawText = pageTexts[idx] || "";
      const lines = rawText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const title = lines[0]?.slice(0, 120) || `Страница ${idx + 1}`;
      return {
        index: idx,
        title,
        subtitle: lines[1],
        paragraphs: lines.slice(0, 20),
        images: [],
        videos: [],
        mediaAssets: [],
        tables: [],
        charts: [],
        speakerNotes: "",
        canvasData: {
          headline: `${baseName} · ${idx + 1}`,
          backgroundImageUrl: url,
          imageFit: "contain",
          fullBleed: true,
          elements: []
        }
      };
    });

    const slides: PptxPreviewSlide[] = pdfArtifacts.map((art, idx) => {
      const url = pageUrls[idx];
      const exactSlide = {
        id: `slide-pdf-${uid()}`,
        productId: null,
        layout: "canvas" as const,
        speakerNotes: "",
        data: art.canvasData
      };
      const heuristic = buildHeuristicTransformSlide(art);
      return {
        index: idx,
        sourceTitle: art.title || `Страница ${idx + 1}`,
        speakerNotes: "",
        recommendedMode: "exact",
        transformSlide:
          art.paragraphs.length > 0
            ? heuristic.slide
            : {
                id: `slide-pdf-tr-${uid()}`,
                productId: null,
                layout: "media",
                speakerNotes: "",
                data: {
                  headline: art.title || `Слайд ${idx + 1}`,
                  imageUrl: url,
                  imageFit: "contain"
                }
              },
        canvasSlide: exactSlide,
        exactSlide
      };
    });

    let aiResult: AiDeckTransformResult = { aiApplied: false, aiTransformedCount: 0 };
    if (opts.aiApiKey?.trim()) {
      const model = opts.aiModel?.trim();
      if (!model) {
        aiResult.aiWarning = "Выберите модель ИИ перед импортом — применена базовая эвристика.";
      } else {
        aiResult = await transformDeckWithAi(pdfArtifacts, slides, opts.uploadsDir, {
          provider: opts.aiProvider || "llm-router",
          apiKey: opts.aiApiKey.trim(),
          baseUrl: opts.aiBaseUrl,
          model,
          customPrompt: opts.aiCustomPrompt,
          useVision: opts.aiUseVision,
          allowRestructure: opts.aiRestructureSlides,
          sourceFileName: opts.filename,
          preferredDesign: opts.aiDesign,
          designCatalog: opts.designCatalog
        });
      }
    }

    return {
      suggestedProductName: aiResult.suggestedProductName || baseName,
      recommendedThemeId: aiResult.recommendedThemeId,
      recommendedDesign: aiResult.recommendedDesign,
      deckStyleNotes: aiResult.deckStyleNotes,
      aiApplied: aiResult.aiApplied,
      aiTransformedCount: aiResult.aiTransformedCount,
      sourceSlideCount: pdfArtifacts.length,
      preservedMediaCount: aiResult.preservedMediaCount,
      capabilities: caps,
      slides: aiResult.transformedSlides ?? slides,
      aiWarning: aiResult.aiWarning
    };
  }

  if (ext !== ".pptx") {
    throw new Error("Поддерживаются файлы .pptx и .pdf");
  }

  const archive = opts.filePath
    ? await openZipFromFile(opts.filePath)
    : await openZipFromBuffer(opts.buffer!);

  const artifacts: RawSlideArtifact[] = [];
  const fontXmlTexts: string[] = [];
  try {
    const presXmlText = await archive.readText("ppt/presentation.xml");
    if (!presXmlText) {
      throw new Error("Файл не похож на корректную презентацию PPTX (отсутствует ppt/presentation.xml)");
    }

    const presXml = xmlParser.parse(presXmlText) as Record<string, any>;
    const sldSz = presXml?.["p:presentation"]?.["p:sldSz"];
    const emuW = Number(sldSz?.["@_cx"]) || 12192000;
    const emuH = Number(sldSz?.["@_cy"]) || 6858000;
    const scale = Math.min(1280 / emuW, 720 / emuH);
    const offsetX = (1280 - emuW * scale) / 2;
    const offsetY = (720 - emuH * scale) / 2;

    const themeXmlText = await archive.readText("ppt/theme/theme1.xml");
    const schemeColors = parseThemeColors(themeXmlText);

    const extraFontXmlPaths = archive
      .listPaths()
      .filter(
        (p) =>
          /^ppt\/theme\/theme\d*\.xml$/.test(p) ||
          /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(p) ||
          /^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(p)
      );
    for (const xp of extraFontXmlPaths) {
      const xt = await archive.readText(xp);
      if (xt) fontXmlTexts.push(xt);
    }

    // Order slide files using presentation.xml rIds -> ppt/_rels/presentation.xml.rels
    const presRelsText = await archive.readText("ppt/_rels/presentation.xml.rels");
    const presRelMap = new Map<string, string>();
    if (presRelsText) {
      const relParsed = xmlParser.parse(presRelsText) as Record<string, any>;
      for (const r of asArray(relParsed?.["Relationships"]?.["Relationship"])) {
        if (r?.["@_Id"] && r?.["@_Target"]) {
          presRelMap.set(r["@_Id"], normalizePosixPath("ppt/presentation.xml", r["@_Target"]));
        }
      }
    }

    const orderedSlideIds = asArray(presXml?.["p:presentation"]?.["p:sldIdLst"]?.["p:sldId"]);
    let slidePaths: string[] = orderedSlideIds
      .map((s) => presRelMap.get(s?.["@_r:id"]))
      .filter((p): p is string => Boolean(p && archive.has(p)));

    if (slidePaths.length === 0) {
      slidePaths = archive
        .listPaths()
        .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    }

    if (slidePaths.length === 0) {
      throw new Error("В презентации не найдены слайды");
    }

    const mediaCache = new Map<string, { url: string; kind: "image" | "gif" | "video" }>();
    const saveMediaFile = async (
      zipPath: string
    ): Promise<{ url: string; kind: "image" | "gif" | "video" } | undefined> => {
      if (mediaCache.has(zipPath)) return mediaCache.get(zipPath);
      if (!archive.has(zipPath)) return undefined;
      const extLower = path.posix.extname(zipPath).toLowerCase().replace(".", "");
      const isVideo = ["mp4", "webm", "mov", "m4v"].includes(extLower);
      const allowedExt = isVideo
        ? extLower
        : extLower === "jpeg"
          ? "jpg"
          : ["png", "jpg", "webp", "gif"].includes(extLower)
            ? extLower
            : null;
      if (!allowedExt) return undefined;
      const storedName = `${crypto.randomUUID()}.${allowedExt}`;
      const ok = await archive.extractToFile(zipPath, path.join(opts.uploadsDir, storedName));
      if (!ok) return undefined;
      opts.onUpload?.(storedName);
      const saved = {
        url: `/uploads/${storedName}`,
        kind: (isVideo ? "video" : allowedExt === "gif" ? "gif" : "image") as "image" | "gif" | "video"
      };
      mediaCache.set(zipPath, saved);
      return saved;
    };

    for (let idx = 0; idx < slidePaths.length; idx++) {
      const slidePath = slidePaths[idx];
      const slideXmlStr = await archive.readText(slidePath);
      if (!slideXmlStr) continue;
      fontXmlTexts.push(slideXmlStr);

      const slideXml = xmlParser.parse(slideXmlStr) as Record<string, any>;
      const relsPath = path.posix.join(
        path.posix.dirname(slidePath),
        "_rels",
        `${path.posix.basename(slidePath)}.rels`
      );
      const relsStr = await archive.readText(relsPath);
      const slideRelMap = new Map<string, { target: string; type: string }>();
      if (relsStr) {
        const relParsed = xmlParser.parse(relsStr) as Record<string, any>;
        for (const r of asArray(relParsed?.["Relationships"]?.["Relationship"])) {
          if (r?.["@_Id"] && r?.["@_Target"]) {
            slideRelMap.set(r["@_Id"], {
              target: normalizePosixPath(slidePath, r["@_Target"]),
              type: String(r["@_Type"] || "")
            });
          }
        }
      }

      // Extract speaker notes
      let speakerNotes = "";
      for (const rel of slideRelMap.values()) {
        if (rel.type.includes("notesSlide")) {
          const notesXmlStr = await archive.readText(rel.target);
        if (notesXmlStr) {
          const notesXml = xmlParser.parse(notesXmlStr) as Record<string, any>;
          const spList = asArray(notesXml?.["p:notes"]?.["p:cSld"]?.["p:spTree"]?.["p:sp"]);
          const notesLines: string[] = [];
          for (const sp of spList) {
            const phType = sp?.["p:nvSpPr"]?.["p:nvPr"]?.["p:ph"]?.["@_type"];
            if (phType === "sldImg" || phType === "sldNum") continue;
            const parsedText = parseParagraphsText(sp?.["p:txBody"], schemeColors, scale);
            if (parsedText.text) notesLines.push(parsedText.text);
          }
          speakerNotes = notesLines.join("\n");
        }
      }
    }

    const cSld = slideXml?.["p:sld"]?.["p:cSld"];
    const bgNode = cSld?.["p:bg"]?.["p:bgPr"];
    const bgColor = extractColorFromNode(bgNode?.["a:solidFill"], schemeColors);
    let bgImageUrl: string | undefined;
    const bgBlipRid = bgNode?.["a:blipFill"]?.["a:blip"]?.["@_r:embed"];
    if (bgBlipRid && slideRelMap.has(bgBlipRid)) {
      bgImageUrl = (await saveMediaFile(slideRelMap.get(bgBlipRid)!.target))?.url;
    }

    const spTree = cSld?.["p:spTree"] || {};
    const treeNodes = { sp: [] as any[], pic: [] as any[], graphicFrame: [] as any[] };
    collectSlideTreeNodes(spTree, treeNodes);
    const elements: CanvasElement[] = [];
    const slideImages: string[] = [];
    const slideVideos: string[] = [];
    const slideMediaAssets: SlideMediaAsset[] = [];
    const slideTables: string[][][] = [];
    const slideCharts: ParsedChartInfo[] = [];
    const allParagraphs: string[] = [];
    let titleCandidate = "";
    let subtitleCandidate = "";
    let z = 1;

    const readBox = (xfrm: any) => {
      const off = xfrm?.["a:off"];
      const extNode = xfrm?.["a:ext"];
      const x = Math.round(offsetX + (Number(off?.["@_x"]) || 0) * scale);
      const y = Math.round(offsetY + (Number(off?.["@_y"]) || 0) * scale);
      const w = Math.max(24, Math.round((Number(extNode?.["@_cx"]) || emuW * 0.4) * scale));
      const h = Math.max(20, Math.round((Number(extNode?.["@_cy"]) || emuH * 0.1) * scale));
      return { x, y, w, h };
    };

    // Process shapes & text boxes (including nested p:grpSp groups)
    for (const sp of treeNodes.sp) {
      const box = readBox(sp?.["p:spPr"]?.["a:xfrm"]);
      const fillColor = extractColorFromNode(sp?.["p:spPr"]?.["a:solidFill"], schemeColors);
      const strokeColor = extractColorFromNode(sp?.["p:spPr"]?.["a:ln"]?.["a:solidFill"], schemeColors);
      const prst = sp?.["p:spPr"]?.["a:prstGeom"]?.["@_prst"];
      const phType = sp?.["p:nvSpPr"]?.["p:nvPr"]?.["p:ph"]?.["@_type"];

      const parsedTxt = parseParagraphsText(sp?.["p:txBody"], schemeColors, scale);
      if (parsedTxt.text) {
        allParagraphs.push(...parsedTxt.paragraphs);
        if ((phType === "ctrTitle" || phType === "title") && !titleCandidate) {
          titleCandidate = parsedTxt.paragraphs[0] || "";
        } else if (phType === "subTitle" && !subtitleCandidate) {
          subtitleCandidate = parsedTxt.text;
        }
      }

      if (parsedTxt.text || fillColor || strokeColor) {
        const isDarkBg = bgColor ? /^#[0-5]/.test(bgColor) : true;
        const textColor = parsedTxt.color || (fillColor ? "#0F172A" : isDarkBg ? "#F8FAFC" : "#0F172A");
        elements.push({
          id: `el-${uid()}`,
          type: parsedTxt.text ? "text" : "shape",
          ...box,
          zIndex: z++,
          content: parsedTxt.text,
          style: {
            fontSize: parsedTxt.fontSize,
            fontWeight: parsedTxt.bold ? "bold" : "normal",
            fontStyle: parsedTxt.italic ? "italic" : "normal",
            color: textColor,
            backgroundColor: fillColor,
            borderColor: strokeColor,
            borderWidth: strokeColor ? 2 : 0,
            borderRadius: prst === "ellipse" ? 999 : prst === "roundRect" ? 16 : 6,
            align: parsedTxt.align
          }
        });
      }
    }

    // Process pictures, animated GIFs & embedded videos (including nested p:grpSp groups)
    for (const pic of treeNodes.pic) {
      const box = readBox(pic?.["p:spPr"]?.["a:xfrm"]);
      const widthPct = Math.min(100, Math.max(1, Math.round((box.w / 1280) * 100)));
      const heightPct = Math.min(100, Math.max(1, Math.round((box.h / 720) * 100)));
      const cNvPr = pic?.["p:nvPicPr"]?.["p:cNvPr"];
      const altText =
        [cNvPr?.["@_descr"], cNvPr?.["@_title"], cNvPr?.["@_name"]]
          .filter((v) => typeof v === "string" && v.trim() && !/^(Picture|Рисунок)\s*\d*$/i.test(v.trim()))
          .map((v) => String(v).trim())
          .join(" — ") || undefined;

      const posterRid = pic?.["p:blipFill"]?.["a:blip"]?.["@_r:embed"];
      const posterEntry = posterRid && slideRelMap.has(posterRid) ? slideRelMap.get(posterRid)! : undefined;
      const posterSaved = posterEntry ? await saveMediaFile(posterEntry.target) : undefined;

      const videoRid = extractMediaRelId(pic?.["p:nvPicPr"]?.["p:nvPr"]);
      const videoEntry = videoRid && slideRelMap.has(videoRid) ? slideRelMap.get(videoRid)! : undefined;
      const videoSaved = videoEntry ? await saveMediaFile(videoEntry.target) : undefined;

      if (videoSaved && videoSaved.kind === "video") {
        slideVideos.push(videoSaved.url);
        slideMediaAssets.push({
          url: videoSaved.url,
          kind: "video",
          zipPath: videoEntry!.target,
          originalName: path.posix.basename(videoEntry!.target),
          altText,
          posterUrl: posterSaved?.url,
          widthPct,
          heightPct
        });
        if (posterSaved?.url) {
          elements.push({
            id: `el-${uid()}`,
            type: "image",
            ...box,
            zIndex: z++,
            imageUrl: posterSaved.url,
            imageFit: "contain"
          });
        }
      } else if (posterSaved) {
        if (posterSaved.kind !== "video") {
          slideImages.push(posterSaved.url);
        } else {
          slideVideos.push(posterSaved.url);
        }
        slideMediaAssets.push({
          url: posterSaved.url,
          kind: posterSaved.kind,
          zipPath: posterEntry!.target,
          originalName: path.posix.basename(posterEntry!.target),
          altText,
          widthPct,
          heightPct
        });
        elements.push({
          id: `el-${uid()}`,
          type: "image",
          ...box,
          zIndex: z++,
          imageUrl: posterSaved.url,
          imageFit: "contain"
        });
      }
    }

    // Process graphicFrames (Tables & Charts)
    for (const gf of treeNodes.graphicFrame) {
      const box = readBox(gf?.["p:xfrm"]);
      const graphicData = gf?.["a:graphic"]?.["a:graphicData"];
      const tbl = graphicData?.["a:tbl"];
      if (tbl) {
        const rows: string[][] = asArray(tbl["a:tr"]).map((tr: any) =>
          asArray(tr?.["a:tc"]).map((tc: any) => {
            const p = parseParagraphsText(tc?.["a:txBody"], schemeColors, scale);
            return p.text;
          })
        );
        if (rows.length > 0) {
          slideTables.push(rows);
          elements.push({
            id: `el-${uid()}`,
            type: "table",
            ...box,
            zIndex: z++,
            rows,
            style: {
              fontSize: 16,
              color: "#F8FAFC",
              backgroundColor: "rgba(15, 23, 42, 0.72)",
              borderColor: "rgba(255, 255, 255, 0.16)",
              borderRadius: 12
            }
          });
        }
      }

      const chartRefId = graphicData?.["c:chart"]?.["@_r:id"];
      if (chartRefId && slideRelMap.has(chartRefId)) {
        const chartXmlStr = await archive.readText(slideRelMap.get(chartRefId)!.target);
        if (chartXmlStr) {
          const ch = parseChartXml(chartXmlStr);
          if (ch) slideCharts.push(ch);
        }
      }
    }

    if (!titleCandidate) {
      titleCandidate = allParagraphs[0] || `Слайд ${idx + 1}`;
    }

    artifacts.push({
      index: idx,
      title: titleCandidate,
      subtitle: subtitleCandidate || undefined,
      paragraphs: allParagraphs,
      images: slideImages,
      videos: slideVideos,
      mediaAssets: slideMediaAssets,
      tables: slideTables,
      charts: slideCharts,
      speakerNotes,
      canvasData: {
        headline: titleCandidate,
        backgroundColor: bgColor,
        backgroundImageUrl: bgImageUrl,
        imageFit: "contain",
        elements
      }
    });
    }
  } finally {
    archive.close();
  }

  // Flag small recurring corporate logos so AI prioritizes meaningful visuals/GIFs/videos
  if (artifacts.length >= 4) {
    const zipSlideCounts = new Map<string, Set<number>>();
    for (const art of artifacts) {
      for (const m of art.mediaAssets) {
        if (m.kind !== "image") continue;
        let set = zipSlideCounts.get(m.zipPath);
        if (!set) {
          set = new Set();
          zipSlideCounts.set(m.zipPath, set);
        }
        set.add(art.index);
      }
    }
    const repeatedPaths = new Set<string>();
    for (const [zp, set] of zipSlideCounts.entries()) {
      if (set.size >= 3 && set.size >= Math.ceil(artifacts.length * 0.5)) {
        const allSmall = artifacts.every((art) =>
          art.mediaAssets
            .filter((m) => m.zipPath === zp)
            .every((m) => m.widthPct <= 22 && m.heightPct <= 22)
        );
        if (allSmall) repeatedPaths.add(zp);
      }
    }
    for (const art of artifacts) {
      for (const m of art.mediaAssets) {
        if (repeatedPaths.has(m.zipPath)) m.isRepeatedLogo = true;
      }
    }
  }

  let missingFonts: string[] | undefined;
  if (opts.generateExact && opts.fontsDir && fontXmlTexts.length > 0) {
    const detected = extractPptxFontsFromXmlTexts(fontXmlTexts);
    if (detected.length > 0) {
      const fontRes = await checkFontsAvailability(opts.fontsDir, detected);
      if (fontRes.missing.length > 0) {
        missingFonts = fontRes.missing;
      }
    }
  }

  let exactUrls: string[] = [];
  if (opts.generateExact && caps.exactAvailable) {
    try {
      exactUrls = await renderPptxExactToPngUploads(
        binaryInput,
        opts.uploadsDir,
        caps.sofficeCmd,
        opts.onUpload,
        opts.fontsDir
      );
    } catch {
      exactUrls = [];
    }
  }

  const previews: PptxPreviewSlide[] = artifacts.map((art, i) => {
    const { slide: transformSlide, recommendedMode } = buildHeuristicTransformSlide(art);
    const canvasSlide = {
      id: `slide-cvs-${uid()}`,
      productId: null,
      layout: "canvas" as const,
      speakerNotes: art.speakerNotes,
      data: art.canvasData
    };
    const exactUrl = exactUrls[i];
    const exactSlide = exactUrl
      ? {
          id: `slide-exact-${uid()}`,
          productId: null,
          layout: "canvas" as const,
          speakerNotes: art.speakerNotes,
          data: {
            headline: art.title,
            backgroundImageUrl: exactUrl,
            imageFit: "contain" as const,
            fullBleed: true,
            elements: []
          }
        }
      : undefined;

    return {
      index: art.index,
      sourceTitle: art.title,
      speakerNotes: art.speakerNotes,
      recommendedMode: exactSlide && recommendedMode === "canvas" ? "exact" : recommendedMode,
      transformSlide,
      canvasSlide,
      exactSlide
    };
  });

  let aiResult: AiDeckTransformResult = { aiApplied: false, aiTransformedCount: 0 };
  if (opts.aiApiKey?.trim()) {
    const model = opts.aiModel?.trim();
    if (!model) {
      aiResult.aiWarning = "Выберите модель ИИ перед импортом — применена базовая эвристика.";
    } else {
      aiResult = await transformDeckWithAi(artifacts, previews, opts.uploadsDir, {
        provider: opts.aiProvider || "llm-router",
        apiKey: opts.aiApiKey.trim(),
        baseUrl: opts.aiBaseUrl,
        model,
        customPrompt: opts.aiCustomPrompt,
        useVision: opts.aiUseVision,
        allowRestructure: opts.aiRestructureSlides,
        sourceFileName: opts.filename,
        preferredDesign: opts.aiDesign,
        designCatalog: opts.designCatalog
      });
    }
  }

  return {
    suggestedProductName: aiResult.suggestedProductName || baseName,
    recommendedThemeId: aiResult.recommendedThemeId,
    recommendedDesign: aiResult.recommendedDesign,
    deckStyleNotes: aiResult.deckStyleNotes,
    aiApplied: aiResult.aiApplied,
    aiTransformedCount: aiResult.aiTransformedCount,
    sourceSlideCount: artifacts.length,
    preservedMediaCount: aiResult.preservedMediaCount,
    capabilities: caps,
    slides: aiResult.transformedSlides ?? previews,
    aiWarning: aiResult.aiWarning,
    missingFonts
  };
}

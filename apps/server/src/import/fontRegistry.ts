import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { openZipArchive, type ZipArchive } from "./archive.js";

const execFileAsync = promisify(execFile);

const FONT_EXTENSIONS = new Set([".ttf", ".otf", ".ttc"]);
/** Unpacked fonts from all ZIPs of one upload. */
const MAX_ZIP_FONT_BYTES = 50 * 1024 * 1024;
const SYMBOL_FONTS = new Set([
  "wingdings",
  "wingdings 2",
  "wingdings 3",
  "webdings",
  "symbol",
  "zapfdingbats",
  "marlett",
  "mt extra"
]);

const WEIGHT_TOKENS = new Set([
  "thin",
  "extralight",
  "ultralight",
  "light",
  "regular",
  "normal",
  "book",
  "roman",
  "medium",
  "semibold",
  "demibold",
  "bold",
  "extrabold",
  "ultrabold",
  "black",
  "heavy",
  "italic",
  "oblique",
  "condensed",
  "narrow"
]);

const METRIC_COMPAT_ALIASES: Record<string, string> = {
  arial: "liberation sans",
  "times new roman": "liberation serif",
  "courier new": "liberation mono",
  calibri: "carlito",
  cambria: "caladea",
  symbol: "opensymbol"
};

export interface CustomFontEntry {
  filename: string;
  families: string[];
  size: number;
}

const installedFamiliesCache = new Map<string, { checkedAt: number; families: Set<string> }>();

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function normalizeFontKey(name: string): string {
  return name
    .replace(/^["']+|["']+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function stripWeightTokens(name: string): string {
  const parts = normalizeFontKey(name).split(" ").filter(Boolean);
  while (parts.length > 1 && WEIGHT_TOKENS.has(parts[parts.length - 1])) {
    parts.pop();
  }
  return parts.join(" ");
}

export function extractPptxFontsFromXmlTexts(xmlTexts: string[]): string[] {
  const seen = new Map<string, string>();
  const re = /<a:latin\b[^>]*\btypeface=(?:"([^"]+)"|'([^']+)')/gi;

  for (const xml of xmlTexts) {
    if (!xml) continue;
    let match: RegExpExecArray | null;
    re.lastIndex = 0;
    while ((match = re.exec(xml)) !== null) {
      const raw = decodeXmlEntities((match[1] ?? match[2] ?? "").trim());
      if (!raw || raw.startsWith("+")) continue;
      const key = normalizeFontKey(raw);
      if (!key || SYMBOL_FONTS.has(key)) continue;
      if (!seen.has(key)) {
        seen.set(key, raw);
      }
    }
  }

  return Array.from(seen.values())
    .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }))
    .slice(0, 80);
}

function decodeUtf16Be(slice: Buffer): string {
  if (slice.length < 2) return "";
  const alignedLen = slice.length - (slice.length % 2);
  const copy = Buffer.from(slice.subarray(0, alignedLen));
  copy.swap16();
  return copy.toString("utf16le").replace(/\0+/g, "").trim();
}

function readSfntFamilies(buf: Buffer, sfntOffset: number): string[] {
  if (sfntOffset < 0 || sfntOffset + 12 > buf.length) return [];
  const numTables = buf.readUInt16BE(sfntOffset + 4);
  if (numTables === 0 || numTables > 128) return [];
  const dirEnd = sfntOffset + 12 + numTables * 16;
  if (dirEnd > buf.length) return [];

  let nameOffset = -1;
  let nameLength = 0;
  for (let i = 0; i < numTables; i++) {
    const entry = sfntOffset + 12 + i * 16;
    const tag = buf.toString("ascii", entry, entry + 4);
    if (tag === "name") {
      nameOffset = buf.readUInt32BE(entry + 8);
      nameLength = buf.readUInt32BE(entry + 12);
      break;
    }
  }
  if (nameOffset < 0 || nameLength < 6 || nameOffset + nameLength > buf.length) {
    return [];
  }

  const count = buf.readUInt16BE(nameOffset + 2);
  const stringStorageOffset = nameOffset + buf.readUInt16BE(nameOffset + 4);
  if (stringStorageOffset > nameOffset + nameLength) return [];

  const families = new Set<string>();
  const recordsLimit = Math.min(count, 512);
  for (let i = 0; i < recordsLimit; i++) {
    const rec = nameOffset + 6 + i * 12;
    if (rec + 12 > nameOffset + nameLength) break;
    const platformID = buf.readUInt16BE(rec);
    const nameID = buf.readUInt16BE(rec + 6);
    if (nameID !== 1 && nameID !== 16) continue;
    const strLen = buf.readUInt16BE(rec + 8);
    const strOff = buf.readUInt16BE(rec + 10);
    const start = stringStorageOffset + strOff;
    const end = start + strLen;
    if (strLen === 0 || end > nameOffset + nameLength || end > buf.length) continue;

    const slice = buf.subarray(start, end);
    let text = "";
    if (platformID === 3 || platformID === 0) {
      text = decodeUtf16Be(slice);
    } else if (platformID === 1) {
      text = slice.toString("latin1").replace(/\0+/g, "").trim();
    }
    if (text && !text.startsWith(".")) {
      families.add(text);
    }
  }
  return Array.from(families);
}

export function readFontFamiliesFromBuffer(buf: Buffer): { valid: boolean; families: string[] } {
  if (!Buffer.isBuffer(buf) || buf.length < 12) {
    return { valid: false, families: [] };
  }
  const tag = buf.toString("ascii", 0, 4);
  const magic = buf.readUInt32BE(0);
  const isTtf = magic === 0x00010000 || tag === "true";
  const isOtf = tag === "OTTO";
  const isTtc = tag === "ttcf";

  if (!isTtf && !isOtf && !isTtc) {
    return { valid: false, families: [] };
  }

  const all = new Set<string>();
  if (isTtc) {
    if (buf.length < 16) return { valid: false, families: [] };
    const numFonts = Math.min(buf.readUInt32BE(8), 32);
    if (numFonts === 0 || 12 + numFonts * 4 > buf.length) {
      return { valid: false, families: [] };
    }
    for (let i = 0; i < numFonts; i++) {
      const subOffset = buf.readUInt32BE(12 + i * 4);
      for (const fam of readSfntFamilies(buf, subOffset)) {
        all.add(fam);
      }
    }
  } else {
    for (const fam of readSfntFamilies(buf, 0)) {
      all.add(fam);
    }
  }

  return { valid: true, families: Array.from(all) };
}

export function ensureFontConfigFile(fontsDir: string): string {
  const absDir = path.resolve(fontsDir);
  const cacheDir = path.join(absDir, ".cache");
  fs.mkdirSync(absDir, { recursive: true });
  fs.mkdirSync(cacheDir, { recursive: true });

  const confPath = path.join(absDir, ".fontconfig.conf");
  const xml = `<?xml version="1.0"?>
<!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
<fontconfig>
  <include ignore_missing="yes">/etc/fonts/fonts.conf</include>
  <dir>${escapeXml(absDir)}</dir>
  <cachedir>${escapeXml(cacheDir)}</cachedir>
</fontconfig>
`;
  try {
    const existing = fs.existsSync(confPath) ? fs.readFileSync(confPath, "utf8") : "";
    if (existing !== xml) {
      fs.writeFileSync(confPath, xml, "utf8");
    }
  } catch {
    fs.writeFileSync(confPath, xml, "utf8");
  }
  return confPath;
}

export function getFontConfigEnv(fontsDir: string): Record<string, string> {
  return {
    FONTCONFIG_FILE: ensureFontConfigFile(fontsDir)
  };
}

export function listCustomFonts(fontsDir: string): CustomFontEntry[] {
  if (!fs.existsSync(fontsDir)) return [];
  const entries = fs.readdirSync(fontsDir, { withFileTypes: true });
  const list: CustomFontEntry[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!FONT_EXTENSIONS.has(ext)) continue;
    const fullPath = path.join(fontsDir, entry.name);
    try {
      const stat = fs.statSync(fullPath);
      const buf = fs.readFileSync(fullPath);
      const parsed = readFontFamiliesFromBuffer(buf);
      const cleanDisplay = entry.name.replace(/^[a-f0-9]{12}-/, "");
      list.push({
        filename: cleanDisplay,
        families: parsed.families.length > 0 ? parsed.families : [path.basename(cleanDisplay, ext)],
        size: stat.size
      });
    } catch {
      // skip unreadable file
    }
  }
  return list.sort((a, b) => a.filename.localeCompare(b.filename, "en", { sensitivity: "base" }));
}

export async function refreshFontCache(fontsDir: string): Promise<void> {
  installedFamiliesCache.delete(path.resolve(fontsDir));
  const env = { ...process.env, ...getFontConfigEnv(fontsDir) };
  try {
    await execFileAsync("fc-cache", ["-f", path.resolve(fontsDir)], { env, timeout: 15_000 });
  } catch {
    // fc-cache not available on Windows dev environment
  }
}

export async function listInstalledFontFamilies(fontsDir: string): Promise<Set<string>> {
  const absDir = path.resolve(fontsDir);
  const cached = installedFamiliesCache.get(absDir);
  if (cached && Date.now() - cached.checkedAt < 30_000) {
    return cached.families;
  }

  const families = new Set<string>();
  const env = { ...process.env, ...getFontConfigEnv(absDir) };

  try {
    const { stdout } = await execFileAsync("fc-list", [":", "family"], {
      env,
      timeout: 8_000,
      maxBuffer: 4 * 1024 * 1024
    });
    for (const line of stdout.split(/\r?\n/)) {
      for (const part of line.split(",")) {
        const key = normalizeFontKey(part);
        if (key) {
          families.add(key);
          families.add(stripWeightTokens(key));
        }
      }
    }
  } catch {
    // fc-list not available on non-Linux hosts
  }

  for (const custom of listCustomFonts(absDir)) {
    for (const fam of custom.families) {
      const key = normalizeFontKey(fam);
      if (key) {
        families.add(key);
        families.add(stripWeightTokens(key));
      }
    }
  }

  installedFamiliesCache.set(absDir, { checkedAt: Date.now(), families });
  return families;
}

export function isFontAvailable(installed: Set<string>, fontName: string): boolean {
  const key = normalizeFontKey(fontName);
  if (!key || SYMBOL_FONTS.has(key)) return true;
  if (installed.has(key)) return true;
  const stripped = stripWeightTokens(key);
  if (stripped && installed.has(stripped)) return true;
  const alias = METRIC_COMPAT_ALIASES[key] || METRIC_COMPAT_ALIASES[stripped];
  if (alias && installed.has(alias)) return true;
  return false;
}

export async function checkFontsAvailability(
  fontsDir: string,
  requestedFonts: string[]
): Promise<{ available: string[]; missing: string[]; customFonts: CustomFontEntry[] }> {
  const cleanRequested = Array.from(
    new Map(
      requestedFonts
        .map((f) => String(f || "").trim())
        .filter((f) => Boolean(f) && !f.startsWith("+"))
        .map((f) => [normalizeFontKey(f), f])
    ).values()
  ).slice(0, 80);

  const installed = await listInstalledFontFamilies(fontsDir);
  const available: string[] = [];
  const missing: string[] = [];
  for (const font of cleanRequested) {
    if (isFontAvailable(installed, font)) available.push(font);
    else missing.push(font);
  }
  return {
    available,
    missing,
    customFonts: listCustomFonts(fontsDir)
  };
}

function sanitizeFontBaseName(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  const base = path.basename(filename, ext).replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  return `${(base || "font").slice(0, 48)}${ext}`;
}

async function queryFamiliesViaFcQuery(filePath: string, fontsDir: string): Promise<string[]> {
  try {
    const env = { ...process.env, ...getFontConfigEnv(fontsDir) };
    const { stdout } = await execFileAsync("fc-query", ["--format=%{family}\n", filePath], {
      env,
      timeout: 5_000
    });
    const out = new Set<string>();
    for (const line of stdout.split(/\r?\n/)) {
      for (const part of line.split(",")) {
        const t = part.trim();
        if (t) out.add(t);
      }
    }
    return Array.from(out);
  } catch {
    return [];
  }
}

export async function saveUploadedFonts(
  fontsDir: string,
  files: Array<{ filename: string; buffer: Buffer }>
): Promise<{
  uploaded: CustomFontEntry[];
  installedFamilies: string[];
  rejected: string[];
}> {
  ensureFontConfigFile(fontsDir);
  const absDir = path.resolve(fontsDir);
  const fontCandidates: Array<{ filename: string; buffer: Buffer }> = [];
  const rejected: string[] = [];
  let zipBytesLeft = MAX_ZIP_FONT_BYTES;

  for (const item of files) {
    const ext = path.extname(item.filename || "").toLowerCase();
    if (ext === ".zip") {
      let archive: ZipArchive | undefined;
      try {
        archive = await openZipArchive(item.buffer, MAX_ZIP_FONT_BYTES);
        for (const name of archive.listPaths()) {
          if (fontCandidates.length >= 40) break;
          const base = path.basename(name);
          if (name.startsWith("__MACOSX/") || base.startsWith("._")) continue;
          if (!FONT_EXTENSIONS.has(path.extname(base).toLowerCase())) continue;
          if (archive.sizeOf(name) > zipBytesLeft) {
            rejected.push(`${item.filename}: архив превышает лимит 50 МБ`);
            break;
          }
          const buf = (await archive.readBuffer(name, zipBytesLeft))!;
          zipBytesLeft -= buf.length;
          fontCandidates.push({ filename: base, buffer: buf });
        }
      } catch {
        rejected.push(`${item.filename}: повреждённый ZIP-архив`);
      } finally {
        archive?.close();
      }
    } else if (FONT_EXTENSIONS.has(ext)) {
      fontCandidates.push(item);
    } else {
      rejected.push(`${item.filename}: поддерживаются только .ttf, .otf, .ttc и .zip`);
    }
  }

  const uploaded: CustomFontEntry[] = [];
  const installedSet = new Set<string>();

  for (const cand of fontCandidates.slice(0, 40)) {
    const parsed = readFontFamiliesFromBuffer(cand.buffer);
    if (!parsed.valid) {
      rejected.push(`${cand.filename}: файл не является корректным шрифтом TTF/OTF/TTC`);
      continue;
    }

    const hashPrefix = crypto.createHash("sha256").update(cand.buffer).digest("hex").slice(0, 12);
    const cleanBase = sanitizeFontBaseName(cand.filename);
    const storedName = `${hashPrefix}-${cleanBase}`;
    const destPath = path.join(absDir, storedName);
    await fs.promises.writeFile(destPath, cand.buffer);

    let families = parsed.families;
    if (families.length === 0) {
      families = await queryFamiliesViaFcQuery(destPath, absDir);
    }
    if (families.length === 0) {
      families = [path.basename(cleanBase, path.extname(cleanBase))];
    }

    for (const fam of families) installedSet.add(fam);
    uploaded.push({
      filename: cleanBase,
      families,
      size: cand.buffer.length
    });
  }

  if (uploaded.length > 0) {
    await refreshFontCache(absDir);
  }

  return {
    uploaded,
    installedFamilies: Array.from(installedSet),
    rejected
  };
}

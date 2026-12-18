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

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function normalizeFontKey(name: string): string {
  return name
    .replace(/^["']+|["']+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export async function extractPptxFontFamilies(file: File): Promise<string[]> {
  try {
    const { default: JSZip } = await import("jszip");
    const zip = await JSZip.loadAsync(file);
    const paths = Object.keys(zip.files).filter(
      (p) =>
        !zip.files[p].dir &&
        (/^ppt\/theme\/theme\d*\.xml$/.test(p) ||
          /^ppt\/slides\/slide\d+\.xml$/.test(p) ||
          /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(p) ||
          /^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(p))
    );

    const xmlTexts = await Promise.all(paths.map((p) => zip.file(p)?.async("string")));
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
        if (!seen.has(key)) seen.set(key, raw);
      }
    }

    return Array.from(seen.values())
      .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }))
      .slice(0, 60);
  } catch {
    return [];
  }
}

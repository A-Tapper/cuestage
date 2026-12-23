import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import yauzl from "yauzl";

const MB = 1024 * 1024;

/** One file sent through /api/uploads. */
export const MAX_UPLOAD_BYTES = 20 * MB;
/** One media file inside a PPTX or .cuestage.zip. Matches the 200 MB cap on the archive itself. */
export const MAX_MEDIA_BYTES = 200 * MB;
/** Local projects may embed images in JSON. Match the Studio JSON request limit. */
export const MAX_DECK_JSON_BYTES = 65 * MB;
export const MAX_MANIFEST_BYTES = 3 * MB;
const MAX_MEDIA_TOTAL_BYTES = 300 * MB;
const MAX_XML_BYTES = 3 * MB;
const MAX_XML_TOTAL_BYTES = 60 * MB;
const MAX_ENTRIES = 10_000;
const MAX_DIRECTORY_BYTES = 16 * MB;

/** Media the product stores, by the extension it is stored under. */
const STORED_MEDIA: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime"
};
const EXT_ALIASES: Record<string, string> = { jpeg: "jpg", m4v: "mp4" };

export function mediaTypeOf(filename: string): { ext: string; mime: string } | undefined {
  const raw = path.extname(filename).slice(1).toLowerCase();
  const ext = EXT_ALIASES[raw] ?? raw;
  return Object.hasOwn(STORED_MEDIA, ext) ? { ext, mime: STORED_MEDIA[ext] } : undefined;
}

export function mediaTypeOfMime(mime: string): { ext: string; mime: string } | undefined {
  const ext = mime === "image/jpg" ? "jpg" : Object.keys(STORED_MEDIA).find((key) => STORED_MEDIA[key] === mime);
  return ext ? { ext, mime } : undefined;
}

/** The archive itself is at fault. The message is shown to the user. */
export class ArchiveError extends Error {
  readonly status = 400;
}

export interface ZipArchive {
  has(entryPath: string): boolean;
  listPaths(): string[];
  sizeOf(entryPath: string): number;
  readBuffer(entryPath: string, maxBytes?: number): Promise<Buffer | undefined>;
  readText(entryPath: string, maxBytes?: number): Promise<string | undefined>;
  extractToFile(entryPath: string, destPath: string): Promise<void>;
  close(): void;
}

/** Opens an untrusted ZIP. `maxReadTotal` caps everything read into memory over the archive's lifetime. */
export function openZipArchive(source: string | Buffer, maxReadTotal = MAX_XML_TOTAL_BYTES): Promise<ZipArchive> {
  return new Promise((resolve, reject) => {
    const onOpen = (err: Error | null, zipfile: yauzl.ZipFile) => {
      if (err || !zipfile) {
        reject(new ArchiveError("Не удалось открыть архив: файл повреждён или это не ZIP"));
        return;
      }
      const entries = new Map<string, yauzl.Entry>();
      const fail = (e: Error) => {
        zipfile.close();
        reject(e);
      };
      // @types/yauzl declares readEntryCursor as boolean; it is the offset of the central directory.
      const directoryBytes = zipfile.fileSize - Number(zipfile.readEntryCursor);
      if (zipfile.entryCount > MAX_ENTRIES || directoryBytes > MAX_DIRECTORY_BYTES) {
        fail(new ArchiveError(`В архиве слишком много файлов (лимит ${MAX_ENTRIES})`));
        return;
      }

      let readTotal = 0;
      let mediaTotal = 0;

      // yauzl aborts a stream that outgrows its declared size, so checking that size up front is enough.
      const openEntry = (entry: yauzl.Entry): Promise<NodeJS.ReadableStream> =>
        new Promise((resStream, rejStream) => {
          zipfile.openReadStream(entry, (streamErr, stream) => (streamErr ? rejStream(streamErr) : resStream(stream)));
        });
      const damaged = (p: string, e: unknown) =>
        (e as NodeJS.ErrnoException)?.syscall ? e : new ArchiveError(`Файл ${p} в архиве повреждён`);

      const readBuffer = async (p: string, maxBytes = MAX_XML_BYTES) => {
        const entry = entries.get(p);
        if (!entry) return undefined;
        if (entry.uncompressedSize > maxBytes) {
          throw new ArchiveError(`Файл ${p} в архиве превышает лимит ${Math.round(maxBytes / MB)} МБ`);
        }
        readTotal += entry.uncompressedSize;
        if (readTotal > maxReadTotal) {
          throw new ArchiveError(`Содержимое архива превышает лимит ${Math.round(maxReadTotal / MB)} МБ`);
        }
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of await openEntry(entry)) chunks.push(chunk as Buffer);
          return Buffer.concat(chunks);
        } catch (e) {
          throw damaged(p, e);
        }
      };

      zipfile.on("error", () => fail(new ArchiveError("Не удалось прочитать архив: файл повреждён")));
      zipfile.on("entry", (entry: yauzl.Entry) => {
        const norm = entry.fileName.replace(/\\/g, "/");
        if (!norm.endsWith("/")) entries.set(norm, entry);
        zipfile.readEntry();
      });
      zipfile.on("end", () =>
        resolve({
          has: (p) => entries.has(p),
          listPaths: () => Array.from(entries.keys()),
          sizeOf: (p) => entries.get(p)?.uncompressedSize ?? 0,
          readBuffer,
          readText: async (p, maxBytes) => (await readBuffer(p, maxBytes))?.toString("utf8"),
          extractToFile: async (p, destPath) => {
            const entry = entries.get(p);
            if (!entry) throw new ArchiveError(`В архиве нет файла ${p}`);
            if (entry.uncompressedSize > MAX_MEDIA_BYTES) {
              throw new ArchiveError(`Файл ${p} в архиве превышает лимит ${MAX_MEDIA_BYTES / MB} МБ`);
            }
            mediaTotal += entry.uncompressedSize;
            if (mediaTotal > MAX_MEDIA_TOTAL_BYTES) {
              throw new ArchiveError(`Вложения в архиве превышают общий лимит ${MAX_MEDIA_TOTAL_BYTES / MB} МБ`);
            }
            try {
              await pipeline(await openEntry(entry), fs.createWriteStream(destPath));
            } catch (e) {
              fs.rmSync(destPath, { force: true });
              throw damaged(p, e);
            }
          },
          close: () => zipfile.close()
        })
      );
      zipfile.readEntry();
    };

    const options = { lazyEntries: true, autoClose: false };
    if (typeof source === "string") yauzl.open(source, options, onOpen);
    else yauzl.fromBuffer(source, options, onOpen);
  });
}

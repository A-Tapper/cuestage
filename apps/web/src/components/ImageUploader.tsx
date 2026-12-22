import { useRef, useState, type DragEvent } from "react";
import type { ImageFitMode, MediaTreatment, VideoPlaybackOptions } from "@annual/shared";
import { ImagePlus, Loader2, Trash2, Upload } from "lucide-react";
import { MediaStyleControls } from "./MediaStyleControls";

interface ImageUploaderProps {
  imageUrl?: string;
  imageFit?: ImageFitMode;
  showFitToggle?: boolean;
  acceptVideo?: boolean;
  /** Require a verified file upload and hide the URL field. */
  uploadOnly?: boolean;
  pngOnly?: boolean;
  label?: string;
  mediaStyle?: MediaTreatment;
  videoOptions?: VideoPlaybackOptions;
  onChangeMediaStyle?: (style: MediaTreatment | undefined) => void;
  onChangeVideoOptions?: (opts: VideoPlaybackOptions | undefined) => void;
  authHeaders: Record<string, string>;
  onChangeUrl: (url: string | undefined) => void;
  onChangeFit?: (fit: ImageFitMode) => void;
}

function uploadMediaMultipart(
  file: File,
  headers: Record<string, string>,
  onProgress: (pct: number) => void
): Promise<{ url?: string; error?: string }> {
  return new Promise((resolve, reject) => {
    const formData = new FormData();
    formData.append("file", file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/uploads", true);
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === "content-type") continue;
      xhr.setRequestHeader(k, v);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      try {
        const json = (xhr.responseText ? JSON.parse(xhr.responseText) : {}) as {
          url?: string;
          error?: string;
        };
        if (xhr.status < 200 || xhr.status >= 300 || !json.url) {
          reject(new Error(json.error || `Ошибка загрузки файла (${xhr.status})`));
        } else {
          resolve(json);
        }
      } catch {
        reject(new Error(`Некорректный ответ сервера (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Ошибка сети при загрузке файла"));
    xhr.onabort = () => reject(new Error("Загрузка файла прервана"));
    xhr.send(formData);
  });
}

export function ImageUploader({
  imageUrl,
  imageFit = "contain",
  showFitToggle = false,
  acceptVideo = false,
  uploadOnly = false,
  pngOnly = false,
  label = "Изображение слайда",
  mediaStyle,
  videoOptions,
  onChangeMediaStyle,
  onChangeVideoOptions,
  authHeaders,
  onChangeUrl,
  onChangeFit
}: ImageUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const uploadFile = async (file: File) => {
    setError(null);
    if (pngOnly) {
      if (file.type !== "image/png") return setError("Выберите PNG из PowerPoint");
      try {
        const bmp=await createImageBitmap(file);
        bmp.close();
      } catch {
        return setError("Не удалось прочитать изображение");
      }
    }
    const isImg = uploadOnly ? !acceptVideo && ["image/png","image/jpeg","image/webp","image/gif"].includes(file.type) : file.type.startsWith("image/");
    const isVid = acceptVideo && (file.type === "video/mp4" || file.type === "video/webm");
    if (!isImg && !isVid) {
      setError(
        uploadOnly && acceptVideo ? "Выберите видео MP4 или WebM" : acceptVideo
          ? "Поддерживаются изображения (PNG, JPG, WebP, GIF) и видео (MP4, WebM)"
          : "Выберите файл изображения (PNG, JPG, WebP или GIF)"
      );
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError("Максимальный размер файла — 20 МБ");
      return;
    }

    setUploading(true);
    setUploadPct(0);
    try {
      const json = await uploadMediaMultipart(file, authHeaders, setUploadPct);
      if (!json.url) {
        throw new Error(json.error || "Ошибка загрузки файла");
      }
      onChangeUrl(json.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки");
    } finally {
      setUploading(false);
      setUploadPct(null);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void uploadFile(file);
  };

  const isVideoUrl = Boolean(imageUrl && /\.(mp4|webm)(\?.*)?$/i.test(imageUrl));

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-300">{label}</span>
        {imageUrl && (
          <button
            type="button"
            onClick={() => onChangeUrl(undefined)}
            className="inline-flex items-center gap-1 text-[11px] text-rose-300 hover:text-rose-200"
          >
            <Trash2 className="w-3 h-3" /> Удалить файл
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={
          pngOnly ? "image/png" : uploadOnly && acceptVideo ? "video/mp4,video/webm" : acceptVideo
            ? "image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
            : "image/png,image/jpeg,image/webp,image/gif"
        }
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void uploadFile(f);
          e.target.value = "";
        }}
      />

      <div
        role="button"
        tabIndex={0}
        aria-label={(imageUrl ? "Заменить " : "Загрузить ") + label}
        onKeyDown={event => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        className={`rounded-xl border border-dashed p-3.5 cursor-pointer transition flex items-center gap-3.5 ${
          dragOver
            ? "border-amber-400 bg-amber-500/10"
            : "border-white/20 bg-white/[0.03] hover:bg-white/[0.06]"
        }`}
      >
        {imageUrl && isVideoUrl ? (
          <video
            src={imageUrl}
            muted
            playsInline
            className="w-20 h-12 rounded-lg object-cover border border-white/15 shrink-0 bg-black"
          />
        ) : imageUrl ? (
          <img
            src={imageUrl}
            alt="Превью"
            decoding="async"
            className="w-20 h-12 rounded-lg object-cover border border-white/15 shrink-0"
          />
        ) : (
          <div className="w-12 h-12 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-amber-300 shrink-0">
            {uploading ? <Loader2 className="w-5 h-5 animate-spin" /> : <ImagePlus className="w-5 h-5" />}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-white flex items-center gap-1.5">
            <Upload className="w-3.5 h-3.5 text-amber-300" />
            <span>
              {uploading
                ? uploadPct !== null && uploadPct < 100
                  ? `Загрузка на сервер: ${uploadPct}%`
                  : "Сохраняем на сервере..."
                : imageUrl
                  ? "Заменить файл"
                  : "Загрузить или перетащить файл"}
            </span>
          </div>
          {uploading && uploadPct !== null && (
            <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden mt-1.5">
              <div
                className="h-full aurora-accent-gradient transition-all duration-150"
                style={{ width: `${uploadPct}%` }}
              />
            </div>
          )}
          <div className="text-[11px] text-slate-400 mt-0.5">
            {pngOnly ? "PNG до 20 МБ" : uploadOnly && acceptVideo ? "MP4, WebM до 20 МБ" : acceptVideo ? "PNG, JPG, WebP, GIF, MP4, WebM до 20 МБ" : "PNG, JPG, WebP, GIF до 20 МБ"}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!uploadOnly && <input
          type="text"
          value={imageUrl || ""}
          onChange={(e) => onChangeUrl(e.target.value.trim() || undefined)}
          placeholder="Или вставьте URL (/uploads/... или https://...)"
          className="grow basis-52 min-w-0 rounded-lg bg-white/5 border border-white/15 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
        />}
        {showFitToggle && onChangeFit && (
          <div className="flex items-center bg-white/5 border border-white/15 rounded-lg p-0.5 shrink-0">
            {(
              [
                ["contain", "Целиком"],
                ["fill", "Растянуть"],
                ["cover", "Обрезать"]
              ] as const
            ).map(([fit, text]) => (
              <button
                key={fit}
                type="button"
                aria-pressed={imageFit === fit}
                onClick={() => onChangeFit(fit)}
                className={`px-2 py-1 rounded-md text-[11px] font-medium transition ${
                  imageFit === fit ? "aurora-accent-gradient text-slate-950 font-bold" : "text-slate-300"
                }`}
              >
                {text}
              </button>
            ))}
          </div>
        )}
      </div>

      {imageUrl && (onChangeMediaStyle || (isVideoUrl && onChangeVideoOptions)) && (
        <MediaStyleControls
          isVideo={Boolean(isVideoUrl)}
          mediaStyle={mediaStyle}
          videoOptions={videoOptions}
          onChangeMediaStyle={onChangeMediaStyle ?? (() => {})}
          onChangeVideoOptions={onChangeVideoOptions}
        />
      )}

      {error && <div className="text-xs text-rose-300">{error}</div>}
    </div>
  );
}

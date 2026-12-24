import { useRef, useState, type DragEvent } from "react";
import type { ImageFitMode, MediaTreatment, VideoPlaybackOptions } from "@annual/shared";
import { ImagePlus, Link, Loader2, Trash2 } from "lucide-react";
import { isVideoMediaUrl } from "../slides/layouts/StyledMedia";
import { MediaStyleControls } from "./MediaStyleControls";
import "./editor-panel.css";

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

export function uploadMediaMultipart(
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
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkDraft, setLinkDraft] = useState<string>();
  const externalUrl = /^https?:\/\//i.test(imageUrl ?? "") ? imageUrl! : "";

  const applyLink = (value: string) => {
    const url = value.trim();
    if (url && !/^(https?:\/\/|\/)\S+$/i.test(url)) {
      setLinkDraft(value);
      setError("Вставьте полную ссылку, она начинается с https://");
      return;
    }
    setError(null);
    setLinkDraft(undefined);
    setLinkOpen(false);
    // An empty field removes only a pasted link, never an uploaded file.
    if (url !== externalUrl) onChangeUrl(url || undefined);
  };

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

  const isVideoUrl = isVideoMediaUrl(imageUrl);

  return (
    <div className="ep-stack">
      <div className="ep-head">
        <span className="ep-label">{label}</span>
        {imageUrl && (
          <button type="button" onClick={() => onChangeUrl(undefined)} className="ep-link ep-quiet">
            <Trash2 size={14} aria-hidden /> Удалить файл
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
        aria-label={`${label}: ${imageUrl ? "заменить" : "загрузить"} файл`}
        data-over={dragOver}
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
        className="ep-drop"
      >
        {imageUrl && isVideoUrl ? (
          <video src={imageUrl} muted playsInline preload="metadata" />
        ) : imageUrl ? (
          <img src={imageUrl} alt="" decoding="async" />
        ) : (
          <span>
            {uploading ? <Loader2 size={18} className="animate-spin motion-reduce:animate-none" /> : <ImagePlus size={18} />}
          </span>
        )}

        <div className="min-w-0 flex-1">
          <strong>
            {uploading
              ? uploadPct !== null && uploadPct < 100
                ? `Загружаем, ${uploadPct}%`
                : "Сохраняем"
              : imageUrl
                ? "Заменить файл"
                : "Выбрать или перетащить файл"}
          </strong>
          {uploading && uploadPct !== null && (
            <div className="ep-progress"><i style={{ width: `${uploadPct}%` }} /></div>
          )}
          <div className="ep-hint">
            {pngOnly ? "PNG до 20 МБ" : uploadOnly && acceptVideo ? "MP4, WebM до 20 МБ" : acceptVideo ? "PNG, JPG, WebP, GIF, MP4, WebM до 20 МБ" : "PNG, JPG, WebP, GIF до 20 МБ"}
          </div>
        </div>
      </div>

      {!uploadOnly && (externalUrl || linkOpen ? (
        <label className="ep-label">
          Ссылка на файл
          <input
            type="url"
            className="ep-input"
            autoFocus={linkOpen}
            value={linkDraft ?? externalUrl}
            placeholder="https://example.com/photo.png"
            onChange={(e) => {
              if ((e.nativeEvent as InputEvent).inputType === "insertFromPaste") applyLink(e.target.value);
              else setLinkDraft(e.target.value);
            }}
            onBlur={() => applyLink(linkDraft ?? externalUrl)}
            onKeyDown={(e) => {
              if (e.key === "Enter") applyLink(linkDraft ?? externalUrl);
            }}
          />
        </label>
      ) : (
        <button type="button" className="ep-link self-start" onClick={() => setLinkOpen(true)}>
          <Link size={14} aria-hidden /> Вставить ссылку
        </button>
      ))}

      {imageUrl && showFitToggle && onChangeFit && (
        <div>
          <span className="ep-label">Размещение</span>
          <div className="cs-segments ep-seg mt-1.5" role="group" aria-label="Размещение">
            {(
              [
                ["contain", "Целиком"],
                ["fill", "Растянуть"],
                ["cover", "Обрезать"]
              ] as const
            ).map(([fit, text]) => (
              <button key={fit} type="button" aria-pressed={imageFit === fit} onClick={() => onChangeFit(fit)}>
                {text}
              </button>
            ))}
          </div>
        </div>
      )}

      {imageUrl && (onChangeMediaStyle || (isVideoUrl && onChangeVideoOptions)) && (
        <MediaStyleControls
          isVideo={isVideoUrl}
          mediaStyle={mediaStyle}
          videoOptions={videoOptions}
          onChangeMediaStyle={onChangeMediaStyle}
          onChangeVideoOptions={onChangeVideoOptions}
        />
      )}

      {error && <div role="alert" className="ep-error">{error}</div>}
    </div>
  );
}

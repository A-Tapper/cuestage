import type {
  MediaBackdropMode,
  MediaBlendMode,
  MediaTreatment,
  VideoPlaybackOptions
} from "@annual/shared";

interface MediaStyleControlsProps {
  isVideo?: boolean;
  mediaStyle?: MediaTreatment;
  videoOptions?: VideoPlaybackOptions;
  onChangeMediaStyle?: (next: MediaTreatment | undefined) => void;
  onChangeVideoOptions?: (next: VideoPlaybackOptions | undefined) => void;
}

const PRESETS: Array<{ key: string; label: string; style: MediaTreatment }> = [
  { key: "clean", label: "Без фона", style: { backdrop: "none", blendMode: "normal", edgeFeather: 0, cropZoom: 1, radius: 0 } },
  { key: "blur", label: "Размыть полосы", style: { backdrop: "blur", blendMode: "normal", edgeFeather: 0, cropZoom: 1 } },
  { key: "no-white", label: "Убрать белый", style: { backdrop: "none", blendMode: "multiply" } },
  { key: "no-black", label: "Убрать чёрный", style: { backdrop: "none", blendMode: "screen" } },
  { key: "feather", label: "Мягкие края", style: { backdrop: "none", edgeFeather: 12 } }
];

export function MediaStyleControls({
  isVideo = false,
  mediaStyle,
  videoOptions,
  onChangeMediaStyle,
  onChangeVideoOptions
}: MediaStyleControlsProps) {
  const current = mediaStyle ?? {};
  const backdrop: MediaBackdropMode = current.backdrop ?? "none";
  const blendMode: MediaBlendMode = current.blendMode ?? "normal";
  const edgeFeather = current.edgeFeather ?? 0;
  const cropZoom = current.cropZoom ?? 1;
  const radius = current.radius ?? 0;

  const patch = (next: Partial<MediaTreatment>) => {
    const merged: MediaTreatment = { ...current, ...next };
    onChangeMediaStyle?.(merged);
  };

  const patchVideo = (next: Partial<VideoPlaybackOptions>) => {
    if (!onChangeVideoOptions) return;
    onChangeVideoOptions({
      autoplay: videoOptions?.autoplay ?? true,
      loop: videoOptions?.loop ?? true,
      muted: videoOptions?.muted ?? true,
      controls: videoOptions?.controls ?? false,
      ...next
    });
  };

  return (
    <>
      {isVideo && onChangeVideoOptions && (
        <div className="ep-wrap ep-checks" role="group" aria-label="Воспроизведение">
          {(
            [
              ["autoplay", "Запускать сразу", true],
              ["loop", "Повторять", true],
              ["muted", "Без звука", true],
              ["controls", "Кнопки плеера", false]
            ] as const
          ).map(([key, label, def]) => (
            <label key={key} className="ep-check">
              <input
                type="checkbox"
                checked={videoOptions?.[key] ?? def}
                onChange={(e) => patchVideo({ [key]: e.target.checked })}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      )}

      {onChangeMediaStyle && <details className="ep-more">
        <summary>Обработка</summary>
        <div className="ep-stack">
          <div className="ep-wrap" role="group" aria-label="Фон и края">
            {PRESETS.map((p) => {
              const isActive =
                p.key === "clean"
                  ? backdrop === "none" && blendMode === "normal" && edgeFeather === 0 && cropZoom <= 1
                  : p.key === "blur"
                    ? backdrop === "blur"
                    : p.key === "no-white"
                      ? blendMode === "multiply"
                      : p.key === "no-black"
                        ? blendMode === "screen"
                        : edgeFeather >= 8;
              return (
                <button
                  key={p.key}
                  type="button"
                  data-media-preset={p.key}
                  aria-pressed={isActive}
                  onClick={() => patch(p.style)}
                  className="ep-btn ep-chip"
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="ep-row ep-end">
            <label className="ep-label flex-1">
              Фон под файлом
              <select
                value={backdrop}
                onChange={(e) => patch({ backdrop: e.target.value as MediaBackdropMode })}
                className="ep-input"
              >
                <option value="none">Прозрачный</option>
                <option value="blur">Размытый</option>
                <option value="dark">Тёмный</option>
                <option value="light">Светлый</option>
                <option value="custom">Свой цвет</option>
              </select>
            </label>
            {backdrop === "custom" && (
              <input
                type="color"
                aria-label="Цвет фона под файлом"
                value={current.backdropColor || "#0f172a"}
                onChange={(e) => patch({ backdropColor: e.target.value })}
                className="ep-color"
              />
            )}
          </div>

          <label className="ep-label">
            Смешивание с фоном слайда
            <select
              value={blendMode}
              onChange={(e) => patch({ blendMode: e.target.value as MediaBlendMode })}
              className="ep-input"
            >
              <option value="normal">Нет</option>
              <option value="multiply">Убрать белый</option>
              <option value="screen">Убрать чёрный</option>
              <option value="lighten">Оставить светлое</option>
            </select>
          </label>

          <label className="ep-label">
            Мягкие края · {edgeFeather}%
            <input
              type="range"
              min={0}
              max={35}
              step={1}
              value={edgeFeather}
              onChange={(e) => patch({ edgeFeather: Number(e.target.value) })}
            />
          </label>

          <label className="ep-label">
            Увеличить и срезать края · {Math.round(cropZoom * 100)}%
            <input
              type="range"
              min={100}
              max={150}
              step={1}
              value={Math.round(cropZoom * 100)}
              onChange={(e) => patch({ cropZoom: Number(e.target.value) / 100 })}
            />
          </label>

          <label className="ep-label">
            Скругление углов · {radius}
            <input
              type="range"
              min={0}
              max={48}
              step={1}
              value={radius}
              onChange={(e) => patch({ radius: Number(e.target.value) })}
            />
          </label>
        </div>
      </details>}
    </>
  );
}

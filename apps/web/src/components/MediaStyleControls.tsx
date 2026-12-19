import { useState } from "react";
import type {
  MediaBackdropMode,
  MediaBlendMode,
  MediaTreatment,
  VideoPlaybackOptions
} from "@annual/shared";
import { SlidersHorizontal, Sparkles } from "lucide-react";

interface MediaStyleControlsProps {
  isVideo?: boolean;
  mediaStyle?: MediaTreatment;
  videoOptions?: VideoPlaybackOptions;
  onChangeMediaStyle: (next: MediaTreatment | undefined) => void;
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
  const [expanded, setExpanded] = useState(false);
  const current = mediaStyle ?? {};
  const backdrop: MediaBackdropMode = current.backdrop ?? "none";
  const blendMode: MediaBlendMode = current.blendMode ?? "normal";
  const edgeFeather = current.edgeFeather ?? 0;
  const cropZoom = current.cropZoom ?? 1;
  const radius = current.radius ?? 0;

  const patch = (next: Partial<MediaTreatment>) => {
    const merged: MediaTreatment = { ...current, ...next };
    onChangeMediaStyle(merged);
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
    <div className="p-2 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300">
          <Sparkles className="w-3 h-3 text-amber-300" />
          Фон и края
        </span>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-white/5 border border-white/15 text-slate-300 hover:text-white"
        >
          <SlidersHorizontal className="w-3 h-3" />
          {expanded ? "Скрыть" : "Тонкая настройка"}
        </button>
      </div>

      <div className="flex flex-wrap gap-1">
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
              onClick={() => patch(p.style)}
              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold border transition ${
                isActive
                  ? "aurora-accent-gradient text-slate-950 border-transparent"
                  : "bg-white/5 border-white/15 text-slate-300 hover:text-white"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {isVideo && onChangeVideoOptions && (
        <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 border-t border-white/10 text-[11px] text-slate-300">
          {(
            [
              ["autoplay", "Автостарт", true],
              ["loop", "Повтор", true],
              ["muted", "Без звука", true],
              ["controls", "Плеер", false]
            ] as const
          ).map(([key, label, def]) => (
            <label key={key} className="inline-flex items-center gap-1 cursor-pointer">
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

      {expanded && (
        <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-white/10 text-[11px] text-slate-300">
          <label className="space-y-0.5">
            <span>Подложка</span>
            <div className="flex items-center gap-1">
              <select
                value={backdrop}
                onChange={(e) => patch({ backdrop: e.target.value as MediaBackdropMode })}
                className="flex-1 rounded bg-white/5 border border-white/15 px-1.5 py-1 text-[11px] text-white"
              >
                <option value="none" className="bg-[#0B1121]">Прозрачная</option>
                <option value="blur" className="bg-[#0B1121]">Размыть</option>
                <option value="dark" className="bg-[#0B1121]">Тёмная</option>
                <option value="light" className="bg-[#0B1121]">Светлая</option>
                <option value="custom" className="bg-[#0B1121]">Свой цвет</option>
              </select>
              {backdrop === "custom" && (
                <input
                  type="color"
                  value={current.backdropColor || "#0f172a"}
                  onChange={(e) => patch({ backdropColor: e.target.value })}
                  className="w-7 h-7 rounded bg-transparent border border-white/20 p-0 cursor-pointer"
                />
              )}
            </div>
          </label>

          <label className="space-y-0.5">
            <span>Наложение (удалить фон)</span>
            <select
              value={blendMode}
              onChange={(e) => patch({ blendMode: e.target.value as MediaBlendMode })}
              className="w-full rounded bg-white/5 border border-white/15 px-1.5 py-1 text-[11px] text-white"
            >
              <option value="normal" className="bg-[#0B1121]">Обычное</option>
              <option value="multiply" className="bg-[#0B1121]">Умножение (убрать белый)</option>
              <option value="screen" className="bg-[#0B1121]">Экран (убрать чёрный)</option>
              <option value="lighten" className="bg-[#0B1121]">Светлее</option>
            </select>
          </label>

          <label className="space-y-0.5">
            <span>Мягкие края: {edgeFeather}%</span>
            <input
              type="range"
              min={0}
              max={35}
              step={1}
              value={edgeFeather}
              onChange={(e) => patch({ edgeFeather: Number(e.target.value) })}
              className="w-full accent-amber-400"
            />
          </label>

          <label className="space-y-0.5">
            <span>Зум (срезать полосы): {Math.round(cropZoom * 100)}%</span>
            <input
              type="range"
              min={100}
              max={150}
              step={1}
              value={Math.round(cropZoom * 100)}
              onChange={(e) => patch({ cropZoom: Number(e.target.value) / 100 })}
              className="w-full accent-amber-400"
            />
          </label>

          <label className="col-span-2 space-y-0.5">
            <span>Скругление углов: {radius}px</span>
            <input
              type="range"
              min={0}
              max={48}
              step={1}
              value={radius}
              onChange={(e) => patch({ radius: Number(e.target.value) })}
              className="w-full accent-amber-400"
            />
          </label>
        </div>
      )}
    </div>
  );
}

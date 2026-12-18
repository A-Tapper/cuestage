import { EditorDialog } from "../local/EditorDialog";
import { useEffect, useRef, useState, type DragEvent } from "react";
import {
  SLIDE_ARCHETYPES,
  MOOD_THEME_LIST,
  MOOD_THEMES,
  type PptxImportMode,
  type PptxPreviewSlide,
  type Product,
  type Slide,
  type ThemeId
} from "@annual/shared";
import {
  CheckSquare,
  FileUp,
  Layers,
  Loader2,
  Sparkles,
  Square,
  Wand2
} from "lucide-react";
import {
  AiModelPicker,
  loadStoredAiConfig,
  type AiStoredConfig
} from "./AiModelPicker";
import { useTeam } from "../team/api";

interface PptxImportModalProps {
  open: boolean;
  createDeck?: boolean;
  initialTargetSection?: string;
  products: Product[];
  authHeaders: Record<string, string>;
  onClose: () => void;
  onImport: (payload: {
    title: string;
    productId: string | null;
    newProduct?: Product;
    slides: Slide[];
  }) => void | Promise<void>;
}

interface CapabilitiesInfo {
  exactAvailable: boolean;
  pdfAvailable: boolean;
}

function uploadMultipartWithProgress<T>(
  url: string,
  formData: FormData,
  headers: Record<string, string>,
  onProgress: (pct: number) => void
): Promise<{ status: number; json: T }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    for (const [k, v] of Object.entries(headers)) {
      xhr.setRequestHeader(k, v);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && ev.total > 0) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)));
      }
    };
    xhr.onload = () => {
      try {
        const json = (xhr.responseText ? JSON.parse(xhr.responseText) : {}) as T;
        resolve({ status: xhr.status, json });
      } catch {
        reject(new Error(`Некорректный ответ сервера (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error("Ошибка сети при загрузке файла"));
    xhr.onabort = () => reject(new Error("Загрузка файла прервана"));
    xhr.send(formData);
  });
}

const MODE_CARDS: { id: PptxImportMode; title: string; desc: string }[] = [
  {
    id: "transform",
    title: "Шаблоны CueStage",
    desc: "Тексты, таблицы и графики займут места в подходящих макетах."
  },
  {
    id: "canvas",
    title: "Редактируемый холст",
    desc: "Сохраняет положение блоков. Текст и элементы можно менять."
  },
  {
    id: "exact",
    title: "Изображения слайдов",
    desc: "Каждый слайд станет картинкой. Заметки останутся в суфлёре."
  }
];

export function PptxImportModal({
  open,
  createDeck = false,
  initialTargetSection,
  products,
  authHeaders,
  onClose,
  onImport
}: PptxImportModalProps) {
  const { catalog } = useTeam();
  const enabledPacks = catalog.packs.filter((p) => catalog.enabledPackIds.includes(p.id));
  const inputRef = useRef<HTMLInputElement>(null);
  const [caps, setCaps] = useState<CapabilitiesInfo>({ exactAvailable: true, pdfAvailable: true });
  const [defaultMode, setDefaultMode] = useState<PptxImportMode>("transform");
  const [generateExactToo, setGenerateExactToo] = useState(true);
  const [showAi, setShowAi] = useState(false);
  const [aiConfig, setAiConfig] = useState<AiStoredConfig>(() => loadStoredAiConfig());
  const [aiCustomPrompt, setAiCustomPrompt] = useState("");
  const [aiDesign, setAiDesign] = useState<string>("auto");
  const [aiUseVision, setAiUseVision] = useState(true);
  const [aiRestructureSlides, setAiRestructureSlides] = useState(true);
  const [aiAppliedInfo, setAiAppliedInfo] = useState<{
    count: number;
    sourceCount?: number;
    mediaCount?: number;
    notes?: string;
  } | null>(null);
  const [aiWarning, setAiWarning] = useState<string | null>(null);

  const [targetSection, setTargetSection] = useState<string>(createDeck ? "__general__" : "__new__");
  const [deckTitle, setDeckTitle] = useState("");
  const [newSectionName, setNewSectionName] = useState("");
  const [newSectionTheme, setNewSectionTheme] = useState<ThemeId>("aurora-gold");

  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [previewSlides, setPreviewSlides] = useState<PptxPreviewSlide[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<Record<number, boolean>>({});
  const [perSlideMode, setPerSlideMode] = useState<Record<number, PptxImportMode>>({});

  useEffect(() => {
    if (!open) return;
    setTargetSection(createDeck ? "__general__" : initialTargetSection || "__new__");
    setAiConfig(loadStoredAiConfig());
    fetch("/api/studio/capabilities")
      .then((r) => r.json())
      .then((d: CapabilitiesInfo) => setCaps(d))
      .catch(() => {});
  }, [open, createDeck, initialTargetSection]);

  if (!open) return null;

  const resetAll = () => {
    setPreviewSlides(null);
    setSelectedIds({});
    setPerSlideMode({});
    setAiAppliedInfo(null);
    setAiWarning(null);
    setError(null);
  };

  const handleFile = async (file: File) => {
    if (loading) return;
    setError(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".pptx") && !lower.endsWith(".pdf")) {
      setError("Поддерживаются презентации .pptx и .pdf");
      return;
    }
    if (file.size > 200 * 1024 * 1024) {
      setError("Максимальный размер файла — 200 МБ");
      return;
    }

    setDeckTitle(file.name.replace(/\.(pptx|pdf)$/i, "").slice(0, 100));
    setLoading(true);
    setUploadProgress(0);
    setAiWarning(null);
    setAiAppliedInfo(null);
    try {
      const useAi = showAi && Boolean(aiConfig.apiKey.trim());
      const wantExact =
        defaultMode === "exact" ||
        generateExactToo ||
        lower.endsWith(".pdf") ||
        (useAi && aiUseVision);

      const formData = new FormData();
      formData.append("generateExact", String(wantExact));
      if (useAi) {
        formData.append("aiApiKey", aiConfig.apiKey.trim());
        formData.append("aiProvider", aiConfig.provider);
        if (aiConfig.baseUrl.trim()) formData.append("aiBaseUrl", aiConfig.baseUrl.trim());
        if (aiConfig.model.trim()) formData.append("aiModel", aiConfig.model.trim());
        if (aiCustomPrompt.trim()) formData.append("aiCustomPrompt", aiCustomPrompt.trim());
        if (aiDesign) formData.append("aiDesign", aiDesign);
        formData.append("aiUseVision", String(aiUseVision));
        formData.append("aiRestructureSlides", String(aiRestructureSlides));
      }
      formData.append("file", file, file.name);

      type PreviewResp = {
        ok?: boolean;
        suggestedProductName?: string;
        recommendedThemeId?: ThemeId;
        deckStyleNotes?: string;
        aiApplied?: boolean;
        aiTransformedCount?: number;
        sourceSlideCount?: number;
        preservedMediaCount?: number;
        capabilities?: CapabilitiesInfo;
        slides?: PptxPreviewSlide[];
        aiWarning?: string;
        error?: string;
      };

      const { status, json } = await uploadMultipartWithProgress<PreviewResp>(
        "/api/studio/import-pptx/preview",
        formData,
        authHeaders,
        (pct) => setUploadProgress(pct)
      );
      if (status < 200 || status >= 300 || !json.ok || !json.slides) {
        throw new Error(json.error || `Ошибка разбора файла (${status})`);
      }

      if (json.aiWarning) setAiWarning(json.aiWarning);
      if (json.aiApplied) {
        setAiAppliedInfo({
          count: json.aiTransformedCount ?? json.slides.length,
          sourceCount: json.sourceSlideCount,
          mediaCount: json.preservedMediaCount,
          notes: json.deckStyleNotes
        });
      }
      if (json.recommendedThemeId && json.recommendedThemeId in MOOD_THEMES) {
        setNewSectionTheme(json.recommendedThemeId);
      }
      if (json.capabilities) setCaps(json.capabilities);
      if (!newSectionName.trim() && json.suggestedProductName) {
        setNewSectionName(json.suggestedProductName.slice(0, 50));
      }

      const sel: Record<number, boolean> = {};
      const modes: Record<number, PptxImportMode> = {};
      for (const s of json.slides) {
        sel[s.index] = true;
        if (json.aiApplied) {
          modes[s.index] = "transform";
        } else if (lower.endsWith(".pdf")) {
          modes[s.index] = "exact";
        } else if (defaultMode === "exact" && !s.exactSlide) {
          modes[s.index] = "canvas";
        } else {
          modes[s.index] = defaultMode;
        }
      }
      setPreviewSlides(json.slides);
      setSelectedIds(sel);
      setPerSlideMode(modes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось импортировать файл");
    } finally {
      setLoading(false);
      setUploadProgress(null);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void handleFile(f);
  };

  const handleConfirmImport = async () => {
    if (loading || !previewSlides) return;
    const chosen = previewSlides.filter((p) => selectedIds[p.index]);
    if (chosen.length === 0) {
      setError("Выберите хотя бы один слайд для импорта");
      return;
    }

    const theme = MOOD_THEMES[newSectionTheme];
    let productId: string | null = null;
    let newProduct: Product | undefined;

    if (targetSection === "__new__") {
      const prodId = `prod-${Math.random().toString(36).slice(2, 7)}`;
      const idx = products.length + 1;
      newProduct = {
        id: prodId,
        index: idx,
        code: String(idx).padStart(2, "0"),
        name: newSectionName.trim() || "Импорт из PPTX",
        tagline: "Импортированный раздел",
        themeId: newSectionTheme,
        slotDurationSec: 480,
        theme: {
          accent: theme.accent,
          accentText: theme.accentText,
          accentSoft: theme.accentSoft,
          accentBorder: theme.accentBorder,
          accentGlow: theme.accentGlow,
          accentGlowStrong: theme.accentGlowStrong
        },
        speakerIds: ["spk-01"]
      };
      productId = prodId;
    } else if (targetSection !== "__general__") {
      productId = targetSection;
    }

    const slidesToInsert: Slide[] = chosen.map((p) => {
      const mode = perSlideMode[p.index] ?? defaultMode;
      const base =
        mode === "exact" && p.exactSlide
          ? p.exactSlide
          : mode === "canvas"
            ? p.canvasSlide
            : p.transformSlide;
      return {
        ...JSON.parse(JSON.stringify(base)),
        productId
      } as Slide;
    });

    setLoading(true);
    setError(null);
    try {
      await onImport({ title: deckTitle.trim() || "Новая презентация", productId, newProduct, slides: slidesToInsert });
      resetAll();
      if (!createDeck) onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось импортировать слайды");
    } finally {
      setLoading(false);
    }
  };

  const selectedCount = previewSlides
    ? previewSlides.filter((p) => selectedIds[p.index]).length
    : 0;

  const targetSectionPicker = !createDeck ? (
    <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 grid grid-cols-1 md:grid-cols-3 gap-2.5">
      <div>
        <label className="text-[11px] text-slate-400">Куда импортировать</label>
        <select
          value={targetSection}
          onChange={(e) => setTargetSection(e.target.value)}
          className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
        >
          <option value="__new__" className="bg-[#0B1121]">+ Новый раздел продукта</option>
          <option value="__general__" className="bg-[#0B1121]">В общие слайды</option>
          {products.map((p) => (
            <option key={p.id} value={p.id} className="bg-[#0B1121]">
              {p.code} · {p.name}
            </option>
          ))}
        </select>
      </div>
      {targetSection === "__new__" && (
        <>
          <div>
            <label className="text-[11px] text-slate-400">Название нового раздела</label>
            <input
              type="text"
              value={newSectionName}
              onChange={(e) => setNewSectionName(e.target.value)}
              placeholder="Например: Облачный шлюз"
              className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
            />
          </div>
          <div>
            <label className="text-[11px] text-slate-400">Тема раздела</label>
            <select
              value={newSectionTheme}
              onChange={(e) => setNewSectionTheme(e.target.value as ThemeId)}
              className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
            >
              {MOOD_THEME_LIST.map((t) => (
                <option key={t.id} value={t.id} className="bg-[#0B1121]">
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </>
      )}
    </div>
  ) : null;

  return (
    <EditorDialog title="Импорт PowerPoint и PDF" close={() => {resetAll(); onClose()}} wide busy={loading}>
      <div className="le-studio-tool space-y-4">
        {!previewSlides ? (
          <div className="space-y-4">
            {/* File Dropzone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              className={`rounded-2xl border-2 border-dashed p-8 text-center transition ${
                dragOver
                  ? "border-amber-400 bg-amber-500/15"
                  : "border-white/15 bg-white/[0.03] hover:border-white/30"
              }`}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".pptx,.pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                  e.target.value = "";
                }}
              />
              {loading ? (
                <div className="flex flex-col items-center gap-2 text-amber-300">
                  <Loader2 className="w-8 h-8 animate-spin" />
                  <div className="text-sm font-semibold">
                    {uploadProgress !== null && uploadProgress < 100
                      ? `Загрузка файла на сервер: ${uploadProgress}%`
                      : "Переносим слайды и заметки…"}
                  </div>
                  {uploadProgress !== null && uploadProgress < 100 && (
                    <div className="w-full max-w-xs h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full aurora-accent-gradient transition-all duration-150"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  )}
                  <div className="text-xs text-slate-400">
                    Подготовка изображений может занять несколько минут.
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <FileUp className="w-9 h-9 text-amber-300 mx-auto" />
                  <div className="text-sm font-semibold text-white">
                    Перетащите файл <span className="text-amber-300">.pptx</span> или{" "}
                    <span className="text-amber-300">.pdf</span> сюда
                  </div>
                  <div className="text-[11px] text-slate-400">
                    До 200 МБ · файл загрузится в Studio
                  </div>
                  <button
                    type="button"
                    onClick={() => inputRef.current?.click()}
                    className="px-5 py-2 rounded-xl text-xs font-bold aurora-accent-gradient text-slate-950"
                  >
                    Выбрать файл
                  </button>
                </div>
              )}
            </div>
            {/* Step 1: Default Mode Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {MODE_CARDS.map((card) => {
                const disabled = card.id === "exact" && !caps.exactAvailable && !caps.pdfAvailable;
                const active = defaultMode === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    onClick={() => setDefaultMode(card.id)}
                    className={`p-3.5 rounded-xl border text-left space-y-1.5 transition ${
                      active
                        ? "border-amber-400 bg-amber-500/15 text-white"
                        : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                    } ${disabled ? "opacity-40 cursor-not-allowed" : ""}`}
                  >
                    <div className="text-xs font-bold text-white flex items-center justify-between">
                      <span>{card.title}</span>
                      {card.id === "transform" && <Wand2 className="w-3.5 h-3.5 text-amber-300" />}
                    </div>
                    <p className="text-[11px] text-slate-300 leading-snug">{card.desc}</p>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-1">
              {caps.exactAvailable && defaultMode !== "exact" && (
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={generateExactToo}
                    onChange={(e) => setGenerateExactToo(e.target.checked)}
                  />
                  <span>
                    Также подготовить копии в виде картинок
                  </span>
                </label>
              )}

              <button
                type="button"
                onClick={() => setShowAi((v) => !v)}
                className="text-xs text-amber-300 hover:underline inline-flex items-center gap-1 ml-auto"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {showAi ? "Отключить обработку с ИИ" : "Настроить обработку с ИИ"}
              </button>
            </div>

            {showAi && (
              <div className="space-y-2.5">
                <AiModelPicker
                  value={aiConfig}
                  onChange={setAiConfig}
                  authHeaders={authHeaders}
                  compact
                />
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                  <div>
                    <label className="text-[11px] text-slate-400">
                      Стиль оформления (для ИИ)
                    </label>
                    <select
                      value={aiDesign}
                      onChange={(e) => setAiDesign(e.target.value)}
                      className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
                    >
                      <option value="auto" className="bg-[#0B1121]">
                        Автоподбор (классика или фирменный стиль)
                      </option>
                      <option value="classic" className="bg-[#0B1121]">
                        Классический CueStage (тёмные и светлые темы)
                      </option>
                      {enabledPacks.map((p) => (
                        <option key={p.id} value={p.id} className="bg-[#0B1121]">
                          {p.name} — {p.description}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400">
                      Что изменить на слайдах
                    </label>
                    <textarea
                      rows={2}
                      value={aiCustomPrompt}
                      onChange={(e) => setAiCustomPrompt(e.target.value)}
                      placeholder="Например, оставь по три тезиса, остальные детали вынеси в заметки"
                      className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer block">
                    <input
                      type="checkbox"
                      checked={aiUseVision}
                      onChange={(e) => setAiUseVision(e.target.checked)}
                    />
                    <span>
                      Отправить модели и изображения слайдов
                    </span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer block">
                    <input
                      type="checkbox"
                      checked={aiRestructureSlides}
                      onChange={(e) => setAiRestructureSlides(e.target.checked)}
                    />
                    <span>
                      Разрешить модели объединять и разбивать слайды
                    </span>
                  </label>
                </div>
              </div>
            )}

            {targetSectionPicker}
          </div>
        ) : (
          <fieldset disabled={loading} className="space-y-4 min-w-0">
            {createDeck && <label className="block text-sm">
              Название презентации в Studio
              <input className="block w-full mt-2 p-3 rounded-xl border border-white/15" value={deckTitle} maxLength={100}
                onChange={e => setDeckTitle(e.target.value)} />
              <small>Доступ будет только у вас. Поделиться можно в редакторе.</small>
            </label>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <Layers className="w-4 h-4 text-amber-300" />
                <span>
                  Распознано слайдов: <strong className="text-white">{previewSlides.length}</strong> ·
                  Выбрано: <strong className="text-amber-300">{selectedCount}</strong>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next: Record<number, boolean> = {};
                    previewSlides.forEach((p) => {
                      next[p.index] = true;
                    });
                    setSelectedIds(next);
                  }}
                  className="text-xs text-slate-300 hover:text-white underline"
                >
                  Выбрать все
                </button>
                <button
                  type="button"
                  onClick={resetAll}
                  className="text-xs text-amber-300 hover:underline"
                >
                  Загрузить другой файл
                </button>
              </div>
            </div>

            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {previewSlides.map((p) => {
                const checked = Boolean(selectedIds[p.index]);
                const mode = perSlideMode[p.index] ?? defaultMode;
                return (
                  <div
                    key={p.index}
                    className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                      checked ? "bg-white/[0.05] border-white/15" : "bg-white/[0.02] border-white/5 opacity-50"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedIds((prev) => ({ ...prev, [p.index]: !prev[p.index] }))
                      }
                      aria-pressed={checked} className="flex items-start gap-2.5 text-left min-w-0 grow basis-48"
                    >
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-bold text-white truncate">
                            {p.index + 1}. {p.sourceTitle}
                          </span>
                          {p.transformSlide.design && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 border border-violet-400/30 shrink-0">
                              {catalog.packs.find((pk) => pk.id === p.transformSlide.design)?.name ?? p.transformSlide.design}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {p.speakerNotes
                            ? `Суфлёр: ${p.speakerNotes.slice(0, 75)}`
                            : `Элементов на холсте: ${p.canvasSlide.data.elements.length}`}
                        </div>
                      </div>
                    </button>

                    <select
                      aria-label={"Формат слайда " + (p.index + 1)}
                      value={mode}
                      onChange={(e) =>
                        setPerSlideMode((prev) => ({
                          ...prev,
                          [p.index]: e.target.value as PptxImportMode
                        }))
                      }
                      className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white shrink-0"
                    >
                      <option value="transform" className="bg-[#0B1121]">
                        {SLIDE_ARCHETYPES.find(a => a.layout === p.transformSlide.layout)?.label ?? "Шаблон CueStage"}
                      </option>
                      <option value="canvas" className="bg-[#0B1121]">
                        Редактируемый холст ({p.canvasSlide.data.elements.length} эл.)
                      </option>
                      {p.exactSlide && (
                        <option value="exact" className="bg-[#0B1121]">
                          Изображение с заметками
                        </option>
                      )}
                    </select>
                  </div>
                );
              })}
            </div>

            {targetSectionPicker}

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={resetAll}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-white/8 text-slate-200 hover:bg-white/15"
              >
                Назад
              </button>
              <button
                type="button"
                onClick={handleConfirmImport}
                className="px-5 py-2 rounded-xl text-xs font-bold aurora-accent-gradient text-slate-950"
              >
                {loading ? "Сохраняем…" : "Импортировать (" + selectedCount + ")"}
              </button>
            </div>
          </fieldset>
        )}

        {aiAppliedInfo && (
          <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-200 space-y-1">
            <div className="font-semibold">
              {aiAppliedInfo.sourceCount && aiAppliedInfo.sourceCount !== aiAppliedInfo.count
                ? `ИИ пересобрал ${aiAppliedInfo.sourceCount} исходных сл. → ${aiAppliedInfo.count} сл. CueStage`
                : `ИИ пересобрал ${aiAppliedInfo.count} сл. в нативный стиль CueStage`}
              {aiAppliedInfo.mediaCount ? ` · перенесено медиа: ${aiAppliedInfo.mediaCount}` : ""}
            </div>
            {aiAppliedInfo.notes && (
              <div className="text-[11px] text-emerald-100/90">{aiAppliedInfo.notes}</div>
            )}
          </div>
        )}

        {aiWarning && (
          <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 text-xs text-amber-200">
            {aiWarning}
          </div>
        )}

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200">
            {error}
          </div>
        )}
      </div>
    </EditorDialog>
  );
}

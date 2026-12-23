import { PptxCanvasReview, useCanvasReview } from "./PptxCanvasReview";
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
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  FileUp,
  Loader2,
  Sparkles,
  Square,
  Type,
  Upload
} from "lucide-react";
import { AiConnection, useAiSource } from "./AiModelPicker";
import { useTeam } from "../team/api";
import { extractPptxFontFamilies } from "../utils/pptxFontScanner";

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
    id: "exact",
    title: "Оставить как есть",
    desc: "Каждый слайд станет точной картинкой, заметки попадут в суфлёр."
  },
  {
    id: "transform",
    title: "Переверстать в стиль команды",
    desc: "Тексты, таблицы и графики встанут в макеты команды."
  },
  {
    id: "canvas",
    title: "Разобрать на объекты",
    desc: "Текст, фигуры и картинки можно будет править по отдельности."
  }
];

function ModeArt({ id, dim }: { id: PptxImportMode; dim: boolean }) {
  return (
    <svg
      viewBox="0 0 120 56"
      aria-hidden="true"
      className={"w-full h-12 rounded-lg " + (dim ? "opacity-40 grayscale" : "")}
      fill="none"
      stroke="#8e75f5"
      strokeWidth="1.5"
    >
      <rect width="120" height="56" rx="8" fill="#f2efff" stroke="none" />
      {id === "exact" && (
        <>
          <rect x="34" y="10" width="52" height="36" rx="3" fill="#fff" />
          <path d="M36 42l14-15 10 10 7-7 17 14" />
          <circle cx="73" cy="20" r="3.5" />
        </>
      )}
      {id === "transform" && (
        <>
          <rect x="12" y="13" width="38" height="30" rx="3" fill="#fff" stroke="#b9b3cc" />
          <path d="M17 21h19M17 27h27M17 33h12M17 38h22" stroke="#b9b3cc" />
          <path d="M55 28h9m-4-4l4 4-4 4" />
          <rect x="70" y="13" width="38" height="30" rx="3" fill="#5b36df" stroke="none" />
          <path d="M75 20h18" stroke="#fff" strokeWidth="2.5" />
          <path d="M75 26h8v11h-8zM85 26h8v11h-8zM95 26h8v11h-8z" fill="#fff" stroke="none" />
        </>
      )}
      {id === "canvas" && (
        <>
          <rect x="24" y="8" width="72" height="40" rx="3" fill="#fff" strokeDasharray="3 3" />
          <path d="M32 17h26M32 23h18" stroke="#5b36df" strokeWidth="2.5" />
          <rect x="66" y="14" width="22" height="16" rx="2" fill="#d9d0ff" />
          <circle cx="41" cy="37" r="5.5" fill="#d9d0ff" />
          <rect x="56" y="35" width="32" height="7" rx="2" fill="#fff" />
        </>
      )}
    </svg>
  );
}

const notice = "p-3 rounded-xl bg-[#fff7e5] text-xs text-[#73420b]";

export function PptxImportModal({
  open,
  createDeck = false,
  initialTargetSection,
  products,
  authHeaders,
  onClose,
  onImport
}: PptxImportModalProps) {
  const { catalog, teamMode } = useTeam();
  const enabledPacks = catalog.packs.filter((p) => catalog.enabledPackIds.includes(p.id));
  const inputRef = useRef<HTMLInputElement>(null);
  const fontInputRef = useRef<HTMLInputElement>(null);
  const ai = useAiSource(open);
  const exactAvailable = ai.caps?.exactAvailable ?? true;
  // null: nobody has chosen yet, so the recommendation for the file type applies.
  const [choice, setChoice] = useState<PptxImportMode | null>(null);
  const [generateExactToo, setGenerateExactToo] = useState(true);
  const [aiOn, setAiOn] = useState(false);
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

  const [checkingFonts, setCheckingFonts] = useState(false);
  const fontCheck = useRef<AbortController | null>(null);
  const [uploadingFonts, setUploadingFonts] = useState(false);
  const [fontDragOver, setFontDragOver] = useState(false);
  const [fontUploadError, setFontUploadError] = useState<string | null>(null);
  const [fontUploadSuccess, setFontUploadSuccess] = useState<string | null>(null);
  const [pendingFontCheck, setPendingFontCheck] = useState<{
    file: File;
    allFonts: string[];
    available: string[];
    missing: string[];
  } | null>(null);
  const [previewMissingFonts, setPreviewMissingFonts] = useState<string[]>([]);

  const [previewSlides, setPreviewSlides] = useState<PptxPreviewSlide[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<Record<number, boolean>>({});
  const [perSlideMode, setPerSlideMode] = useState<Record<number, PptxImportMode>>({});

  useEffect(() => {
    if (!open) return;
    setCheckingFonts(false);
    setAiOn(false);
    return () => fontCheck.current?.abort();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setTargetSection(createDeck ? "__general__" : initialTargetSection || "__new__");
  }, [open, createDeck, initialTargetSection]);

  const [isPdf, setIsPdf] = useState(false);
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const recommendedMode: PptxImportMode = ai.ready || !exactAvailable ? "transform" : "exact";
  const defaultMode = choice && (choice !== "exact" || exactAvailable) ? choice : recommendedMode;
  const review = useCanvasReview((previewSlides ?? []).filter(p =>
    selectedIds[p.index] && (perSlideMode[p.index] ?? defaultMode) === "canvas"));

  if (!open) return null;

  // Without AI nobody picks the style, so the chosen pack is applied here.
  const plainPack =
    aiDesign === "classic" || (aiDesign === "auto" && !teamMode)
      ? undefined
      : enabledPacks.find((p) => p.id === (aiDesign === "auto" ? "brand" : aiDesign)) ?? enabledPacks[0];
  const restyle = (slide: Slide): Slide =>
    aiAppliedInfo || !plainPack || ["canvas", "sandbox", "interactive"].includes(slide.layout)
      ? slide
      : { ...slide, design: plainPack.id };

  const resetAll = () => {
    fontCheck.current?.abort();
    setChoice(null);
    setSourceFile(null);
    setCheckingFonts(false);
    setAiOn(false);
    review.reset();
    setPreviewSlides(null);
    setSelectedIds({});
    setPerSlideMode({});
    setAiAppliedInfo(null);
    setAiWarning(null);
    setError(null);
    setPendingFontCheck(null);
    setFontUploadError(null);
    setFontUploadSuccess(null);
    setPreviewMissingFonts([]);
  };

  const handleUploadFonts = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0 || uploadingFonts || !pendingFontCheck) return;
    setFontUploadError(null);
    setFontUploadSuccess(null);
    setUploadingFonts(true);
    try {
      const formData = new FormData();
      formData.append("checkFonts", JSON.stringify(pendingFontCheck.allFonts));
      for (const f of files) {
        formData.append("file", f, f.name);
      }
      const res = await fetch("/api/studio/fonts/upload", {
        method: "POST",
        headers: authHeaders,
        body: formData
      });
      const json = (await res.json()) as {
        ok?: boolean;
        installedFamilies?: string[];
        rejected?: string[];
        available?: string[];
        missing?: string[];
        error?: string;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `Ошибка загрузки шрифтов (${res.status})`);
      }
      const nextAvailable = json.available ?? pendingFontCheck.available;
      const nextMissing = json.missing ?? pendingFontCheck.missing;
      setPendingFontCheck((prev) =>
        prev ? { ...prev, available: nextAvailable, missing: nextMissing } : null
      );
      const installedText =
        json.installedFamilies && json.installedFamilies.length > 0
          ? `Установлены шрифты: ${json.installedFamilies.join(", ")}`
          : "Шрифты загружены";
      const rejectedText =
        json.rejected && json.rejected.length > 0 ? ` (пропущено: ${json.rejected.join("; ")})` : "";
      setFontUploadSuccess(`${installedText}${rejectedText}`);
    } catch (err) {
      setFontUploadError(err instanceof Error ? err.message : "Не удалось загрузить шрифты");
    } finally {
      setUploadingFonts(false);
    }
  };

  const handleFile = async (file: File, opts?: { skipFontCheck?: boolean; withAi?: boolean }) => {
    // Never queue a file while the available modes and model are still unknown.
    if (loading || checkingFonts || !ai.caps || (opts?.withAi && !canReflowAll)) return;
    setError(null);
    setFontUploadError(null);
    setFontUploadSuccess(null);
    const lower = file.name.toLowerCase();
    if (!lower.endsWith(".pptx") && !lower.endsWith(".pdf")) {
      setError("Поддерживаются презентации .pptx и .pdf");
      return;
    }
    if (file.size > 200 * 1024 * 1024) {
      setError("Максимальный размер файла — 200 МБ");
      return;
    }

    const pdf = lower.endsWith(".pdf");
    const prepared = lower.endsWith(".layers.pptx");
    const { caps } = ai;
    const chosen = opts?.withAi ? "transform" : choice;
    const mode = chosen ?? (pdf ? "exact" : recommendedMode);
    if (mode === "exact" && !pdf && !caps.exactAvailable) {
      setError("Точная копия недоступна. Выберите другой способ импорта.");
      return;
    }
    const useAi = !prepared && mode === "transform" && (opts?.withAi || aiOn) && ai.ready;
    const wantExact = mode === "exact" || generateExactToo || pdf || (useAi && aiUseVision);

    if (!prepared && lower.endsWith(".pptx") && wantExact && caps.exactAvailable && !opts?.skipFontCheck) {
      fontCheck.current = new AbortController();
      const { signal } = fontCheck.current;
      setCheckingFonts(true);
      try {
        const fonts = await extractPptxFontFamilies(file);
        if (signal.aborted) return;
        if (fonts.length > 0) {
          const res = await fetch("/api/studio/fonts/check", {
            signal,
            method: "POST",
            headers: { "Content-Type": "application/json", ...authHeaders },
            body: JSON.stringify({ fonts })
          });
          if (res.ok) {
            const checked = (await res.json()) as {
              ok?: boolean;
              available?: string[];
              missing?: string[];
            };
            if (signal.aborted) return;
            if (checked.ok && Array.isArray(checked.missing) && checked.missing.length > 0) {
              setPendingFontCheck({
                file,
                allFonts: fonts,
                available: checked.available ?? [],
                missing: checked.missing
              });
              setDeckTitle(file.name.replace(/\.(?:layers\.)?(pptx|pdf)$/i, "").slice(0, 100));
              return;
            }
          }
        }
      } catch {
        // Proceed smoothly if pre-check network fails
      } finally {
        if (!signal.aborted) {
          fontCheck.current = null;
          setCheckingFonts(false);
        }
      }
      if (signal.aborted) return;
    }

    setPendingFontCheck(null);
    setSourceFile(file);
    // Consent applies to one upload, even if it fails and the picker reappears.
    setAiOn(false);
    if (!opts?.withAi) setDeckTitle(file.name.replace(/\.(?:layers\.)?(pptx|pdf)$/i, "").slice(0, 100));
    setLoading(true);
    setUploadProgress(0);
    setAiWarning(null);
    setAiAppliedInfo(null);
    setPreviewMissingFonts([]);
    try {
      const formData = new FormData();
      formData.append("generateExact", String(wantExact));
      if (useAi) {
        if (ai.useTeam) {
          formData.append("aiUseTeamDefault", "true");
        } else {
          formData.append("aiApiKey", ai.config.apiKey.trim());
          formData.append("aiProvider", ai.config.provider);
          if (ai.config.baseUrl.trim()) formData.append("aiBaseUrl", ai.config.baseUrl.trim());
          formData.append("aiModel", ai.config.model.trim());
        }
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
        slides?: PptxPreviewSlide[];
        aiWarning?: string;
        missingFonts?: string[];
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
      setPreviewMissingFonts(Array.isArray(json.missingFonts) ? json.missingFonts : []);
      if (json.aiApplied) {
        setAiAppliedInfo({
          count: json.aiTransformedCount ?? json.slides.length,
          sourceCount: json.sourceSlideCount,
          mediaCount: json.preservedMediaCount,
          notes: json.deckStyleNotes
        });
      }
      if (!opts?.withAi && json.recommendedThemeId && json.recommendedThemeId in MOOD_THEMES) {
        setNewSectionTheme(json.recommendedThemeId);
      }
      if (!newSectionName.trim() && json.suggestedProductName) {
        setNewSectionName(json.suggestedProductName.slice(0, 50));
      }

      const sel: Record<number, boolean> = {};
      const modes: Record<number, PptxImportMode> = {};
      for (const s of json.slides) {
        sel[s.index] = true;
        if (s.canvasSlide.data.pptxRender?.source==="PowerPoint" && prepared) {
          modes[s.index]="canvas";
        } else if (json.aiApplied) {
          modes[s.index] = "transform";
        } else if (pdf) {
          modes[s.index] = mode === "transform" ? "transform" : "exact";
        } else if (mode === "exact" && !s.exactSlide) {
          modes[s.index] = "canvas";
        } else {
          modes[s.index] = mode;
        }
      }
      setIsPdf(pdf);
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
    if (loading || !previewSlides || review.blocked) return;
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
            ? review.substitute(p.canvasSlide)
            : restyle(p.transformSlide);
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

  const modeOf = (p: PptxPreviewSlide) => perSlideMode[p.index] ?? defaultMode;
  const canUse = (p: PptxPreviewSlide, mode: PptxImportMode) =>
    mode === "exact" ? Boolean(p.exactSlide) : mode !== "canvas" || !(aiAppliedInfo || isPdf);
  const plainTransform =
    !aiAppliedInfo && (previewSlides ?? []).some((p) => selectedIds[p.index] && modeOf(p) === "transform");
  // The preview API accepts the original file, not a subset of its slides.
  const canReflowAll = ai.ready && plainTransform && previewSlides?.every(p => selectedIds[p.index] && modeOf(p) === "transform");
  const exactReason = ai.caps?.pdfAvailable
    ? "Для PPTX на этом сервере недоступно. Сохраните файл в PowerPoint как PDF и загрузите его."
    : "На этом сервере недоступно. Обратитесь к администратору.";

  const stylePicker = (
    <div role="group" aria-label="Стиль" className="flex flex-wrap items-center gap-1.5 text-xs text-slate-300">
      <span className="mr-1">Стиль</span>
      {[{ id: "auto", name: "Авто" }, ...enabledPacks, { id: "classic", name: "Классический" }].map((p) => (
        <button
          key={p.id}
          type="button"
          aria-pressed={aiDesign === p.id}
          onClick={() => setAiDesign(p.id)}
          className="min-h-9 px-3 rounded-lg border border-white/10 bg-white/5 text-xs"
        >
          {p.name}
        </button>
      ))}
    </div>
  );

  const targetSectionPicker = !createDeck ? (
    <div className="p-3.5 rounded-xl bg-white/[0.03] border border-white/10 grid grid-cols-1 md:grid-cols-3 gap-2.5">
      <div>
        <label htmlFor="import-target" className="text-xs text-slate-300">Куда импортировать</label>
        <select
          id="import-target"
          value={targetSection}
          onChange={(e) => setTargetSection(e.target.value)}
          className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 min-h-10 text-xs text-white"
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
            <label htmlFor="import-section" className="text-xs text-slate-300">Название нового раздела</label>
            <textarea rows={1}
              id="import-section"
              value={newSectionName}
              onChange={(e) => setNewSectionName(e.target.value)}
              placeholder="Например: Облачный шлюз"
              className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 min-h-10 text-xs text-white"
            />
          </div>
          <div>
            <label htmlFor="import-theme" className="text-xs text-slate-300">Тема раздела</label>
            <select
              id="import-theme"
              value={newSectionTheme}
              onChange={(e) => setNewSectionTheme(e.target.value as ThemeId)}
              className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 min-h-10 text-xs text-white"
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
    <EditorDialog title="Импорт PowerPoint и PDF" close={() => {resetAll(); onClose()}} wide busy={loading || uploadingFonts}
      footer={previewSlides && <>
        {(selectedCount === 0 || review.blocked) && (
          <span id="import-blocked" className="mr-auto text-[13px] text-[#5b556e]">
            {selectedCount === 0 ? "Выберите хотя бы один слайд." : "Ответьте на вопросы под списком слайдов."}
          </span>
        )}
        <button type="button" className="le-button" disabled={loading} onClick={resetAll}>
          Назад
        </button>
        <button
          type="button"
          className="le-button le-play"
          disabled={loading || review.blocked || selectedCount === 0}
          aria-describedby={selectedCount === 0 || review.blocked ? "import-blocked" : undefined}
          onClick={handleConfirmImport}
        >
          {loading ? (uploadProgress !== null ? "Перевёрстываем…" : "Сохраняем…") : "Импортировать (" + selectedCount + ")"}
        </button>
      </>}>
      <div className="le-studio-tool space-y-4">
        {!previewSlides ? (
          pendingFontCheck ? (
            <div className="space-y-4">
              <div
                className={`rounded-2xl border p-4 space-y-2 ${
                  pendingFontCheck.missing.length > 0
                    ? "bg-amber-500/12 border-amber-400/40"
                    : "bg-emerald-500/12 border-emerald-400/40"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {pendingFontCheck.missing.length > 0 ? (
                    <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1 min-w-0">
                    <div className="text-sm font-bold text-white">
                      {pendingFontCheck.missing.length > 0
                        ? `Не хватает шрифтов на сервере для точного рендера (${pendingFontCheck.missing.length})`
                        : "Все шрифты презентации установлены — можно приступать к импорту"}
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {pendingFontCheck.missing.length > 0
                        ? `Файл «${pendingFontCheck.file.name}» использует шрифты, которых сейчас нет на сервере. Без них изображения слайдов отрендерятся со шрифтом-заменителем и вёрстка может съехать. Загрузите недостающие шрифты — они сохранятся на сервере навсегда для всей команды.`
                        : `Все найденные в «${pendingFontCheck.file.name}» шрифты доступны на сервере. После рендера проверьте результат в предпросмотре.`}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {pendingFontCheck.allFonts.map((font) => {
                    const isMissing = pendingFontCheck.missing.includes(font);
                    return (
                      <span
                        key={font}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                          isMissing
                            ? "bg-amber-500/20 border-amber-400/45 text-amber-200"
                            : "bg-emerald-500/15 border-emerald-400/35 text-emerald-200"
                        }`}
                      >
                        <Type className="w-3 h-3" />
                        <span>{font}</span>
                        <span className="opacity-75">{isMissing ? "· Отсутствует" : "✓ Есть"}</span>
                      </span>
                    );
                  })}
                </div>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setFontDragOver(true);
                }}
                onDragLeave={() => setFontDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setFontDragOver(false);
                  if (e.dataTransfer.files?.length) void handleUploadFonts(e.dataTransfer.files);
                }}
                onClick={() => fontInputRef.current?.click()}
                className={`rounded-2xl border-2 border-dashed p-5 text-center cursor-pointer transition ${
                  fontDragOver
                    ? "border-amber-400 bg-amber-500/15"
                    : "border-white/15 bg-white/[0.03] hover:border-white/30"
                }`}
              >
                <input
                  ref={fontInputRef}
                  type="file"
                  multiple
                  accept=".ttf,.otf,.ttc,.zip"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) void handleUploadFonts(e.target.files);
                    e.target.value = "";
                  }}
                />
                {uploadingFonts ? (
                  <div className="flex items-center justify-center gap-2 text-xs font-semibold text-amber-300">
                    <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
                    <span>Устанавливаем шрифты на сервер…</span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <Upload className="w-6 h-6 text-amber-300 mx-auto" />
                    <div className="text-xs font-semibold text-white">
                      Перетащите файлы шрифтов сюда или нажмите для выбора
                    </div>
                    <div className="text-xs text-slate-400">
                      Поддерживаются .ttf, .otf, .ttc и .zip-архивы (можно выбрать сразу все начертания, до 25 МБ)
                    </div>
                  </div>
                )}
              </div>

              {fontUploadSuccess && (
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-200">
                  {fontUploadSuccess}
                </div>
              )}
              {fontUploadError && (
                <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200">
                  {fontUploadError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setAiOn(false);
                    setPendingFontCheck(null);
                    setFontUploadError(null);
                    setFontUploadSuccess(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-white/8 text-slate-200 hover:bg-white/15"
                >
                  Отмена
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  {pendingFontCheck.missing.length > 0 ? (
                    <>
                      <button
                        type="button"
                        disabled={loading || uploadingFonts}
                        onClick={() => void handleFile(pendingFontCheck.file, { skipFontCheck: true })}
                        className="px-4 py-2 rounded-xl text-xs font-semibold bg-white/8 text-slate-300 hover:bg-white/15 disabled:opacity-40"
                      >
                        Продолжить без этих шрифтов
                      </button>
                      <button
                        type="button"
                        disabled={uploadingFonts}
                        onClick={() => fontInputRef.current?.click()}
                        className="px-4 py-2 rounded-xl text-xs font-bold aurora-accent-gradient text-slate-950 inline-flex items-center gap-1.5"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Выбрать файлы шрифтов</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={loading || uploadingFonts}
                      onClick={() => void handleFile(pendingFontCheck.file, { skipFontCheck: true })}
                      className="px-5 py-2 rounded-xl text-xs font-bold aurora-accent-gradient text-slate-950"
                    >
                      Приступить к импорту
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
          <fieldset disabled={!ai.caps || loading || checkingFonts} className="space-y-3 min-w-0">
            <div role="group" aria-label="Что сделать со слайдами" className="space-y-2">
              <h3 className="text-[15px] font-bold">Что сделать со слайдами</h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {MODE_CARDS.map((card) => {
                  const disabled = card.id === "exact" && !exactAvailable;
                  // Until the server has answered, the recommendation is unknown and nothing is preselected.
                  const selected = defaultMode === card.id && Boolean(ai.caps || choice);
                  const badge =
                    ai.caps && card.id === recommendedMode
                      ? card.id === "exact"
                        ? "Рекомендуем"
                        : "Рекомендуем для PPTX"
                      : undefined;
                  return (
                    <button
                      key={card.id}
                      type="button"
                      disabled={disabled || loading || checkingFonts}
                      aria-pressed={selected}
                      onClick={() => {
                        if (card.id !== "transform") setAiOn(false);
                        setChoice(card.id);
                      }}
                      className={
                        "relative flex flex-col gap-1 p-2.5 rounded-xl border text-left " +
                        (disabled
                          ? "bg-white! border-[#e4e2ed]! opacity-100! cursor-not-allowed!"
                          : selected
                            ? "bg-[#f4efff]! border-[#5b36df]! ring-1 ring-[#5b36df]"
                            : "bg-white! border-[#d8d4e6]! hover:border-[#856ae4]!")
                      }
                    >
                      {selected && (
                        <span className="absolute top-1.5 right-1.5 grid place-items-center w-5 h-5 rounded-full bg-[#5b36df]">
                          <Check aria-hidden="true" className="w-3.5 h-3.5" color="#fff" strokeWidth={3} />
                        </span>
                      )}
                      <ModeArt id={card.id} dim={disabled} />
                      <strong className={"text-sm leading-snug " + (disabled ? "text-[#6b667a]" : "text-[#28223d]")}>{card.title}</strong>
                      <span className={"text-xs leading-snug " + (disabled ? "text-[#6b667a]" : "text-[#5b556e]")}>
                        {disabled ? exactReason : card.desc}
                      </span>
                      {badge && (
                        <span className="mt-auto self-start px-2 rounded-full border border-[#d9d0ff] bg-white text-xs text-[#5435c6]">
                          {badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {defaultMode === "transform" && (
              // Touching these settings is a choice: without it the panel would close while a key is being entered.
              <div className="space-y-1.5 rounded-xl border border-white/10 px-3 py-2" onClick={() => setChoice("transform")}>
                {stylePicker}
                {ai.ready ? (
                  <>
                    <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
                      <input type="checkbox" checked={aiOn} onChange={(e) => setAiOn(e.target.checked)} />
                      <span>
                        <span className="block text-white">Подобрать макеты с ИИ</span>
                        {`Если включить ИИ, модель ${ai.model} получит тексты и заметки${aiUseVision ? ", а также изображения" : ""} всех слайдов.`}
                      </span>
                    </label>
                    {aiOn && (
                      <details className="text-xs text-slate-300">
                        <summary className="cursor-pointer py-1.5">Настройки ИИ</summary>
                        <div className="space-y-2 pt-1">
                          <label className="block">
                            Что изменить на слайдах
                            <textarea
                              rows={2}
                              value={aiCustomPrompt}
                              onChange={(e) => setAiCustomPrompt(e.target.value)}
                              placeholder="Например, оставь по три тезиса, остальные детали вынеси в заметки"
                              className="block w-full mt-1 rounded-lg border px-2.5 py-1.5 text-xs"
                            />
                          </label>
                          <label className="flex items-center gap-2 min-h-9 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={aiUseVision}
                              onChange={(e) => setAiUseVision(e.target.checked)}
                            />
                            Показать модели изображения слайдов
                          </label>
                          <label className="flex items-center gap-2 min-h-9 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={aiRestructureSlides}
                              onChange={(e) => setAiRestructureSlides(e.target.checked)}
                            />
                            Разрешить объединять и разбивать слайды
                          </label>
                        </div>
                      </details>
                    )}
                  </>
                ) : (
                  ai.caps && (
                    <p className="text-xs text-slate-300">
                      Без ИИ тексты встанут в макеты по порядку. Проверьте слайды перед импортом.
                    </p>
                  )
                )}
                <AiConnection ai={ai} authHeaders={authHeaders} />
              </div>
            )}

            {defaultMode==="canvas" && <details className="rounded-xl border border-white/10 p-3 space-y-1 text-xs text-slate-300">
              <summary className="cursor-pointer min-h-6 text-white">Точное оформление из PowerPoint</summary>
              <p>В Windows с установленным PowerPoint скачайте скрипт, запустите в PowerShell и выберите свой PPTX.
                Загрузите созданную рядом копию <b>*.layers.pptx</b>. Исходный файл останется без изменений.</p>
              <a className="inline-block text-amber-300 hover:underline" download="Prepare-CueStage.ps1"
                href={new URL("../utils/Prepare-CueStage.ps1",import.meta.url).href}>Скачать скрипт подготовки слоёв</a>
              <p>Для обычного PPTX можно добавить снимки PNG при проверке слайдов. Выполняйте скрипт только с доверенными файлами.</p>
            </details>}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={handleDrop}
              className={`rounded-2xl border-2 border-dashed p-4 text-center transition ${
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
              {!ai.caps ? <p role="status">Проверяем доступные способы импорта…</p> : loading || checkingFonts ? (
                <div className="flex flex-col items-center gap-2 text-amber-300">
                  <Loader2 className="w-8 h-8 animate-spin motion-reduce:animate-none" />
                  <div className="text-sm font-semibold">
                    {checkingFonts
                      ? "Проверяем файл…"
                      : uploadProgress !== null && uploadProgress < 100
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
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-3">
                  <FileUp aria-hidden="true" className="w-7 h-7 text-amber-300" />
                  <div className="text-left">
                    <div className="text-sm font-semibold text-white">Перетащите файл .pptx или .pdf сюда</div>
                    <div className="text-xs text-slate-400">До 200 МБ</div>
                  </div>
                  <button type="button" onClick={() => inputRef.current?.click()} className="le-button le-play">
                    Выбрать файл
                  </button>
                </div>
              )}
            </div>
            {exactAvailable && defaultMode !== "exact" && (
              <label className="flex items-center gap-2 min-h-9 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateExactToo}
                  onChange={(e) => setGenerateExactToo(e.target.checked)}
                />
                Также подготовить копии в виде картинок
              </label>
            )}
          </fieldset>
          )
        ) : (
          <fieldset disabled={loading} className="space-y-4 min-w-0">
            {createDeck && <label className="block text-sm">
              Название презентации в Studio
              <textarea rows={1} className="block w-full mt-2 p-3 rounded-xl border border-white/15" value={deckTitle} maxLength={100}
                onChange={e => setDeckTitle(e.target.value)} />
              <small>Доступ будет только у вас. Поделиться можно в редакторе.</small>
            </label>}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
              <div className="min-w-0">
                <h3 className="text-[15px] font-bold break-words">{sourceFile?.name}</h3>
                <p className="text-xs text-slate-300">
                  Слайдов: {previewSlides.length} · выбрано: {selectedCount}
                </p>
              </div>
              {selectedCount < previewSlides.length && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(Object.fromEntries(previewSlides.map((p) => [p.index, true])))}
                  className="le-link min-h-9"
                >
                  Выбрать все
                </button>
              )}
            </div>

            {previewMissingFonts.length > 0 && (
              <div className={notice + " flex flex-wrap items-center justify-between gap-2"}>
                <span className="min-w-0 basis-64 grow">
                  При рендере изображений отсутствовали шрифты ({previewMissingFonts.join(", ")}). Начертание могло измениться.
                </span>
                {sourceFile && (
                  <button
                    type="button"
                    className="le-button"
                    onClick={() => {
                      const missing = previewMissingFonts;
                      resetAll();
                      setPendingFontCheck({ file: sourceFile, allFonts: missing, available: [], missing });
                    }}
                  >
                    Добавить шрифты
                  </button>
                )}
              </div>
            )}
            {aiWarning && <p className={notice}>{aiWarning}</p>}
            {aiAppliedInfo && (
              <p className="text-xs text-slate-300">
                {aiAppliedInfo.sourceCount && aiAppliedInfo.sourceCount !== aiAppliedInfo.count
                  ? `ИИ переверстал презентацию. Было слайдов: ${aiAppliedInfo.sourceCount}, стало: ${aiAppliedInfo.count}.`
                  : "ИИ переверстал презентацию."}
                {aiAppliedInfo.notes && " " + aiAppliedInfo.notes}
              </p>
            )}

            <div role="group" aria-label="Для всех слайдов" className="flex flex-wrap items-center gap-1.5 text-xs text-slate-300">
              <span className="mr-1">Для всех слайдов</span>
              {MODE_CARDS.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  disabled={!previewSlides.some((p) => canUse(p, card.id))}
                  aria-pressed={previewSlides.every((p) => modeOf(p) === card.id)}
                  onClick={() =>
                    setPerSlideMode(
                      Object.fromEntries(previewSlides.map((p) => [p.index, canUse(p, card.id) ? card.id : modeOf(p)]))
                    )
                  }
                  className="min-h-9 px-3 rounded-lg border border-white/10 bg-white/5 text-xs"
                >
                  {card.title}
                </button>
              ))}
            </div>
            {isPdf && choice === null && previewSlides.every((p) => modeOf(p) === "exact") && (
              <p className="text-xs text-slate-300">PDF оставлен как есть. Переверстать его можно кнопкой выше.</p>
            )}
            {plainTransform && (
              <div className="space-y-2">
                {stylePicker}
                <div className="flex flex-wrap items-center gap-x-3 text-xs text-slate-300">
                  <span>Макеты подобраны без ИИ.</span>
                  {ai.ready && sourceFile && !sourceFile.name.toLowerCase().endsWith(".layers.pptx") && (
                    <>
                      <button
                        type="button"
                        className="le-link min-h-9"
                        disabled={!canReflowAll}
                        onClick={() => void handleFile(sourceFile, { skipFontCheck: true, withAi: true })}
                      >
                        Переверстать с ИИ
                      </button>
                      <span>{canReflowAll
                        ? `Модель ${ai.model} получит тексты и заметки${aiUseVision ? ", а также изображения" : ""} всех слайдов.`
                        : "Для ИИ выберите все слайды и укажите для всех «Переверстать в стиль команды»."}</span>
                    </>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {previewSlides.map((p) => {
                const checked = Boolean(selectedIds[p.index]);
                const mode = modeOf(p);
                const pack = mode === "transform" ? restyle(p.transformSlide).design : undefined;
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
                      aria-pressed={checked} className="flex items-start gap-2.5 min-h-9 text-left min-w-0 grow basis-48 bg-transparent!"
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
                          {pack && (
                            <span className="text-xs px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 shrink-0">
                              {catalog.packs.find((pk) => pk.id === pack)?.name ?? pack}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 truncate">
                          {p.speakerNotes
                            ? `Суфлёр: ${p.speakerNotes.slice(0, 75)}`
                            : `Объектов: ${p.canvasSlide.data.elements.length}`}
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
                      className="min-h-9 max-w-full rounded-lg border px-2.5 py-1.5 text-xs"
                    >
                      <option value="exact" disabled={!p.exactSlide}>
                        Оставить как есть{p.exactSlide ? "" : " (нет картинки слайда)"}
                      </option>
                      <option value="transform">
                        Макет «{SLIDE_ARCHETYPES.find((a) => a.layout === p.transformSlide.layout)?.label ?? "Слайд"}»
                      </option>
                      <option value="canvas" disabled={!canUse(p, "canvas")}>
                        Объекты ({p.canvasSlide.data.elements.length})
                      </option>
                    </select>
                    {checked && mode === "canvas" && (
                      <PptxCanvasReview preview={p} authHeaders={authHeaders} substitute={review.substitute}
                        onRepair={change => setPreviewSlides(prev => prev?.map(item =>
                          item.index === p.index ? change(item) : item) ?? null)} />
                    )}
                  </div>
                );
              })}
            </div>

            {review.controls}
            {targetSectionPicker}

          </fieldset>
        )}

        {error && (
          <div role="alert" className="text-xs">
            {error}
          </div>
        )}
      </div>
    </EditorDialog>
  );
}

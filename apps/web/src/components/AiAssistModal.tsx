import { EditorDialog } from "../local/EditorDialog";
import { useEffect, useState } from "react";
import type { Product, Slide } from "@annual/shared";
import {
  CheckSquare,
  Loader2,
  Plus,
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

interface AiAssistModalProps {
  open: boolean;
  currentSlide: Slide | null;
  products: Product[];
  activeProductId: string | null;
  deckTitle: string;
  authHeaders: Record<string, string>;
  onClose: () => void;
  onApplySlide: (updated: Slide) => void;
  onInsertSlides: (payload: { productId: string | null; slides: Slide[] }) => void;
}

const IMPROVE_CHIPS = [
  "Сделать тезисы короче и выразительнее",
  "Написать живой текст для суфлёра спикера",
  "Усилить заголовки и деловой тон",
  "Упростить формулировки для экрана Zoom"
];

const GENERATE_EXAMPLE =
  "Подготовь 3 слайда про запуск новой облачной платформы: 1) ключевые метрики роста (+42% SLA, 99.98% аптайм, 1.2 млн пользователей), 2) 4 главных преимущества для клиентов, 3) дорожная карта на следующие 3 квартала.";

function previewSlideHeadline(slide: Slide): string {
  if (slide.layout === "quote") return `«${slide.data.quote.slice(0, 60)}»`;
  if ("headline" in slide.data && slide.data.headline) return slide.data.headline;
  return slide.layout;
}

export function AiAssistModal({
  open,
  currentSlide,
  products,
  activeProductId,
  deckTitle,
  authHeaders,
  onClose,
  onApplySlide,
  onInsertSlides
}: AiAssistModalProps) {
  const { catalog } = useTeam();
  const enabledPacks = catalog.packs.filter((p) => catalog.enabledPackIds.includes(p.id));
  const [aiConfig, setAiConfig] = useState<AiStoredConfig>(() => loadStoredAiConfig());
  const [tab, setTab] = useState<"improve" | "generate">(() =>
    currentSlide ? "improve" : "generate"
  );
  const [improvePrompt, setImprovePrompt] = useState(IMPROVE_CHIPS[0]);
  const [generatePrompt, setGeneratePrompt] = useState("");
  const [preferredDesign, setPreferredDesign] = useState<string>("auto");
  const [targetProductId, setTargetProductId] = useState<string>(activeProductId || "__general__");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summaryMsg, setSummaryMsg] = useState<string | null>(null);
  const [generatedSlides, setGeneratedSlides] = useState<Slide[] | null>(null);
  const [selectedGenIds, setSelectedGenIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    setAiConfig(loadStoredAiConfig());
    setTab(currentSlide ? "improve" : "generate");
    setTargetProductId(activeProductId || "__general__");
    setError(null);
    setSummaryMsg(null);
  }, [open, currentSlide?.id, activeProductId]);

  if (!open) return null;

  const currentProductName =
    products.find((p) => p.id === (currentSlide?.productId ?? activeProductId))?.name || undefined;

  const readyToRun = aiConfig.apiKey.trim().length >= 6 && Boolean(aiConfig.model.trim());

  const handleImproveSlide = async () => {
    if (!currentSlide) return;
    if (!readyToRun) {
      setError("Сначала вставьте API-ключ, нажмите «Получить модели» и выберите модель.");
      return;
    }
    setLoading(true);
    setError(null);
    setSummaryMsg(null);
    try {
      const resp = await fetch("/api/studio/ai/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          provider: aiConfig.provider,
          apiKey: aiConfig.apiKey.trim(),
          baseUrl: aiConfig.baseUrl.trim() || undefined,
          model: aiConfig.model,
          action: "improve-slide",
          prompt: improvePrompt.trim(),
          currentSlide,
          deckTitle,
          productName: currentProductName
        })
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        slide?: Slide;
        summary?: string;
        error?: string;
      };
      if (!resp.ok || !json.ok || !json.slide) {
        throw new Error(json.error || `Ошибка ИИ (${resp.status})`);
      }
      onApplySlide(json.slide);
      setSummaryMsg(json.summary || "Слайд обновлён с помощью ИИ");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось улучшить слайд");
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateSlides = async () => {
    if (!readyToRun) {
      setError("Сначала вставьте API-ключ, нажмите «Получить модели» и выберите модель.");
      return;
    }
    if (!generatePrompt.trim()) {
      setError("Опишите тему или вставьте текст, из которого нужно собрать слайды.");
      return;
    }
    setLoading(true);
    setError(null);
    setSummaryMsg(null);
    try {
      const resp = await fetch("/api/studio/ai/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          provider: aiConfig.provider,
          apiKey: aiConfig.apiKey.trim(),
          baseUrl: aiConfig.baseUrl.trim() || undefined,
          model: aiConfig.model,
          action: "generate-slides",
          prompt: generatePrompt.trim(),
          preferredDesign,
          deckTitle,
          productName:
            targetProductId === "__general__"
              ? undefined
              : products.find((p) => p.id === targetProductId)?.name
        })
      });
      const json = (await resp.json()) as {
        ok?: boolean;
        slides?: Slide[];
        summary?: string;
        error?: string;
      };
      if (!resp.ok || !json.ok || !Array.isArray(json.slides)) {
        throw new Error(json.error || `Ошибка ИИ (${resp.status})`);
      }
      const sel: Record<string, boolean> = {};
      for (const s of json.slides) sel[s.id] = true;
      setGeneratedSlides(json.slides);
      setSelectedGenIds(sel);
      setSummaryMsg(json.summary || `Создано слайдов: ${json.slides.length}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось сгенерировать слайды");
    } finally {
      setLoading(false);
    }
  };

  const selectedGenerated = (generatedSlides || []).filter((s) => selectedGenIds[s.id]);

  const handleConfirmInsert = () => {
    if (selectedGenerated.length === 0) return;
    const productId = targetProductId === "__general__" ? null : targetProductId;
    const slides = selectedGenerated.map((s) => ({ ...s, productId }));
    onInsertSlides({ productId, slides });
    setGeneratedSlides(null);
    onClose();
  };

  return (
    <EditorDialog title="ИИ-помощник" close={onClose} wide busy={loading}>
      <div className="le-studio-tool space-y-4">
        <AiModelPicker value={aiConfig} onChange={setAiConfig} authHeaders={authHeaders} />

        {/* Mode Tabs */}
        <div className="flex gap-2 border-b border-white/10 pb-2">
          <button
            type="button"
            disabled={!currentSlide}
            onClick={() => {
              setError(null);
              setTab("improve");
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
              tab === "improve"
                ? "aurora-accent-gradient text-slate-950"
                : "bg-white/5 text-slate-300 hover:bg-white/10"
            } disabled:opacity-40 disabled:cursor-not-allowed`}
          >
            Улучшить текущий слайд
          </button>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setTab("generate");
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition ${
              tab === "generate"
                ? "aurora-accent-gradient text-slate-950"
                : "bg-white/5 text-slate-300 hover:bg-white/10"
            }`}
          >
            Сгенерировать новые слайды
          </button>
        </div>

        {tab === "improve" && currentSlide && (
          <div className="space-y-3">
            <div className="text-xs text-slate-300">
              Текущий слайд ·{" "}
              <span className="text-white font-semibold">{previewSlideHeadline(currentSlide)}</span>{" "}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {IMPROVE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setImprovePrompt(chip)}
                  className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] text-slate-200"
                >
                  {chip}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              value={improvePrompt}
              onChange={(e) => setImprovePrompt(e.target.value)}
              placeholder="Что именно улучшить на этом слайде?"
              className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
            />

            <div className="flex justify-end">
              <button
                type="button"
                disabled={loading || !readyToRun}
                onClick={() => void handleImproveSlide()}
                className="px-4 py-2 rounded-xl text-xs font-bold aurora-accent-gradient text-slate-950 disabled:opacity-40 inline-flex items-center gap-1.5"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                <span>Применить ИИ к слайду</span>
              </button>
            </div>
          </div>
        )}

        {tab === "generate" && (
          <div className="space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div>
                <label className="text-[11px] text-slate-400">Куда добавить слайды</label>
                <select
                  value={targetProductId}
                  onChange={(e) => setTargetProductId(e.target.value)}
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-2 text-xs text-white"
                >
                  <option value="__general__" className="bg-[#0B1121]">
                    В общие слайды
                  </option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#0B1121]">
                      {p.code} · {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-slate-400">Стиль оформления</label>
                <select
                  value={preferredDesign}
                  onChange={(e) => setPreferredDesign(e.target.value)}
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-2 text-xs text-white"
                >
                  <option value="auto" className="bg-[#0B1121]">
                    Автоподбор (классика / пакет)
                  </option>
                  <option value="classic" className="bg-[#0B1121]">
                    Классический CueStage
                  </option>
                  {enabledPacks.map((p) => (
                    <option key={p.id} value={p.id} className="bg-[#0B1121]">
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="button"
                  onClick={() => setGeneratePrompt(GENERATE_EXAMPLE)}
                  className="text-xs text-amber-300 hover:underline"
                >
                  Вставить пример промпта
                </button>
              </div>
            </div>

            <textarea
              rows={4}
              value={generatePrompt}
              onChange={(e) => setGeneratePrompt(e.target.value)}
              placeholder="Вставьте заметки, отчёт, цифры или сценарий — ИИ создаст 1–6 нативных слайдов с текстом для суфлёра..."
              className="w-full rounded-xl bg-white/5 border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
            />

            <div className="flex justify-end">
              <button
                type="button"
                disabled={loading || !readyToRun}
                onClick={() => void handleGenerateSlides()}
                className="px-4 py-2 rounded-xl text-xs font-bold aurora-accent-gradient text-slate-950 disabled:opacity-40 inline-flex items-center gap-1.5"
              >
                {loading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Сгенерировать слайды</span>
              </button>
            </div>

            {generatedSlides && generatedSlides.length > 0 && (
              <div className="space-y-2.5 pt-2 border-t border-white/10">
                <div className="text-xs font-semibold text-white">
                  Предпросмотр сгенерированных слайдов ({selectedGenerated.length} /{" "}
                  {generatedSlides.length}):
                </div>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {generatedSlides.map((s, idx) => {
                    const checked = Boolean(selectedGenIds[s.id]);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() =>
                          setSelectedGenIds((prev) => ({ ...prev, [s.id]: !prev[s.id] }))
                        }
                        className={`w-full text-left p-3 rounded-xl border flex items-start gap-2.5 transition ${
                          checked
                            ? "bg-white/[0.06] border-amber-400/35"
                            : "bg-white/[0.02] border-white/10 opacity-55"
                        }`}
                      >
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 uppercase font-bold">
                              {s.layout}
                            </span>
                            {s.design && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200 border border-violet-400/30 font-semibold">
                                {catalog.packs.find((p) => p.id === s.design)?.name ?? s.design}
                              </span>
                            )}
                            <span className="text-xs font-bold text-white truncate">
                              {idx + 1}. {previewSlideHeadline(s)}
                            </span>
                          </div>
                          {s.speakerNotes && (
                            <p className="text-[11px] text-slate-400 mt-1 line-clamp-2">
                              Суфлёр: {s.speakerNotes}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={selectedGenerated.length === 0}
                    onClick={handleConfirmInsert}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-40 inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Добавить в презентацию ({selectedGenerated.length})</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {summaryMsg && (
          <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-200">
            {summaryMsg}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200">
            {error}
          </div>
        )}
      </div>
    </EditorDialog>
  );
}

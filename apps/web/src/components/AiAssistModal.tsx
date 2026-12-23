import { EditorDialog } from "../local/EditorDialog";
import { useEffect, useState, type ReactNode } from "react";
import { SLIDE_ARCHETYPES, type Product, type Slide } from "@annual/shared";
import {
  CheckSquare,
  Loader2,
  Plus,
  Sparkles,
  Square,
  Wand2
} from "lucide-react";
import { AiConnection, aiMissing, useAiSource } from "./AiModelPicker";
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
  return layoutName(slide);
}

function layoutName(slide: Slide): string {
  const kind = slide.layout === "interactive" ? slide.data.interactiveType : undefined;
  return SLIDE_ARCHETYPES.find((a) => a.layout === slide.layout && a.kind === kind)?.label ?? "Слайд";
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
  const ai = useAiSource(open);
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
    setTab(currentSlide ? "improve" : "generate");
    setTargetProductId(activeProductId || "__general__");
    setError(null);
    setSummaryMsg(null);
  }, [open, currentSlide?.id, activeProductId]);

  if (!open) return null;

  const currentProductName =
    products.find((p) => p.id === (currentSlide?.productId ?? activeProductId))?.name || undefined;

  const connection = ai.useTeam
    ? { useTeamDefault: true }
    : {
        provider: ai.config.provider,
        apiKey: ai.config.apiKey.trim(),
        baseUrl: ai.config.baseUrl.trim() || undefined,
        model: ai.config.model
      };
  // The team key is not the author's to fix. An expired Studio session keeps its own message.
  const failure = (status: number, text?: string) =>
    new Error(
      ai.useTeam && /^Ошибка 40[13]/.test(text ?? "")
        ? "ИИ команды отклонил запрос. Сообщите администратору или подключите свой ключ."
        : text || `ИИ не ответил (${status}). Повторите попытку.`
    );
  const prompt = tab === "improve" ? improvePrompt : generatePrompt;
  const missing =
    aiMissing(ai) ??
    (prompt.trim() ? undefined : tab === "improve" ? "Напишите, что изменить на слайде." : "Опишите, о чём слайды.");

  const handleImproveSlide = async () => {
    if (!currentSlide) return;
    setLoading(true);
    setError(null);
    setSummaryMsg(null);
    try {
      const resp = await fetch("/api/studio/ai/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          ...connection,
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
        throw failure(resp.status, json.error);
      }
      onApplySlide(json.slide);
      setSummaryMsg(json.summary || "Слайд обновлён");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось улучшить слайд");
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateSlides = async () => {
    setLoading(true);
    setError(null);
    setSummaryMsg(null);
    try {
      const resp = await fetch("/api/studio/ai/assist", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify({
          ...connection,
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
        throw failure(resp.status, json.error);
      }
      const sel: Record<string, boolean> = {};
      for (const s of json.slides) sel[s.id] = true;
      setGeneratedSlides(json.slides);
      setSelectedGenIds(sel);
      setSummaryMsg(json.summary || `Создано слайдов: ${json.slides.length}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Не удалось создать слайды");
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

  const runButton = (icon: ReactNode, label: string, run: () => Promise<void>) => (
    <div className="flex flex-wrap items-center justify-end gap-3">
      {missing && !loading && (
        <span id="ai-missing" className="text-xs text-slate-300">
          {missing}
        </span>
      )}
      <button
        type="button"
        disabled={loading || Boolean(missing)}
        aria-describedby={missing ? "ai-missing" : undefined}
        onClick={() => void run()}
        className="le-button le-play"
      >
        {loading ? <Loader2 className="animate-spin motion-reduce:animate-none" /> : icon}
        {loading ? "ИИ работает…" : label}
      </button>
    </div>
  );

  return (
    <EditorDialog title="ИИ-помощник" close={onClose} wide busy={loading}>
      <div className="le-studio-tool space-y-4">
        <div className="flex flex-wrap gap-2">
          {(["improve", "generate"] as const).map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              disabled={loading || (id === "improve" && !currentSlide)}
              onClick={() => {
                setError(null);
                setSummaryMsg(null);
                setTab(id);
              }}
              className="le-button"
            >
              {id === "improve" ? "Улучшить текущий слайд" : "Создать новые слайды"}
            </button>
          ))}
        </div>

        {tab === "improve" && currentSlide && (
          <div className="space-y-3">
            <label className="block text-xs text-slate-300">
              Что изменить на слайде «{previewSlideHeadline(currentSlide).replace(/^«|»$/g, "")}»
              <textarea
                rows={3}
                value={improvePrompt}
                onChange={(e) => setImprovePrompt(e.target.value)}
                className="block w-full mt-1.5 rounded-xl border px-3 py-2 text-xs"
              />
            </label>
            <div className="flex flex-wrap gap-1.5">
              {IMPROVE_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  aria-pressed={improvePrompt === chip}
                  onClick={() => setImprovePrompt(chip)}
                  className="min-h-9 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-left text-xs text-slate-200"
                >
                  {chip}
                </button>
              ))}
            </div>
            {runButton(<Wand2 />, "Улучшить слайд", handleImproveSlide)}
          </div>
        )}

        {tab === "generate" && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs text-slate-300">
                <label htmlFor="ai-brief">О чём слайды</label>
                <button
                  type="button"
                  onClick={() => setGeneratePrompt(GENERATE_EXAMPLE)}
                  className="le-link min-h-9"
                >
                  Вставить пример
                </button>
              </div>
              <textarea
                id="ai-brief"
                rows={4}
                value={generatePrompt}
                onChange={(e) => setGeneratePrompt(e.target.value)}
                placeholder="Вставьте заметки, отчёт или цифры. Получится до шести слайдов с текстом для суфлёра"
                className="block w-full rounded-xl border px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs text-slate-300">
              <label className="block">
                Куда добавить
                <select
                  value={targetProductId}
                  onChange={(e) => setTargetProductId(e.target.value)}
                  className="block w-full mt-1 min-h-10 rounded-lg border px-2.5 py-2 text-xs"
                >
                  <option value="__general__">В общие слайды</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                Стиль
                <select
                  value={preferredDesign}
                  onChange={(e) => setPreferredDesign(e.target.value)}
                  className="block w-full mt-1 min-h-10 rounded-lg border px-2.5 py-2 text-xs"
                >
                  <option value="auto">Авто</option>
                  {enabledPacks.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                  <option value="classic">Классический CueStage</option>
                </select>
              </label>
            </div>
            {runButton(<Sparkles />, "Создать слайды", handleGenerateSlides)}

            {generatedSlides && generatedSlides.length > 0 && (
              <div className="space-y-2.5 pt-2 border-t border-white/10">
                <div className="text-xs font-semibold text-white">
                  Выбрано слайдов: {selectedGenerated.length} из {generatedSlides.length}
                </div>
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {generatedSlides.map((s, idx) => {
                    const checked = Boolean(selectedGenIds[s.id]);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        aria-pressed={checked}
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
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                              {layoutName(s)}
                            </span>
                            {s.design && (
                              <span className="text-xs px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-200">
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
                    className="le-button le-play"
                  >
                    <Plus />
                    Добавить ({selectedGenerated.length})
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {summaryMsg && (
          <div role="status" className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs text-emerald-200">
            {summaryMsg}
          </div>
        )}

        {error && (
          <p role="alert" className="text-xs">
            {error}
          </p>
        )}

        <AiConnection ai={ai} authHeaders={authHeaders} />
      </div>
    </EditorDialog>
  );
}

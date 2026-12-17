import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  BG_STYLE_OPTIONS,
  MOOD_THEME_LIST,
  MOOD_THEMES,
  QUICK_ACCENT_COLORS,
  createDefaultSlide,
  getSlideMaxStep,
  resolveMoodTheme,
  type BgStyle,
  type PollConfig,
  type PresentationSnapshot,
  type Product,
  type PublicPresentationConfig,
  type QuizConfig,
  type Slide,
  type SlideLayout,
  type ThemeId
} from "@annual/shared";
import { ArrowDown, ArrowUp, Check, Copy, Plus, Radio, Save, Trash2 } from "lucide-react";
import { connectPresentationSocket } from "../app/socketClient";
import { ArchetypePickerModal } from "../components/ArchetypePickerModal";
import { SlideEditorPanel } from "../components/SlideEditorPanel";
import { StageCanvas } from "../design-system/StageCanvas";
import { SlideRenderer } from "../slides/SlideRenderer";
import { loadDeckConfig, usePresentationStore } from "../store/presentationStore";

interface StudioApiResponse {
  speaker: { id: string; name: string; role: string; token: string; productIds: string[] };
  products: Product[];
  slidesByProduct: Record<string, Slide[]>;
  polls: Record<string, PollConfig>;
  quizzes: Record<string, QuizConfig>;
}

function slideShortTitle(slide: Slide): string {
  if (slide.layout === "chapter") return slide.data.milestone || "Заставка";
  if (slide.layout === "quote") return `«${slide.data.quote.slice(0, 28)}…»`;
  if ("headline" in slide.data && slide.data.headline) return slide.data.headline;
  return slide.layout;
}

export function SpeakerStudio() {
  const { token } = useParams<{ token: string }>();
  const deck = usePresentationStore((s) => s.deck);
  const snapshot = usePresentationStore((s) => s.snapshot);

  const [studioData, setStudioData] = useState<StudioApiResponse | null>(null);
  const [activeProductId, setActiveProductId] = useState<string>("");
  const [draftProduct, setDraftProduct] = useState<Product | null>(null);
  const [draftSlides, setDraftSlides] = useState<Slide[]>([]);
  const [draftPolls, setDraftPolls] = useState<Record<string, PollConfig>>({});
  const [draftQuizzes, setDraftQuizzes] = useState<Record<string, QuizConfig>>({});
  const [selectedSlideIdx, setSelectedSlideIdx] = useState(0);
  const [previewStep, setPreviewStep] = useState(0);

  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showPicker, setShowPicker] = useState(false);

  useEffect(() => {
    loadDeckConfig().catch(() => {});
    if (!token) return;
    const disconnect = connectPresentationSocket({ role: "speaker", token });

    fetch(`/api/speaker/${token}/studio`)
      .then(async (r) => {
        if (!r.ok) {
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          throw new Error(j.error || "Ошибка доступа");
        }
        return (await r.json()) as StudioApiResponse;
      })
      .then((data) => {
        setStudioData(data);
        setDraftPolls(data.polls);
        setDraftQuizzes(data.quizzes);
        const firstProd = data.products[0];
        if (firstProd) {
          setActiveProductId(firstProd.id);
          setDraftProduct(JSON.parse(JSON.stringify(firstProd)) as Product);
          setDraftSlides(JSON.parse(JSON.stringify(data.slidesByProduct[firstProd.id] || [])) as Slide[]);
          setSelectedSlideIdx(0);
        }
      })
      .catch((err) => setErrorMsg(err instanceof Error ? err.message : "Ошибка загрузки"));

    return disconnect;
  }, [token]);

  const switchProduct = (prodId: string) => {
    if (!studioData) return;
    const prod = studioData.products.find((p) => p.id === prodId);
    if (!prod) return;
    setActiveProductId(prodId);
    setDraftProduct(JSON.parse(JSON.stringify(prod)) as Product);
    setDraftSlides(JSON.parse(JSON.stringify(studioData.slidesByProduct[prodId] || [])) as Slide[]);
    setSelectedSlideIdx(0);
    setDirty(false);
    setStatusMsg(null);
  };

  const selectedSlide = draftSlides[selectedSlideIdx];
  const maxStep = getSlideMaxStep(selectedSlide);

  useEffect(() => {
    setPreviewStep(0);
  }, [selectedSlideIdx, selectedSlide?.id]);

  const previewDeck: PublicPresentationConfig | null = useMemo(() => {
    if (!deck || !draftProduct) return null;
    return {
      ...deck,
      products: deck.products.map((p) => (p.id === draftProduct.id ? draftProduct : p)),
      polls: { ...deck.polls, ...draftPolls },
      quizzes: { ...deck.quizzes, ...draftQuizzes }
    };
  }, [deck, draftProduct, draftPolls, draftQuizzes]);

  const previewSnapshot: PresentationSnapshot | null = useMemo(() => {
    if (!snapshot) return null;
    const polls = { ...snapshot.interactive.polls };
    for (const [pid, pcfg] of Object.entries(draftPolls)) {
      if (!polls[pid]) {
        polls[pid] = { id: pid, phase: "idle", counts: new Array(pcfg.options.length).fill(0), totalVotes: 0 };
      }
    }
    const quizzes = { ...snapshot.interactive.quizzes };
    for (const [qid, qcfg] of Object.entries(draftQuizzes)) {
      if (!quizzes[qid]) {
        quizzes[qid] = { id: qid, phase: "idle", startedAt: null, endsAt: null, counts: new Array(qcfg.options.length).fill(0), totalAnswers: 0 };
      }
    }
    return {
      ...snapshot,
      curtainOpen: true,
      currentStepIndex: previewStep,
      interactive: { ...snapshot.interactive, polls, quizzes }
    };
  }, [snapshot, draftPolls, draftQuizzes, previewStep]);

  const moveSlide = (from: number, to: number) => {
    if (to < 0 || to >= draftSlides.length) return;
    setDraftSlides((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setSelectedSlideIdx(to);
    setDirty(true);
  };

  const duplicateSlide = (idx: number) => {
    const src = draftSlides[idx];
    if (!src) return;
    const copy = JSON.parse(JSON.stringify(src)) as Slide;
    copy.id = `${src.id}-copy-${Math.random().toString(36).slice(2, 5)}`;
    setDraftSlides((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, copy);
      return next;
    });
    setSelectedSlideIdx(idx + 1);
    setDirty(true);
  };

  const deleteSlide = (idx: number) => {
    if (draftSlides.length <= 1) return;
    setDraftSlides((prev) => prev.filter((_, i) => i !== idx));
    setSelectedSlideIdx((prev) => Math.max(0, Math.min(prev, draftSlides.length - 2)));
    setDirty(true);
  };

  const addSlide = (layout: SlideLayout, kind?: "poll" | "quiz") => {
    if (!draftProduct) return;
    const { slide, newPoll, newQuiz } = createDefaultSlide(draftProduct.id, layout, kind);
    if (newPoll) setDraftPolls((prev) => ({ ...prev, [newPoll.id]: newPoll }));
    if (newQuiz) setDraftQuizzes((prev) => ({ ...prev, [newQuiz.id]: newQuiz }));
    setDraftSlides((prev) => [...prev, slide]);
    setSelectedSlideIdx(draftSlides.length);
    setShowPicker(false);
    setDirty(true);
  };

  const handleSave = async () => {
    if (!token || !draftProduct) return;
    setSaving(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const res = await fetch(`/api/speaker/${token}/product/${draftProduct.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draftProduct.name,
          tagline: draftProduct.tagline,
          themeId: draftProduct.themeId,
          accentOverride: draftProduct.accentOverride ?? "",
          bgStyle: draftProduct.bgStyle ?? "",
          slotDurationSec: draftProduct.slotDurationSec,
          theme: draftProduct.theme,
          slides: draftSlides,
          polls: draftPolls,
          quizzes: draftQuizzes
        })
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Не удалось сохранить");
      }

      setStudioData((prev) =>
        prev
          ? {
              ...prev,
              products: prev.products.map((p) => (p.id === draftProduct.id ? draftProduct : p)),
              slidesByProduct: { ...prev.slidesByProduct, [draftProduct.id]: draftSlides },
              polls: draftPolls,
              quizzes: draftQuizzes
            }
          : prev
      );
      setDirty(false);
      setStatusMsg("Сохранено и синхронизировано с эфиром!");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Ошибка сохранения");
    } finally {
      setSaving(false);
    }
  };

  if (errorMsg && !studioData) {
    return (
      <div className="min-h-screen aurora-bg flex items-center justify-center p-6">
        <div className="aurora-card p-6 max-w-md text-center space-y-2">
          <h1 className="text-lg font-bold text-rose-300">Ошибка доступа</h1>
          <p className="text-sm text-slate-300">{errorMsg}</p>
        </div>
      </div>
    );
  }

  if (!studioData || !draftProduct || !previewDeck || !previewSnapshot) {
    return (
      <div className="min-h-screen aurora-bg flex items-center justify-center text-slate-300 text-sm">
        Загрузка конструктора презентации...
      </div>
    );
  }

  const authHeaders = { "x-speaker-token": token || "" };

  return (
    <div className="min-h-screen aurora-bg text-slate-50 p-4 space-y-4">
      <header className="aurora-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center bg-white/5 border border-white/10 rounded-xl p-1">
            <span className="px-3 py-1 rounded-lg text-xs font-bold aurora-accent-gradient text-slate-950">
              Конструктор слайдов
            </span>
            <Link
              to={`/speaker/${token}`}
              className="px-3 py-1 rounded-lg text-xs font-medium text-slate-300 hover:text-white inline-flex items-center gap-1.5"
            >
              <Radio className="w-3.5 h-3.5" /> Пульт эфира
            </Link>
          </div>

          {studioData.products.length > 1 && (
            <select
              value={activeProductId}
              onChange={(e) => switchProduct(e.target.value)}
              className="rounded-lg bg-white/5 border border-white/15 px-3 py-1.5 text-xs text-white"
            >
              {studioData.products.map((p) => (
                <option key={p.id} value={p.id} className="bg-[#0B1121]">
                  {p.code} · {p.name}
                </option>
              ))}
            </select>
          )}

          <span className="text-xs text-slate-400">
            Раздел: <strong className="text-white">{draftProduct.code} {draftProduct.name}</strong>
          </span>
        </div>

        <div className="flex items-center gap-3">
          {statusMsg && <span className="text-xs text-emerald-300">{statusMsg}</span>}
          {errorMsg && <span className="text-xs text-rose-300">{errorMsg}</span>}
          {dirty && <span className="text-xs text-amber-300">Есть несохранённые правки</span>}

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold aurora-accent-gradient text-slate-950 hover:opacity-95 disabled:opacity-50 transition"
          >
            {dirty ? <Save className="w-4 h-4" /> : <Check className="w-4 h-4" />}
            {saving ? "Сохранение..." : "Сохранить слайды"}
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <aside className="lg:col-span-3 space-y-4">
          <div className="aurora-card p-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
              Настройки и тема раздела
            </div>
            <div>
              <label className="text-[11px] text-slate-400">Название</label>
              <input
                type="text"
                value={draftProduct.name}
                onChange={(e) => {
                  setDraftProduct({ ...draftProduct, name: e.target.value });
                  setDirty(true);
                }}
                className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400">Слоган</label>
              <input
                type="text"
                value={draftProduct.tagline}
                onChange={(e) => {
                  setDraftProduct({ ...draftProduct, tagline: e.target.value });
                  setDirty(true);
                }}
                className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1.5">Тема настроения (12 палитр)</label>
              <div className="grid grid-cols-2 gap-1.5 max-h-[200px] overflow-y-auto pr-0.5">
                {MOOD_THEME_LIST.map((mood) => {
                  const active = (draftProduct.themeId || "aurora-gold") === mood.id;
                  return (
                    <button
                      key={mood.id}
                      type="button"
                      onClick={() => {
                        const m = MOOD_THEMES[mood.id as ThemeId];
                        setDraftProduct({
                          ...draftProduct,
                          themeId: mood.id,
                          theme: {
                            accent: m.accent,
                            accentText: m.accentText,
                            accentSoft: m.accentSoft,
                            accentBorder: m.accentBorder,
                            accentGlow: m.accentGlow,
                            accentGlowStrong: m.accentGlowStrong
                          }
                        });
                        setDirty(true);
                      }}
                      className={`p-2 rounded-lg border text-left text-[11px] flex items-center gap-2 transition ${
                        active
                          ? "border-amber-400 bg-amber-500/15 text-white font-semibold"
                          : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/30"
                        style={{ backgroundColor: mood.bg, boxShadow: `inset 0 0 0 4px ${mood.accent}` }}
                      />
                      <span className="truncate">{mood.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 mr-1">Акцент:</span>
                {QUICK_ACCENT_COLORS.slice(0, 7).map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    title={hex}
                    onClick={() => {
                      setDraftProduct({ ...draftProduct, accentOverride: hex });
                      setDirty(true);
                    }}
                    className={`w-4 h-4 rounded-full border transition ${
                      draftProduct.accentOverride?.toLowerCase() === hex.toLowerCase()
                        ? "border-white scale-110 ring-1 ring-white/60"
                        : "border-white/25 hover:scale-110"
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
                <input
                  type="color"
                  title="Свой цвет акцента"
                  value={
                    draftProduct.accentOverride ||
                    resolveMoodTheme(draftProduct.themeId, draftProduct.theme).accent
                  }
                  onChange={(e) => {
                    setDraftProduct({ ...draftProduct, accentOverride: e.target.value });
                    setDirty(true);
                  }}
                  className="w-5 h-5 rounded bg-transparent border border-white/20 cursor-pointer p-0"
                />
                {draftProduct.accentOverride && (
                  <button
                    type="button"
                    onClick={() => {
                      setDraftProduct({ ...draftProduct, accentOverride: undefined });
                      setDirty(true);
                    }}
                    className="text-[10px] text-slate-400 hover:text-white underline ml-auto"
                  >
                    Сброс
                  </button>
                )}
              </div>

              <div>
                <span className="text-[11px] text-slate-400 block mb-1">Фон раздела</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {BG_STYLE_OPTIONS.map((b) => {
                    const active = (draftProduct.bgStyle || "glow") === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setDraftProduct({ ...draftProduct, bgStyle: b.id as BgStyle });
                          setDirty(true);
                        }}
                        className={`px-2 py-1.5 rounded-lg border text-[11px] text-left transition ${
                          active
                            ? "border-amber-400 bg-amber-500/15 text-white font-semibold"
                            : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                        }`}
                      >
                        {b.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <div className="aurora-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                Слайды ({draftSlides.length})
              </span>
              <button
                type="button"
                onClick={() => setShowPicker(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold aurora-accent-gradient text-slate-950"
              >
                <Plus className="w-3.5 h-3.5" /> Добавить
              </button>
            </div>

            <div className="space-y-1.5 max-h-[400px] overflow-y-auto pr-1">
              {draftSlides.map((s, idx) => {
                const active = idx === selectedSlideIdx;
                return (
                  <div
                    key={s.id}
                    className={`p-2.5 rounded-xl border transition flex items-center justify-between gap-2 ${
                      active ? "bg-amber-500/18 border-amber-400" : "aurora-card-subtle hover:bg-white/5"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedSlideIdx(idx)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="text-xs font-semibold text-white truncate">
                        {idx + 1}. {slideShortTitle(s)}
                      </div>
                      <div className="text-[10px] text-slate-400 uppercase">{s.layout}</div>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveSlide(idx, idx - 1)}
                        className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === draftSlides.length - 1}
                        onClick={() => moveSlide(idx, idx + 1)}
                        className="p-1 text-slate-400 hover:text-white disabled:opacity-25"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => duplicateSlide(idx)}
                        className="p-1 text-slate-400 hover:text-white"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={draftSlides.length <= 1}
                        onClick={() => deleteSlide(idx)}
                        className="p-1 text-slate-400 hover:text-rose-300 disabled:opacity-25"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>

        <section className="lg:col-span-9 space-y-4">
          <div className="aurora-card overflow-hidden">
            <StageCanvas
              deck={previewDeck}
              snapshot={previewSnapshot}
              overrideSlide={selectedSlide}
              overrideStepIndex={previewStep}
              enableCurtain={false}
            >
              <SlideRenderer
                deck={previewDeck}
                snapshot={previewSnapshot}
                overrideSlide={selectedSlide}
                overrideStepIndex={previewStep}
              />
            </StageCanvas>
          </div>

          {maxStep > 0 && (
            <div className="aurora-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-amber-300">
                Предпросмотр микро-шагов:
              </span>
              <div className="flex items-center gap-1.5">
                {Array.from({ length: maxStep + 1 }, (_, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setPreviewStep(i)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition ${
                      previewStep === i
                        ? "aurora-accent-gradient text-slate-950"
                        : "bg-white/5 border border-white/15 text-slate-300 hover:text-white"
                    }`}
                  >
                    {i === 0 ? "Обзор" : `Шаг ${i}`}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedSlide && (
            <SlideEditorPanel
              slide={selectedSlide}
              authHeaders={authHeaders}
              polls={draftPolls}
              quizzes={draftQuizzes}
              onChangeSlide={(updater) => {
                setDraftSlides((prev) => prev.map((s, idx) => (idx === selectedSlideIdx ? updater(s) : s)));
                setDirty(true);
                setStatusMsg(null);
              }}
              onChangePoll={(pollId, updater) => {
                setDraftPolls((prev) => ({ ...prev, [pollId]: updater(prev[pollId]) }));
                setDirty(true);
              }}
              onChangeQuiz={(quizId, updater) => {
                setDraftQuizzes((prev) => ({ ...prev, [quizId]: updater(prev[quizId]) }));
                setDirty(true);
              }}
            />
          )}
        </section>
      </div>

      <ArchetypePickerModal
        open={showPicker}
        onClose={() => setShowPicker(false)}
        onPick={addSlide}
      />
    </div>
  );
}

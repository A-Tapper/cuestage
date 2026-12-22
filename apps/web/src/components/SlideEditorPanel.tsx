import { CanvasCells, CanvasProperties, applyCanvasStyle } from "./CanvasProperties";
import { patchCanvasText } from "../slides/layouts/CanvasText";
import { useState } from "react";
import { hasAppearanceOverride, slidePicture, stageAppearance } from "../design-system/stageAppearance";
import { TransitionEditor } from "./TransitionEditor";
import type { TransitionTime } from "@annual/shared";
import { confirmSlotReset, restyle } from "../local/StylePicker";
import { ActivityStyleEditor } from "./ActivityStyleEditor";
import { BackgroundImageEditor } from "./BackgroundImageEditor";
import { usesHandoff } from "../handoff/HandoffSlide";
import { activeOriginal, OriginalFields, originalValues } from "../local/OriginalPicker";
import {ChartPaste} from "../local/ChartPaste";
import {
  ALL_QUIZ_GROUPS_ID,
  SLIDE_ARCHETYPES,
  BG_STYLE_OPTIONS,
  DESIGN_PACKS,
  MOOD_THEME_LIST,
  QUICK_ACCENT_COLORS,
  getQuizGroupMeta,
  getQuizGroupsFromDeck,
  getQuizQuestionPosition,
  getSlideGuardrailWarnings,
  quizGroupIdForTitle,
  type BgStyle,
  type CanvasElement,
  type PollConfig,
  type Product,
  type QuizConfig,
  type Slide,
  type ThemeId
} from "@annual/shared";
import { AlertTriangle, Copy, Eye, EyeOff, ImagePlus, Maximize2, Plus, Trash2 } from "lucide-react";
import { ImageUploader } from "./ImageUploader";

const HTML_TEMPLATES: Array<{ label: string; scripts?: boolean; html: string }> = [
  {
    label: "KPI-карточка",
    html: `<div style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 20% 20%,#1e1b4b,#050814);font-family:system-ui,sans-serif;color:#fff;"><div style="text-align:center;padding:48px 64px;border:1px solid rgba(255,255,255,.15);border-radius:28px;background:rgba(255,255,255,.04);"><div style="font-size:18px;letter-spacing:.18em;color:#a78bfa;text-transform:uppercase;">Рост за год</div><div style="font-size:96px;font-weight:900;line-height:1.05;margin:12px 0;">+142%</div><div style="font-size:20px;color:#cbd5e1;">Выручка ключевых направлений</div></div></div>`
  },
  {
    label: "Неоновый баннер",
    html: `<div style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:linear-gradient(135deg,#0f172a,#312e81,#0f172a);font-family:system-ui,sans-serif;color:#fff;text-align:center;padding:40px;"><div style="font-size:64px;font-weight:900;background:linear-gradient(90deg,#fbbf24,#f472b6,#60a5fa);-webkit-background-clip:text;color:transparent;">ИТОГИ ГОДА 2026</div><div style="font-size:24px;color:#e2e8f0;margin-top:16px;max-width:720px;">Главные запуски, цифры и планы на следующий год</div></div>`
  },
  {
    label: "Живой счётчик JS",
    scripts: true,
    html: `<style>body{margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#090d1f;color:#fff;font-family:system-ui,sans-serif;}#n{font-size:112px;font-weight:900;color:#fbbf24;}</style><div id="n">0</div><div style="font-size:22px;color:#94a3b8;">Запущено релизов</div><script>let v=0,t=128;const el=document.getElementById('n');const id=setInterval(()=>{v+=Math.ceil((t-v)/10);el.textContent=v;if(v>=t)clearInterval(id);},35);</script>`
  }
];

function HtmlCodeEditor({
  label,
  value,
  allowScripts,
  placeholder,
  rows = 5,
  onChangeValue,
  onChangeAllowScripts
}: {
  label: string;
  value: string;
  allowScripts: boolean;
  placeholder?: string;
  rows?: number;
  onChangeValue: (val: string) => void;
  onChangeAllowScripts: (val: boolean) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-[11px] text-slate-300">{label}</label>
        <label className="inline-flex items-center gap-1.5 text-[11px] text-amber-300 cursor-pointer">
          <input
            type="checkbox"
            checked={allowScripts}
            onChange={(e) => onChangeAllowScripts(e.target.checked)}
          />
          <span>Разрешить JS</span>
        </label>
      </div>
      <div className="flex flex-wrap gap-1">
        {HTML_TEMPLATES.map((tpl) => (
          <button
            key={tpl.label}
            type="button"
            onClick={() => {
              onChangeValue(tpl.html);
              if (tpl.scripts) onChangeAllowScripts(true);
            }}
            className="px-2 py-0.5 rounded bg-white/5 border border-white/15 text-[10px] text-slate-300 hover:text-white hover:bg-white/10"
          >
            + {tpl.label}
          </button>
        ))}
      </div>
      <textarea
        rows={rows}
        value={value}
        onChange={(e) => onChangeValue(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs font-mono text-slate-100"
      />
    </div>
  );
}

function ScreenElementToggle({
  toggleKey,
  label,
  active,
  accent = false,
  onClick
}: {
  toggleKey: string;
  label: string;
  active: boolean;
  accent?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-toggle-key={toggleKey}
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
        active
          ? accent
            ? "aurora-accent-gradient text-slate-950 border-transparent"
            : "bg-emerald-500/20 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/30"
          : "bg-white/[0.04] border-white/15 text-slate-400 hover:text-slate-200 hover:bg-white/10"
      }`}
    >
      {accent ? (
        <Maximize2 className="w-3 h-3" />
      ) : active ? (
        <Eye className="w-3 h-3" />
      ) : (
        <EyeOff className="w-3 h-3 opacity-70" />
      )}
      <span>{label}</span>
    </button>
  );
}

interface SlideEditorPanelProps {
  deckTransition?: TransitionTime;
  onSeparate: () => void;
  onCopyStyle: (ids:Set<string>) => void;
  product?: Product;
  slide: Slide;
  allSlides?: Slide[];
  authHeaders: Record<string, string>;
  polls: Record<string, PollConfig>;
  quizzes: Record<string, QuizConfig>;
  selectedCanvasElementId?: string | null;
  onSelectCanvasElement?: (id: string | null) => void;
  onChangeSlide: (updater: (slide: Slide) => Slide) => void;
  onChangePoll: (pollId: string, updater: (poll: PollConfig) => PollConfig) => void;
  onChangeQuiz: (quizId: string, updater: (quiz: QuizConfig) => QuizConfig) => void;
}

export function SlideEditorPanel({
  deckTransition,
  onSeparate,
  onCopyStyle,
  slide,
  product,
  allSlides = [],
  authHeaders,
  polls,
  quizzes,
  selectedCanvasElementId,
  onSelectCanvasElement,
  onChangeSlide,
  onChangePoll,
  onChangeQuiz
}: SlideEditorPanelProps) {
  const [openBentoMedia, setOpenBentoMedia] = useState<Record<number, boolean>>({});
  const [activeTab, setActiveTab] = useState<"content" | "appearance" | "notes">("content");
  const linked = slide.layout === "interactive" && slide.data.interactiveType !== "quiz-results" &&
    allSlides.some(other => other.layout === "interactive" && other.id !== slide.id &&
      other.data.interactiveType === slide.data.interactiveType && other.data.interactiveId === slide.data.interactiveId);
  const handoff = usesHandoff(slide);
  const isPack = handoff || (slide.layout === "interactive" && Boolean(slide.design));
  const appearance = stageAppearance(slide, product);
  const picture = slidePicture(slide);
  const hasSpeakerNotes = Boolean(slide.speakerNotes.trim());
  const warnings = getSlideGuardrailWarnings(slide);
  const original = activeOriginal(slide);
  const uploadOriginalSlotImage = async (file: File): Promise<string> => {
    const formData = new FormData();
    formData.append("file", file, file.name);
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(authHeaders)) {
      if (k.toLowerCase() !== "content-type") headers[k] = v;
    }
    const res = await fetch("/api/uploads", {
      method: "POST",
      headers,
      body: formData
    });
    const json = (await res.json()) as { url?: string; error?: string };
    if (!res.ok || !json.url) throw new Error(json.error || "Ошибка загрузки файла");
    return json.url;
  };

  return (
    <div className="cs-properties aurora-card p-5 space-y-4">
      {linked && <div className="cs-tip">Этот вопрос используется на нескольких слайдах. Изменения затронут их все.
        <button className="cs-action" onClick={onSeparate}>Сделать независимым</button></div>}
      {warnings.length > 0 && (
        <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 space-y-1">
          {warnings.map((w, i) => (
            <div key={i} className="flex items-start gap-2 text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
              <span>{w}</span>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
        <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
          {SLIDE_ARCHETYPES.find(a=>a.layout===slide.layout && (slide.layout!=="interactive" || slide.data.interactiveType===a.kind))?.label || "Содержимое слайда"}
        </span>
        <div className="le-editor-tabs" role="tablist" aria-label="Разделы редактора слайда">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "content"}
            onClick={() => setActiveTab("content")}
          >
            Контент
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "appearance"}
            onClick={() => setActiveTab("appearance")}
          >
            Оформление
            {hasAppearanceOverride(slide) && <i aria-hidden="true" />}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "notes"}
            onClick={() => setActiveTab("notes")}
          >
            Суфлёр
            {hasSpeakerNotes && <i aria-hidden="true" />}
          </button>
        </div>
      </div>

      {activeTab === "appearance" && (
        <div className="space-y-4 py-1" role="tabpanel" aria-label="Оформление слайда">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 block">
              <span className="text-xs text-slate-300">Тема слайда</span>
              <select
                title="Тема слайда"
                value={isPack ? "pack" : slide.themeOverride || ""}
                onChange={(e) => {
                  const val = e.target.value as ThemeId | "";
                  if (isPack && original && slide.layout === "hero" && slide.data.templateValues && !confirmSlotReset()) return;
                  onChangeSlide((s) => ({
                    ...(isPack ? restyle(s, {}) : s),
                    themeOverride: val || undefined
                  }));
                }}
                className="w-full rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
              >
                {isPack && <option value="pack" disabled>{DESIGN_PACKS.find(p => p.id === slide.design)?.name ?? "Стиль из набора"}</option>}
                <option value="">Как у раздела</option>
                <optgroup label="Классические темы">
                  {MOOD_THEME_LIST.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.polarity === "light" ? "Светлая" : "Тёмная"})
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>

            {picture ? null : handoff ? (
              <p className="text-xs text-slate-400 self-center">
                Картинку можно добавить к текущей теме. Для настройки акцента выберите классическую тему.
              </p>
            ) : <label className="space-y-1 block">
              <span className="text-xs text-slate-300">Эффект фона</span>
              <select
                title="Фон слайда"
                value={slide.bgStyle || ""}
                onChange={(e) => {
                  const val = e.target.value as BgStyle | "";
                  onChangeSlide((s) => ({ ...s, bgStyle: val || undefined }));
                }}
                className="w-full rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
              >
                <option value="">{slide.layout === "interactive" ? "Авто" : "Фон: как у раздела"}</option>
                {BG_STYLE_OPTIONS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </label>}
          </div>

          <TransitionEditor scope="slide" value={slide.transitionMs} inherited={deckTransition}
            change={transitionMs => onChangeSlide(s => ({ ...s, transitionMs }))}/>
          {slide.layout === "interactive" ? (
            <ActivityStyleEditor key={slide.id} slide={slide} color={appearance.swatch} ink={appearance.theme.text} allSlides={allSlides}
              polls={polls} quizzes={quizzes} authHeaders={authHeaders} change={onChangeSlide} copy={onCopyStyle} />
          ) : (
            <BackgroundImageEditor slide={slide} authHeaders={authHeaders}
              onChange={backgroundImage => onChangeSlide(s => ({ ...s, backgroundImage }))} />
          )}
          {!handoff && <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-white/10">
            <span className="text-xs text-slate-400">Акцент слайда</span>
            <div className="flex items-center gap-1.5">
              {QUICK_ACCENT_COLORS.slice(0, 8).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  onClick={() => onChangeSlide((s) => ({ ...s, accentOverride: hex }))}
                  className={`w-5 h-5 rounded-full border transition ${
                    slide.accentOverride?.toLowerCase() === hex.toLowerCase()
                      ? "border-white scale-110 ring-2 ring-white/60"
                      : "border-white/25 hover:scale-110"
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            <input
              type="color"
              title="Произвольный цвет акцента слайда"
              value={appearance.liveAccent === false ? "#5848c3" : appearance.theme.accent}
              onChange={(e) => {
                const accentOverride = e.currentTarget.value;
                onChangeSlide((s) => ({ ...s, accentOverride }));
              }}
              className="w-7 h-6 rounded bg-transparent border border-white/20 cursor-pointer p-0"
            />
            {slide.accentOverride && (
              <button
                type="button"
                onClick={() => onChangeSlide((s) => ({ ...s, accentOverride: undefined }))}
                className="text-xs text-slate-400 hover:text-white underline"
              >
                Сбросить
              </button>
            )}
          </div>}
          <p className="text-[11px] text-slate-400">
            Эти настройки переопределяют оформление только для текущего слайда. Чтобы изменить стиль всего раздела или презентации, нажмите кнопку «Стиль» вверху.
          </p>
        </div>
      )}

      {activeTab === "notes" && (
        <div className="space-y-2.5 py-1" role="tabpanel" aria-label="Заметки спикера">
          <label className="text-xs font-semibold text-amber-300 block">
            Заметки спикера (суфлёр)
          </label>
          <textarea
            rows={8}
            value={slide.speakerNotes}
            onChange={(e) => onChangeSlide((s) => ({ ...s, speakerNotes: e.target.value }))}
            placeholder="Подсказки, которые увидите только вы в пульте во время эфира..."
            className="w-full rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-sm text-slate-100 leading-relaxed focus:outline-none focus:border-amber-400"
          />
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Используйте «Шаги предпросмотра» под экраном выше, чтобы проверить прожектор, наезд камеры (Zoom/Pan) и переключение «Было ↔ Стало».
          </p>
        </div>
      )}

      <div hidden={activeTab !== "content"} role="tabpanel" aria-label="Контент слайда">
        <div className="space-y-3.5">

          {slide.layout === "anchor" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-300">Надзаголовок (eyebrow)</label>
                  <input
                    type="text"
                    value={slide.data.eyebrow || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "anchor" ? { ...s, data: { ...s.data, eyebrow: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300">Гигантская цифра / факт</label>
                  <input
                    type="text"
                    value={slide.data.bigValue}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "anchor" ? { ...s, data: { ...s.data, bigValue: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs font-bold text-amber-300"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-300">Заголовок</label>
                <input
                  type="text"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "anchor" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-300">Подпись</label>
                <textarea
                  rows={2}
                  value={slide.data.subtext || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "anchor" ? { ...s, data: { ...s.data, subtext: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
            </>
          )}

          {slide.layout === "bento" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-300">Заголовок</label>
                  <input
                    type="text"
                    value={slide.data.headline}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "bento" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300">Подзаголовок</label>
                  <input
                    type="text"
                    value={slide.data.subtitle || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "bento" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={slide.data.spotlightSteps !== false}
                      onChange={(e) =>
                        onChangeSlide((s) =>
                          s.layout === "bento"
                            ? {
                                ...s,
                                data: {
                                  ...s.data,
                                  spotlightSteps: e.target.checked,
                                  revealImagesOnFocus: e.target.checked ? s.data.revealImagesOnFocus : false
                                }
                              }
                            : s
                        )
                      }
                    />
                    <span>Пошаговый прожектор по карточкам (Spotlight)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">Блоки ({slide.data.items.length}/8)</span>
                    {slide.data.items.length < 8 && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeSlide((s) =>
                            s.layout === "bento"
                              ? {
                                  ...s,
                                  data: {
                                    ...s.data,
                                    items: [
                                      ...s.data.items,
                                      { tag: `0${s.data.items.length + 1}`, title: "Новая карточка", value: "100%", detail: "Описание" }
                                    ]
                                  }
                                }
                              : s
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25"
                      >
                        <Plus className="w-3 h-3" /> Добавить блок
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pl-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(slide.data.revealImagesOnFocus)}
                      onChange={(e) =>
                        onChangeSlide((s) =>
                          s.layout === "bento"
                            ? {
                                ...s,
                                data: {
                                  ...s.data,
                                  spotlightSteps: e.target.checked ? true : s.data.spotlightSteps,
                                  revealImagesOnFocus: e.target.checked
                                }
                              }
                            : s
                        )
                      }
                    />
                    <span>Показывать картинки только при выделении (по шагам)</span>
                  </label>
                  {slide.data.revealImagesOnFocus && (
                    <label className="inline-flex items-center gap-2 text-xs text-amber-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={slide.data.revealAllAtEnd !== false}
                        onChange={(e) =>
                          onChangeSlide((s) =>
                            s.layout === "bento"
                              ? { ...s, data: { ...s.data, revealAllAtEnd: e.target.checked } }
                              : s
                          )
                        }
                      />
                      <span>В конце показать всю сетку с картинками</span>
                    </label>
                  )}
                </div>
              </div>
              <div className="space-y-2.5">
                {slide.data.items.map((item, idx) => {
                  const mediaOpen = Boolean(item.imageUrl) || Boolean(openBentoMedia[idx]);
                  return (
                  <div key={idx} className="aurora-card-subtle p-2.5 space-y-1.5 relative">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={item.tag || ""}
                        placeholder="Метка"
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "bento") return s;
                            const items = [...s.data.items];
                            items[idx] = { ...items[idx], tag: e.target.value };
                            return { ...s, data: { ...s.data, items } };
                          })
                        }
                        className="w-16 rounded bg-white/5 border border-white/15 px-2 py-1 text-[11px] text-amber-300"
                      />
                      <input
                        type="text"
                        value={item.value || ""}
                        placeholder="Цифра"
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "bento") return s;
                            const items = [...s.data.items];
                            items[idx] = { ...items[idx], value: e.target.value };
                            return { ...s, data: { ...s.data, items } };
                          })
                        }
                        className="flex-1 rounded bg-white/5 border border-white/15 px-2 py-1 text-[11px] font-bold text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setOpenBentoMedia((prev) => ({ ...prev, [idx]: !mediaOpen }))}
                        className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition ${
                          mediaOpen
                            ? "bg-amber-500/20 border-amber-400/40 text-amber-200"
                            : "bg-white/5 border-white/15 text-slate-300 hover:text-white"
                        }`}
                      >
                        <ImagePlus className="w-3 h-3" />
                        <span>{item.imageUrl ? "Картинка" : "+ Картинка / GIF"}</span>
                      </button>
                      {slide.data.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeSlide((s) =>
                              s.layout === "bento"
                                ? { ...s, data: { ...s.data, items: s.data.items.filter((_, i) => i !== idx) } }
                                : s
                            )
                          }
                          className="p-1 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={item.title}
                      placeholder="Заголовок карточки"
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "bento") return s;
                          const items = [...s.data.items];
                          items[idx] = { ...items[idx], title: e.target.value };
                          return { ...s, data: { ...s.data, items } };
                        })
                      }
                      className="w-full rounded bg-white/5 border border-white/15 px-2 py-1 text-xs font-semibold text-white"
                    />
                    <textarea
                      rows={2}
                      value={item.detail}
                      placeholder="Детали (можно с переносом строки)"
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "bento") return s;
                          const items = [...s.data.items];
                          items[idx] = { ...items[idx], detail: e.target.value };
                          return { ...s, data: { ...s.data, items } };
                        })
                      }
                      className="w-full rounded bg-white/5 border border-white/15 px-2 py-1 text-[11px] text-slate-300"
                    />
                    {mediaOpen && (
                      <div className="pt-1.5 border-t border-white/10">
                        <ImageUploader
                          label={`Картинка / GIF для плашки #${idx + 1} (опционально)`}
                          imageUrl={item.imageUrl}
                          imageFit={item.imageFit ?? "contain"}
                          mediaStyle={item.mediaStyle}
                          showFitToggle
                          authHeaders={authHeaders}
                          onChangeMediaStyle={(style) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "bento") return s;
                              const items = [...s.data.items];
                              items[idx] = { ...items[idx], mediaStyle: style };
                              return { ...s, data: { ...s.data, items } };
                            })
                          }
                          onChangeUrl={(url) => {
                            if (!url) {
                              setOpenBentoMedia((prev) => ({ ...prev, [idx]: false }));
                            }
                            onChangeSlide((s) => {
                              if (s.layout !== "bento") return s;
                              const items = [...s.data.items];
                              items[idx] = {
                                ...items[idx],
                                imageUrl: url,
                                imageFit: url ? (items[idx].imageFit ?? "contain") : undefined
                              };
                              return { ...s, data: { ...s.data, items } };
                            });
                          }}
                          onChangeFit={(fit) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "bento") return s;
                              const items = [...s.data.items];
                              items[idx] = { ...items[idx], imageFit: fit };
                              return { ...s, data: { ...s.data, items } };
                            })
                          }
                        />
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
            </>
          )}

          {slide.layout === "chapter" && (
            <>
              <div>
                <label className="text-xs text-slate-300">Главная веха года (пусто — скрыть блок)</label>
                <textarea
                  rows={2}
                  value={slide.data.milestone}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chapter" ? { ...s, data: { ...s.data, milestone: e.target.value } } : s
                    )
                  }
                  placeholder="Оставьте пустым, чтобы скрыть"
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-300">Статус (опционально)</label>
                <input
                  type="text"
                  value={slide.data.statusLabel || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chapter" ? { ...s, data: { ...s.data, statusLabel: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <ImageUploader
                imageUrl={slide.data.imageUrl}
                imageFit={slide.data.imageFit}
                showFitToggle
                authHeaders={authHeaders}
                onChangeUrl={(url) =>
                  onChangeSlide((s) =>
                    s.layout === "chapter" ? { ...s, data: { ...s.data, imageUrl: url } } : s
                  )
                }
                onChangeFit={(fit) =>
                  onChangeSlide((s) =>
                    s.layout === "chapter" ? { ...s, data: { ...s.data, imageFit: fit } } : s
                  )
                }
              />
            </>
          )}

          {slide.layout === "media" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-300">Заголовок</label>
                  <input
                    type="text"
                    value={slide.data.headline}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "media" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300">Метка сверху</label>
                  <input
                    type="text"
                    value={slide.data.tag || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "media" ? { ...s, data: { ...s.data, tag: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <ImageUploader
                imageUrl={slide.data.imageUrl}
                imageFit={slide.data.imageFit}
                mediaStyle={slide.data.mediaStyle}
                acceptVideo
                showFitToggle
                authHeaders={authHeaders}
                onChangeMediaStyle={(style) =>
                  onChangeSlide((s) =>
                    s.layout === "media" ? { ...s, data: { ...s.data, mediaStyle: style } } : s
                  )
                }
                onChangeUrl={(url) =>
                  onChangeSlide((s) =>
                    s.layout === "media" ? { ...s, data: { ...s.data, imageUrl: url } } : s
                  )
                }
                onChangeFit={(fit) =>
                  onChangeSlide((s) =>
                    s.layout === "media" ? { ...s, data: { ...s.data, imageFit: fit } } : s
                  )
                }
              />
              <div>
                <label className="text-xs text-slate-300">Подпись под картинкой</label>
                <input
                  type="text"
                  value={slide.data.caption || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "media" ? { ...s, data: { ...s.data, caption: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>

              {/* Zoom / Pan Focus Points */}
              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-amber-300">
                    Точки наезда камеры (Zoom / Pan)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSlide((s) =>
                        s.layout === "media"
                          ? {
                              ...s,
                              data: {
                                ...s.data,
                                focusPoints: [
                                  ...(s.data.focusPoints ?? []),
                                  { label: "Фокус на детали", caption: "", x: 50, y: 50, scale: 1.8 }
                                ]
                              }
                            }
                          : s
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] text-amber-300 hover:text-amber-200"
                  >
                    <Plus className="w-3 h-3" /> Добавить точку зума
                  </button>
                </div>
                {(slide.data.focusPoints ?? []).map((fp, idx) => (
                  <div key={idx} className="aurora-card-subtle p-2.5 grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={fp.label}
                      placeholder="Название"
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "media") return s;
                          const fps = [...(s.data.focusPoints ?? [])];
                          fps[idx] = { ...fps[idx], label: e.target.value };
                          return { ...s, data: { ...s.data, focusPoints: fps } };
                        })
                      }
                      className="col-span-5 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={fp.x}
                      title="X %"
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "media") return s;
                          const fps = [...(s.data.focusPoints ?? [])];
                          fps[idx] = { ...fps[idx], x: Number(e.target.value) };
                          return { ...s, data: { ...s.data, focusPoints: fps } };
                        })
                      }
                      className="col-span-2 rounded bg-white/5 border border-white/15 px-1.5 py-1 text-xs text-white"
                    />
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={fp.y}
                      title="Y %"
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "media") return s;
                          const fps = [...(s.data.focusPoints ?? [])];
                          fps[idx] = { ...fps[idx], y: Number(e.target.value) };
                          return { ...s, data: { ...s.data, focusPoints: fps } };
                        })
                      }
                      className="col-span-2 rounded bg-white/5 border border-white/15 px-1.5 py-1 text-xs text-white"
                    />
                    <input
                      type="number"
                      step={0.2}
                      min={1.2}
                      max={3}
                      value={fp.scale}
                      title="Масштаб"
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "media") return s;
                          const fps = [...(s.data.focusPoints ?? [])];
                          fps[idx] = { ...fps[idx], scale: Number(e.target.value) };
                          return { ...s, data: { ...s.data, focusPoints: fps } };
                        })
                      }
                      className="col-span-2 rounded bg-white/5 border border-white/15 px-1.5 py-1 text-xs text-amber-300"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onChangeSlide((s) =>
                          s.layout === "media"
                            ? {
                                ...s,
                                data: {
                                  ...s.data,
                                  focusPoints: (s.data.focusPoints ?? []).filter((_, i) => i !== idx)
                                }
                              }
                            : s
                        )
                      }
                      className="col-span-1 text-slate-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {slide.layout === "sandbox" && (() => {
            const isFullBleed = Boolean(slide.data.fullBleed);
            const showHeader = slide.data.showHeader ?? !isFullBleed;
            const showFooter = slide.data.showFooter ?? !isFullBleed;
            const showFrame = slide.data.showFrame ?? !isFullBleed;
            const showHeadline = slide.data.showHeadline ?? !isFullBleed;
            const showCaption = slide.data.showCaption ?? !isFullBleed;
            const showContent = slide.data.showContent !== false;

            const patchSandbox = (patch: Partial<Extract<Slide, { layout: "sandbox" }>["data"]>) =>
              onChangeSlide((s) =>
                s.layout === "sandbox" ? { ...s, data: { ...s.data, ...patch } } : s
              );

            return (
              <>
                <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                      Режим экрана
                    </span>
                    <ScreenElementToggle
                      toggleKey="fullBleed"
                      label="Во весь экран"
                      active={isFullBleed}
                      accent
                      onClick={() => {
                        const next = !isFullBleed;
                        patchSandbox({
                          fullBleed: next,
                          showHeader: !next,
                          showFooter: !next,
                          showFrame: !next,
                          showHeadline: !next,
                          showCaption: !next
                        });
                      }}
                    />
                  </div>
                  <details className="le-screen-details">
                    <summary>
                      Элементы экрана ({[showHeader, showFooter, showFrame, showHeadline, showContent, showCaption].filter(Boolean).length} из 6 включено)
                    </summary>
                    <div className="flex flex-wrap gap-1.5">
                      <ScreenElementToggle
                        toggleKey="showHeader"
                        label="Шапка"
                        active={showHeader}
                        onClick={() => patchSandbox({ showHeader: !showHeader })}
                      />
                      <ScreenElementToggle
                        toggleKey="showFooter"
                        label="Прогресс"
                        active={showFooter}
                        onClick={() => patchSandbox({ showFooter: !showFooter })}
                      />
                      <ScreenElementToggle
                        toggleKey="showFrame"
                        label="Рамка"
                        active={showFrame}
                        onClick={() => patchSandbox({ showFrame: !showFrame })}
                      />
                      <ScreenElementToggle
                        toggleKey="showHeadline"
                        label="Заголовок"
                        active={showHeadline}
                        onClick={() => patchSandbox({ showHeadline: !showHeadline })}
                      />
                      <ScreenElementToggle
                        toggleKey="showContent"
                        label="Контент"
                        active={showContent}
                        onClick={() => patchSandbox({ showContent: !showContent })}
                      />
                      <ScreenElementToggle
                        toggleKey="showCaption"
                        label="Подпись"
                        active={showCaption}
                        onClick={() => patchSandbox({ showCaption: !showCaption })}
                      />
                    </div>
                  </details>
                </div>

                <div className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-9">
                    <label className="text-xs text-slate-300">Заголовок (опционально)</label>
                    <input
                      type="text"
                      value={slide.data.headline || ""}
                      onChange={(e) => patchSandbox({ headline: e.target.value })}
                      className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                    />
                  </div>
                  <div className="col-span-3">
                    <label className="text-xs text-slate-300 block">Фон цвет</label>
                    <div className="flex items-center gap-1.5 mt-1">
                      <input
                        type="color"
                        value={slide.data.backgroundColor || "#050814"}
                        onChange={(e) => patchSandbox({ backgroundColor: e.target.value })}
                        className="w-7 h-7 rounded bg-transparent border border-white/20 cursor-pointer p-0"
                      />
                      {slide.data.backgroundColor && (
                        <button
                          type="button"
                          onClick={() => patchSandbox({ backgroundColor: undefined })}
                          className="text-[10px] text-slate-400 hover:text-white underline"
                        >
                          Сброс
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ["html", "HTML-блок"],
                      ["video", "Зацикленное видео"],
                      ["image", "Картинка / Мем"],
                      ["embed", "Iframe (Figma / Дашборд)"]
                    ] as const
                  ).map(([m, lbl]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => patchSandbox({ mode: m })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                        slide.data.mode === m
                          ? "aurora-accent-gradient text-slate-950 border-transparent"
                          : "bg-white/5 border-white/15 text-slate-300"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>

                {(slide.data.mode === "video" || slide.data.mode === "image") && (
                  <ImageUploader
                    acceptVideo={slide.data.mode === "video"}
                    label={slide.data.mode === "video" ? "Видеофайл (MP4 / WebM)" : "Картинка или мем"}
                    imageUrl={slide.data.mediaUrl}
                    imageFit={slide.data.imageFit}
                    mediaStyle={slide.data.mediaStyle}
                    videoOptions={slide.data.videoOptions}
                    showFitToggle
                    authHeaders={authHeaders}
                    onChangeUrl={(url) => patchSandbox({ mediaUrl: url })}
                    onChangeFit={(fit) => patchSandbox({ imageFit: fit })}
                    onChangeMediaStyle={(style) => patchSandbox({ mediaStyle: style })}
                    onChangeVideoOptions={(opts) => patchSandbox({ videoOptions: opts })}
                  />
                )}

                {slide.data.mode === "embed" && (
                  <div>
                    <label className="text-xs text-slate-300">URL для iframe</label>
                    <input
                      type="url"
                      value={slide.data.embedUrl || ""}
                      onChange={(e) => patchSandbox({ embedUrl: e.target.value })}
                      placeholder="https://www.figma.com/embed?..."
                      className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                    />
                  </div>
                )}

                {slide.data.mode === "html" && (
                  <HtmlCodeEditor
                    label="HTML-код (рендерится изолированно)"
                    value={slide.data.htmlCode || ""}
                    allowScripts={Boolean(slide.data.allowScripts)}
                    onChangeValue={(val) => patchSandbox({ htmlCode: val })}
                    onChangeAllowScripts={(val) => patchSandbox({ allowScripts: val })}
                  />
                )}

                <div>
                  <label className="text-xs text-slate-300">Подпись снизу</label>
                  <input
                    type="text"
                    value={slide.data.caption || ""}
                    onChange={(e) => patchSandbox({ caption: e.target.value })}
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
              </>
            );
          })()}

          {slide.layout === "showcase" && (
            <>
              <div>
                <label className="text-xs text-slate-300">Заголовок</label>
                <input
                  type="text"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "showcase" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-300">Тезисы (по одному на строку)</label>
                <textarea
                  rows={3}
                  value={slide.data.features.join("\n")}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "showcase"
                        ? { ...s, data: { ...s.data, features: e.target.value.split("\n") } }
                        : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(slide.data.progressiveSteps)}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "showcase"
                        ? { ...s, data: { ...s.data, progressiveSteps: e.target.checked } }
                        : s
                    )
                  }
                />
                <span>Пошаговый фокус по тезисам</span>
              </label>
              <div>
                <label className="text-xs text-slate-300">Результат / Эффект</label>
                <textarea
                  rows={2}
                  value={slide.data.impact || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "showcase" ? { ...s, data: { ...s.data, impact: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <ImageUploader
                imageUrl={slide.data.imageUrl}
                imageFit={slide.data.imageFit}
                mediaStyle={slide.data.mediaStyle}
                showFitToggle
                authHeaders={authHeaders}
                onChangeMediaStyle={(style) =>
                  onChangeSlide((s) =>
                    s.layout === "showcase" ? { ...s, data: { ...s.data, mediaStyle: style } } : s
                  )
                }
                onChangeUrl={(url) =>
                  onChangeSlide((s) =>
                    s.layout === "showcase" ? { ...s, data: { ...s.data, imageUrl: url } } : s
                  )
                }
                onChangeFit={(fit) =>
                  onChangeSlide((s) =>
                    s.layout === "showcase" ? { ...s, data: { ...s.data, imageFit: fit } } : s
                  )
                }
              />
              {!slide.data.imageUrl && (
                <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                  <div className="text-[11px] font-semibold text-amber-300">
                    Телеметрия / мокап (если без картинки)
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      placeholder="Заголовок окна"
                      value={slide.data.mockupTitle || ""}
                      onChange={(e) =>
                        onChangeSlide((s) =>
                          s.layout === "showcase" ? { ...s, data: { ...s.data, mockupTitle: e.target.value } } : s
                        )
                      }
                      className="rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                    />
                    <input
                      type="text"
                      placeholder="Версия (2026)"
                      value={slide.data.mockupVersion || ""}
                      onChange={(e) =>
                        onChangeSlide((s) =>
                          s.layout === "showcase" ? { ...s, data: { ...s.data, mockupVersion: e.target.value } } : s
                        )
                      }
                      className="rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                    />
                    <input
                      type="text"
                      placeholder="Точки: 20, 40, 75, 95"
                      value={(slide.data.mockupPoints ?? [20, 38, 55, 78, 95]).join(", ")}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "showcase") return s;
                          const pts = e.target.value
                            .split(",")
                            .map((v) => Number(v.trim()))
                            .filter((n) => Number.isFinite(n));
                          return { ...s, data: { ...s.data, mockupPoints: pts.length ? pts : [20, 50, 90] } };
                        })
                      }
                      className="rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-amber-300"
                    />
                  </div>
                </div>
              )}
            </>
          )}

          {slide.layout === "hero" && original && (
            <OriginalFields key={slide.id + ":" + original.id} item={original}
              title={slide.data.headline} values={slide.data.templateValues}
              uploadImage={uploadOriginalSlotImage}
              change={(key, value) => onChangeSlide(s => {
                if (s.layout !== "hero" || s.designLayout !== original.id || s.id !== slide.id) return s;
                const data = { ...s.data };
                if (key === "title") data.headline = value ?? "";
                else data.templateValues = originalValues(data.templateValues, key, value);
                return { ...s, data };
              })} />
          )}

          {slide.layout === "hero" && !original && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-300">Бейдж</label>
                  <input
                    type="text"
                    value={slide.data.badge}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "hero" ? { ...s, data: { ...s.data, badge: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300">Заголовок</label>
                  <input
                    type="text"
                    value={slide.data.headline}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "hero" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-300">Подзаголовок</label>
                <textarea
                  rows={2}
                  value={slide.data.lead}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "hero" ? { ...s, data: { ...s.data, lead: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-300">Тезисы (каждый с новой строки)</label>
                <textarea
                  rows={3}
                  value={slide.data.highlights.join("\n")}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "hero"
                        ? { ...s, data: { ...s.data, highlights: e.target.value.split("\n") } }
                        : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(slide.data.progressiveSteps)}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "hero"
                        ? { ...s, data: { ...s.data, progressiveSteps: e.target.checked } }
                        : s
                    )
                  }
                />
                <span>Пошаговый фокус по тезисам</span>
              </label>
              <ImageUploader
                imageUrl={slide.data.imageUrl}
                imageFit={slide.data.imageFit}
                mediaStyle={slide.data.mediaStyle}
                showFitToggle
                authHeaders={authHeaders}
                onChangeMediaStyle={(style) =>
                  onChangeSlide((s) =>
                    s.layout === "hero" ? { ...s, data: { ...s.data, mediaStyle: style } } : s
                  )
                }
                onChangeUrl={(url) =>
                  onChangeSlide((s) =>
                    s.layout === "hero" ? { ...s, data: { ...s.data, imageUrl: url } } : s
                  )
                }
                onChangeFit={(fit) =>
                  onChangeSlide((s) =>
                    s.layout === "hero" ? { ...s, data: { ...s.data, imageFit: fit } } : s
                  )
                }
              />
            </>
          )}

          {slide.layout === "kpi" && (
            <>
              <div>
                <label className="text-xs text-slate-300">Заголовок</label>
                <input
                  type="text"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "kpi" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">Метрики ({slide.data.metrics.length}/6)</span>
                {slide.data.metrics.length < 6 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSlide((s) =>
                        s.layout === "kpi"
                          ? {
                              ...s,
                              data: {
                                ...s.data,
                                metrics: [
                                  ...s.data.metrics,
                                  { label: "Новая метрика", value: "+25%", delta: "За год" }
                                ]
                              }
                            }
                          : s
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25"
                  >
                    <Plus className="w-3 h-3" /> Добавить метрику
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {slide.data.metrics.map((m, idx) => (
                  <div key={idx} className="aurora-card-subtle p-2.5 space-y-1.5">
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        placeholder="Значение (напр. 98%)"
                        value={m.value}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "kpi") return s;
                            const next = [...s.data.metrics];
                            next[idx] = { ...next[idx], value: e.target.value };
                            return { ...s, data: { ...s.data, metrics: next } };
                          })
                        }
                        className="flex-1 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs font-bold text-amber-300"
                      />
                      {slide.data.metrics.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeSlide((s) =>
                              s.layout === "kpi"
                                ? { ...s, data: { ...s.data, metrics: s.data.metrics.filter((_, i) => i !== idx) } }
                                : s
                            )
                          }
                          className="p-1 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      placeholder="Название"
                      value={m.label}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "kpi") return s;
                          const next = [...s.data.metrics];
                          next[idx] = { ...next[idx], label: e.target.value };
                          return { ...s, data: { ...s.data, metrics: next } };
                        })
                      }
                      className="w-full rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                    />
                    <input
                      type="text"
                      placeholder="Дельта / тренд"
                      value={m.delta}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "kpi") return s;
                          const next = [...s.data.metrics];
                          next[idx] = { ...next[idx], delta: e.target.value };
                          return { ...s, data: { ...s.data, metrics: next } };
                        })
                      }
                      className="w-full rounded bg-white/5 border border-white/15 px-2 py-1 text-[11px] text-slate-300"
                    />
                  </div>
                ))}
              </div>
              <div>
                <label className="text-xs text-slate-300">Комментарий внизу</label>
                <textarea
                  rows={2}
                  value={slide.data.summaryText || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "kpi" ? { ...s, data: { ...s.data, summaryText: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="space-y-2 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-300">
                    Квартальный мини-график ({slide.data.quarters?.length ?? 0}/6)
                  </span>
                  {(slide.data.quarters?.length ?? 0) < 6 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeSlide((s) => {
                          if (s.layout !== "kpi") return s;
                          const cur = s.data.quarters ?? [];
                          return {
                            ...s,
                            data: {
                              ...s.data,
                              quarters: [...cur, { label: `Q${cur.length + 1}`, value: 75 }]
                            }
                          };
                        })
                      }
                      className="text-[11px] text-amber-300 flex items-center gap-1 hover:underline"
                    >
                      <Plus className="w-3 h-3" /> Добавить столбец
                    </button>
                  )}
                </div>
                {(slide.data.quarters ?? []).length > 0 && (
                  <div className="grid grid-cols-2 gap-2">
                    {(slide.data.quarters ?? []).map((q, qIdx) => (
                      <div key={qIdx} className="flex items-center gap-1.5 bg-white/5 border border-white/10 rounded-lg px-2 py-1">
                        <input
                          type="text"
                          value={q.label}
                          placeholder="Q1"
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "kpi") return s;
                              const quarters = [...(s.data.quarters ?? [])];
                              quarters[qIdx] = { ...quarters[qIdx], label: e.target.value };
                              return { ...s, data: { ...s.data, quarters } };
                            })
                          }
                          className="w-16 rounded bg-white/5 border border-white/15 px-1.5 py-0.5 text-xs text-white"
                        />
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={q.value}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "kpi") return s;
                              const quarters = [...(s.data.quarters ?? [])];
                              quarters[qIdx] = { ...quarters[qIdx], value: Number(e.target.value) || 0 };
                              return { ...s, data: { ...s.data, quarters } };
                            })
                          }
                          className="w-14 rounded bg-white/5 border border-white/15 px-1.5 py-0.5 text-xs text-amber-300"
                        />
                        <span className="text-[10px] text-slate-400">%</span>
                        <button
                          type="button"
                          onClick={() =>
                            onChangeSlide((s) =>
                              s.layout === "kpi"
                                ? {
                                    ...s,
                                    data: {
                                      ...s.data,
                                      quarters: (s.data.quarters ?? []).filter((_, i) => i !== qIdx)
                                    }
                                  }
                                : s
                            )
                          }
                          className="ml-auto p-0.5 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          {slide.layout === "comparison" && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-300">Режим отображения:</span>
                <div className="flex items-center gap-1 bg-white/5 p-1 rounded-lg border border-white/10">
                  {(
                    [
                      ["toggle", "Переключатель (Было ↔ Стало)"],
                      ["table", "Таблица"]
                    ] as const
                  ).map(([mode, lbl]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        onChangeSlide((s) =>
                          s.layout === "comparison" ? { ...s, data: { ...s.data, displayMode: mode } } : s
                        )
                      }
                      className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                        (slide.data.displayMode ?? "table") === mode
                          ? "aurora-accent-gradient text-slate-950 font-bold"
                          : "text-slate-300"
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "comparison" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  value={slide.data.beforeTitle}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "comparison" ? { ...s, data: { ...s.data, beforeTitle: e.target.value } } : s
                    )
                  }
                  className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  value={slide.data.afterTitle}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "comparison" ? { ...s, data: { ...s.data, afterTitle: e.target.value } } : s
                    )
                  }
                  className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">Строки сравнения ({slide.data.rows.length}/6)</span>
                {slide.data.rows.length < 6 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSlide((s) =>
                        s.layout === "comparison"
                          ? {
                              ...s,
                              data: {
                                ...s.data,
                                rows: [
                                  ...s.data.rows,
                                  { metric: "Метрика", before: "100", after: "250", delta: "+150%" }
                                ]
                              }
                            }
                          : s
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25"
                  >
                    <Plus className="w-3 h-3" /> Добавить строку
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {slide.data.rows.map((r, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                    <input
                      type="text"
                      placeholder="Метрика"
                      value={r.metric}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "comparison") return s;
                          const rows = [...s.data.rows];
                          rows[idx] = { ...rows[idx], metric: e.target.value };
                          return { ...s, data: { ...s.data, rows } };
                        })
                      }
                      className="col-span-4 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                    />
                    <input
                      type="text"
                      placeholder="Было"
                      value={r.before}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "comparison") return s;
                          const rows = [...s.data.rows];
                          rows[idx] = { ...rows[idx], before: e.target.value };
                          return { ...s, data: { ...s.data, rows } };
                        })
                      }
                      className="col-span-3 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-slate-300"
                    />
                    <input
                      type="text"
                      placeholder="Стало"
                      value={r.after}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "comparison") return s;
                          const rows = [...s.data.rows];
                          rows[idx] = { ...rows[idx], after: e.target.value };
                          return { ...s, data: { ...s.data, rows } };
                        })
                      }
                      className="col-span-2 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                    />
                    <input
                      type="text"
                      placeholder="Эффект"
                      value={r.delta}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "comparison") return s;
                          const rows = [...s.data.rows];
                          rows[idx] = { ...rows[idx], delta: e.target.value };
                          return { ...s, data: { ...s.data, rows } };
                        })
                      }
                      className="col-span-2 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-amber-300"
                    />
                    {slide.data.rows.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeSlide((s) =>
                            s.layout === "comparison"
                              ? { ...s, data: { ...s.data, rows: s.data.rows.filter((_, i) => i !== idx) } }
                              : s
                          )
                        }
                        className="col-span-1 p-1 text-slate-400 hover:text-rose-300 justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          {slide.layout === "timeline" && (
            <>
              <input
                type="text"
                value={slide.data.headline}
                onChange={(e) =>
                  onChangeSlide((s) =>
                    s.layout === "timeline" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                  )
                }
                className="w-full rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
              />
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(slide.data.progressiveSteps)}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "timeline"
                          ? { ...s, data: { ...s.data, progressiveSteps: e.target.checked } }
                          : s
                      )
                    }
                  />
                  <span>Пошаговый прожектор по этапам</span>
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400">Этапы ({slide.data.items.length}/6)</span>
                  {slide.data.items.length < 6 && (
                    <button
                      type="button"
                      onClick={() =>
                        onChangeSlide((s) =>
                          s.layout === "timeline"
                            ? {
                                ...s,
                                data: {
                                  ...s.data,
                                  items: [
                                    ...s.data.items,
                                    { quarter: `Этап ${s.data.items.length + 1}`, title: "Новая веха", detail: "Описание этапа", done: true }
                                  ]
                                }
                              }
                            : s
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25"
                    >
                      <Plus className="w-3 h-3" /> Добавить этап
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {slide.data.items.map((it, idx) => (
                  <div key={idx} className="aurora-card-subtle p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <input
                        type="text"
                        placeholder="Q1 / Этап"
                        value={it.quarter}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "timeline") return s;
                            const items = [...s.data.items];
                            items[idx] = { ...items[idx], quarter: e.target.value };
                            return { ...s, data: { ...s.data, items } };
                          })
                        }
                        className="w-24 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs font-bold text-amber-300"
                      />
                      <label className="inline-flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={it.done !== false}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "timeline") return s;
                              const items = [...s.data.items];
                              items[idx] = { ...items[idx], done: e.target.checked };
                              return { ...s, data: { ...s.data, items } };
                            })
                          }
                        />
                        <span>Готово</span>
                      </label>
                      {slide.data.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeSlide((s) =>
                              s.layout === "timeline"
                                ? { ...s, data: { ...s.data, items: s.data.items.filter((_, i) => i !== idx) } }
                                : s
                            )
                          }
                          className="p-1 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      placeholder="Заголовок этапа"
                      value={it.title}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "timeline") return s;
                          const items = [...s.data.items];
                          items[idx] = { ...items[idx], title: e.target.value };
                          return { ...s, data: { ...s.data, items } };
                        })
                      }
                      className="w-full rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                    />
                    <textarea
                      rows={2}
                      placeholder="Детали (можно с переносом строки)"
                      value={it.detail}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "timeline") return s;
                          const items = [...s.data.items];
                          items[idx] = { ...items[idx], detail: e.target.value };
                          return { ...s, data: { ...s.data, items } };
                        })
                      }
                      className="w-full rounded bg-white/5 border border-white/15 px-2 py-1 text-[11px] text-slate-300"
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {slide.layout === "summary" && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-xs text-slate-300">Плашка сверху (пусто — скрыть)</label>
                  <input
                    type="text"
                    placeholder="Например: Планы и выводы"
                    value={slide.data.badge ?? ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "summary" ? { ...s, data: { ...s.data, badge: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300">Заголовок</label>
                  <input
                    type="text"
                    value={slide.data.headline}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "summary" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-300">Подзаголовок (пусто — скрыть)</label>
                <textarea
                  rows={2}
                  value={slide.data.subtitle}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "summary" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>

              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">Элементы ({slide.data.goals.length}/8)</span>
                {slide.data.goals.length < 8 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSlide((s) =>
                        s.layout === "summary"
                          ? {
                              ...s,
                              data: {
                                ...s.data,
                                goals: [
                                  ...s.data.goals,
                                  { quarter: `0${s.data.goals.length + 1}`, title: "Новый пункт", detail: "Описание" }
                                ]
                              }
                            }
                          : s
                      )
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25"
                  >
                    <Plus className="w-3 h-3" /> Добавить блок
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
                {slide.data.goals.map((g, idx) => (
                  <div key={idx} className="aurora-card-subtle p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-1.5">
                      <input
                        type="text"
                        placeholder="Метка (Q1 / 01)"
                        value={g.quarter}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "summary") return s;
                            const goals = [...s.data.goals];
                            goals[idx] = { ...goals[idx], quarter: e.target.value };
                            return { ...s, data: { ...s.data, goals } };
                          })
                        }
                        className="w-24 rounded bg-white/5 border border-white/15 px-2 py-1 text-[11px] font-bold text-amber-300"
                      />
                      {slide.data.goals.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeSlide((s) =>
                              s.layout === "summary"
                                ? { ...s, data: { ...s.data, goals: s.data.goals.filter((_, i) => i !== idx) } }
                                : s
                            )
                          }
                          className="p-1 text-slate-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      placeholder="Заголовок блока"
                      value={g.title}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "summary") return s;
                          const goals = [...s.data.goals];
                          goals[idx] = { ...goals[idx], title: e.target.value };
                          return { ...s, data: { ...s.data, goals } };
                        })
                      }
                      className="w-full rounded bg-white/5 border border-white/15 px-2 py-1 text-xs font-semibold text-white"
                    />
                    <textarea
                      rows={2}
                      placeholder="Детали (можно с переносом строки)"
                      value={g.detail}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "summary") return s;
                          const goals = [...s.data.goals];
                          goals[idx] = { ...goals[idx], detail: e.target.value };
                          return { ...s, data: { ...s.data, goals } };
                        })
                      }
                      className="w-full rounded bg-white/5 border border-white/15 px-2 py-1 text-[11px] text-slate-300"
                    />
                  </div>
                ))}
              </div>
              <div>
                <label className="text-xs text-slate-300">Финальная строка внизу (пусто — скрыть)</label>
                <input
                  type="text"
                  placeholder="Оставьте пустым, чтобы скрыть"
                  value={slide.data.closingNote}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "summary" ? { ...s, data: { ...s.data, closingNote: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
            </>
          )}

          {slide.layout === "interactive" &&
            slide.data.interactiveType === "poll" &&
            polls[slide.data.interactiveId] && (() => {
              const pid = slide.data.interactiveId;
              const poll = polls[pid];
              const pollMode = poll.pollMode ?? "choice";
              return (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ["choice", "Выбор"],
                        ["rating", "Шкала 1–5"],
                        ["wordcloud", "Облако слов"]
                      ] as const
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        data-poll-mode={m}
                        onClick={() =>
                          onChangePoll(pid, (p) => ({
                            ...p,
                            pollMode: m,
                            options:
                              m === "rating"
                                ? p.options.length >= 2 && p.pollMode === "rating"
                                  ? p.options
                                  : ["1", "2", "3", "4", "5"]
                                : m === "wordcloud"
                                  ? []
                                  : p.options.length >= 2
                                    ? p.options
                                    : ["Вариант 1", "Вариант 2"]
                          }))
                        }
                        className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
                          pollMode === m
                            ? "aurora-accent-gradient text-slate-950 border-transparent"
                            : "bg-white/5 border-white/15 text-slate-300"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <label className="text-xs text-slate-300">Вопрос опроса</label>
                  <input
                    type="text"
                    aria-label="Вопрос опроса"
                    value={poll.question}
                    onChange={(e) => onChangePoll(pid, (p) => ({ ...p, question: e.target.value }))}
                    className="w-full rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />

                  {pollMode === "rating" && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[11px] text-slate-400 block">Подпись для 1</label>
                        <input
                          type="text"
                          value={poll.ratingMinLabel || ""}
                          onChange={(e) =>
                            onChangePoll(pid, (p) => ({ ...p, ratingMinLabel: e.target.value }))
                          }
                          placeholder="Слабо"
                          className="w-full mt-0.5 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-400 block">Подпись для 5</label>
                        <input
                          type="text"
                          value={poll.ratingMaxLabel || ""}
                          onChange={(e) =>
                            onChangePoll(pid, (p) => ({ ...p, ratingMaxLabel: e.target.value }))
                          }
                          placeholder="Отлично"
                          className="w-full mt-0.5 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                        />
                      </div>
                    </div>
                  )}

                  {pollMode === "wordcloud" && (
                    <div>
                      <label className="text-[11px] text-slate-400 block">
                        Макс. слов от одного участника (1–10)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={poll.maxWordsPerUser ?? 3}
                        onChange={(e) =>
                          onChangePoll(pid, (p) => ({
                            ...p,
                            maxWordsPerUser: Math.max(1, Math.min(10, Number(e.target.value) || 3))
                          }))
                        }
                        className="w-24 mt-0.5 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                      />
                    </div>
                  )}

                  {pollMode === "choice" && (
                    <>
                      <div className="flex items-center justify-between">
                        <label className="text-xs text-slate-300">Варианты ответа</label>
                        <button
                          type="button"
                          onClick={() =>
                            onChangePoll(pid, (p) => ({
                              ...p,
                              options: [...p.options, `Вариант ${p.options.length + 1}`]
                            }))
                          }
                          className="text-[11px] text-amber-300 flex items-center gap-1 hover:underline"
                        >
                          <Plus className="w-3 h-3" /> Добавить вариант
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {poll.options.map((opt, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <input
                              type="text"
                              aria-label={"Вариант опроса " + (idx+1)}
                              value={opt}
                              onChange={(e) =>
                                onChangePoll(pid, (p) => {
                                  const nextOpts = [...p.options];
                                  nextOpts[idx] = e.target.value;
                                  return { ...p, options: nextOpts };
                                })
                              }
                              className="flex-1 rounded bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                            />
                            {poll.options.length > 2 && (
                              <button
                                type="button"
                                onClick={() =>
                                  onChangePoll(pid, (p) => ({
                                    ...p,
                                    options: p.options.filter((_, i) => i !== idx)
                                  }))
                                }
                                className="p-1 text-slate-400 hover:text-rose-300"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              );
            })()}

          {slide.layout === "interactive" &&
            slide.data.interactiveType === "quiz" &&
            quizzes[slide.data.interactiveId] && (() => {
              const qid = slide.data.interactiveId;
              const quizCfg = quizzes[qid];
              const deckGroups = getQuizGroupsFromDeck({ slides: allSlides, quizzes });
              const currentMeta = getQuizGroupMeta(quizCfg);
              const pos = getQuizQuestionPosition({ slides: allSlides, quizzes }, qid);
              return (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-amber-300">
                        Квиз (серия вопросов)
                      </label>
                      {pos && pos.total > 1 && (
                        <span className="text-[11px] text-slate-300">
                          Вопрос {pos.index} из {pos.total}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={quizCfg.quizGroupTitle ?? currentMeta.title}
                      aria-label="Название серии вопросов"
                      placeholder="Например: Большой квиз"
                      onChange={(e) => {
                        const rawTitle = e.target.value;
                        const nextId = quizGroupIdForTitle(rawTitle);
                        onChangeQuiz(qid, (q) => ({
                          ...q,
                          quizGroupId: nextId,
                          quizGroupTitle: rawTitle
                        }));
                      }}
                      className="w-full rounded-lg bg-white/5 border border-white/15 px-3 py-1.5 text-xs text-white"
                    />
                    {deckGroups.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {deckGroups.map((g) => (
                          <button
                            key={g.groupId}
                            type="button"
                            onClick={() =>
                              onChangeQuiz(qid, (q) => ({
                                ...q,
                                quizGroupId: g.groupId,
                                quizGroupTitle: g.title
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] border transition ${
                              currentMeta.groupId === g.groupId
                                ? "bg-amber-400/20 border-amber-400/60 text-amber-200 font-semibold"
                                : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                            }`}
                          >
                            {g.title} ({g.questionIds.length})
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="flex items-center gap-2 pt-1">
                      <label className="text-[11px] text-slate-400">Таймер раунда (сек):</label>
                      <input
                        type="number"
                        min={5}
                        max={300}
                        aria-label="Время на ответ в секундах"
                        value={quizCfg.durationSec}
                        onChange={(e) => {
                          const sec = Math.max(5, Math.min(300, Number(e.target.value) || 25));
                          onChangeQuiz(qid, (q) => ({ ...q, durationSec: sec }));
                        }}
                        className="w-20 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                      />
                    </div>
                  </div>

                  <label className="text-xs text-slate-300 block">Вопрос викторины</label>
                  <input
                    type="text"
                    aria-label="Вопрос викторины"
                    value={quizCfg.question}
                    onChange={(e) =>
                      onChangeQuiz(qid, (q) => ({ ...q, question: e.target.value }))
                    }
                    className="w-full rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-slate-300 block">Варианты и правильный ответ</label>
                    {quizCfg.options.length < 6 && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeQuiz(qid, (q) => ({
                            ...q,
                            options: [...q.options, `Вариант ${q.options.length + 1}`]
                          }))
                        }
                        className="text-[11px] text-amber-300 hover:text-amber-200 inline-flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" /> Вариант
                      </button>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {quizCfg.options.map((opt, idx) => {
                      const isCorrect = quizCfg.correctIndex === idx;
                      return (
                        <div key={idx} className="flex items-center gap-2">
                          <input
                            type="radio"
                            aria-label={"Правильный вариант " + (idx+1)}
                            name={"correct-" + qid}
                            checked={isCorrect}
                            onChange={() => onChangeQuiz(qid, (q) => ({ ...q, correctIndex: idx }))}
                          />
                          <input
                            type="text"
                            aria-label={"Вариант квиза " + (idx+1)}
                            value={opt}
                            onChange={(e) =>
                              onChangeQuiz(qid, (q) => {
                                const nextOpts = [...q.options];
                                nextOpts[idx] = e.target.value;
                                return { ...q, options: nextOpts };
                              })
                            }
                            className="flex-1 rounded bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                          />
                          {quizCfg.options.length > 2 && !isCorrect && (
                            <button
                              type="button"
                              aria-label={"Удалить вариант " + (idx+1)}
                              onClick={() =>
                                onChangeQuiz(qid, (q) => ({
                                  ...q,
                                  options: q.options.filter((_, j) => j !== idx),
                                  correctIndex: q.correctIndex > idx ? q.correctIndex - 1 : q.correctIndex
                                }))
                              }
                              className="p-1 text-slate-400 hover:text-rose-300"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

          {slide.layout === "interactive" &&
            slide.data.interactiveType === "quiz-results" && (() => {
              const groups = getQuizGroupsFromDeck({ slides: allSlides, quizzes });
              return (
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-slate-300 block mb-1">Чьи итоги показывать</label>
                    <select
                      value={slide.data.interactiveId}
                      onChange={(e) => {
                        const val = e.target.value;
                        const matched = groups.find((g) => g.groupId === val);
                        onChangeSlide((s) =>
                          s.layout === "interactive"
                            ? {
                                ...s,
                                data: {
                                  ...s.data,
                                  interactiveId: val,
                                  subtitle:
                                    val === ALL_QUIZ_GROUPS_ID
                                      ? "Общий рейтинг всех квизов"
                                      : matched?.title || s.data.subtitle
                                }
                              }
                            : s
                        );
                      }}
                      className="w-full rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                    >
                      <option value={ALL_QUIZ_GROUPS_ID} className="bg-[#0B1121]">
                        Все квизы презентации (общий рейтинг)
                      </option>
                      {groups.map((g) => (
                        <option key={g.groupId} value={g.groupId} className="bg-[#0B1121]">
                          {g.title} ({g.questionIds.length} вопр.)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-slate-300 block mb-1">Заголовок слайда</label>
                    <input
                      type="text"
                      value={slide.data.headline}
                      onChange={(e) =>
                        onChangeSlide((s) =>
                          s.layout === "interactive"
                            ? { ...s, data: { ...s.data, headline: e.target.value } }
                            : s
                        )
                      }
                      className="w-full rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                    />
                  </div>
                </div>
              );
            })()}

          {slide.layout === "quote" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-300">Надзаголовок (eyebrow)</label>
                  <input
                    type="text"
                    placeholder="Оставьте пустым, чтобы скрыть"
                    value={slide.data.eyebrow || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "quote" ? { ...s, data: { ...s.data, eyebrow: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300">Автор цитаты</label>
                  <input
                    type="text"
                    value={slide.data.author}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "quote" ? { ...s, data: { ...s.data, author: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-300">Текст цитаты</label>
                <textarea
                  rows={3}
                  value={slide.data.quote}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "quote" ? { ...s, data: { ...s.data, quote: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-300">Должность / Роль</label>
                  <input
                    type="text"
                    value={slide.data.role || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "quote" ? { ...s, data: { ...s.data, role: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300">Компания / Команда</label>
                  <input
                    type="text"
                    value={slide.data.company || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "quote" ? { ...s, data: { ...s.data, company: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <ImageUploader
                label="Портрет / Логотип автора (опционально)"
                imageUrl={slide.data.avatarUrl}
                imageFit={slide.data.imageFit ?? "contain"}
                showFitToggle
                authHeaders={authHeaders}
                onChangeUrl={(url) =>
                  onChangeSlide((s) =>
                    s.layout === "quote" ? { ...s, data: { ...s.data, avatarUrl: url } } : s
                  )
                }
                onChangeFit={(fit) =>
                  onChangeSlide((s) =>
                    s.layout === "quote" ? { ...s, data: { ...s.data, imageFit: fit } } : s
                  )
                }
              />
            </>
          )}

          {slide.layout === "gallery" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-300">Заголовок</label>
                  <input
                    type="text"
                    value={slide.data.headline}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "gallery" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300">Подзаголовок</label>
                  <input
                    type="text"
                    value={slide.data.subtitle || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "gallery" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(slide.data.spotlightSteps)}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "gallery"
                        ? { ...s, data: { ...s.data, spotlightSteps: e.target.checked } }
                        : s
                    )
                  }
                />
                Пошагово подсвечивать каждую карточку
              </label>
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">Изображения ({slide.data.items.length}/4)</span>
                {slide.data.items.length < 4 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSlide((s) =>
                        s.layout === "gallery"
                          ? {
                              ...s,
                              data: {
                                ...s.data,
                                items: [
                                  ...s.data.items,
                                  { url: "", tag: `Экран 0${s.data.items.length + 1}`, caption: "", fit: "contain" }
                                ]
                              }
                            }
                          : s
                      )
                    }
                    className="text-[11px] text-amber-300 flex items-center gap-1 hover:underline"
                  >
                    <Plus className="w-3 h-3" /> Добавить фото
                  </button>
                )}
              </div>
              <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                {slide.data.items.map((item, idx) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-amber-300">Кадр #{idx + 1}</span>
                      {slide.data.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeSlide((s) =>
                              s.layout === "gallery"
                                ? {
                                    ...s,
                                    data: {
                                      ...s.data,
                                      items: s.data.items.filter((_, i) => i !== idx)
                                    }
                                  }
                                : s
                            )
                          }
                          className="p-1 text-rose-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Бейдж (Экран 01)"
                        value={item.tag || ""}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "gallery") return s;
                            const items = [...s.data.items];
                            items[idx] = { ...items[idx], tag: e.target.value };
                            return { ...s, data: { ...s.data, items } };
                          })
                        }
                        className="rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                      />
                      <input
                        type="text"
                        placeholder="Подпись"
                        value={item.caption || ""}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "gallery") return s;
                            const items = [...s.data.items];
                            items[idx] = { ...items[idx], caption: e.target.value };
                            return { ...s, data: { ...s.data, items } };
                          })
                        }
                        className="rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                      />
                    </div>
                    <ImageUploader
                      label={`Файл кадра #${idx + 1}`}
                      imageUrl={item.url}
                      imageFit={item.fit ?? "contain"}
                      mediaStyle={item.mediaStyle}
                      showFitToggle
                      authHeaders={authHeaders}
                      onChangeMediaStyle={(style) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "gallery") return s;
                          const items = [...s.data.items];
                          items[idx] = { ...items[idx], mediaStyle: style };
                          return { ...s, data: { ...s.data, items } };
                        })
                      }
                      onChangeUrl={(url) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "gallery") return s;
                          const items = [...s.data.items];
                          items[idx] = { ...items[idx], url: url || "" };
                          return { ...s, data: { ...s.data, items } };
                        })
                      }
                      onChangeFit={(fit) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "gallery") return s;
                          const items = [...s.data.items];
                          items[idx] = { ...items[idx], fit };
                          return { ...s, data: { ...s.data, items } };
                        })
                      }
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {slide.layout === "funnel" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-300">Заголовок</label>
                  <input
                    type="text"
                    value={slide.data.headline}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "funnel" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300">Подзаголовок</label>
                  <input
                    type="text"
                    value={slide.data.subtitle || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "funnel" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={slide.data.progressiveSteps !== false}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "funnel"
                        ? { ...s, data: { ...s.data, progressiveSteps: e.target.checked } }
                        : s
                    )
                  }
                />
                Пошагово открывать этапы воронки
              </label>
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">Этапы ({slide.data.stages.length}/7)</span>
                {slide.data.stages.length < 7 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSlide((s) =>
                        s.layout === "funnel"
                          ? {
                              ...s,
                              data: {
                                ...s.data,
                                stages: [
                                  ...s.data.stages,
                                  { label: "Новый этап", value: "100", percent: 35, conversion: "35%", note: "" }
                                ]
                              }
                            }
                          : s
                      )
                    }
                    className="text-[11px] text-amber-300 flex items-center gap-1 hover:underline"
                  >
                    <Plus className="w-3 h-3" /> Добавить этап
                  </button>
                )}
              </div>
              <div className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
                {slide.data.stages.map((st, idx) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
                    <div className="grid grid-cols-12 gap-1.5 items-center">
                      <input
                        type="text"
                        placeholder="Этап"
                        value={st.label}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "funnel") return s;
                            const stages = [...s.data.stages];
                            stages[idx] = { ...stages[idx], label: e.target.value };
                            return { ...s, data: { ...s.data, stages } };
                          })
                        }
                        className="col-span-5 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                      />
                      <input
                        type="text"
                        placeholder="Значение"
                        value={st.value}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "funnel") return s;
                            const stages = [...s.data.stages];
                            stages[idx] = { ...stages[idx], value: e.target.value };
                            return { ...s, data: { ...s.data, stages } };
                          })
                        }
                        className="col-span-3 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs font-bold text-amber-300"
                      />
                      <input
                        type="number"
                        min={5}
                        max={100}
                        placeholder="%"
                        value={st.percent}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "funnel") return s;
                            const stages = [...s.data.stages];
                            stages[idx] = { ...stages[idx], percent: Number(e.target.value) || 0 };
                            return { ...s, data: { ...s.data, stages } };
                          })
                        }
                        className="col-span-2 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          onChangeSlide((s) =>
                            s.layout === "funnel"
                              ? { ...s, data: { ...s.data, stages: s.data.stages.filter((_, i) => i !== idx) } }
                              : s
                          )
                        }
                        className="col-span-2 p-1 text-rose-400 hover:text-rose-300 justify-self-end"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        placeholder="Конверсия / бейдж"
                        value={st.conversion || ""}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "funnel") return s;
                            const stages = [...s.data.stages];
                            stages[idx] = { ...stages[idx], conversion: e.target.value };
                            return { ...s, data: { ...s.data, stages } };
                          })
                        }
                        className="rounded bg-white/5 border border-white/15 px-2 py-1 text-[11px] text-white"
                      />
                      <input
                        type="text"
                        placeholder="Пояснение"
                        value={st.note || ""}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "funnel") return s;
                            const stages = [...s.data.stages];
                            stages[idx] = { ...stages[idx], note: e.target.value };
                            return { ...s, data: { ...s.data, stages } };
                          })
                        }
                        className="rounded bg-white/5 border border-white/15 px-2 py-1 text-[11px] text-slate-300"
                      />
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {slide.layout === "chart" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-300">Заголовок</label>
                  <input
                    type="text"
                    value={slide.data.headline}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "chart" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300">Тип диаграммы</label>
                  <select
                    value={slide.data.chartType}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "chart"
                          ? { ...s, data: { ...s.data, chartType: e.target.value as "bar" | "line" | "donut" } }
                          : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  >
                    <option value="bar" className="bg-[#0B1121]">Столбчатая (Bar)</option>
                    <option value="line" className="bg-[#0B1121]">Линейная (Line)</option>
                    <option value="donut" className="bg-[#0B1121]">Кольцевая (Donut)</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-300">Подзаголовок (опционально)</label>
                <input
                  type="text"
                  value={slide.data.subtitle || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chart" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Ед. изм (тыс., %)"
                  value={slide.data.unit || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chart" ? { ...s, data: { ...s.data, unit: e.target.value } } : s
                    )
                  }
                  className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  placeholder="Подпись ряда 1"
                  value={slide.data.primaryLabel || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chart" ? { ...s, data: { ...s.data, primaryLabel: e.target.value } } : s
                    )
                  }
                  className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                />
                <input
                  type="text"
                  placeholder="Подпись ряда 2 (План)"
                  value={slide.data.secondaryLabel || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chart" ? { ...s, data: { ...s.data, secondaryLabel: e.target.value } } : s
                    )
                  }
                  className="rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
              <div className="flex items-center justify-between">
                <ChartPaste
                  hasExtraData={!!slide.data.secondaryLabel || slide.data.points.some(p=>p.secondaryValue!==undefined || p.tag)}
                  apply={(points,unit)=>onChangeSlide(s=>s.layout==="chart" ?
                  {...s,data:{...s.data,points,unit:unit||s.data.unit,secondaryLabel:""}} : s)}/>
                <button
                  type="button"
                  onClick={() =>
                    onChangeSlide((s) =>
                      s.layout === "chart"
                        ? {
                            ...s,
                            data: {
                              ...s.data,
                              points: [...s.data.points, { label: `P${s.data.points.length + 1}`, value: 50 }]
                            }
                          }
                        : s
                    )
                  }
                  className="text-[11px] text-amber-300 flex items-center gap-1 hover:underline"
                >
                  <Plus className="w-3 h-3" /> Добавить точку
                </button>
              </div>
              <div className="space-y-1.5 max-h-[210px] overflow-y-auto pr-1">
                {slide.data.points.map((pt, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                    <input
                      type="text"
                      placeholder="Метка"
                      value={pt.label}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "chart") return s;
                          const points = [...s.data.points];
                          points[idx] = { ...points[idx], label: e.target.value };
                          return { ...s, data: { ...s.data, points } };
                        })
                      }
                      className="col-span-3 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                    />
                    <input
                      type="number"
                      placeholder="Знач."
                      value={pt.value}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "chart") return s;
                          const points = [...s.data.points];
                          points[idx] = { ...points[idx], value: Number(e.target.value) || 0 };
                          return { ...s, data: { ...s.data, points } };
                        })
                      }
                      className="col-span-3 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs font-bold text-amber-300"
                    />
                    <input
                      type="number"
                      placeholder="План (опц)"
                      value={pt.secondaryValue ?? ""}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "chart") return s;
                          const points = [...s.data.points];
                          const val = e.target.value === "" ? undefined : Number(e.target.value);
                          points[idx] = { ...points[idx], secondaryValue: val };
                          return { ...s, data: { ...s.data, points } };
                        })
                      }
                      className="col-span-3 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-slate-300"
                    />
                    <input
                      type="text"
                      placeholder="Тег"
                      value={pt.tag ?? ""}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "chart") return s;
                          const points = [...s.data.points];
                          points[idx] = { ...points[idx], tag: e.target.value };
                          return { ...s, data: { ...s.data, points } };
                        })
                      }
                      className="col-span-2 rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onChangeSlide((s) =>
                          s.layout === "chart"
                            ? { ...s, data: { ...s.data, points: s.data.points.filter((_, i) => i !== idx) } }
                            : s
                        )
                      }
                      className="col-span-1 p-1 text-rose-400 hover:text-rose-300 justify-self-end"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div>
                <label className="text-xs text-slate-300">Вывод под графиком (callout)</label>
                <input
                  type="text"
                  value={slide.data.callout || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chart" ? { ...s, data: { ...s.data, callout: e.target.value } } : s
                    )
                  }
                  className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                />
              </div>
            </>
          )}

          {slide.layout === "columns" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-slate-300">Заголовок</label>
                  <input
                    type="text"
                    value={slide.data.headline}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "columns" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="text-xs text-slate-300">Подзаголовок</label>
                  <input
                    type="text"
                    value={slide.data.subtitle || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "columns" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                      )
                    }
                    className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(slide.data.spotlightSteps)}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "columns"
                        ? { ...s, data: { ...s.data, spotlightSteps: e.target.checked } }
                        : s
                    )
                  }
                />
                Пошагово подсвечивать каждую колонку (Spotlight)
              </label>
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-300">Колонки ({slide.data.columns.length}/4)</span>
                {slide.data.columns.length < 4 && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeSlide((s) =>
                        s.layout === "columns"
                          ? {
                              ...s,
                              data: {
                                ...s.data,
                                columns: [
                                  ...s.data.columns,
                                  {
                                    badge: `0${s.data.columns.length + 1}`,
                                    title: "Новый блок",
                                    metric: "",
                                    points: ["Тезис 1", "Тезис 2"]
                                  }
                                ]
                              }
                            }
                          : s
                      )
                    }
                    className="text-[11px] text-amber-300 flex items-center gap-1 hover:underline"
                  >
                    <Plus className="w-3 h-3" /> Добавить колонку
                  </button>
                )}
              </div>
              <div className="space-y-2.5 max-h-[280px] overflow-y-auto pr-1">
                {slide.data.columns.map((col, idx) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-amber-300">Колонка #{idx + 1}</span>
                      {slide.data.columns.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeSlide((s) =>
                              s.layout === "columns"
                                ? {
                                    ...s,
                                    data: { ...s.data, columns: s.data.columns.filter((_, i) => i !== idx) }
                                  }
                                : s
                            )
                          }
                          className="p-1 text-rose-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      <input
                        type="text"
                        placeholder="Номер (01)"
                        value={col.badge || ""}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "columns") return s;
                            const columns = [...s.data.columns];
                            columns[idx] = { ...columns[idx], badge: e.target.value };
                            return { ...s, data: { ...s.data, columns } };
                          })
                        }
                        className="rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-amber-300"
                      />
                      <input
                        type="text"
                        placeholder="Заголовок"
                        value={col.title}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "columns") return s;
                            const columns = [...s.data.columns];
                            columns[idx] = { ...columns[idx], title: e.target.value };
                            return { ...s, data: { ...s.data, columns } };
                          })
                        }
                        className="rounded bg-white/5 border border-white/15 px-2 py-1 text-xs font-semibold text-white"
                      />
                      <input
                        type="text"
                        placeholder="Цифра (99%)"
                        value={col.metric || ""}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "columns") return s;
                            const columns = [...s.data.columns];
                            columns[idx] = { ...columns[idx], metric: e.target.value };
                            return { ...s, data: { ...s.data, columns } };
                          })
                        }
                        className="rounded bg-white/5 border border-white/15 px-2 py-1 text-xs font-bold text-amber-300"
                      />
                      <input
                        type="text"
                        placeholder="Тег (опц.)"
                        value={col.accentTag || ""}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "columns") return s;
                            const columns = [...s.data.columns];
                            columns[idx] = { ...columns[idx], accentTag: e.target.value };
                            return { ...s, data: { ...s.data, columns } };
                          })
                        }
                        className="rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                      />
                    </div>
                    <textarea
                      rows={3}
                      placeholder="Тезисы (каждый с новой строки)"
                      value={col.points.join("\n")}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "columns") return s;
                          const columns = [...s.data.columns];
                          columns[idx] = {
                            ...columns[idx],
                            points: e.target.value.split("\n")
                          };
                          return { ...s, data: { ...s.data, columns } };
                        })
                      }
                      className="w-full rounded bg-white/5 border border-white/15 px-2 py-1 text-xs text-white"
                    />
                  </div>
                ))}
              </div>
            </>
          )}

          {slide.layout === "canvas" && (() => {
            const elements = slide.data.elements;
            const selectedEl =
              elements.find((e) => e.id === selectedCanvasElementId) ?? elements[0] ?? null;

            const isFullBleed = Boolean(slide.data.fullBleed);
            const showHeader = slide.data.showHeader ?? !isFullBleed;
            const showFooter = slide.data.showFooter ?? !isFullBleed;
            const showBackground = slide.data.showBackground !== false;
            const showHeadline = Boolean(slide.data.showHeadline);
            const bgMode =
              slide.data.backgroundMode ??
              (slide.data.backgroundVideoUrl
                ? "video"
                : slide.data.backgroundHtmlCode
                  ? "html"
                  : "image");

            const patchCanvas = (patch: Partial<Extract<Slide, { layout: "canvas" }>["data"]>) =>
              onChangeSlide((s) =>
                s.layout === "canvas" ? { ...s, data: { ...s.data, ...patch } } : s
              );

            const addCanvasElement = (type: CanvasElement["type"]) => {
              const newEl: CanvasElement = {
                id: `el-${Math.random().toString(36).slice(2, 8)}`,
                type,
                x: type === "video" || type === "html" || type === "embed" ? 80 : 120 + (elements.length % 5) * 24,
                y: type === "video" || type === "html" || type === "embed" ? 60 : 120 + (elements.length % 5) * 24,
                w:
                  type === "image"
                    ? 420
                    : type === "table"
                      ? 560
                      : type === "video" || type === "html" || type === "embed"
                        ? 640
                        : 520,
                h:
                  type === "text"
                    ? 110
                    : type === "shape"
                      ? 140
                      : type === "video" || type === "html" || type === "embed"
                        ? 360
                        : 260,
                zIndex: elements.length + 1,
                content:
                  type === "text"
                    ? "Новый текстовый блок"
                    : type === "shape"
                      ? ""
                      : undefined,
                rows:
                  type === "table"
                    ? [
                        ["Колонка 1", "Колонка 2", "Колонка 3"],
                        ["Значение A", "100", "+25%"],
                        ["Значение B", "200", "+40%"]
                      ]
                    : undefined,
                htmlCode:
                  type === "html"
                    ? `<div style="font-family:system-ui;color:#fff;background:rgba(15,23,42,0.85);padding:20px;border-radius:16px;height:100%;box-sizing:border-box;">HTML-блок</div>`
                    : undefined,
                imageFit: type === "image" || type === "video" ? "contain" : undefined,
                style: {
                  fontSize: type === "table" ? 16 : 26,
                  fontWeight: "normal",
                  color: "#F8FAFC",
                  backgroundColor:
                    type === "shape"
                      ? "rgba(245, 158, 11, 0.22)"
                      : type === "table"
                        ? "rgba(15, 23, 42, 0.72)"
                        : undefined,
                  borderColor: type === "shape" ? "rgba(245, 158, 11, 0.5)" : undefined,
                  borderWidth: type === "shape" ? 2 : 0,
                  borderRadius: 12,
                  align: "left"
                }
              };
              onChangeSlide((s) =>
                s.layout === "canvas"
                  ? { ...s, data: { ...s.data, elements: [...s.data.elements, newEl] } }
                  : s
              );
              onSelectCanvasElement?.(newEl.id);
            };

            const updateElementById = (id: string, patch: Partial<CanvasElement>) => {
              onChangeSlide((s) => {
                if (s.layout !== "canvas") return s;
                return {
                  ...s,
                  data: {
                    ...s.data,
                    elements: s.data.elements.map((el) => (el.id === id ? { ...el, ...patch } : el))
                  }
                };
              });
            };

            const updateSelectedEl = (patch: Partial<CanvasElement>) => {
              if (!selectedEl) return;
              updateElementById(selectedEl.id, patch.style && !patch.textBox
                ? { ...patch, ...applyCanvasStyle(selectedEl, patch.style) } : patch);
            };

            const elementTypeLabel = (el: CanvasElement) => {
              if (el.name) return el.name;
              if (el.chartKind) return "Диаграмма";
              switch (el.type) {
                case "text":
                  return el.content?.slice(0, 14) || "Текст";
                case "image":
                  return "Картинка";
                case "video":
                  return "Видео";
                case "html":
                  return "HTML";
                case "embed":
                  return "Iframe";
                case "shape":
                  return "Плашка";
                case "table":
                  return "Таблица";
              }
            };

            return (
              <div className="space-y-3">
                <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                      Режим экрана
                    </span>
                    <ScreenElementToggle
                      toggleKey="fullBleed"
                      label="Во весь экран"
                      active={isFullBleed}
                      accent
                      onClick={() => {
                        const next = !isFullBleed;
                        patchCanvas({
                          fullBleed: next,
                          showHeader: !next,
                          showFooter: !next
                        });
                      }}
                    />
                  </div>
                  {slide.data.pptxRender && (
                    <label className="block text-xs text-slate-300">
                      <input type="checkbox" checked={!slide.data.pptxRender.disabled}
                        onChange={e=>patchCanvas({pptxRender: {...slide.data.pptxRender!,disabled:!e.target.checked}})}/>
                      {" "}Сохранять вид оригинала · {slide.data.pptxRender.source}
                      <span className="block text-[11px] text-slate-400 mt-1">
                        Слоёв с исходным оформлением — {elements.filter(el=>el.pptxLayer).length} из {elements.length}.
                        {" "}После правки текста или стиля объект рисует CueStage.
                      </span>
                    </label>
                  )}
                  <details className="le-screen-details">
                    <summary>
                      Элементы экрана ({[showHeader, showFooter, picture || showBackground, showHeadline].filter(Boolean).length} из 4 включено)
                    </summary>
                    <div className="flex flex-wrap gap-1.5">
                      <ScreenElementToggle
                        toggleKey="showHeader"
                        label="Шапка"
                        active={showHeader}
                        onClick={() => patchCanvas({ showHeader: !showHeader })}
                      />
                      <ScreenElementToggle
                        toggleKey="showFooter"
                        label="Прогресс"
                        active={showFooter}
                        onClick={() => patchCanvas({ showFooter: !showFooter })}
                      />
                      {picture ? <button className="text-xs underline" onClick={() => setActiveTab("appearance")}>
                        Картинка на фоне
                      </button> : <ScreenElementToggle
                        toggleKey="showBackground"
                        label="Фон"
                        active={showBackground}
                        onClick={() => patchCanvas({ showBackground: !showBackground })}
                      />}
                      <ScreenElementToggle
                        toggleKey="showHeadline"
                        label="Заголовок"
                        active={showHeadline}
                        onClick={() => patchCanvas({ showHeadline: !showHeadline })}
                      />
                    </div>
                  </details>
                </div>

                <div className="grid grid-cols-12 gap-2 items-end">
                  <div className={picture ? "col-span-12" : "col-span-9"}>
                    <label className="text-xs text-slate-300">Название слайда</label>
                    <input
                      type="text"
                      value={slide.data.headline || ""}
                      onChange={(e) => patchCanvas({ headline: e.target.value })}
                      className="w-full mt-1 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                  {!picture && <div className="col-span-3">
                    <label className="text-xs text-slate-300 block">Фон цвет</label>
                    <div className="flex items-center gap-1.5 mt-1">
                      <input
                        type="color"
                        value={slide.data.backgroundColor || "#050814"}
                        onChange={(e) => patchCanvas({ backgroundColor: e.target.value })}
                        className="w-7 h-7 rounded bg-transparent border border-white/20 cursor-pointer p-0"
                      />
                      {slide.data.backgroundColor && (
                        <button
                          type="button"
                          onClick={() => patchCanvas({ backgroundColor: undefined })}
                          className="text-[10px] text-slate-400 hover:text-white underline"
                        >
                          Сброс
                        </button>
                      )}
                    </div>
                  </div>}
                </div>

                {picture ? (
                  <p className="cs-tip">Исходный фон холста сохранён.
                    <button className="cs-action" onClick={() => setActiveTab("appearance")}>Изменить картинку на фоне</button>
                  </p>
                ) : <div className="p-2.5 rounded-xl bg-white/[0.03] border border-white/10 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-300 font-medium">Фоновый слой слайда</span>
                    <div className="flex gap-1">
                      {(
                        [
                          ["image", "Картинка"],
                          ["video", "Видео"],
                          ["html", "HTML"]
                        ] as const
                      ).map(([m, lbl]) => (
                        <button
                          key={m}
                          type="button"
                          data-bg-mode={m}
                          onClick={() => patchCanvas({ backgroundMode: m })}
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition ${
                            bgMode === m
                              ? "aurora-accent-gradient text-slate-950 border-transparent"
                              : "bg-white/5 border-white/15 text-slate-300 hover:text-white"
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  {bgMode === "image" && (
                    <ImageUploader
                      label="Фоновое изображение слайда (опционально)"
                      imageUrl={slide.data.backgroundImageUrl}
                      imageFit={slide.data.imageFit ?? "contain"}
                      mediaStyle={slide.data.mediaStyle}
                      showFitToggle
                      authHeaders={authHeaders}
                      onChangeUrl={(url) => patchCanvas({ backgroundImageUrl: url })}
                      onChangeFit={(fit) => patchCanvas({ imageFit: fit })}
                      onChangeMediaStyle={(style) => patchCanvas({ mediaStyle: style })}
                    />
                  )}

                  {bgMode === "video" && (
                    <ImageUploader
                      acceptVideo
                      label="Фоновое видео слайда (MP4 / WebM)"
                      imageUrl={slide.data.backgroundVideoUrl}
                      imageFit={slide.data.imageFit ?? "contain"}
                      mediaStyle={slide.data.mediaStyle}
                      videoOptions={slide.data.backgroundVideoOptions}
                      showFitToggle
                      authHeaders={authHeaders}
                      onChangeUrl={(url) => patchCanvas({ backgroundVideoUrl: url })}
                      onChangeFit={(fit) => patchCanvas({ imageFit: fit })}
                      onChangeMediaStyle={(style) => patchCanvas({ mediaStyle: style })}
                      onChangeVideoOptions={(opts) => patchCanvas({ backgroundVideoOptions: opts })}
                    />
                  )}

                  {bgMode === "html" && (
                    <HtmlCodeEditor
                      label="HTML-код фона (во весь слайд, изолированно)"
                      value={slide.data.backgroundHtmlCode || ""}
                      allowScripts={Boolean(slide.data.allowBackgroundScripts)}
                      rows={4}
                      placeholder="<style>body{margin:0;background:#0f172a;color:#fff}</style>..."
                      onChangeValue={(val) => patchCanvas({ backgroundHtmlCode: val })}
                      onChangeAllowScripts={(val) => patchCanvas({ allowBackgroundScripts: val })}
                    />
                  )}
                </div>}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                  <span className="text-xs text-slate-300">
                    Элементы на холсте ({elements.length}) — можно перетаскивать на слайде выше
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => addCanvasElement("text")}
                      className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-[11px] text-amber-300"
                    >
                      + Текст
                    </button>
                    <button
                      type="button"
                      onClick={() => addCanvasElement("image")}
                      className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-[11px] text-amber-300"
                    >
                      + Картинка
                    </button>
                    <button
                      type="button"
                      onClick={() => addCanvasElement("video")}
                      className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-[11px] text-amber-300"
                    >
                      + Видео
                    </button>
                    <button
                      type="button"
                      onClick={() => addCanvasElement("html")}
                      className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-[11px] text-amber-300"
                    >
                      + HTML
                    </button>
                    <button
                      type="button"
                      onClick={() => addCanvasElement("embed")}
                      className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-[11px] text-amber-300"
                    >
                      + Iframe
                    </button>
                    <button
                      type="button"
                      onClick={() => addCanvasElement("shape")}
                      className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-[11px] text-amber-300"
                    >
                      + Плашка
                    </button>
                    <button
                      type="button"
                      onClick={() => addCanvasElement("table")}
                      className="px-2 py-1 rounded bg-white/8 hover:bg-white/15 text-[11px] text-amber-300"
                    >
                      + Таблица
                    </button>
                  </div>
                </div>

                {elements.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {elements.map((el, i) => (
                      <div
                        key={el.id}
                        className={`inline-flex items-center rounded-md text-[11px] border transition ${
                          selectedEl?.id === el.id
                            ? "border-amber-400 bg-amber-500/20 text-white font-semibold"
                            : "border-white/10 bg-white/5 text-slate-300 hover:bg-white/10"
                        } ${el.hidden ? "opacity-55" : ""}`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectCanvasElement?.(el.id)}
                          className={`px-2 py-1 ${el.hidden ? "line-through" : ""}`}
                        >
                          #{i + 1} {elementTypeLabel(el)}
                        </button>
                        <button
                          type="button"
                          data-el-visibility={el.id}
                          title={el.hidden ? "Показать элемент" : "Скрыть элемент"}
                          aria-label={el.hidden ? "Показать элемент" : "Скрыть элемент"}
                          onClick={(e) => {
                            e.stopPropagation();
                            updateElementById(el.id, { hidden: !el.hidden });
                          }}
                          className="px-1.5 py-1 border-l border-white/10 hover:text-amber-300"
                        >
                          {el.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {selectedEl && (
                  <div className="p-3 rounded-xl bg-white/[0.04] border border-white/15 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase text-amber-300">
                        Выбран: {elementTypeLabel(selectedEl)}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onChangeSlide((s) =>
                              s.layout === "canvas"
                                ? {
                                    ...s,
                                    data: {
                                      ...s.data,
                                      fullBleed: true,
                                      showHeader: false,
                                      showFooter: false,
                                      elements: s.data.elements.map((el) =>
                                        el.id === selectedEl.id
                                          ? { ...el, x: 0, y: 0, w: 1280, h: 720, hidden: false }
                                          : el
                                      )
                                    }
                                  }
                                : s
                            )
                          }
                          className="text-[11px] px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 hover:bg-amber-500/30 inline-flex items-center gap-1"
                        >
                          <Maximize2 className="w-3 h-3" /> Во весь экран
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSelectedEl({ hidden: !selectedEl.hidden })}
                          className="text-[11px] px-2 py-0.5 rounded bg-white/5 text-slate-300 hover:text-white inline-flex items-center gap-1"
                        >
                          {selectedEl.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                          {selectedEl.hidden ? "Показать" : "Скрыть"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const maxZ = Math.max(0, ...elements.map((e) => e.zIndex ?? 0));
                            const copy: CanvasElement = {
                              ...structuredClone(selectedEl),
                              id: `el-${Math.random().toString(36).slice(2, 8)}`,
                              x: Math.min(1200, selectedEl.x + 24),
                              y: Math.min(640, selectedEl.y + 24),
                              zIndex: maxZ + 1
                            };
                            onChangeSlide((s) =>
                              s.layout === "canvas"
                                ? { ...s, data: { ...s.data, elements: [...s.data.elements, copy] } }
                                : s
                            );
                            onSelectCanvasElement?.(copy.id);
                          }}
                          className="text-[11px] px-2 py-0.5 rounded bg-white/5 text-slate-300 hover:text-white inline-flex items-center gap-1"
                        >
                          <Copy className="w-3 h-3" /> Дубль
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSelectedEl({ zIndex: (selectedEl.zIndex ?? 1) + 1 })}
                          className="text-[11px] px-2 py-0.5 rounded bg-white/5 text-slate-300 hover:text-white"
                          title="На слой выше"
                        >
                          Выше
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSelectedEl({ zIndex: Math.max(0, (selectedEl.zIndex ?? 1) - 1) })}
                          className="text-[11px] px-2 py-0.5 rounded bg-white/5 text-slate-300 hover:text-white"
                          title="На слой ниже"
                        >
                          Ниже
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSelectedEl({ zIndex: Math.max(0, ...elements.map((e) => e.zIndex ?? 0)) + 1 })}
                          className="text-[11px] px-2 py-0.5 rounded bg-white/5 text-slate-300 hover:text-white"
                        >
                          Наверх
                        </button>
                        <button
                          type="button"
                          onClick={() => updateSelectedEl({ zIndex: 0 })}
                          className="text-[11px] px-2 py-0.5 rounded bg-white/5 text-slate-300 hover:text-white"
                        >
                          Назад
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onChangeSlide((s) =>
                              s.layout === "canvas"
                                ? {
                                    ...s,
                                    data: {
                                      ...s.data,
                                      elements: s.data.elements.filter((el) => el.id !== selectedEl.id)
                                    }
                                  }
                                : s
                            );
                            onSelectCanvasElement?.(null);
                          }}
                          className="text-[11px] px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" /> Удалить
                        </button>
                      </div>
                    </div>

                    <CanvasProperties key={selectedEl.id} element={selectedEl} update={updateSelectedEl}/>
                    {(selectedEl.type === "text" || selectedEl.type === "shape") && (
                      <>
                        <textarea
                          rows={3}
                          value={selectedEl.content || ""}
                          onChange={(e) => updateSelectedEl(patchCanvasText(selectedEl, e.target.value))}
                          placeholder="Текст элемента..."
                          className="w-full rounded-lg bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                        />
                        <div className="grid grid-cols-5 gap-1.5 items-center">
                          <div>
                            <label className="text-[10px] text-slate-400 block">Шрифт</label>
                            <input
                              type="number"
                              min={10}
                              max={120}
                              value={selectedEl.style?.fontSize ?? 24}
                              onChange={(e) =>
                                updateSelectedEl({
                                  style: { ...selectedEl.style, fontSize: Number(e.target.value) || 24 }
                                })
                              }
                              className="w-full rounded bg-white/5 border border-white/15 px-1.5 py-1 text-xs text-white"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-400 block">Жирность</label>
                            <select
                              value={selectedEl.style?.fontWeight ?? "normal"}
                              onChange={(e) =>
                                updateSelectedEl({
                                  style: {
                                    ...selectedEl.style,
                                    fontWeight: e.target.value as "normal" | "bold" | "black"
                                  }
                                })
                              }
                              className="w-full rounded bg-white/5 border border-white/15 px-1 py-1 text-[11px] text-white"
                            >
                              <option value="normal" className="bg-[#0B1121]">Обычный</option>
                              <option value="bold" className="bg-[#0B1121]">Жирный</option>
                              <option value="black" className="bg-[#0B1121]">Сверхж.</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-400 block">Выравн.</label>
                            <select
                              value={selectedEl.style?.align ?? "left"}
                              onChange={(e) =>
                                updateSelectedEl({
                                  style: {
                                    ...selectedEl.style,
                                    align: e.target.value as "left" | "center" | "right"
                                  }
                                })
                              }
                              className="w-full rounded bg-white/5 border border-white/15 px-1 py-1 text-[11px] text-white"
                            >
                              <option value="left" className="bg-[#0B1121]">Слева</option>
                              <option value="center" className="bg-[#0B1121]">Центр</option>
                              <option value="right" className="bg-[#0B1121]">Справа</option>
                            </select>
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-400 block">Текст</label>
                            <input
                              type="color"
                              value={selectedEl.style?.color || "#F8FAFC"}
                              onChange={(e) =>
                                updateSelectedEl({ style: { ...selectedEl.style, color: e.target.value } })
                              }
                              className="w-full h-7 rounded bg-transparent border border-white/20 p-0 cursor-pointer"
                            />
                          </div>
                          <div>
                            <label className="text-[10px] text-slate-400 block">Плашка</label>
                            <input
                              type="color"
                              value={
                                selectedEl.style?.backgroundColor?.startsWith("#")
                                  ? selectedEl.style.backgroundColor
                                  : "#1E293B"
                              }
                              onChange={(e) =>
                                updateSelectedEl({
                                  style: { ...selectedEl.style, backgroundColor: e.target.value }
                                })
                              }
                              className="w-full h-7 rounded bg-transparent border border-white/20 p-0 cursor-pointer"
                            />
                          </div>
                        </div>
                      </>
                    )}

                    {selectedEl.type === "image" && (
                      <ImageUploader
                        label="Изображение элемента"
                        imageUrl={selectedEl.imageUrl}
                        imageFit={selectedEl.imageFit ?? "contain"}
                        mediaStyle={selectedEl.mediaStyle}
                        showFitToggle
                        authHeaders={authHeaders}
                        onChangeUrl={(url) => updateSelectedEl({ imageUrl: url })}
                        onChangeFit={(fit) => updateSelectedEl({ imageFit: fit })}
                        onChangeMediaStyle={(style) => updateSelectedEl({ mediaStyle: style })}
                      />
                    )}

                    {selectedEl.type === "video" && (
                      <ImageUploader
                        acceptVideo
                        label="Видео элемента (MP4 / WebM)"
                        imageUrl={selectedEl.mediaUrl}
                        imageFit={selectedEl.imageFit ?? "contain"}
                        mediaStyle={selectedEl.mediaStyle}
                        videoOptions={selectedEl.videoOptions}
                        showFitToggle
                        authHeaders={authHeaders}
                        onChangeUrl={(url) => updateSelectedEl({ mediaUrl: url })}
                        onChangeFit={(fit) => updateSelectedEl({ imageFit: fit })}
                        onChangeMediaStyle={(style) => updateSelectedEl({ mediaStyle: style })}
                        onChangeVideoOptions={(opts) => updateSelectedEl({ videoOptions: opts })}
                      />
                    )}

                    {selectedEl.type === "html" && (
                      <HtmlCodeEditor
                        label="HTML-код элемента (рендерится изолированно)"
                        value={selectedEl.htmlCode || ""}
                        allowScripts={Boolean(selectedEl.allowScripts)}
                        onChangeValue={(val) => updateSelectedEl({ htmlCode: val })}
                        onChangeAllowScripts={(val) => updateSelectedEl({ allowScripts: val })}
                      />
                    )}

                    {selectedEl.type === "embed" && (
                      <div>
                        <label className="text-[11px] text-slate-300 block mb-1">URL для iframe</label>
                        <input
                          type="url"
                          value={selectedEl.embedUrl || ""}
                          onChange={(e) => updateSelectedEl({ embedUrl: e.target.value })}
                          placeholder="https://www.figma.com/embed?..."
                          className="w-full rounded bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                        />
                      </div>
                    )}

                    {selectedEl.type === "table" && (selectedEl.cellStyles || selectedEl.chartColors || selectedEl.chartKind ? (
                      <CanvasCells key={selectedEl.id} element={selectedEl} update={updateSelectedEl}/>
                    ) : (
                      <div>
                        <label className="text-[11px] text-slate-300 block mb-1">
                          Строки таблицы (разделитель ячеек: <code>|</code>)
                        </label>
                        <textarea
                          rows={4}
                          value={(selectedEl.rows ?? []).map((r) => r.join(" | ")).join("\n")}
                          onChange={(e) =>
                            updateSelectedEl({
                              rows: e.target.value
                                .split("\n")
                                .map((line) => line.split("|").map((cell) => cell.trim()))
                            })
                          }
                          className="w-full rounded bg-white/5 border border-white/15 px-2.5 py-1.5 text-xs font-mono text-white"
                        />
                      </div>
                    ))}

                    <div className="flex flex-wrap gap-1 pt-1 border-t border-white/10">
                      <span className="text-[10px] text-slate-400 mr-1 self-center">Выровнять:</span>
                      <button
                        type="button"
                        onClick={() => updateSelectedEl({ x: Math.round((1280 - selectedEl.w) / 2) })}
                        className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-slate-300 hover:text-white"
                      >
                        Центр X
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedEl({ y: Math.round((720 - selectedEl.h) / 2) })}
                        className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-slate-300 hover:text-white"
                      >
                        Центр Y
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedEl({ x: 48 })}
                        className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-slate-300 hover:text-white"
                      >
                        Слева
                      </button>
                      <button
                        type="button"
                        onClick={() => updateSelectedEl({ x: Math.max(0, 1280 - selectedEl.w - 48) })}
                        className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] text-slate-300 hover:text-white"
                      >
                        Справа
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[10px] text-slate-400 pt-1">
                      <label>
                        Прозрачность: {Math.round((selectedEl.style?.opacity ?? 1) * 100)}%
                        <input
                          type="range"
                          min={10}
                          max={100}
                          step={5}
                          value={Math.round((selectedEl.style?.opacity ?? 1) * 100)}
                          onChange={(e) =>
                            updateSelectedEl({
                              style: { ...selectedEl.style, opacity: Number(e.target.value) / 100 }
                            })
                          }
                          className="w-full accent-amber-400 mt-0.5"
                        />
                      </label>
                      <label>
                        Скругление: {selectedEl.style?.borderRadius ?? 0}px
                        <input
                          type="range"
                          min={0}
                          max={48}
                          step={2}
                          value={selectedEl.style?.borderRadius ?? 0}
                          onChange={(e) =>
                            updateSelectedEl({
                              style: { ...selectedEl.style, borderRadius: Number(e.target.value) }
                            })
                          }
                          className="w-full accent-amber-400 mt-0.5"
                        />
                      </label>
                      <div className="flex items-end gap-1">
                        <label className="flex-1">
                          Рамка: {selectedEl.style?.borderWidth ?? 0}px
                          <input
                            type="range"
                            min={0}
                            max={12}
                            step={1}
                            value={selectedEl.style?.borderWidth ?? 0}
                            onChange={(e) =>
                              updateSelectedEl({
                                style: {
                                  ...selectedEl.style,
                                  borderWidth: Number(e.target.value),
                                  borderColor: selectedEl.style?.borderColor || "#f59e0b"
                                }
                              })
                            }
                            className="w-full accent-amber-400 mt-0.5"
                          />
                        </label>
                        <input
                          type="color"
                          title="Цвет рамки"
                          value={
                            selectedEl.style?.borderColor?.startsWith("#")
                              ? selectedEl.style.borderColor
                              : "#f59e0b"
                          }
                          onChange={(e) =>
                            updateSelectedEl({
                              style: { ...selectedEl.style, borderColor: e.target.value }
                            })
                          }
                          className="w-6 h-6 rounded bg-transparent border border-white/20 p-0 cursor-pointer shrink-0"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-4 gap-1.5 text-[10px] text-slate-400">
                      <label>
                        X
                        <input
                          type="number"
                          value={selectedEl.x}
                          onChange={(e) => updateSelectedEl({ x: Number(e.target.value) || 0 })}
                          className="w-full mt-0.5 rounded bg-white/5 border border-white/15 px-1.5 py-0.5 text-xs text-white"
                        />
                      </label>
                      <label>
                        Y
                        <input
                          type="number"
                          value={selectedEl.y}
                          onChange={(e) => updateSelectedEl({ y: Number(e.target.value) || 0 })}
                          className="w-full mt-0.5 rounded bg-white/5 border border-white/15 px-1.5 py-0.5 text-xs text-white"
                        />
                      </label>
                      <label>
                        W
                        <input
                          type="number"
                          value={selectedEl.w}
                          onChange={(e) => updateSelectedEl({ w: Math.max(20, Number(e.target.value) || 100) })}
                          className="w-full mt-0.5 rounded bg-white/5 border border-white/15 px-1.5 py-0.5 text-xs text-white"
                        />
                      </label>
                      <label>
                        H
                        <input
                          type="number"
                          value={selectedEl.h}
                          onChange={(e) => updateSelectedEl({ h: Math.max(20, Number(e.target.value) || 60) })}
                          className="w-full mt-0.5 rounded bg-white/5 border border-white/15 px-1.5 py-0.5 text-xs text-white"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}

import { CanvasCells, CanvasProperties, applyCanvasStyle } from "./CanvasProperties";
import { patchCanvasText } from "../slides/layouts/CanvasText";
import { useId, useState, type ReactNode } from "react";
import { hasAppearanceOverride, slidePicture, stageAppearance } from "../design-system/stageAppearance";
import { TransitionEditor } from "./TransitionEditor";
import { TextFormatEditor } from "./TextFormatEditor";
import type { TransitionTime } from "@annual/shared";
import { confirmSlotReset, restyle } from "../local/StylePicker";
import { ActivityStyleEditor } from "./ActivityStyleEditor";
import { BackgroundImageEditor } from "./BackgroundImageEditor";
import { usesHandoff } from "../handoff/HandoffSlide";
import { activeOriginal, OriginalFields, originalValues } from "../local/OriginalPicker";
import {ChartPaste} from "../local/ChartPaste";
import {
  getSlideMaxStep,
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
import { AlertTriangle, Copy, Eye, EyeOff, Maximize2, Plus, Trash2 } from "lucide-react";
import { ImageUploader } from "./ImageUploader";
import "./editor-panel.css";

// Shared archetype names that need a plainer title in this panel.
const PLAIN_TITLES: Partial<Record<Slide["layout"], string>> = {
  bento: "Сетка блоков",
  media: "Картинка с приближением"
};

const HTML_TEMPLATES: Array<{ label: string; scripts?: boolean; html: string }> = [
  {
    label: "Карточка с цифрой",
    html: `<div style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 20% 20%,#1e1b4b,#050814);font-family:system-ui,sans-serif;color:#fff;"><div style="text-align:center;padding:48px 64px;border:1px solid rgba(255,255,255,.15);border-radius:28px;background:rgba(255,255,255,.04);"><div style="font-size:18px;letter-spacing:.18em;color:#a78bfa;text-transform:uppercase;">Рост за год</div><div style="font-size:96px;font-weight:900;line-height:1.05;margin:12px 0;">+142%</div><div style="font-size:20px;color:#cbd5e1;">Выручка ключевых направлений</div></div></div>`
  },
  {
    label: "Неоновый баннер",
    html: `<div style="margin:0;height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:linear-gradient(135deg,#0f172a,#312e81,#0f172a);font-family:system-ui,sans-serif;color:#fff;text-align:center;padding:40px;"><div style="font-size:64px;font-weight:900;background:linear-gradient(90deg,#fbbf24,#f472b6,#60a5fa);-webkit-background-clip:text;color:transparent;">ИТОГИ ГОДА 2026</div><div style="font-size:24px;color:#e2e8f0;margin-top:16px;max-width:720px;">Главные запуски, цифры и планы на следующий год</div></div>`
  },
  {
    label: "Счётчик",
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
  const id = useId();
  return (
    <div className="ep-stack">
      <div>
        <label className="ep-label" htmlFor={id}>{label}</label>
        <textarea id={id}
          rows={rows}
          value={value}
          onChange={(e) => onChangeValue(e.target.value)}
          placeholder={placeholder}
          className="ep-input ep-code"
        />
      </div>
      <label className="ep-check">
        <input
          type="checkbox"
          checked={allowScripts}
          onChange={(e) => onChangeAllowScripts(e.target.checked)}
        />
        <span>Разрешить скрипты</span>
      </label>
      <div className="ep-wrap" role="group" aria-label="Примеры кода">
        <span className="ep-hint">Подставить пример</span>
        {HTML_TEMPLATES.map((tpl) => (
          <button
            key={tpl.label}
            type="button"
            onClick={() => {
              onChangeValue(tpl.html);
              if (tpl.scripts) onChangeAllowScripts(true);
            }}
            className="ep-btn ep-chip"
          >
            {tpl.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function ScreenElementToggle({
  toggleKey,
  label,
  active,
  onClick
}: {
  toggleKey: string;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <label className="ep-check">
      <input type="checkbox" data-toggle-key={toggleKey} checked={active} onChange={onClick} />
      <span>{label}</span>
    </label>
  );
}

/** Open from the start when it holds something, then only the user opens or closes it. */
function FilledDetails({filled, title, children}: {filled: boolean; title: string; children: ReactNode}) {
  const [open] = useState(filled);
  return <details className="ep-more" open={open}><summary>{title}</summary>{children}</details>;
}

function Theses({values, change}: {values: string[]; change: (values: string[]) => void}) {
  return <fieldset className="ep-stack">
    <legend className="ep-label mb-1.5">Тезисы</legend>
    {values.map((text, index) => <div key={index} className="ep-row">
      <textarea rows={1} className="ep-input" aria-label={`Тезис ${index+1}`}
        value={text} onChange={event => change(values.map((v, i) => i === index ? event.target.value : v))}/>
      <button type="button" className="ep-delete" aria-label={`Удалить тезис ${index+1}`} title={`Удалить тезис ${index+1}`}
        onClick={() => change(values.filter((_, i) => i !== index))}><Trash2 size={14} aria-hidden/></button>
    </div>)}
    <button className="ep-btn ep-add self-start" type="button" onClick={() => change([...values, ""])}>
      <Plus size={14} aria-hidden /> Добавить тезис
    </button>
  </fieldset>;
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
        <button type="button" className="ep-btn ep-chip" onClick={onSeparate}>Сделать независимым</button></div>}
      {warnings.map((w, i) => (
        <div key={i} className="ep-warn">
          <AlertTriangle size={16} aria-hidden />
          <span>{w}</span>
        </div>
      ))}

      <div className="ep-stack">
        <h2 className="ep-panel-title">
          {PLAIN_TITLES[slide.layout] ?? SLIDE_ARCHETYPES.find(a=>a.layout===slide.layout && (slide.layout!=="interactive" || slide.data.interactiveType===a.kind))?.label ?? "Содержимое слайда"}
        </h2>
        <div className="le-editor-tabs ep-tabs" role="tablist" aria-label="Разделы редактора слайда">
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
        <div className="ep-fields" role="tabpanel" aria-label="Оформление слайда">
          <label className="ep-label">
            Тема слайда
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
              className="ep-input"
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

          {!handoff && <div className="ep-field">
            <div className="ep-head">
              <span className="ep-label">Акцентный цвет</span>
              {slide.accentOverride && (
                <button
                  type="button"
                  onClick={() => onChangeSlide((s) => ({ ...s, accentOverride: undefined }))}
                  className="ep-link ep-quiet"
                >
                  Сбросить
                </button>
              )}
            </div>
            <div className="ep-wrap">
              {QUICK_ACCENT_COLORS.slice(0, 8).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  aria-label={`Акцентный цвет ${hex}`}
                  aria-pressed={slide.accentOverride?.toLowerCase() === hex.toLowerCase()}
                  onClick={() => onChangeSlide((s) => ({ ...s, accentOverride: hex }))}
                  className="ep-swatch"
                  style={{ backgroundColor: hex }}
                />
              ))}
              <input aria-label="Свой акцентный цвет"
                type="color"
                title="Свой акцентный цвет"
                value={appearance.liveAccent === false ? "#5848c3" : appearance.theme.accent}
                onChange={(e) => {
                  const accentOverride = e.currentTarget.value;
                  onChangeSlide((s) => ({ ...s, accentOverride }));
                }}
                className="ep-color"
              />
            </div>
          </div>}
          {picture ? null : handoff ? (
            <p className="ep-hint">
              Картинку можно добавить к текущей теме. Чтобы настроить акцентный цвет, выберите классическую тему.
            </p>
          ) : <label className="ep-label">
            Эффект фона
            <select
              title="Фон слайда"
              value={slide.bgStyle || ""}
              onChange={(e) => {
                const val = e.target.value as BgStyle | "";
                onChangeSlide((s) => ({ ...s, bgStyle: val || undefined }));
              }}
              className="ep-input"
            >
              <option value="">{slide.layout === "interactive" ? "Авто" : "Как у раздела"}</option>
              {BG_STYLE_OPTIONS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>}

          {slide.layout === "interactive" ? (
            <ActivityStyleEditor key={slide.id} slide={slide} color={appearance.swatch} ink={appearance.theme.text} allSlides={allSlides}
              polls={polls} quizzes={quizzes} authHeaders={authHeaders} change={onChangeSlide} copy={onCopyStyle} />
          ) : (
            <BackgroundImageEditor slide={slide} authHeaders={authHeaders}
              onChange={backgroundImage => onChangeSlide(s => ({ ...s, backgroundImage }))} />
          )}
          {!original && slide.layout !== "interactive" && <TextFormatEditor label="Шрифт заголовка"
            fields={{title:"Заголовок"}} styles={slide.titleStyle && {title:slide.titleStyle}}
            change={styles => onChangeSlide(s => ({...s, titleStyle:styles?.title}))}/>}
          <TransitionEditor scope="slide" value={slide.transitionMs} inherited={deckTransition}
            change={transitionMs => onChangeSlide(s => ({ ...s, transitionMs }))}/>
          <p className="ep-hint">
            Настройки действуют только на этот слайд. Стиль всей презентации меняется кнопкой «Стиль» вверху.
          </p>
        </div>
      )}

      {activeTab === "notes" && (
        <div className="ep-fields" role="tabpanel" aria-label="Заметки спикера">
          <div>
            <label className="ep-label" htmlFor="ep-notes">Заметки спикера</label>
            <textarea id="ep-notes"
              rows={8}
              value={slide.speakerNotes}
              onChange={(e) => onChangeSlide((s) => ({ ...s, speakerNotes: e.target.value }))}
              placeholder="Например: рассказать, как изменились продажи"
              className="ep-input"
            />
          </div>
          <p className="ep-hint">
            Текст видите только вы, в пульте ведущего.
            {getSlideMaxStep(slide) > 0 && " Шаги слайда переключаются кнопками под ним."}
          </p>
        </div>
      )}

      <div hidden={activeTab !== "content"} role="tabpanel" aria-label="Контент слайда">
        {/* Keyed so an open section or an unfinished link does not carry over to the next slide. */}
        <div key={slide.id} className="ep-fields">

          {slide.layout === "anchor" && (
            <>
              <div>
                <label className="ep-label" htmlFor="ep-anchor-eyebrow">Надпись сверху</label>
                <textarea rows={1} id="ep-anchor-eyebrow"
                  value={slide.data.eyebrow || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "anchor" ? { ...s, data: { ...s.data, eyebrow: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-anchor-value">Крупная цифра или факт</label>
                <textarea rows={1} id="ep-anchor-value"
                  value={slide.data.bigValue}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "anchor" ? { ...s, data: { ...s.data, bigValue: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-anchor-headline">Заголовок</label>
                <textarea rows={1} id="ep-anchor-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "anchor" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-anchor-subtext">Подпись</label>
                <textarea id="ep-anchor-subtext"
                  rows={2}
                  value={slide.data.subtext || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "anchor" ? { ...s, data: { ...s.data, subtext: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
            </>
          )}

          {slide.layout === "bento" && (
            <>
              <div>
                <label className="ep-label" htmlFor="ep-bento-headline">Заголовок</label>
                <textarea rows={1} id="ep-bento-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "bento" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-bento-subtitle">Подзаголовок</label>
                <textarea rows={1} id="ep-bento-subtitle"
                  value={slide.data.subtitle || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "bento" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <section className="ep-group">
                <h3 className="ep-title">Блоки <span className="ep-count">{slide.data.items.length} из 8</span></h3>
                {slide.data.items.map((item, idx) => (
                  <div key={idx} className="ep-card">
                    <div className="ep-card-head">
                      <strong>Блок {idx + 1}</strong>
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
                          aria-label={`Удалить блок ${idx + 1}`}
                          title={`Удалить блок ${idx + 1}`}
                          className="ep-delete"
                        >
                          <Trash2 size={14} aria-hidden />
                        </button>
                      )}
                    </div>
                    <div className="ep-pair">
                      <label className="ep-label">
                        Метка
                        <textarea rows={1}
                          value={item.tag || ""}
                          aria-label={`Метка блока ${idx + 1}`}
                          placeholder="Метка"
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "bento") return s;
                              const items = [...s.data.items];
                              items[idx] = { ...items[idx], tag: e.target.value };
                              return { ...s, data: { ...s.data, items } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Цифра
                        <textarea rows={1}
                          value={item.value || ""}
                          aria-label={`Цифра блока ${idx + 1}`}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "bento") return s;
                              const items = [...s.data.items];
                              items[idx] = { ...items[idx], value: e.target.value };
                              return { ...s, data: { ...s.data, items } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                    </div>
                    <label className="ep-label">
                      Заголовок
                      <textarea rows={1}
                        value={item.title}
                        aria-label={`Заголовок блока ${idx + 1}`}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "bento") return s;
                            const items = [...s.data.items];
                            items[idx] = { ...items[idx], title: e.target.value };
                            return { ...s, data: { ...s.data, items } };
                          })
                        }
                        className="ep-input"
                      />
                    </label>
                    <label className="ep-label">
                      Описание
                      <textarea aria-label={`Описание блока ${idx + 1}`}
                        rows={2}
                        value={item.detail}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "bento") return s;
                            const items = [...s.data.items];
                            items[idx] = { ...items[idx], detail: e.target.value };
                            return { ...s, data: { ...s.data, items } };
                          })
                        }
                        className="ep-input"
                      />
                    </label>
                    <FilledDetails filled={Boolean(item.imageUrl)} title="Картинка">
                      <div className="ep-stack">
                        <ImageUploader
                          label={`Картинка блока ${idx + 1}`}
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
                    </FilledDetails>
                    <TextFormatEditor label={`Шрифт блока ${idx + 1}`} styles={item.textStyles}
                      fields={{title:"Заголовок", detail:"Описание", value:"Цифра", tag:"Метка"}}
                      change={textStyles => onChangeSlide(s => s.layout === "bento" ? {...s, data:{...s.data,
                        items:s.data.items.map((it, i) => i === idx ? {...it, textStyles} : it)
                      }} : s)}/>
                  </div>
                ))}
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
                    className="ep-btn ep-add"
                  >
                    <Plus size={14} aria-hidden /> Добавить блок
                  </button>
                )}
              </section>
              <section className="ep-group">
                <h3 className="ep-title">Показ по шагам</h3>
                <label className="ep-check">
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
                  <span>Выделять блоки по шагам</span>
                </label>
                <label className="ep-check">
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
                  <span>Показывать картинку, когда блок выделен</span>
                </label>
                {slide.data.revealImagesOnFocus && (
                  <label className="ep-check">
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
                    <span>В конце показать все блоки с картинками</span>
                  </label>
                )}
              </section>
            </>
          )}

          {slide.layout === "chapter" && (
            <>
              <div>
                <label className="ep-label">Заголовок главы
                  <textarea rows={1} value={slide.data.headline ?? product?.name ?? ""}
                    placeholder="Название главы"
                    onChange={e => onChangeSlide(s => s.layout === "chapter"
                      ? { ...s, data: { ...s.data, headline: e.target.value } } : s)}
                    className="ep-input" />
                </label>
                {product?.name?.trim() && (slide.data.headline === undefined
                  ? <p className="ep-hint mt-1.5">Используется название раздела.</p>
                  : <button type="button" className="ep-btn ep-chip mt-1.5" onClick={() => onChangeSlide(s => s.layout === "chapter"
                    ? { ...s, data: { ...s.data, headline: undefined } } : s)}>Взять название раздела</button>)}
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-chapter-milestone">Главная веха года</label>
                <textarea id="ep-chapter-milestone"
                  rows={2}
                  aria-label="Главная веха года"
                  value={slide.data.milestone}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chapter" ? { ...s, data: { ...s.data, milestone: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-chapter-status">Статус</label>
                <textarea rows={1} id="ep-chapter-status"
                  value={slide.data.statusLabel || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chapter" ? { ...s, data: { ...s.data, statusLabel: e.target.value } } : s
                    )
                  }
                  className="ep-input"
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
              <div>
                <label className="ep-label" htmlFor="ep-media-tag">Надпись сверху</label>
                <textarea rows={1} id="ep-media-tag"
                  value={slide.data.tag || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "media" ? { ...s, data: { ...s.data, tag: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-media-headline">Заголовок</label>
                <textarea rows={1} id="ep-media-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "media" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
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
                <label className="ep-label" htmlFor="ep-media-caption">Подпись под картинкой</label>
                <textarea rows={1} id="ep-media-caption"
                  value={slide.data.caption || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "media" ? { ...s, data: { ...s.data, caption: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>

              <FilledDetails filled={Boolean(slide.data.focusPoints?.length)} title="Приближение по шагам">
                <div className="ep-stack">
                  <p className="ep-hint">Каждый шаг показа приближает одну точку картинки.</p>
                  {(slide.data.focusPoints ?? []).map((fp, idx) => (
                    <div key={idx} className="ep-card">
                      <div className="ep-card-head">
                        <strong>Точка {idx + 1}</strong>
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
                          aria-label={`Удалить точку ${idx + 1}`}
                          title={`Удалить точку ${idx + 1}`}
                          className="ep-delete"
                        >
                          <Trash2 size={14} aria-hidden />
                        </button>
                      </div>
                      <label className="ep-label">
                        Название
                        <textarea rows={1} aria-label={`Название точки ${idx + 1}`}
                          value={fp.label}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "media") return s;
                              const fps = [...(s.data.focusPoints ?? [])];
                              fps[idx] = { ...fps[idx], label: e.target.value };
                              return { ...s, data: { ...s.data, focusPoints: fps } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <div className="ep-trio">
                        <label className="ep-label">
                          Слева, %
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={fp.x}
                            onChange={(e) =>
                              onChangeSlide((s) => {
                                if (s.layout !== "media") return s;
                                const fps = [...(s.data.focusPoints ?? [])];
                                fps[idx] = { ...fps[idx], x: Number(e.target.value) };
                                return { ...s, data: { ...s.data, focusPoints: fps } };
                              })
                            }
                            className="ep-input"
                          />
                        </label>
                        <label className="ep-label">
                          Сверху, %
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={fp.y}
                            onChange={(e) =>
                              onChangeSlide((s) => {
                                if (s.layout !== "media") return s;
                                const fps = [...(s.data.focusPoints ?? [])];
                                fps[idx] = { ...fps[idx], y: Number(e.target.value) };
                                return { ...s, data: { ...s.data, focusPoints: fps } };
                              })
                            }
                            className="ep-input"
                          />
                        </label>
                        <label className="ep-label">
                          Увеличение
                          <input
                            type="number"
                            step={0.2}
                            min={1.2}
                            max={3}
                            value={fp.scale}
                            onChange={(e) =>
                              onChangeSlide((s) => {
                                if (s.layout !== "media") return s;
                                const fps = [...(s.data.focusPoints ?? [])];
                                fps[idx] = { ...fps[idx], scale: Number(e.target.value) };
                                return { ...s, data: { ...s.data, focusPoints: fps } };
                              })
                            }
                            className="ep-input"
                          />
                        </label>
                      </div>
                    </div>
                  ))}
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
                    className="ep-btn ep-add self-start"
                  >
                    <Plus size={14} aria-hidden /> Добавить точку
                  </button>
                </div>
              </FilledDetails>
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
                <div>
                  <span className="ep-label">Что показать</span>
                  <div className="cs-segments ep-seg ep-seg-2 mt-1.5" role="group" aria-label="Что показать">
                    {(
                      [
                        ["image", "Картинка"],
                        ["video", "Видео"],
                        ["embed", "Веб-страница"],
                        ["html", "Свой код"]
                      ] as const
                    ).map(([m, lbl]) => (
                      <button
                        key={m}
                        type="button"
                        aria-pressed={slide.data.mode === m}
                        onClick={() => patchSandbox({ mode: m })}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>

                {(slide.data.mode === "video" || slide.data.mode === "image") && (
                  <ImageUploader
                    acceptVideo={slide.data.mode === "video"}
                    label={slide.data.mode === "video" ? "Видео" : "Картинка"}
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
                    <label className="ep-label" htmlFor="ep-sandbox-embed">Ссылка на страницу</label>
                    <input id="ep-sandbox-embed"
                      type="url"
                      value={slide.data.embedUrl || ""}
                      onChange={(e) => patchSandbox({ embedUrl: e.target.value })}
                      placeholder="https://www.figma.com/embed?..."
                      className="ep-input"
                    />
                    <p className="ep-hint mt-1.5">Подойдёт страница, которую сервис разрешает встраивать, например макет Figma.</p>
                  </div>
                )}

                {slide.data.mode === "html" && (
                  <HtmlCodeEditor
                    label="HTML-код"
                    value={slide.data.htmlCode || ""}
                    allowScripts={Boolean(slide.data.allowScripts)}
                    onChangeValue={(val) => patchSandbox({ htmlCode: val })}
                    onChangeAllowScripts={(val) => patchSandbox({ allowScripts: val })}
                  />
                )}

                <div>
                  <label className="ep-label" htmlFor="ep-sandbox-headline">Заголовок</label>
                  <textarea rows={1} id="ep-sandbox-headline"
                    value={slide.data.headline || ""}
                    onChange={(e) => patchSandbox({ headline: e.target.value })}
                    className="ep-input"
                  />
                </div>
                <div>
                  <label className="ep-label" htmlFor="ep-sandbox-caption">Подпись снизу</label>
                  <textarea rows={1} id="ep-sandbox-caption"
                    value={slide.data.caption || ""}
                    onChange={(e) => patchSandbox({ caption: e.target.value })}
                    className="ep-input"
                  />
                </div>

                <details className="ep-more">
                  <summary>Экран и фон</summary>
                  <div className="ep-stack">
                    <div className="ep-pair ep-checks" role="group" aria-label="Элементы экрана">
                      <ScreenElementToggle
                        toggleKey="fullBleed"
                        label="Во весь экран"
                        active={isFullBleed}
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
                    <div className="ep-tint">
                      <label className="ep-label">Цвет фона
                        <input id="ep-background"
                          type="color"
                          value={slide.data.backgroundColor || "#050814"}
                          onChange={(e) => patchSandbox({ backgroundColor: e.target.value })}
                          className="ep-color"
                        />
                      </label>
                      {slide.data.backgroundColor && (
                        <button
                          type="button"
                          onClick={() => patchSandbox({ backgroundColor: undefined })}
                          className="ep-link ep-quiet"
                        >
                          Сбросить
                        </button>
                      )}
                    </div>
                  </div>
                </details>
              </>
            );
          })()}

          {slide.layout === "showcase" && (
            <>
              <div>
                <label className="ep-label" htmlFor="ep-showcase-headline">Заголовок</label>
                <textarea rows={1} id="ep-showcase-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "showcase" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <Theses values={slide.data.features} change={features => onChangeSlide(s => s.layout === "showcase"
                ? {...s, data:{...s.data, features}} : s)}/>
              <label className="ep-check">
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
                <span>Выделять тезисы по шагам</span>
              </label>
              <div>
                <label className="ep-label" htmlFor="ep-showcase-impact">Результат</label>
                <textarea id="ep-showcase-impact"
                  rows={2}
                  value={slide.data.impact || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "showcase" ? { ...s, data: { ...s.data, impact: e.target.value } } : s
                    )
                  }
                  className="ep-input"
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
                <details className="ep-more">
                  <summary>График вместо картинки</summary>
                  <div className="ep-stack">
                    <div>
                      <label className="ep-label" htmlFor="ep-showcase-mockup-title">Заголовок графика</label>
                      <textarea rows={1} id="ep-showcase-mockup-title"
                        placeholder="Рост продаж"
                        value={slide.data.mockupTitle || ""}
                        onChange={(e) =>
                          onChangeSlide((s) =>
                            s.layout === "showcase" ? { ...s, data: { ...s.data, mockupTitle: e.target.value } } : s
                          )
                        }
                        className="ep-input"
                      />
                    </div>
                    <div>
                      <label className="ep-label" htmlFor="ep-showcase-mockup-version">Подпись справа</label>
                      <textarea rows={1} id="ep-showcase-mockup-version"
                        placeholder="2026"
                        value={slide.data.mockupVersion || ""}
                        onChange={(e) =>
                          onChangeSlide((s) =>
                            s.layout === "showcase" ? { ...s, data: { ...s.data, mockupVersion: e.target.value } } : s
                          )
                        }
                        className="ep-input"
                      />
                    </div>
                    <div>
                      <label className="ep-label" htmlFor="ep-showcase-mockup-points">Значения через запятую</label>
                      <input id="ep-showcase-mockup-points"
                        type="text"
                        placeholder="20, 40, 75, 95"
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
                        className="ep-input"
                      />
                    </div>
                  </div>
                </details>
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
              <div>
                <label className="ep-label" htmlFor="ep-hero-badge">Бейдж</label>
                <textarea rows={1} id="ep-hero-badge"
                  value={slide.data.badge}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "hero" ? { ...s, data: { ...s.data, badge: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-hero-headline">Заголовок</label>
                <textarea rows={1} id="ep-hero-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "hero" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-hero-lead">Подзаголовок</label>
                <textarea id="ep-hero-lead"
                  rows={2}
                  value={slide.data.lead}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "hero" ? { ...s, data: { ...s.data, lead: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <Theses values={slide.data.highlights} change={highlights => onChangeSlide(s => s.layout === "hero"
                ? {...s, data:{...s.data, highlights}} : s)}/>
              <label className="ep-check">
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
                <span>Выделять тезисы по шагам</span>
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
                <label className="ep-label" htmlFor="ep-kpi-headline">Заголовок</label>
                <textarea rows={1} id="ep-kpi-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "kpi" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-kpi-summary">Комментарий внизу</label>
                <textarea id="ep-kpi-summary"
                  rows={2}
                  value={slide.data.summaryText || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "kpi" ? { ...s, data: { ...s.data, summaryText: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>

              <section className="ep-group">
                <h3 className="ep-title">Метрики <span className="ep-count">{slide.data.metrics.length} из 6</span></h3>
                {slide.data.metrics.map((m, idx) => (
                  <div key={idx} className="ep-card">
                    <div className="ep-card-head">
                      <strong>Метрика {idx + 1}</strong>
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
                          aria-label={`Удалить метрику ${idx + 1}`}
                          title={`Удалить метрику ${idx + 1}`}
                          className="ep-delete"
                        >
                          <Trash2 size={14} aria-hidden />
                        </button>
                      )}
                    </div>
                    <label className="ep-label">
                      Название
                      <textarea rows={1} aria-label={`Название метрики ${idx + 1}`}
                        value={m.label}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "kpi") return s;
                            const next = [...s.data.metrics];
                            next[idx] = { ...next[idx], label: e.target.value };
                            return { ...s, data: { ...s.data, metrics: next } };
                          })
                        }
                        className="ep-input"
                      />
                    </label>
                    <div className="ep-pair">
                      <label className="ep-label">
                        Значение
                        <textarea rows={1} aria-label={`Значение метрики ${idx + 1}`}
                          value={m.value}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "kpi") return s;
                              const next = [...s.data.metrics];
                              next[idx] = { ...next[idx], value: e.target.value };
                              return { ...s, data: { ...s.data, metrics: next } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Дельта / тренд
                        <textarea rows={1} aria-label={`Дельта / тренд метрики ${idx + 1}`}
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
                          className="ep-input"
                        />
                      </label>
                    </div>
                    <TextFormatEditor label={`Шрифт метрики ${idx + 1}`} styles={m.textStyles}
                      fields={{title:"Название", value:"Значение", tag:"Дельта / тренд"}}
                      change={textStyles => onChangeSlide(s => s.layout === "kpi" ? {...s, data:{...s.data,
                        metrics:s.data.metrics.map((it, i) => i === idx ? {...it, textStyles} : it)
                      }} : s)}/>
                  </div>
                ))}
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
                    className="ep-btn ep-add"
                  >
                    <Plus size={14} aria-hidden /> Добавить метрику
                  </button>
                )}
              </section>
              <FilledDetails filled={Boolean(slide.data.quarters?.length)} title="График по кварталам">
                <div className="ep-stack">
                  {Boolean(slide.data.quarters?.length) && <div className="ep-points ep-bars" aria-hidden="true">
                    <span className="ep-label">Подпись</span><span className="ep-label">Высота, %</span>
                  </div>}
                  {(slide.data.quarters ?? []).map((q, qIdx) => (
                    <div key={qIdx} className="ep-points ep-bars">
                      <textarea rows={1} aria-label={`Подпись столбца ${qIdx + 1}`}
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
                        className="ep-input"
                      />
                      <input aria-label={`Высота столбца ${qIdx + 1} в процентах`}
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
                        className="ep-input"
                      />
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
                        aria-label={`Удалить столбец ${qIdx + 1}`}
                        title={`Удалить столбец ${qIdx + 1}`}
                        className="ep-delete"
                      >
                        <Trash2 size={14} aria-hidden />
                      </button>
                    </div>
                  ))}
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
                      className="ep-btn ep-add"
                    >
                      <Plus size={14} aria-hidden /> Добавить столбец
                    </button>
                  )}
                </div>
              </FilledDetails>
            </>
          )}

          {slide.layout === "comparison" && (
            <>
              <div>
                <label className="ep-label" htmlFor="ep-comparison-headline">Заголовок</label>
                <textarea rows={1} id="ep-comparison-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "comparison" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <span className="ep-label">Как показать</span>
                <div className="cs-segments ep-seg mt-1.5" role="group" aria-label="Как показать">
                  {(
                    [
                      ["table", "Таблица"],
                      ["toggle", "По очереди"]
                    ] as const
                  ).map(([mode, lbl]) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={(slide.data.displayMode ?? "table") === mode}
                      onClick={() =>
                        onChangeSlide((s) =>
                          s.layout === "comparison" ? { ...s, data: { ...s.data, displayMode: mode } } : s
                        )
                      }
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ep-pair">
                <div>
                  <label className="ep-label" htmlFor="ep-comparison-before">Колонка «Было»</label>
                  <textarea rows={1} id="ep-comparison-before"
                    value={slide.data.beforeTitle}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "comparison" ? { ...s, data: { ...s.data, beforeTitle: e.target.value } } : s
                      )
                    }
                    className="ep-input"
                  />
                </div>
                <div>
                  <label className="ep-label" htmlFor="ep-comparison-after">Колонка «Стало»</label>
                  <textarea rows={1} id="ep-comparison-after"
                    value={slide.data.afterTitle}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "comparison" ? { ...s, data: { ...s.data, afterTitle: e.target.value } } : s
                      )
                    }
                    className="ep-input"
                  />
                </div>
              </div>
              <section className="ep-group">
                <h3 className="ep-title">Строки <span className="ep-count">{slide.data.rows.length} из 6</span></h3>
                {slide.data.rows.map((r, idx) => (
                  <div key={idx} className="ep-card">
                    <div className="ep-card-head">
                      <strong>Строка {idx + 1}</strong>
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
                          aria-label={`Удалить строку ${idx + 1}`}
                          title={`Удалить строку ${idx + 1}`}
                          className="ep-delete"
                        >
                          <Trash2 size={14} aria-hidden />
                        </button>
                      )}
                    </div>
                    <label className="ep-label">
                      Метрика
                      <textarea rows={1} aria-label={`Метрика в строке ${idx + 1}`}
                        value={r.metric}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "comparison") return s;
                            const rows = [...s.data.rows];
                            rows[idx] = { ...rows[idx], metric: e.target.value };
                            return { ...s, data: { ...s.data, rows } };
                          })
                        }
                        className="ep-input"
                      />
                    </label>
                    <div className="ep-trio">
                      <label className="ep-label">
                        Было
                        <textarea rows={1}
                          value={r.before}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "comparison") return s;
                              const rows = [...s.data.rows];
                              rows[idx] = { ...rows[idx], before: e.target.value };
                              return { ...s, data: { ...s.data, rows } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Стало
                        <textarea rows={1}
                          value={r.after}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "comparison") return s;
                              const rows = [...s.data.rows];
                              rows[idx] = { ...rows[idx], after: e.target.value };
                              return { ...s, data: { ...s.data, rows } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Эффект
                        <textarea rows={1}
                          value={r.delta}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "comparison") return s;
                              const rows = [...s.data.rows];
                              rows[idx] = { ...rows[idx], delta: e.target.value };
                              return { ...s, data: { ...s.data, rows } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                    </div>
                  </div>
                ))}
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
                    className="ep-btn ep-add"
                  >
                    <Plus size={14} aria-hidden /> Добавить строку
                  </button>
                )}
              </section>
            </>
          )}

          {slide.layout === "timeline" && (
            <>
              <div>
                <label className="ep-label" htmlFor="ep-timeline-headline">Заголовок</label>
                <textarea rows={1} id="ep-timeline-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "timeline" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <section className="ep-group">
                <h3 className="ep-title">Этапы <span className="ep-count">{slide.data.items.length} из 6</span></h3>
                <div className="ep-cards">
                  {slide.data.items.map((it, idx) => (
                    <div key={idx} className="ep-card">
                      <div className="ep-card-head">
                        <strong>Этап {idx + 1}</strong>
                        <label className="ep-check">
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
                            aria-label={`Удалить этап ${idx + 1}`}
                            title={`Удалить этап ${idx + 1}`}
                            className="ep-delete"
                          >
                            <Trash2 size={14} aria-hidden />
                          </button>
                        )}
                      </div>
                      <label className="ep-label">
                        Срок
                        <textarea rows={1} aria-label={`Срок этапа ${idx + 1}`}
                          value={it.quarter}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "timeline") return s;
                              const items = [...s.data.items];
                              items[idx] = { ...items[idx], quarter: e.target.value };
                              return { ...s, data: { ...s.data, items } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Заголовок
                        <textarea rows={1} aria-label={`Заголовок этапа ${idx + 1}`}
                          value={it.title}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "timeline") return s;
                              const items = [...s.data.items];
                              items[idx] = { ...items[idx], title: e.target.value };
                              return { ...s, data: { ...s.data, items } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Описание
                        <textarea aria-label={`Описание этапа ${idx + 1}`}
                          rows={2}
                          value={it.detail}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "timeline") return s;
                              const items = [...s.data.items];
                              items[idx] = { ...items[idx], detail: e.target.value };
                              return { ...s, data: { ...s.data, items } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                    </div>
                  ))}
                </div>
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
                    className="ep-btn ep-add"
                  >
                    <Plus size={14} aria-hidden /> Добавить этап
                  </button>
                )}
                <label className="ep-check">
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
                  <span>Выделять этапы по шагам</span>
                </label>
              </section>
            </>
          )}

          {slide.layout === "summary" && (
            <>
              <div>
                <label className="ep-label" htmlFor="ep-summary-badge">Надпись сверху</label>
                <textarea rows={1} id="ep-summary-badge"
                  placeholder="Например: Планы и выводы"
                  value={slide.data.badge ?? ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "summary" ? { ...s, data: { ...s.data, badge: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-summary-headline">Заголовок</label>
                <textarea rows={1} id="ep-summary-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "summary" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-summary-subtitle">Подзаголовок</label>
                <textarea id="ep-summary-subtitle"
                  rows={2}
                  value={slide.data.subtitle}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "summary" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <section className="ep-group">
                <h3 className="ep-title">Пункты <span className="ep-count">{slide.data.goals.length} из 8</span></h3>
                <div className="ep-cards">
                  {slide.data.goals.map((g, idx) => (
                    <div key={idx} className="ep-card">
                      <div className="ep-card-head">
                        <strong>Пункт {idx + 1}</strong>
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
                            aria-label={`Удалить пункт ${idx + 1}`}
                            title={`Удалить пункт ${idx + 1}`}
                            className="ep-delete"
                          >
                            <Trash2 size={14} aria-hidden />
                          </button>
                        )}
                      </div>
                      <label className="ep-label">
                        Метка
                        <textarea rows={1} aria-label={`Метка пункта ${idx + 1}`}
                          value={g.quarter}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "summary") return s;
                              const goals = [...s.data.goals];
                              goals[idx] = { ...goals[idx], quarter: e.target.value };
                              return { ...s, data: { ...s.data, goals } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Заголовок
                        <textarea rows={1} aria-label={`Заголовок пункта ${idx + 1}`}
                          value={g.title}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "summary") return s;
                              const goals = [...s.data.goals];
                              goals[idx] = { ...goals[idx], title: e.target.value };
                              return { ...s, data: { ...s.data, goals } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Описание
                        <textarea aria-label={`Описание пункта ${idx + 1}`}
                          rows={2}
                          value={g.detail}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "summary") return s;
                              const goals = [...s.data.goals];
                              goals[idx] = { ...goals[idx], detail: e.target.value };
                              return { ...s, data: { ...s.data, goals } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                    </div>
                  ))}
                </div>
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
                    className="ep-btn ep-add"
                  >
                    <Plus size={14} aria-hidden /> Добавить пункт
                  </button>
                )}
              </section>
              <div>
                <label className="ep-label" htmlFor="ep-summary-closing">Строка внизу</label>
                <textarea rows={1} id="ep-summary-closing"
                  value={slide.data.closingNote}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "summary" ? { ...s, data: { ...s.data, closingNote: e.target.value } } : s
                    )
                  }
                  className="ep-input"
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
                <>
                  <div>
                    <span className="ep-label">Вид опроса</span>
                    <div className="cs-segments ep-seg mt-1.5" role="group" aria-label="Вид опроса">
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
                          aria-pressed={pollMode === m}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="ep-label" htmlFor="ep-interactive-question">Вопрос опроса</label>
                    <textarea rows={1} id="ep-interactive-question"
                      aria-label="Вопрос опроса"
                      value={poll.question}
                      onChange={(e) => onChangePoll(pid, (p) => ({ ...p, question: e.target.value }))}
                      className="ep-input"
                    />
                  </div>

                  {pollMode === "rating" && (
                    <div className="ep-pair">
                      <div>
                        <label className="ep-label" htmlFor="ep-interactive-rating-min">Подпись для 1</label>
                        <textarea rows={1} id="ep-interactive-rating-min"
                          value={poll.ratingMinLabel || ""}
                          onChange={(e) =>
                            onChangePoll(pid, (p) => ({ ...p, ratingMinLabel: e.target.value }))
                          }
                          placeholder="Слабо"
                          className="ep-input"
                        />
                      </div>
                      <div>
                        <label className="ep-label" htmlFor="ep-interactive-rating-max">Подпись для 5</label>
                        <textarea rows={1} id="ep-interactive-rating-max"
                          value={poll.ratingMaxLabel || ""}
                          onChange={(e) =>
                            onChangePoll(pid, (p) => ({ ...p, ratingMaxLabel: e.target.value }))
                          }
                          placeholder="Отлично"
                          className="ep-input"
                        />
                      </div>
                    </div>
                  )}

                  {pollMode === "wordcloud" && (
                    <div>
                      <label className="ep-label" htmlFor="ep-interactive-words">Слов от одного участника, до 10</label>
                      <input id="ep-interactive-words"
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
                        className="ep-input"
                      />
                    </div>
                  )}

                  {pollMode === "choice" && (
                    <section className="ep-group">
                      <h3 className="ep-title">Варианты ответа</h3>
                      <div className="ep-stack">
                        {poll.options.map((opt, idx) => (
                          <div key={idx} className="ep-row">
                            <textarea rows={1}
                              aria-label={"Вариант опроса " + (idx+1)}
                              value={opt}
                              onChange={(e) =>
                                onChangePoll(pid, (p) => {
                                  const nextOpts = [...p.options];
                                  nextOpts[idx] = e.target.value;
                                  return { ...p, options: nextOpts };
                                })
                              }
                              className="ep-input"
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
                                aria-label={`Удалить вариант ${idx + 1}`}
                                title={`Удалить вариант ${idx + 1}`}
                                className="ep-delete"
                              >
                                <Trash2 size={14} aria-hidden />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onChangePoll(pid, (p) => ({
                            ...p,
                            options: [...p.options, `Вариант ${p.options.length + 1}`]
                          }))
                        }
                        className="ep-btn ep-add"
                      >
                        <Plus size={14} aria-hidden /> Добавить вариант
                      </button>
                    </section>
                  )}
                </>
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
                <>
                  <div>
                    <label className="ep-label" htmlFor="ep-interactive-question-2">Вопрос викторины</label>
                    <textarea rows={1} id="ep-interactive-question-2"
                      aria-label="Вопрос викторины"
                      value={quizCfg.question}
                      onChange={(e) =>
                        onChangeQuiz(qid, (q) => ({ ...q, question: e.target.value }))
                      }
                      className="ep-input"
                    />
                  </div>
                  <section className="ep-group">
                    <h3 className="ep-title">Варианты и правильный ответ</h3>
                    <div className="ep-stack">
                      {quizCfg.options.map((opt, idx) => {
                        const isCorrect = quizCfg.correctIndex === idx;
                        return (
                          <div key={idx} className="ep-row">
                            <input
                              type="radio"
                              aria-label={"Правильный вариант " + (idx+1)}
                              name={"correct-" + qid}
                              checked={isCorrect}
                              onChange={() => onChangeQuiz(qid, (q) => ({ ...q, correctIndex: idx }))}
                            />
                            <textarea rows={1}
                              aria-label={"Вариант квиза " + (idx+1)}
                              value={opt}
                              onChange={(e) =>
                                onChangeQuiz(qid, (q) => {
                                  const nextOpts = [...q.options];
                                  nextOpts[idx] = e.target.value;
                                  return { ...q, options: nextOpts };
                                })
                              }
                              className="ep-input"
                            />
                            {quizCfg.options.length > 2 && isCorrect && <span className="ep-slot" />}
                            {quizCfg.options.length > 2 && !isCorrect && (
                              <button
                                type="button"
                                onClick={() =>
                                  onChangeQuiz(qid, (q) => ({
                                    ...q,
                                    options: q.options.filter((_, j) => j !== idx),
                                    correctIndex: q.correctIndex > idx ? q.correctIndex - 1 : q.correctIndex
                                  }))
                                }
                                aria-label={`Удалить вариант ${idx + 1}`}
                                title={`Удалить вариант ${idx + 1}`}
                                className="ep-delete"
                              >
                                <Trash2 size={14} aria-hidden />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {quizCfg.options.length < 6 && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeQuiz(qid, (q) => ({
                            ...q,
                            options: [...q.options, `Вариант ${q.options.length + 1}`]
                          }))
                        }
                        className="ep-btn ep-add"
                      >
                        <Plus size={14} aria-hidden /> Добавить вариант
                      </button>
                    )}
                    <div>
                      <label className="ep-label" htmlFor="ep-interactive-duration">Время на ответ, секунд</label>
                      <input id="ep-interactive-duration"
                        type="number"
                        min={5}
                        max={300}
                        aria-label="Время на ответ в секундах"
                        value={quizCfg.durationSec}
                        onChange={(e) => {
                          const sec = Math.max(5, Math.min(300, Number(e.target.value) || 25));
                          onChangeQuiz(qid, (q) => ({ ...q, durationSec: sec }));
                        }}
                        className="ep-input"
                      />
                    </div>
                  </section>

                  <details className="ep-more">
                    <summary>
                      Серия вопросов
                      {" "}
                      {pos && pos.total > 1 && <span className="ep-count">вопрос {pos.index} из {pos.total}</span>}
                    </summary>
                    <div className="ep-stack">
                      <div>
                        <label className="ep-label" htmlFor="ep-interactive-series">Название серии</label>
                        <textarea rows={1} id="ep-interactive-series"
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
                          className="ep-input"
                        />
                      </div>
                      {deckGroups.length > 0 && (
                        <div className="ep-wrap" role="group" aria-label="Серии в презентации">
                          {deckGroups.map((g) => (
                            <button
                              key={g.groupId}
                              type="button"
                              aria-pressed={currentMeta.groupId === g.groupId}
                              onClick={() =>
                                onChangeQuiz(qid, (q) => ({
                                  ...q,
                                  quizGroupId: g.groupId,
                                  quizGroupTitle: g.title
                                }))
                              }
                              className="ep-btn ep-chip"
                            >
                              {g.title} · {g.questionIds.length}
                            </button>
                          ))}
                        </div>
                      )}
                      <p className="ep-hint">Вопросы с одним названием считаются одним квизом.</p>
                    </div>
                  </details>
                </>
              );
            })()}

          {slide.layout === "interactive" &&
            slide.data.interactiveType === "quiz-results" && (() => {
              const groups = getQuizGroupsFromDeck({ slides: allSlides, quizzes });
              return (
                <>
                  <div>
                    <label className="ep-label" htmlFor="ep-interactive-group">Чьи итоги показывать</label>
                    <select id="ep-interactive-group"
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
                      className="ep-input"
                    >
                      <option value={ALL_QUIZ_GROUPS_ID}>
                        Все квизы презентации
                      </option>
                      {groups.map((g) => (
                        <option key={g.groupId} value={g.groupId}>
                          {g.title} · вопросов: {g.questionIds.length}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="ep-label" htmlFor="ep-interactive-headline">Заголовок слайда</label>
                    <textarea rows={1} id="ep-interactive-headline"
                      value={slide.data.headline}
                      onChange={(e) =>
                        onChangeSlide((s) =>
                          s.layout === "interactive"
                            ? { ...s, data: { ...s.data, headline: e.target.value } }
                            : s
                        )
                      }
                      className="ep-input"
                    />
                  </div>
                </>
              );
            })()}

          {slide.layout === "quote" && (
            <>
              <div>
                <label className="ep-label" htmlFor="ep-quote-eyebrow">Надпись сверху</label>
                <textarea rows={1} id="ep-quote-eyebrow"
                  value={slide.data.eyebrow || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "quote" ? { ...s, data: { ...s.data, eyebrow: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-quote-quote">Текст цитаты</label>
                <textarea id="ep-quote-quote"
                  rows={3}
                  value={slide.data.quote}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "quote" ? { ...s, data: { ...s.data, quote: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-quote-author">Автор цитаты</label>
                <textarea rows={1} id="ep-quote-author"
                  value={slide.data.author}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "quote" ? { ...s, data: { ...s.data, author: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div className="ep-pair">
                <div>
                  <label className="ep-label" htmlFor="ep-quote-role">Должность</label>
                  <textarea rows={1} id="ep-quote-role"
                    value={slide.data.role || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "quote" ? { ...s, data: { ...s.data, role: e.target.value } } : s
                      )
                    }
                    className="ep-input"
                  />
                </div>
                <div>
                  <label className="ep-label" htmlFor="ep-quote-company">Компания</label>
                  <textarea rows={1} id="ep-quote-company"
                    value={slide.data.company || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "quote" ? { ...s, data: { ...s.data, company: e.target.value } } : s
                      )
                    }
                    className="ep-input"
                  />
                </div>
              </div>
              <ImageUploader
                label="Портрет или логотип"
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
              <div>
                <label className="ep-label" htmlFor="ep-gallery-headline">Заголовок</label>
                <textarea rows={1} id="ep-gallery-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "gallery" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-gallery-subtitle">Подзаголовок</label>
                <textarea rows={1} id="ep-gallery-subtitle"
                  value={slide.data.subtitle || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "gallery" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <section className="ep-group">
                <h3 className="ep-title">Картинки <span className="ep-count">{slide.data.items.length} из 4</span></h3>
                {slide.data.items.map((item, idx) => (
                  <div key={idx} className="ep-card">
                    <div className="ep-card-head">
                      <strong>Картинка {idx + 1}</strong>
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
                          aria-label={`Удалить картинку ${idx + 1}`}
                          title={`Удалить картинку ${idx + 1}`}
                          className="ep-delete"
                        >
                          <Trash2 size={14} aria-hidden />
                        </button>
                      )}
                    </div>
                    <ImageUploader
                      label={`Файл картинки ${idx + 1}`}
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
                    <label className="ep-label">
                      Метка
                      <textarea rows={1} aria-label={`Метка картинки ${idx + 1}`}
                        value={item.tag || ""}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "gallery") return s;
                            const items = [...s.data.items];
                            items[idx] = { ...items[idx], tag: e.target.value };
                            return { ...s, data: { ...s.data, items } };
                          })
                        }
                        className="ep-input"
                      />
                    </label>
                    <label className="ep-label">
                      Подпись
                      <textarea rows={1} aria-label={`Подпись картинки ${idx + 1}`}
                        value={item.caption || ""}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "gallery") return s;
                            const items = [...s.data.items];
                            items[idx] = { ...items[idx], caption: e.target.value };
                            return { ...s, data: { ...s.data, items } };
                          })
                        }
                        className="ep-input"
                      />
                    </label>
                  </div>
                ))}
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
                    className="ep-btn ep-add"
                  >
                    <Plus size={14} aria-hidden /> Добавить картинку
                  </button>
                )}
                <label className="ep-check">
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
                  Выделять картинки по шагам
                </label>
              </section>
            </>
          )}

          {slide.layout === "funnel" && (
            <>
              <div>
                <label className="ep-label" htmlFor="ep-funnel-headline">Заголовок</label>
                <textarea rows={1} id="ep-funnel-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "funnel" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-funnel-subtitle">Подзаголовок</label>
                <textarea rows={1} id="ep-funnel-subtitle"
                  value={slide.data.subtitle || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "funnel" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <section className="ep-group">
                <h3 className="ep-title">Этапы <span className="ep-count">{slide.data.stages.length} из 7</span></h3>
                {slide.data.stages.map((st, idx) => (
                  <div key={idx} className="ep-card">
                    <div className="ep-card-head">
                      <strong>Этап {idx + 1}</strong>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeSlide((s) =>
                            s.layout === "funnel"
                              ? { ...s, data: { ...s.data, stages: s.data.stages.filter((_, i) => i !== idx) } }
                              : s
                          )
                        }
                        aria-label={`Удалить этап ${idx + 1}`}
                        title={`Удалить этап ${idx + 1}`}
                        className="ep-delete"
                      >
                        <Trash2 size={14} aria-hidden />
                      </button>
                    </div>
                    <label className="ep-label">
                      Название этапа
                      <textarea rows={1} aria-label={`Название этапа ${idx + 1}`}
                        value={st.label}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "funnel") return s;
                            const stages = [...s.data.stages];
                            stages[idx] = { ...stages[idx], label: e.target.value };
                            return { ...s, data: { ...s.data, stages } };
                          })
                        }
                        className="ep-input"
                      />
                    </label>
                    <div className="ep-trio">
                      <label className="ep-label">
                        Значение
                        <textarea rows={1}
                          value={st.value}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "funnel") return s;
                              const stages = [...s.data.stages];
                              stages[idx] = { ...stages[idx], value: e.target.value };
                              return { ...s, data: { ...s.data, stages } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Полоса, %
                        <input
                          type="number"
                          min={5}
                          max={100}
                          value={st.percent}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "funnel") return s;
                              const stages = [...s.data.stages];
                              stages[idx] = { ...stages[idx], percent: Number(e.target.value) || 0 };
                              return { ...s, data: { ...s.data, stages } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Конверсия
                        <textarea rows={1}
                          value={st.conversion || ""}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "funnel") return s;
                              const stages = [...s.data.stages];
                              stages[idx] = { ...stages[idx], conversion: e.target.value };
                              return { ...s, data: { ...s.data, stages } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                    </div>
                    <label className="ep-label">
                      Пояснение
                      <textarea rows={1} aria-label={`Пояснение к этапу ${idx + 1}`}
                        value={st.note || ""}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "funnel") return s;
                            const stages = [...s.data.stages];
                            stages[idx] = { ...stages[idx], note: e.target.value };
                            return { ...s, data: { ...s.data, stages } };
                          })
                        }
                        className="ep-input"
                      />
                    </label>
                  </div>
                ))}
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
                    className="ep-btn ep-add"
                  >
                    <Plus size={14} aria-hidden /> Добавить этап
                  </button>
                )}
                <label className="ep-check">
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
                  Открывать этапы по шагам
                </label>
              </section>
            </>
          )}

          {slide.layout === "chart" && (
            <>
              <div>
                <label className="ep-label" htmlFor="ep-chart-headline">Заголовок</label>
                <textarea rows={1} id="ep-chart-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chart" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-chart-subtitle">Подзаголовок</label>
                <textarea rows={1} id="ep-chart-subtitle"
                  value={slide.data.subtitle || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chart" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div className="ep-pair">
                <div>
                  <label className="ep-label" htmlFor="ep-chart-type">Тип диаграммы</label>
                  <select id="ep-chart-type"
                    value={slide.data.chartType}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "chart"
                          ? { ...s, data: { ...s.data, chartType: e.target.value as "bar" | "line" | "donut" } }
                          : s
                      )
                    }
                    className="ep-input"
                  >
                    <option value="bar">Столбчатая</option>
                    <option value="line">Линейная</option>
                    <option value="donut">Кольцевая</option>
                  </select>
                </div>
                <div>
                  <label className="ep-label" htmlFor="ep-chart-unit">Единица</label>
                  <textarea rows={1} id="ep-chart-unit"
                    placeholder="тыс."
                    value={slide.data.unit || ""}
                    onChange={(e) =>
                      onChangeSlide((s) =>
                        s.layout === "chart" ? { ...s, data: { ...s.data, unit: e.target.value } } : s
                      )
                    }
                    className="ep-input"
                  />
                </div>
              </div>
              <section className="ep-group">
                <div className="ep-head">
                  <h3 className="ep-title">Данные</h3>
                  <ChartPaste
                    hasExtraData={!!slide.data.secondaryLabel || slide.data.points.some(p=>p.secondaryValue!==undefined || p.tag)}
                    apply={(points,unit)=>onChangeSlide(s=>s.layout==="chart" ?
                    {...s,data:{...s.data,points,unit:unit||s.data.unit,secondaryLabel:""}} : s)}/>
                </div>
                <div className="ep-pair">
                  <div>
                    <label className="ep-label" htmlFor="ep-chart-primary">Название ряда 1</label>
                    <textarea rows={1} id="ep-chart-primary"
                      placeholder="Факт"
                      value={slide.data.primaryLabel || ""}
                      onChange={(e) =>
                        onChangeSlide((s) =>
                          s.layout === "chart" ? { ...s, data: { ...s.data, primaryLabel: e.target.value } } : s
                        )
                      }
                      className="ep-input"
                    />
                  </div>
                  <div>
                    <label className="ep-label" htmlFor="ep-chart-secondary">Название ряда 2</label>
                    <textarea rows={1} id="ep-chart-secondary"
                      placeholder="План"
                      value={slide.data.secondaryLabel || ""}
                      onChange={(e) =>
                        onChangeSlide((s) =>
                          s.layout === "chart" ? { ...s, data: { ...s.data, secondaryLabel: e.target.value } } : s
                        )
                      }
                      className="ep-input"
                    />
                  </div>
                </div>
                {slide.data.points.length > 0 && <div className="ep-points" aria-hidden="true">
                  {["Подпись", "Ряд 1", "Ряд 2", "Метка"].map(name => <span key={name} className="ep-label">{name}</span>)}
                </div>}
                {slide.data.points.map((pt, idx) => (
                  <div key={idx} className="ep-points">
                    <textarea rows={1} aria-label={`Подпись точки ${idx + 1}`}
                      value={pt.label}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "chart") return s;
                          const points = [...s.data.points];
                          points[idx] = { ...points[idx], label: e.target.value };
                          return { ...s, data: { ...s.data, points } };
                        })
                      }
                      className="ep-input"
                    />
                    <input aria-label={`Ряд 1, точка ${idx + 1}`}
                      type="number"
                      value={pt.value}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "chart") return s;
                          const points = [...s.data.points];
                          points[idx] = { ...points[idx], value: Number(e.target.value) || 0 };
                          return { ...s, data: { ...s.data, points } };
                        })
                      }
                      className="ep-input"
                    />
                    <input aria-label={`Ряд 2, точка ${idx + 1}`}
                      type="number"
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
                      className="ep-input"
                    />
                    <textarea rows={1} aria-label={`Метка точки ${idx + 1}`}
                      value={pt.tag ?? ""}
                      onChange={(e) =>
                        onChangeSlide((s) => {
                          if (s.layout !== "chart") return s;
                          const points = [...s.data.points];
                          points[idx] = { ...points[idx], tag: e.target.value };
                          return { ...s, data: { ...s.data, points } };
                        })
                      }
                      className="ep-input"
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
                      aria-label={`Удалить точку ${idx + 1}`}
                      title={`Удалить точку ${idx + 1}`}
                      className="ep-delete"
                    >
                      <Trash2 size={14} aria-hidden />
                    </button>
                  </div>
                ))}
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
                  className="ep-btn ep-add"
                >
                  <Plus size={14} aria-hidden /> Добавить точку
                </button>
              </section>
              <div>
                <label className="ep-label" htmlFor="ep-chart-callout">Вывод под графиком</label>
                <textarea rows={1} id="ep-chart-callout"
                  value={slide.data.callout || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "chart" ? { ...s, data: { ...s.data, callout: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
            </>
          )}

          {slide.layout === "columns" && (
            <>
              <div>
                <label className="ep-label" htmlFor="ep-columns-headline">Заголовок</label>
                <textarea rows={1} id="ep-columns-headline"
                  value={slide.data.headline}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "columns" ? { ...s, data: { ...s.data, headline: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <div>
                <label className="ep-label" htmlFor="ep-columns-subtitle">Подзаголовок</label>
                <textarea rows={1} id="ep-columns-subtitle"
                  value={slide.data.subtitle || ""}
                  onChange={(e) =>
                    onChangeSlide((s) =>
                      s.layout === "columns" ? { ...s, data: { ...s.data, subtitle: e.target.value } } : s
                    )
                  }
                  className="ep-input"
                />
              </div>
              <section className="ep-group">
                <h3 className="ep-title">Колонки <span className="ep-count">{slide.data.columns.length} из 4</span></h3>
                {slide.data.columns.map((col, idx) => (
                  <div key={idx} className="ep-card">
                    <div className="ep-card-head">
                      <strong>Колонка {idx + 1}</strong>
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
                          aria-label={`Удалить колонку ${idx + 1}`}
                          title={`Удалить колонку ${idx + 1}`}
                          className="ep-delete"
                        >
                          <Trash2 size={14} aria-hidden />
                        </button>
                      )}
                    </div>
                    <label className="ep-label">
                      Заголовок
                      <textarea rows={1} aria-label={`Заголовок колонки ${idx + 1}`}
                        value={col.title}
                        onChange={(e) =>
                          onChangeSlide((s) => {
                            if (s.layout !== "columns") return s;
                            const columns = [...s.data.columns];
                            columns[idx] = { ...columns[idx], title: e.target.value };
                            return { ...s, data: { ...s.data, columns } };
                          })
                        }
                        className="ep-input"
                      />
                    </label>
                    <div className="ep-trio">
                      <label className="ep-label">
                        Номер
                        <textarea rows={1}
                          value={col.badge || ""}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "columns") return s;
                              const columns = [...s.data.columns];
                              columns[idx] = { ...columns[idx], badge: e.target.value };
                              return { ...s, data: { ...s.data, columns } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Цифра
                        <textarea rows={1}
                          value={col.metric || ""}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "columns") return s;
                              const columns = [...s.data.columns];
                              columns[idx] = { ...columns[idx], metric: e.target.value };
                              return { ...s, data: { ...s.data, columns } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                      <label className="ep-label">
                        Метка
                        <textarea rows={1}
                          value={col.accentTag || ""}
                          onChange={(e) =>
                            onChangeSlide((s) => {
                              if (s.layout !== "columns") return s;
                              const columns = [...s.data.columns];
                              columns[idx] = { ...columns[idx], accentTag: e.target.value };
                              return { ...s, data: { ...s.data, columns } };
                            })
                          }
                          className="ep-input"
                        />
                      </label>
                    </div>
                    <Theses values={col.points} change={points => onChangeSlide(s => s.layout === "columns"
                      ? {...s, data:{...s.data, columns:s.data.columns.map((c,i) => i === idx ? {...c, points} : c)}} : s)}/>
                  </div>
                ))}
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
                    className="ep-btn ep-add"
                  >
                    <Plus size={14} aria-hidden /> Добавить колонку
                  </button>
                )}
                <label className="ep-check">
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
                  Выделять колонки по шагам
                </label>
              </section>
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
                    ? `<div style="font-family:system-ui;color:#fff;background:rgba(15,23,42,0.85);padding:20px;border-radius:16px;height:100%;box-sizing:border-box;">Свой код</div>`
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
                  return "Свой код";
                case "embed":
                  return "Веб-страница";
                case "shape":
                  return "Плашка";
                case "table":
                  return "Таблица";
              }
            };

            return (
              <>
                <section className="ep-stack">
                  <h3 className="ep-title">Элементы <span className="ep-count">{elements.length}</span></h3>
                  <div className="ep-wrap" role="group" aria-label="Добавить элемент">
                    {(
                      [
                        ["text", "Текст"],
                        ["image", "Картинка"],
                        ["video", "Видео"],
                        ["shape", "Плашка"],
                        ["table", "Таблица"],
                        ["embed", "Веб-страница"],
                        ["html", "Свой код"]
                      ] as const
                    ).map(([type, name]) => (
                      <button key={type} type="button" aria-label={`Добавить: ${name}`}
                        onClick={() => addCanvasElement(type)} className="ep-btn ep-add">
                        <Plus size={14} aria-hidden /> {name}
                      </button>
                    ))}
                  </div>

                  {elements.length > 0 && (
                    <div className="ep-elements" role="group" aria-label="Элементы на холсте">
                      {elements.map((el, i) => (
                        <div
                          key={el.id}
                          className="ep-element"
                          data-selected={selectedEl?.id === el.id}
                          data-hidden={Boolean(el.hidden)}
                        >
                          <button
                            type="button"
                            aria-pressed={selectedEl?.id === el.id}
                            onClick={() => onSelectCanvasElement?.(el.id)}
                          >
                            {i + 1}. {elementTypeLabel(el)}
                          </button>
                          <button
                            type="button"
                            data-el-visibility={el.id}
                            title={el.hidden ? "Показать элемент" : "Скрыть элемент"}
                            aria-label={`${el.hidden ? "Показать" : "Скрыть"} элемент ${i + 1}`}
                            onClick={() => updateElementById(el.id, { hidden: !el.hidden })}
                          >
                            {el.hidden ? <EyeOff size={14} aria-hidden /> : <Eye size={14} aria-hidden />}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  {elements.length > 0 && <p className="ep-hint">Перетаскивайте элементы прямо на слайде.</p>}
                </section>

                {selectedEl && (
                  <div className="ep-card" key={selectedEl.id}>
                    <div className="ep-card-head">
                      <strong>{elementTypeLabel(selectedEl)}</strong>
                      <button title="Дублировать элемент" aria-label="Дублировать элемент"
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
                        className="ep-icon"
                      >
                        <Copy size={14} aria-hidden />
                      </button>
                      <button title="Удалить элемент" aria-label="Удалить элемент"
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
                        className="ep-delete"
                      >
                        <Trash2 size={14} aria-hidden />
                      </button>
                    </div>

                    {(selectedEl.type === "text" || selectedEl.type === "shape") && (
                      <>
                        <div>
                          <label className="ep-label" htmlFor="ep-canvas-el-text">Текст</label>
                          <textarea id="ep-canvas-el-text"
                            rows={3}
                            value={selectedEl.content || ""}
                            onChange={(e) => updateSelectedEl(patchCanvasText(selectedEl, e.target.value))}
                            className="ep-input"
                          />
                        </div>
                        <div className="ep-pair">
                          <div>
                            <label className="ep-label" htmlFor="ep-canvas-el-size">Размер</label>
                            <input id="ep-canvas-el-size"
                              type="number"
                              min={10}
                              max={120}
                              value={selectedEl.style?.fontSize ?? 24}
                              onChange={(e) =>
                                updateSelectedEl({
                                  style: { ...selectedEl.style, fontSize: Number(e.target.value) || 24 }
                                })
                              }
                              className="ep-input"
                            />
                          </div>
                          <div>
                            <label className="ep-label" htmlFor="ep-canvas-el-weight">Начертание</label>
                            <select id="ep-canvas-el-weight"
                              value={selectedEl.style?.fontWeight ?? "normal"}
                              onChange={(e) =>
                                updateSelectedEl({
                                  style: {
                                    ...selectedEl.style,
                                    fontWeight: e.target.value as "normal" | "bold" | "black"
                                  }
                                })
                              }
                              className="ep-input"
                            >
                              <option value="normal">Обычный</option>
                              <option value="bold">Жирный</option>
                              <option value="black">Очень жирный</option>
                            </select>
                          </div>
                        </div>
                        <div className="ep-tint">
                          <label className="ep-label">Цвет текста
                            <input id="ep-canvas-el-color"
                              type="color"
                              value={selectedEl.style?.color || "#F8FAFC"}
                              onChange={(e) =>
                                updateSelectedEl({ style: { ...selectedEl.style, color: e.target.value } })
                              }
                              className="ep-color"
                            />
                          </label>
                        </div>
                        <div className="ep-tint">
                          <label className="ep-label">Заливка
                            <input id="ep-canvas-el-fill"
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
                              className="ep-color"
                            />
                          </label>
                          {selectedEl.style?.backgroundColor && (
                            <button type="button" className="ep-link ep-quiet" aria-label="Убрать заливку"
                              onClick={() => updateSelectedEl({ style: { ...selectedEl.style, backgroundColor: undefined } })}>
                              Убрать
                            </button>
                          )}
                        </div>
                        <div>
                          <span className="ep-label">Выравнивание текста</span>
                          <div className="cs-segments ep-seg mt-1.5" role="group" aria-label="Выравнивание текста">
                            {(
                              [
                                ["left", "Слева"],
                                ["center", "По центру"],
                                ["right", "Справа"]
                              ] as const
                            ).map(([align, name]) => (
                              <button
                                key={align}
                                type="button"
                                aria-pressed={(selectedEl.style?.align ?? "left") === align}
                                onClick={() => updateSelectedEl({ style: { ...selectedEl.style, align } })}
                              >
                                {name}
                              </button>
                            ))}
                          </div>
                        </div>
                      </>
                    )}

                    {selectedEl.type === "image" && (
                      <ImageUploader
                        label="Картинка"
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
                        label="Видео"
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
                        label="HTML-код"
                        value={selectedEl.htmlCode || ""}
                        allowScripts={Boolean(selectedEl.allowScripts)}
                        onChangeValue={(val) => updateSelectedEl({ htmlCode: val })}
                        onChangeAllowScripts={(val) => updateSelectedEl({ allowScripts: val })}
                      />
                    )}

                    {selectedEl.type === "embed" && (
                      <div>
                        <label className="ep-label" htmlFor="ep-canvas-el-embed">Ссылка на страницу</label>
                        <input id="ep-canvas-el-embed"
                          type="url"
                          value={selectedEl.embedUrl || ""}
                          onChange={(e) => updateSelectedEl({ embedUrl: e.target.value })}
                          placeholder="https://www.figma.com/embed?..."
                          className="ep-input"
                        />
                      </div>
                    )}

                    {selectedEl.type === "table" &&
                      <CanvasCells key={"cells-" + selectedEl.id} element={selectedEl} update={updateSelectedEl}/>}

                    <CanvasProperties key={selectedEl.id} element={selectedEl} update={updateSelectedEl}/>

                    <details className="ep-more">
                      <summary>Положение и размер</summary>
                      <div className="ep-stack">
                        <div className="ep-pair">
                          <label className="ep-label">
                            Слева
                            <input
                              type="number"
                              value={selectedEl.x}
                              onChange={(e) => updateSelectedEl({ x: Number(e.target.value) || 0 })}
                              className="ep-input"
                            />
                          </label>
                          <label className="ep-label">
                            Сверху
                            <input
                              type="number"
                              value={selectedEl.y}
                              onChange={(e) => updateSelectedEl({ y: Number(e.target.value) || 0 })}
                              className="ep-input"
                            />
                          </label>
                          <label className="ep-label">
                            Ширина
                            <input
                              type="number"
                              value={selectedEl.w}
                              onChange={(e) => updateSelectedEl({ w: Math.max(20, Number(e.target.value) || 100) })}
                              className="ep-input"
                            />
                          </label>
                          <label className="ep-label">
                            Высота
                            <input
                              type="number"
                              value={selectedEl.h}
                              onChange={(e) => updateSelectedEl({ h: Math.max(20, Number(e.target.value) || 60) })}
                              className="ep-input"
                            />
                          </label>
                        </div>
                        <div className="ep-wrap" role="group" aria-label="Положение на слайде">
                          <button
                            type="button"
                            onClick={() => updateSelectedEl({ x: 48 })}
                            className="ep-btn ep-chip"
                          >
                            Слева
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSelectedEl({ x: Math.round((1280 - selectedEl.w) / 2) })}
                            className="ep-btn ep-chip"
                          >
                            По центру
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSelectedEl({ x: Math.max(0, 1280 - selectedEl.w - 48) })}
                            className="ep-btn ep-chip"
                          >
                            Справа
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSelectedEl({ y: Math.round((720 - selectedEl.h) / 2) })}
                            className="ep-btn ep-chip"
                          >
                            Посередине по высоте
                          </button>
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
                            className="ep-btn ep-chip"
                          >
                            <Maximize2 size={14} aria-hidden /> Во весь экран
                          </button>
                        </div>
                        <div className="ep-wrap" role="group" aria-label="Порядок слоёв">
                          <button
                            type="button"
                            onClick={() => updateSelectedEl({ zIndex: (selectedEl.zIndex ?? 1) + 1 })}
                            className="ep-btn ep-chip"
                            title="На слой выше"
                          >
                            Выше
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSelectedEl({ zIndex: Math.max(0, (selectedEl.zIndex ?? 1) - 1) })}
                            className="ep-btn ep-chip"
                            title="На слой ниже"
                          >
                            Ниже
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSelectedEl({ zIndex: Math.max(0, ...elements.map((e) => e.zIndex ?? 0)) + 1 })}
                            className="ep-btn ep-chip"
                          >
                            На передний план
                          </button>
                          <button
                            type="button"
                            onClick={() => updateSelectedEl({ zIndex: 0 })}
                            className="ep-btn ep-chip"
                          >
                            На задний план
                          </button>
                        </div>
                      </div>
                    </details>

                    <details className="ep-more">
                      <summary>Прозрачность, рамка, углы</summary>
                      <div className="ep-stack">
                        <label className="ep-label">
                          Непрозрачность · {Math.round((selectedEl.style?.opacity ?? 1) * 100)}%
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
                          />
                        </label>
                        <label className="ep-label">
                          Скругление углов · {selectedEl.style?.borderRadius ?? 0}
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
                          />
                        </label>
                        <div className="ep-row ep-end">
                          <label className="ep-label flex-1">
                            Толщина рамки · {selectedEl.style?.borderWidth ?? 0}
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
                            />
                          </label>
                          <input aria-label="Цвет рамки"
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
                            className="ep-color"
                          />
                        </div>
                        {selectedEl.type !== "text" && selectedEl.type !== "shape" && selectedEl.style?.backgroundColor && (
                          <button
                            type="button"
                            className="ep-btn ep-chip self-start"
                            onClick={() => updateSelectedEl({ style: { ...selectedEl.style, backgroundColor: undefined } })}
                          >
                            Убрать заливку
                          </button>
                        )}
                      </div>
                    </details>
                  </div>
                )}

                <div>
                  <label className="ep-label" htmlFor="ep-canvas-headline">Название слайда</label>
                  <textarea rows={1} id="ep-canvas-headline"
                    value={slide.data.headline || ""}
                    onChange={(e) => patchCanvas({ headline: e.target.value })}
                    className="ep-input"
                  />
                </div>

                <details className="ep-more">
                  <summary>Экран и фон</summary>
                  <div className="ep-stack">
                    {slide.data.pptxRender && (
                      <div>
                        <label className="ep-check">
                          <input type="checkbox" checked={!slide.data.pptxRender.disabled}
                            onChange={e=>patchCanvas({pptxRender: {...slide.data.pptxRender!,disabled:!e.target.checked}})}/>
                          <span>Сохранять вид оригинала · {slide.data.pptxRender.source}</span>
                        </label>
                        <p className="ep-hint mt-1">
                          Исходный вид сохранён у {elements.filter(el=>el.pptxLayer).length} из {elements.length} элементов.
                          После правки текста или стиля элемент рисует CoreStudio.
                        </p>
                      </div>
                    )}
                    <div className="ep-pair ep-checks" role="group" aria-label="Элементы экрана">
                      <ScreenElementToggle
                        toggleKey="fullBleed"
                        label="Во весь экран"
                        active={isFullBleed}
                        onClick={() => {
                          const next = !isFullBleed;
                          patchCanvas({
                            fullBleed: next,
                            showHeader: !next,
                            showFooter: !next
                          });
                        }}
                      />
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
                      {!picture && (
                        <ScreenElementToggle
                          toggleKey="showBackground"
                          label="Фон"
                          active={showBackground}
                          onClick={() => patchCanvas({ showBackground: !showBackground })}
                        />
                      )}
                      <ScreenElementToggle
                        toggleKey="showHeadline"
                        label="Заголовок"
                        active={showHeadline}
                        onClick={() => patchCanvas({ showHeadline: !showHeadline })}
                      />
                    </div>
                    {picture ? (
                      <p className="cs-tip">Исходный фон холста сохранён.
                        <button type="button" className="ep-btn ep-chip" onClick={() => setActiveTab("appearance")}>Изменить картинку на фоне</button>
                      </p>
                    ) : <>
                      <div className="ep-tint">
                        <label className="ep-label">Цвет фона
                          <input id="ep-background"
                            type="color"
                            value={slide.data.backgroundColor || "#050814"}
                            onChange={(e) => patchCanvas({ backgroundColor: e.target.value })}
                            className="ep-color"
                          />
                        </label>
                        {slide.data.backgroundColor && (
                          <button
                            type="button"
                            onClick={() => patchCanvas({ backgroundColor: undefined })}
                            className="ep-link ep-quiet"
                          >
                            Сбросить
                          </button>
                        )}
                      </div>
                      <div>
                        <span className="ep-label">Что на фоне</span>
                        <div className="cs-segments ep-seg mt-1.5" role="group" aria-label="Что на фоне">
                          {(
                            [
                              ["image", "Картинка"],
                              ["video", "Видео"],
                              ["html", "Свой код"]
                            ] as const
                          ).map(([m, lbl]) => (
                            <button
                              key={m}
                              type="button"
                              data-bg-mode={m}
                              aria-pressed={bgMode === m}
                              onClick={() => patchCanvas({ backgroundMode: m })}
                            >
                              {lbl}
                            </button>
                          ))}
                        </div>
                      </div>
                      {bgMode === "image" && (
                        <ImageUploader
                          label="Фоновая картинка"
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
                          label="Фоновое видео"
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
                          label="HTML-код фона"
                          value={slide.data.backgroundHtmlCode || ""}
                          allowScripts={Boolean(slide.data.allowBackgroundScripts)}
                          rows={4}
                          placeholder="<style>body{margin:0;background:#0f172a;color:#fff}</style>..."
                          onChangeValue={(val) => patchCanvas({ backgroundHtmlCode: val })}
                          onChangeAllowScripts={(val) => patchCanvas({ allowBackgroundScripts: val })}
                        />
                      )}
                    </>}
                  </div>
                </details>
              </>
            );
          })()}
        </div>
      </div>
    </div>
  );
}

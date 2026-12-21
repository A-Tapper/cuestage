import { useEffect, useState } from "react";
import { Check, Palette } from "lucide-react";
import {
  MOOD_THEME_LIST,
  type DesignId,
  type DesignLayout,
  type Product,
  type Slide,
  type ThemeId,
} from "@annual/shared";
import { sectionOrdinal } from "../handoff/HandoffParts";
import { HandoffSlide, usesHandoff } from "../handoff/HandoffSlide";
import { useTeam } from "../team/api";
import { activeOriginal, originalFor, OriginalPicker } from "./OriginalPicker";
import { EditorDialog } from "./EditorDialog";

type Style = { design?: DesignId; theme?: ThemeId; layout?: DesignLayout };

function storyInfo(slide: Slide) {
  if (slide.layout === "hero" && slide.data.quizCorrectIndex === undefined)
    return {
      count: slide.data.highlights.filter((x) => x.trim()).length,
      image: Boolean(slide.data.imageUrl),
    };
  if (slide.layout === "bento") return { count: slide.data.items.length, image: false };
}

export function supportsLayout(slide: Slide, layout?: string) {
  if (!layout || layout === "auto") return true;
  if (originalFor(layout)) return slide.layout === "hero" && slide.data.quizCorrectIndex === undefined;
  const story = storyInfo(slide);
  if (!story) return false;
  if (layout === "section") return story.count === 0 && !story.image;
  if (layout === "tiles") return story.count >= 2 && story.count <= 5 && !story.image;
  if (layout === "list") return story.count >= 1 && story.count <= 5;
  return story.count === 0 && (layout === "cover" || layout === "poster" || layout === "statement");
}

export function StylePicker({
  slide,
  update,
  scope,
  localStory,
  sectionLabel,
  mixed = false,
  ordinal,
}: {
  slide: Slide;
  update: (style: Style) => void;
  scope: "local" | "all" | "section" | "one";
  mixed?: boolean;
  localStory?: string;
  sectionLabel?: string;
  ordinal: number;
}) {
  const { catalog } = useTeam();
  const isMulti = scope === "all" || scope === "section";
  const packs = catalog.packs.filter((p) => catalog.enabledPackIds.includes(p.id));
  const presets = catalog.presets.filter((p) => {
    const original = originalFor(p.layout);
    return catalog.enabledPackIds.includes(p.packId) &&
      (!original || (!isMulti && original.packId === p.packId && p.packId === slide.design));
  });
  const story = scope === "local" && localStory === undefined ? undefined : storyInfo(slide);
  const supported = usesHandoff({ ...slide, design: "bets" });
  const layout = supportsLayout(slide, slide.designLayout) ? slide.designLayout || "auto" : "auto";
  const current = packs.find((p) => p.id === slide.design);
  const title = scope === "local" ? localStory :
    slide.layout === "hero" && slide.data.quizCorrectIndex === undefined ? slide.data.headline : undefined;
  const description = activeOriginal(slide)?.description ?? current?.layouts.find(l => l.id === layout)?.description;
  const subtitle = scope === "one" ? "Этот слайд" : scope === "section" ? (sectionLabel || "Весь раздел") : "Вся презентация";
  return (
    <div className="le-style">
      {packs.length > 0 && (
        <section>
          <h3>{subtitle}</h3>
          <div className="le-packs">
            {packs.map((pack) => {
              const sample: Slide = supported
                ? restyle(slide, { design: pack.id })
                : {
                    id: "sample",
                    productId: null,
                    layout: "hero",
                    speakerNotes: "",
                    data: { headline: pack.name, badge: "", lead: "", highlights: [] },
                  };
              return (
                <button
                  key={pack.id}
                  aria-pressed={!mixed && slide.design === pack.id}
                  onClick={() => update({ design: pack.id })}
                  title={pack.description}
                >
                  <div className="le-sample" aria-hidden="true">
                    <HandoffSlide slide={sample} ordinal={ordinal} design={pack.id} staticFrame stepIndex={0} />
                  </div>
                  <span>{pack.name}</span>
                  {!mixed && slide.design === pack.id && <Check size={16} strokeWidth={2.5} />}
                </button>
              );
            })}
          </div>
          {slide.layout === "interactive" && !isMulti ? (
            <p>Цвет фона и акцент можно изменить отдельно во вкладке «Оформление» на слайде.</p>
          ) : !supported && (
            <p>Здесь показаны обложки. Содержимое этого слайда сохранит собственное оформление.</p>
          )}
          {slide.design && !current && (
            <p role="alert">Этот стиль отключён в Studio. Выберите доступный стиль.</p>
          )}
          {mixed && <p>Сейчас у слайдов разные стили.</p>}
        </section>
      )}
      {!slide.design && !mixed && packs.length > 0 && !isMulti &&
        <p className="le-hint">Выберите стиль выше, чтобы открыть его оригинальные макеты.</p>}
      {current && (isMulti ?
        <p className="le-hint">Для выбора оригинала переключитесь на один слайд.</p>
        : title !== undefined ?
          <OriginalPicker key={current.id} design={current.id} title={title} slide={slide}
            choose={id => update({ design:current.id, layout:id })} />
          : <p className="le-hint">Для оригинальных макетов нужен текстовый слайд {scope === "local" ? "«Тезисы»" : "«Ключевая идея»"} без викторины.</p>
      )}
      {current && story && !isMulti && (
        <section>
          <h3>Макет слайда</h3>
          <div className="le-layouts">
            {current.layouts.filter((item) => item.id !== "auto" && !originalFor(item.id) && supportsLayout(slide, item.id)).map((item) => (
              <button
                key={item.id}
                title={item.description}
                aria-pressed={layout === item.id}
                onClick={() => update({ design: current.id, layout: item.id as DesignLayout })}
              >
                <div className="le-sample" aria-hidden="true">
                  <HandoffSlide slide={restyle(slide, {design:current.id, layout:item.id as DesignLayout})}
                    design={current.id} ordinal={ordinal} staticFrame stepIndex={0} />
                </div>
                {item.name}
              </button>
            ))}
          </div>
          <button className="le-auto-layout" aria-pressed={layout === "auto"}
            onClick={() => update({ design: current.id, layout: "auto" })}>
            {layout === "auto" && <Check size={16} />}
            Подбирать автоматически
          </button>
          <p>
            {layout !== "auto" && description ? description : story.count > 5 ? "Оставьте не больше пяти тезисов для списка или карточек." : story.image
              ? "Для карточек уберите изображение и оставьте от 2 до 5 тезисов."
              : story.count < 2
                ? "Для карточек добавьте от 2 до 5 тезисов."
                : "Чтобы открыть обложки, раздел и макет «Одна мысль», уберите тезисы."}
          </p>
        </section>
      )}
      {presets.length > 0 && (
        <section>
          <h3>Шаблоны Studio</h3>
          <div className="le-presets">
            {presets.map((p) => (
              <button
                key={p.id}
                disabled={!isMulti && (!supportsLayout(slide, p.layout) || (scope === "local" && !story && p.layout !== "auto"))}
                aria-pressed={!mixed && slide.design === p.packId && layout === p.layout}
                onClick={() => update({ design: p.packId, layout: p.layout })}
              >
                {p.name}
                <small>
                  {packs.find((x) => x.id === p.packId)?.name} ·{" "}
                  {packs.find((x) => x.id === p.packId)?.layouts.find((x) => x.id === p.layout)?.name}
                </small>
              </button>
            ))}
          </div>
          <p>
            {scope === "local"
              ? "Стиль изменится на всех слайдах, макет — только на этом."
              : scope === "section"
                ? "Макет изменится только на совместимых слайдах раздела."
                : scope === "all"
                  ? "Макет изменится только на совместимых слайдах."
                  : "Доступны макеты для содержимого этого слайда."}
          </p>
        </section>
      )}
      <details open={(!slide.design && !mixed) || (slide.layout === "interactive" && !isMulti)}>
        <summary>
          Классические темы <span>{MOOD_THEME_LIST.length}</span>
        </summary>
        <div className="le-themes">
          {MOOD_THEME_LIST.map((t) => (
            <button
              key={t.id}
              aria-pressed={!mixed && !slide.design && slide.themeOverride === t.id}
              onClick={() => update({ theme: t.id })}
            >
              <span style={{ background: t.bg, color: t.text, borderBottom: "4px solid " + t.accent }}>
                Аа
              </span>
              {t.name}
              {!mixed && !slide.design && slide.themeOverride === t.id && <Check size={16} />}
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}

export function confirmSlotReset() {
  return window.confirm("При смене макета изменения в полях оригинала будут удалены. Заголовок и текст обычного слайда сохранятся. Продолжить?");
}

export function restyle(slide: Slide, style: Style): Slide {
  const next = { ...slide, design: style.design };
  if (style.theme) {
    next.themeOverride = style.theme;
    next.accentOverride = undefined;
  }
  const previous = originalFor(slide.designLayout);
  const chosen = originalFor(style.layout);
  if (previous && previous.packId !== style.design) next.designLayout = "auto";
  if (style.layout && supportsLayout(slide, style.layout) && storyInfo(slide) &&
      (!chosen || chosen.packId === style.design)) next.designLayout = style.layout;
  if (next.layout === "hero" && next.designLayout !== slide.designLayout && next.data.templateValues) {
    next.data = { ...next.data };
    delete next.data.templateValues;
  }
  return next;
}

export function StudioStyleButton({
  slides,
  index,
  products = [],
  externalOpen,
  onConsumeExternalOpen,
  apply,
  onApplyProductTheme,
}: {
  slides: Slide[];
  index: number;
  products?: Product[];
  externalOpen?: { scope: "one" | "section" | "all"; productId?: string | null; nonce: number } | null;
  onConsumeExternalOpen?: () => void;
  apply: (
    slides: Slide[],
    summary?: { scope: "one" | "section" | "all"; count: number; sectionLabel?: string }
  ) => void;
  onApplyProductTheme?: (productId: string, themeId: ThemeId) => void;
}) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<"one" | "section" | "all">("one");
  const [sectionProductId, setSectionProductId] = useState<string | null | undefined>(undefined);
  const [style, setStyle] = useState<Style>();
  const slide = slides[index];

  useEffect(() => {
    if (!externalOpen) return;
    setTarget(externalOpen.scope);
    setSectionProductId(externalOpen.productId);
    setStyle(undefined);
    setOpen(true);
    onConsumeExternalOpen?.();
  }, [externalOpen?.nonce]);

  const targetProductId = sectionProductId !== undefined ? sectionProductId : (slide?.productId ?? null);
  const targetProduct = targetProductId ? products.find((p) => p.id === targetProductId) : undefined;
  const sectionSlides = slides.filter((s) => s.productId === targetProductId);
  const sectionShortLabel = targetProduct ? `Раздел ${targetProduct.code}` : "Общие слайды";
  const sectionFullLabel = targetProduct
    ? `Раздел ${targetProduct.code} · ${targetProduct.name} (${sectionSlides.length})`
    : `Общие слайды (${sectionSlides.length})`;

  const previewSlide =
    target === "section"
      ? (sectionSlides.find((s) => s.id === slide?.id) ?? sectionSlides[0] ?? slide)
      : slide;
  const previewIndex = previewSlide ? Math.max(0, slides.findIndex((s) => s.id === previewSlide.id)) : index;
  const scopeSlides = target === "all" ? slides : target === "section" ? sectionSlides : (slide ? [slide] : []);

  const mixed =
    target !== "one" &&
    !style &&
    scopeSlides.length > 1 &&
    scopeSlides.some(
      (s) => s.design !== previewSlide?.design || (!s.design && s.themeOverride !== previewSlide?.themeOverride)
    );

  const close = () => {
    setOpen(false);
    setStyle(undefined);
    setTarget("one");
    setSectionProductId(undefined);
  };

  const canApplyProductThemeOnly = Boolean(target === "section" && targetProductId && style?.theme && !style?.design);
  const applyDisabled = !style || (target === "section" && sectionSlides.length === 0 && !canApplyProductThemeOnly);
  const switchOptions: Array<{ value: "one" | "section" | "all"; label: string }> = products.length > 0
    ? [
        { value: "one", label: `Слайд ${index + 1}` },
        { value: "section", label: sectionShortLabel },
        { value: "all", label: "Все слайды" },
      ]
    : [
        { value: "one", label: `Слайд ${index + 1}` },
        { value: "all", label: "Все слайды" },
      ];

  return (
    <>
      <button
        className="le-studio-button"
        disabled={!slide}
        onClick={() => {
          setTarget("one");
          setSectionProductId(undefined);
          setStyle(undefined);
          setOpen(true);
        }}
      >
        <Palette size={16} />
        Стиль
      </button>
      {open && slide && (
        <EditorDialog
          title="Оформление"
          close={close}
          wide
          footer={
            <>
              <button className="le-button" onClick={close}>
                Отмена
              </button>
              <button
                className="le-button le-play"
                disabled={applyDisabled}
                onClick={() => {
                  if (!style) return;
                  if ((target === "all" || target === "section") && originalFor(style.layout)) return;
                  const matches = (s: Slide, i: number) =>
                    target === "all" || (target === "section" ? s.productId === targetProductId : i === index);
                  const next = slides.map((s, i) => (matches(s, i) ? restyle(s, style) : s));
                  if (
                    slides.some(
                      (s, i) =>
                        s.layout === "hero" &&
                        s.data.templateValues &&
                        s.designLayout !== next[i].designLayout
                    ) &&
                    !confirmSlotReset()
                  )
                    return;
                  apply(next, {
                    scope: target,
                    count: scopeSlides.length,
                    sectionLabel: sectionShortLabel,
                  });
                  if (target === "section" && targetProductId && style.theme && !style.design) {
                    onApplyProductTheme?.(targetProductId, style.theme);
                  }
                  close();
                }}
              >
                {target === "all"
                  ? "Применить ко всем"
                  : target === "section"
                    ? targetProduct
                      ? "Применить к разделу"
                      : "Применить к общим"
                    : "Применить к слайду"}
              </button>
            </>
          }
        >
          <div className="le-switch">
            {switchOptions.map((opt) => (
              <button
                key={opt.value}
                aria-pressed={target === opt.value}
                onClick={() => {
                  setTarget(opt.value);
                  setStyle(undefined);
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
          {target === "section" && sectionSlides.length === 0 && (
            <p className="le-hint">
              В этом разделе пока нет слайдов — классическая тема сохранится для новых слайдов раздела.
            </p>
          )}
          <StylePicker
            slide={style && previewSlide ? restyle(previewSlide, style) : (previewSlide || slide)}
            ordinal={sectionOrdinal(slides, previewIndex)}
            scope={target}
            sectionLabel={sectionFullLabel}
            mixed={mixed}
            update={(next) =>
              setStyle(next.design && next.design === style?.design ? { ...style, ...next } : next)
            }
          />
        </EditorDialog>
      )}
    </>
  );
}

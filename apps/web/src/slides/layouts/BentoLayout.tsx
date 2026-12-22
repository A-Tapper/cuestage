import { AnimatePresence, motion } from "framer-motion";
import type { Product, Slide } from "@annual/shared";
import { StyledMedia } from "./StyledMedia";
import { slideText } from "../../design-system/slideText";
import { useStageReducedMotion } from "../../design-system/useStageReducedMotion";

interface Props {
  slide: Extract<Slide, { layout: "bento" }>;
  product: Product | undefined;
  stepIndex: number;
}

export function BentoLayout({ slide, product, stepIndex }: Props) {
  const reduced = useStageReducedMotion();
  const items = slide.data.items;
  const count = items.length;
  const hasItemImages = items.some((it) => Boolean(it.imageUrl));
  const hideUntilFocus =
    Boolean(slide.data.revealImagesOnFocus) &&
    hasItemImages &&
    slide.data.spotlightSteps !== false;
  const isFinalAll =
    hideUntilFocus &&
    slide.data.revealAllAtEnd !== false &&
    stepIndex === count + 1;
  const spotlightActive =
    slide.data.spotlightSteps !== false &&
    !isFinalAll &&
    stepIndex > 0 &&
    stepIndex <= count;
  const focusedIdx = spotlightActive ? stepIndex - 1 : -1;

  const colsClass =
    count <= 1
      ? "grid-cols-1 max-w-[780px]"
      : count === 2
        ? "grid-cols-2 gap-6"
        : count === 3
          ? "grid-cols-3 gap-5"
          : count === 4
            ? "grid-cols-2 gap-5"
            : count <= 6
              ? "grid-cols-3 gap-4"
              : "grid-cols-4 gap-3.5";

  const cardPad = hasItemImages
    ? count <= 1
      ? "p-6 gap-3"
      : count === 2
        ? "p-5 gap-3"
        : count <= 4
          ? "p-4 gap-2"
          : "p-3.5 gap-2"
    : count <= 1
      ? "p-8 gap-3"
      : count === 2
        ? "p-7 gap-3"
        : count <= 4
          ? "p-6 gap-3"
          : count <= 6
            ? "p-5 gap-3"
            : "p-4 gap-3";

  const titleClass =
    count <= 1
      ? "text-[26px]"
      : count === 2
        ? "text-[22px]"
        : count <= 4
          ? hasItemImages
            ? "text-[18px]"
            : "text-[22px]"
          : count <= 6
            ? hasItemImages
              ? "text-[16px]"
              : "text-[19px]"
            : "text-[15px]";

  const detailClass =
    count <= 1
      ? "text-[16px]"
      : count === 2
        ? "text-[15px]"
        : count <= 4
          ? hasItemImages
            ? "text-[13px]"
            : "text-[15px]"
          : count <= 6
            ? hasItemImages
              ? "text-[12px]"
              : "text-[14px]"
            : "text-[12px]";

  const valueClass =
    count <= 4
      ? hasItemImages
        ? "text-[22px]"
        : "text-[28px]"
      : count <= 6
        ? hasItemImages
          ? "text-[19px]"
          : "text-[24px]"
        : "text-[18px]";

  return (
    <div className="flex-1 h-full min-h-0 overflow-hidden flex flex-col justify-between py-2 gap-4">
      <div className="max-w-[820px] shrink-0">
        <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
          {product ? `${product.code} · ${product.name}` : "Обзор"}
        </span>
        <h2 className="text-[42px] font-black tracking-tight leading-tight mt-1 st-text whitespace-pre-line">
          {slide.data.headline}
        </h2>
        {slide.data.subtitle?.trim() && (
          <p className="text-base st-muted mt-1 whitespace-pre-line">{slide.data.subtitle}</p>
        )}
      </div>

      <div className={`grid ${colsClass} auto-rows-fr flex-1 items-stretch min-h-0`}>
        {items.map((item, idx) => {
          const isFocused = focusedIdx === idx;
          const isDimmed = spotlightActive && !isFocused;
          const showImage =
            Boolean(item.imageUrl) && (!hideUntilFocus || isFocused || isFinalAll);
          const hasHeader = Boolean(item.tag?.trim() || item.value?.trim());
          const hasCopy = Boolean(item.title?.trim() || item.detail?.trim());
          const resolvedFit = item.imageFit ?? "contain";

          return (
            <div
              key={idx}
              className={`st-card ${cardPad} flex flex-col justify-between min-h-0 overflow-hidden transition-all duration-300`}
              style={{
                opacity: isDimmed ? 0.22 : 1,
                filter: isDimmed ? "grayscale(0.85)" : "none",
                transform: isFocused ? "scale(1.025)" : "scale(1)",
                borderColor: isFocused ? "var(--p-accent)" : undefined
              }}
            >
              {hasHeader && (
                <div className="flex items-center justify-between gap-2 shrink-0">
                  {item.tag?.trim() ? (
                    <span style={slideText(item.textStyles?.tag)} className="st-pill px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider">
                      {item.tag}
                    </span>
                  ) : (
                    <span />
                  )}
                  {item.value?.trim() && (
                    <span style={slideText(item.textStyles?.value)} className={`${valueClass} font-black tabular st-accent-text leading-none`}>
                      {item.value}
                    </span>
                  )}
                </div>
              )}

              <AnimatePresence initial={false}>
                {showImage && item.imageUrl && (
                  <motion.div
                    key="media"
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.94 }}
                    transition={{ duration: reduced ? 0 : 0.24, ease: [0.16, 1, 0.3, 1] }}
                    className="relative flex-1 min-h-0 w-full rounded-xl overflow-hidden"
                  >
                    <StyledMedia
                      kind="image"
                      src={item.imageUrl}
                      alt={item.title || ""}
                      fit={resolvedFit}
                      mediaStyle={item.mediaStyle}
                      className="absolute inset-0 w-full h-full"
                    />
                  </motion.div>
                )}
              </AnimatePresence>

              {hasCopy && (
                <div className="shrink-0">
                  {item.title?.trim() && (
                    <h3 style={slideText(item.textStyles?.title)} className={`${titleClass} font-bold st-text leading-snug text-balance`}>{item.title}</h3>
                  )}
                  {item.detail?.trim() && (
                    <p
                      style={slideText(item.textStyles?.detail)}
                      className={`${detailClass} st-muted ${
                        item.title?.trim() ? "mt-1" : ""
                      } leading-relaxed whitespace-pre-line`}
                    >
                      {item.detail}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

import { AnimatePresence, motion } from "framer-motion";
import type { CanvasElement, PresentationSnapshot, PublicPresentationConfig, Slide } from "@annual/shared";
import { sectionOrdinal } from "../handoff/HandoffParts";
import { HandoffSlide, usesHandoff } from "../handoff/HandoffSlide";
import { AnchorLayout } from "./layouts/AnchorLayout";
import { BentoLayout } from "./layouts/BentoLayout";
import { ChapterDividerLayout } from "./layouts/ChapterDividerLayout";
import { HeroOverviewLayout } from "./layouts/HeroOverviewLayout";
import { KpiGridLayout } from "./layouts/KpiGridLayout";
import { MediaSlideLayout } from "./layouts/MediaSlideLayout";
import { TimelineLayout } from "./layouts/TimelineLayout";
import { FeatureShowcaseLayout } from "./layouts/FeatureShowcaseLayout";
import { ComparisonLayout } from "./layouts/ComparisonLayout";
import { SandboxLayout } from "./layouts/SandboxLayout";
import { InteractiveStageLayout } from "./layouts/InteractiveStageLayout";
import { SummaryNextYearLayout } from "./layouts/SummaryNextYearLayout";
import { QuoteLayout } from "./layouts/QuoteLayout";
import { GalleryLayout } from "./layouts/GalleryLayout";
import { FunnelLayout } from "./layouts/FunnelLayout";
import { ChartLayout } from "./layouts/ChartLayout";
import { ColumnsLayout } from "./layouts/ColumnsLayout";
import { CanvasSlideLayout } from "./layouts/CanvasSlideLayout";

interface SlideRendererProps {
  deck: PublicPresentationConfig;
  snapshot: PresentationSnapshot;
  overrideSlide?: Slide;
  overrideStepIndex?: number;
  animate?: boolean;
  canvasInteractive?: boolean;
  selectedCanvasElementId?: string | null;
  onSelectCanvasElement?: (id: string | null) => void;
  onUpdateCanvasElement?: (id: string, patch: Partial<CanvasElement>) => void;
  onDeleteCanvasElement?: (id: string) => void;
  onDuplicateCanvasElement?: (id: string) => void;
}

function renderLayout(
  slide: Slide,
  deck: PublicPresentationConfig,
  snapshot: PresentationSnapshot,
  stepIndex: number,
  canvasOpts?: {
    interactive?: boolean;
    selectedId?: string | null;
    onSelect?: (id: string | null) => void;
    onUpdate?: (id: string, patch: Partial<CanvasElement>) => void;
    onDelete?: (id: string) => void;
    onDuplicate?: (id: string) => void;
  }
) {
  const product = slide.productId
    ? deck.products.find((p) => p.id === slide.productId)
    : undefined;

  switch (slide.layout) {
    case "anchor":
      return <AnchorLayout slide={slide} />;
    case "bento":
      return <BentoLayout slide={slide} product={product} stepIndex={stepIndex} />;
    case "chapter":
      return <ChapterDividerLayout slide={slide} product={product} />;
    case "hero":
      return <HeroOverviewLayout slide={slide} product={product} stepIndex={stepIndex} />;
    case "kpi":
      return <KpiGridLayout slide={slide} product={product} />;
    case "media":
      return <MediaSlideLayout slide={slide} product={product} stepIndex={stepIndex} />;
    case "showcase":
      return <FeatureShowcaseLayout slide={slide} product={product} stepIndex={stepIndex} />;
    case "timeline":
      return <TimelineLayout slide={slide} product={product} stepIndex={stepIndex} />;
    case "comparison":
      return <ComparisonLayout slide={slide} product={product} stepIndex={stepIndex} />;
    case "sandbox":
      return <SandboxLayout slide={slide} product={product} />;
    case "interactive":
      return (
        <InteractiveStageLayout
          slide={slide}
          deck={deck}
          interactive={snapshot.interactive}
        />
      );
    case "summary":
      return <SummaryNextYearLayout slide={slide} product={product} />;
    case "quote":
      return <QuoteLayout slide={slide} product={product} />;
    case "gallery":
      return <GalleryLayout slide={slide} product={product} stepIndex={stepIndex} />;
    case "funnel":
      return <FunnelLayout slide={slide} product={product} stepIndex={stepIndex} />;
    case "chart":
      return <ChartLayout slide={slide} product={product} />;
    case "columns":
      return <ColumnsLayout slide={slide} product={product} stepIndex={stepIndex} />;
    case "canvas":
      return (
        <CanvasSlideLayout
          slide={slide}
          interactive={canvasOpts?.interactive}
          selectedElementId={canvasOpts?.selectedId}
          onSelectElement={canvasOpts?.onSelect}
          onUpdateElement={canvasOpts?.onUpdate}
          onDeleteElement={canvasOpts?.onDelete}
          onDuplicateElement={canvasOpts?.onDuplicate}
        />
      );
  }
}

export function SlideRenderer({
  deck,
  snapshot,
  overrideSlide,
  overrideStepIndex,
  animate = true,
  canvasInteractive,
  selectedCanvasElementId,
  onSelectCanvasElement,
  onUpdateCanvasElement,
  onDeleteCanvasElement,
  onDuplicateCanvasElement
}: SlideRendererProps) {
  const slide = overrideSlide ?? deck.slides[snapshot.currentSlideIndex] ?? deck.slides[0];
  if (!slide) return null;
  const stepIndex = overrideStepIndex ?? snapshot.currentStepIndex;

  if (slide.design && usesHandoff(slide)) {
    const product = deck.products.find((p) => p.id === slide.productId);
    return <HandoffSlide key={slide.id} slide={slide} design={slide.design} stepIndex={stepIndex}
      ordinal={slide.designLayout === "section" ? sectionOrdinal(deck.slides, overrideSlide
        ? deck.slides.findIndex(s => s.id === slide.id) : snapshot.currentSlideIndex) : undefined}
      product={product} staticFrame={!animate} showAllSteps={!animate && !overrideSlide && overrideStepIndex === undefined} />;
  }

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={slide.id}
        initial={animate ? { opacity: 0, y: 12 } : false}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -8 }}
        transition={{ duration: animate ? 0.28 : 0, ease: [0.16, 1, 0.3, 1] }}
        className="flex-1 flex flex-col h-full min-h-0 overflow-hidden"
      >
        {renderLayout(slide, deck, snapshot, stepIndex, {
          interactive: canvasInteractive,
          selectedId: selectedCanvasElementId,
          onSelect: onSelectCanvasElement,
          onUpdate: onUpdateCanvasElement,
          onDelete: onDeleteCanvasElement,
          onDuplicate: onDuplicateCanvasElement
        })}
      </motion.div>
    </AnimatePresence>
  );
}

import { motion } from "framer-motion";
import { useStageReducedMotion } from "../design-system/useStageReducedMotion";
import { transitionTime } from "@annual/shared";
import type { CanvasElement, PresentationSnapshot, PublicPresentationConfig, Slide } from "@annual/shared";
import { sectionOrdinal } from "../handoff/HandoffParts";
import { HandoffSlide, usesHandoff } from "../handoff/HandoffSlide";
import { SlideBoundary } from "./SlideBoundary";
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
  animate: boolean,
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
      return <KpiGridLayout slide={slide} product={product} animate={animate} />;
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

export function SlideRenderer(props: SlideRendererProps) {
  const slide = props.overrideSlide ?? props.deck.slides[props.snapshot.currentSlideIndex] ?? props.deck.slides[0];
  return <SlideBoundary slide={slide}><SlideContent {...props} /></SlideBoundary>;
}

function SlideContent({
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
  const reducedMotion = useStageReducedMotion();
  const slide = overrideSlide ?? deck.slides[snapshot.currentSlideIndex] ?? deck.slides[0];
  if (!slide) return null;
  const stepIndex = overrideStepIndex ?? snapshot.currentStepIndex;
  const layoutEntrance = animate && !reducedMotion &&
    transitionTime(slide.transitionMs ?? deck.transitionMs) === "auto";

  if (slide.design && usesHandoff(slide)) {
    const product = deck.products.find((p) => p.id === slide.productId);
    return <HandoffSlide key={slide.id} slide={slide} design={slide.design} stepIndex={stepIndex}
      ordinal={slide.designLayout === "section" ? sectionOrdinal(deck.slides, overrideSlide
        ? deck.slides.findIndex(s => s.id === slide.id) : snapshot.currentSlideIndex) : undefined}
      product={product} staticFrame={!layoutEntrance} showAllSteps={!animate && !overrideSlide && overrideStepIndex === undefined} />;
  }

  const content = renderLayout(slide, deck, snapshot, stepIndex, animate && !reducedMotion, {
    interactive: canvasInteractive,
    selectedId: selectedCanvasElementId,
    onSelect: onSelectCanvasElement,
    onUpdate: onUpdateCanvasElement,
    onDelete: onDeleteCanvasElement,
    onDuplicate: onDuplicateCanvasElement
  });
  const frame = "flex-1 flex flex-col h-full min-h-0 overflow-hidden";
  // These layouts paint their own backgrounds. Fading the whole frame would
  // reveal the stage underneath. Keep their internal animations independent.
  if (!layoutEntrance || slide.layout === "interactive" ||
      slide.layout === "canvas" || slide.layout === "sandbox") {
    return <div key={slide.id} className={frame}>{content}</div>;
  }

  // Replace outgoing content together with its palette, then animate only the new content.
  return (
    <motion.div
      key={slide.id}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className={frame}
    >
      {content}
    </motion.div>
  );
}

import { memo, useEffect, useRef, useState } from "react";
import { Code2, Film, Globe } from "lucide-react";
import type { PresentationSnapshot, PublicPresentationConfig, Slide } from "@annual/shared";
import { StageCanvas } from "../../design-system/StageCanvas";
import { sectionOrdinal } from "../../handoff/HandoffParts";
import { isVideoMediaUrl } from "../../slides/layouts/StyledMedia";
import { SlideRenderer } from "../../slides/SlideRenderer";
import { SlideBoundary } from "../../slides/SlideBoundary";

type Props = { deck: PublicPresentationConfig; index: number; snapshot: PresentationSnapshot };

// Players and embedded pages must not start in the outline: they get an icon,
// and on a canvas only the moving parts are left out.
function movingIcon(slide: Slide) {
  if (slide.layout === "media" && isVideoMediaUrl(slide.data.imageUrl)) return Film;
  if (slide.layout === "sandbox" && slide.data.mode !== "image")
    return slide.data.mode === "video" ? Film : slide.data.mode === "embed" ? Globe : Code2;
  if (slide.layout === "canvas" && !slide.data.elements?.some(el => el && !el.hidden)) {
    if (slide.data.backgroundMode === "image" || slide.data.showBackground === false) return;
    if (slide.data.backgroundVideoUrl) return Film;
    if (slide.data.backgroundHtmlCode) return Code2;
  }
}

function stillSlide(slide: Slide): Slide {
  if (slide.layout !== "canvas" || !slide.data.elements) return slide;
  const elements = slide.data.elements.flatMap(el => {
    if (!el || el.type === "html" || el.type === "embed") return [];
    if (el.type !== "video") return [el];
    return el.imageUrl ? [{ ...el, type: "image" as const }] : [];
  });
  return { ...slide, data: { ...slide.data, elements, backgroundVideoUrl: undefined, backgroundHtmlCode: undefined } };
}

function Preview({ deck, index, snapshot }: Props) {
  const slide = deck.slides[index];
  const Icon = movingIcon(slide);
  if (Icon) return <Icon size={18} />;
  const still = stillSlide(slide);
  const frame = { ...snapshot, currentSlideIndex: index, currentStepIndex: 0 };
  return <StageCanvas thumbnail deck={deck} snapshot={frame} overrideSlide={still} overrideStepIndex={0} enableCurtain={false}>
    <SlideRenderer deck={deck} snapshot={frame} overrideSlide={still} overrideStepIndex={0} animate={false} />
  </StageCanvas>;
}

function Mini(props: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    // rootMargin only extends the scroller itself. On phones the page scrolls instead.
    const scroller = el.closest(".le-outline-scroll");
    const root = scroller && scroller.scrollHeight > scroller.clientHeight + 1 ? scroller : null;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setSeen(true);
    }, { root, rootMargin: "240px 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [seen]);

  return <div ref={ref} className="le-studio-mini" aria-hidden="true" inert>
    {seen && <SlideBoundary slide={props.deck.slides[props.index]} message=""><Preview {...props} /></SlideBoundary>}
  </div>;
}

// Typing in one slide replaces the whole deck object; other thumbnails must stay put.
export const SlideMini = memo(Mini, (a, b) => {
  const slide = a.deck.slides[a.index];
  return a.index === b.index && slide === b.deck.slides[b.index] &&
    a.deck.slides.length === b.deck.slides.length && a.deck.products === b.deck.products &&
    a.deck.title === b.deck.title && a.deck.bgStyle === b.deck.bgStyle && a.deck.zoomCleanMode === b.deck.zoomCleanMode &&
    (slide.layout !== "interactive" || (a.deck.polls === b.deck.polls && a.deck.quizzes === b.deck.quizzes)) &&
    (slide.designLayout !== "section" || sectionOrdinal(a.deck.slides, a.index) === sectionOrdinal(b.deck.slides, b.index));
});

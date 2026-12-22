import { useEffect, useRef, useState, type ReactNode } from "react";
import { MotionConfig } from "framer-motion";
import type { PresentationSnapshot, PublicPresentationConfig, Slide } from "@annual/shared";
import { StageCanvas } from "../design-system/StageCanvas";
import { SlideRenderer } from "../slides/SlideRenderer";
import { SlideBoundary } from "../slides/SlideBoundary";
import "./deck-cover.css";

const snapshot: PresentationSnapshot = {
  activeDeckId: "cover", currentSlideIndex: 0, currentStepIndex: 0, curtainOpen: true, curtainEffect: "prism",
  floorMode: "open", manualSpeakerId: null, activeSpeakerIds: [], connectedSpeakers: [],
  audienceCount: 0, updatedAt: 0,
  interactive: { activePollId: null, polls: {}, activeQuizId: null, quizzes: {}, leaderboard: [], qa: [],
    featuredQaId: null, reactionsEnabled: false },
};

// A still 16:9 picture of the deck's first slide, drawn only once it scrolls into view.
export function DeckCover({ slide, title, fallback }: { slide?: Slide; title: string; fallback: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(e => e.isIntersecting)) return;
      setVisible(true);
      observer.disconnect();
    }, { rootMargin: "200px" });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [Boolean(slide)]);
  if (!slide) return <>{fallback}</>;
  const deck: PublicPresentationConfig = {
    title, subtitle: "", year: new Date().getFullYear(), stageKey: "",
    curtain: { badge: "", title: "", subtitle: "", effect: "prism" },
    speakers: [], products: [], slides: [slide], polls: {}, quizzes: {},
  };
  return <div ref={ref} className="deck-cover" aria-hidden="true" inert>
    {visible && <SlideBoundary slide={slide} message="">
      <MotionConfig reducedMotion="always">
        <StageCanvas thumbnail deck={deck} snapshot={snapshot} overrideSlide={slide} overrideStepIndex={0} enableCurtain={false}>
          <SlideRenderer deck={deck} snapshot={snapshot} overrideSlide={slide} overrideStepIndex={0} animate={false} />
        </StageCanvas>
      </MotionConfig>
    </SlideBoundary>}
  </div>;
}

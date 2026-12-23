import { previewSlide } from "../handoff/previewSlide";
import {
  getSlideMaxStep,
  type PresentationSnapshot,
  type PublicPresentationConfig,
  type Slide,
} from "@annual/shared";
import { StageCanvas } from "../design-system/StageCanvas";
import { SlideRenderer } from "../slides/SlideRenderer";
import { UNAVAILABLE_BLOCK } from "./capture";

export type Frame = { slideIndex: number; step: number; maxStep: number };

function localQuiz(deck: PublicPresentationConfig, slide: Slide) {
  return slide.layout === "hero" ? deck.quizzes[slide.id] : undefined;
}

export function framesFor(deck: PublicPresentationConfig): Frame[] {
  return deck.slides.flatMap((slide, slideIndex) => {
    const quiz = localQuiz(deck, slide) ?? (slide.layout === "interactive" && slide.data.interactiveType === "quiz"
      ? deck.quizzes[slide.data.interactiveId]
      : undefined);
    const hasAnswer = quiz && quiz.options[quiz.correctIndex] !== undefined;
    const maxStep = Math.max(getSlideMaxStep(slide), hasAnswer ? 1 : 0);
    return Array.from({ length: maxStep + 1 }, (_, step) => ({ slideIndex, step, maxStep }));
  });
}

export function ExportFrame({ deck, frame, editableText }: { deck: PublicPresentationConfig; frame: Frame; editableText?: boolean }) {
  const original = deck.slides[frame.slideIndex];
  const quiz = localQuiz(deck, original);
  let slide = previewSlide(deck, original);
  // Let the PPTX writer extract live text, with no text pixels left below it.
  if (editableText && slide.layout==="canvas" && slide.data.pptxRender) {
    slide={...slide,data:{...slide.data,pptxRender:{...slide.data.pptxRender,referenceUrl:undefined},
      elements:slide.data.elements.map(el=>el.type==="text" ? {...el,pptxLayer:undefined}:el)}};
  }
  if (slide.layout === "hero" && quiz && frame.step > 0 && !slide.design) {
    slide = { ...slide, data: { ...slide.data, badge: "Правильный ответ", highlights: [quiz.options[quiz.correctIndex]] } };
  }
  const snapshot: PresentationSnapshot = {
    activeDeckId: "",
    currentSlideIndex: frame.slideIndex,
    currentStepIndex: frame.step,
    curtainOpen: true,
    curtainEffect: "prism",
    floorMode: "open",
    manualSpeakerId: null,
    activeSpeakerIds: [],
    connectedSpeakers: [],
    audienceCount: 0,
    updatedAt: 0,
    interactive: {
      activePollId: null,
      polls: {},
      activeQuizId: null,
      quizzes: {},
      leaderboard: [],
      qa: [],
      featuredQaId: null,
      reactionsEnabled: false,
    },
  };

  let content = <SlideRenderer deck={deck} snapshot={snapshot} overrideSlide={slide} animate={false} />;
  if (slide.layout === "interactive" && slide.data.interactiveType === "quiz-results") {
    content = (
      <div className="flex-1 flex flex-col justify-center gap-6 px-16 py-12">
        <div className="flex flex-col items-start gap-3">
          <span className="st-pill px-3.5 py-1 text-xs font-semibold uppercase tracking-wider">Итоги квиза</span>
          {slide.data.headline?.trim() && <h2 className="text-[36px] font-extrabold tracking-tight st-text">{slide.data.headline}</h2>}
          <p className="text-lg st-muted">
            {slide.data.subtitle || "Итоговая таблица лидеров формируется в живом эфире CoreStudio."}
          </p>
        </div>
      </div>
    );
  } else if (slide.layout === "interactive") {
    const isQuiz = slide.data.interactiveType === "quiz";
    const quiz = isQuiz ? deck.quizzes[slide.data.interactiveId] : undefined;
    const config = quiz ?? deck.polls[slide.data.interactiveId];
    const revealed = Boolean(quiz && frame.step > 0);
    content = (
      <div className="flex-1 flex flex-col justify-center gap-6 px-16 py-12">
        <div className="flex flex-col items-start gap-3">
          <span className="st-pill px-3.5 py-1 text-xs font-semibold uppercase tracking-wider">
            {revealed ? "Правильный ответ" : isQuiz ? "Викторина" : "Опрос"}
          </span>
          <h2 className="text-[36px] font-extrabold tracking-tight st-text">{config?.question || slide.data.headline}</h2>
          {slide.data.subtitle && <p className="text-lg st-muted">{slide.data.subtitle}</p>}
        </div>
        <div className="grid grid-cols-2 gap-3.5">
          {config?.options.map((option, index) => (
            <div key={index} className="st-card-subtle p-4 flex items-start gap-3.5" style={{
              opacity: revealed && quiz?.correctIndex !== index ? 0.5 : 1,
              borderColor: revealed && quiz?.correctIndex === index ? "var(--p-accent)" : undefined,
            }}>
              <span className="text-xs font-mono font-bold st-accent-text">{index + 1}</span>
              <span className="text-[18px] font-semibold st-text leading-snug">{option}</span>
            </div>
          ))}
        </div>
      </div>
    );
  } else if (slide.layout === "sandbox" && (slide.data.mode === "html" || slide.data.mode === "embed")) {
    slide = { ...slide, data: { ...slide.data, fullBleed: false } };
    content = (
      <div className="flex-1 flex flex-col gap-4 py-2">
        <h2 className="text-[38px] font-black tracking-tight st-text">{slide.data.headline}</h2>
        <div className="st-card flex-1 flex items-center justify-center text-lg st-muted">{UNAVAILABLE_BLOCK}</div>
        {slide.data.caption && <p className="text-center text-sm st-muted">{slide.data.caption}</p>}
      </div>
    );
  }

  return <StageCanvas deck={deck} snapshot={snapshot} overrideSlide={slide} enableCurtain={false} capture>{content}</StageCanvas>;
}

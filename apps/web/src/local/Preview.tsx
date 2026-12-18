import type { PresentationSnapshot, PublicPresentationConfig } from "@annual/shared";
import { StageCanvas } from "../design-system/StageCanvas";
import { SlideRenderer } from "../slides/SlideRenderer";
import { toSlide, type Project } from "./project";

export function Preview({
  project,
  index,
  step = 0,
  small = false,
}: {
  project: Project;
  index: number;
  step?: number;
  small?: boolean;
}) {
  const item = project.slides[index];
  const page = toSlide(item, project.theme, small ? "mini-" : "main-", project.design);
  if (item.kind === "question" && item.correct !== null && page.layout === "hero") {
    const groupName = item.quizGroup?.trim() || "Квиз";
    const groupSlides = project.slides.filter(
      (s): s is Extract<typeof item, { kind: "question" }> =>
        s.kind === "question" && s.correct !== null && (s.quizGroup?.trim() || "Квиз") === groupName,
    );
    const pos = groupSlides.indexOf(item);
    if (groupSlides.length > 1 && pos >= 0) {
      page.data.badge = `${groupName} · Вопрос ${pos + 1} из ${groupSlides.length}`;
    }
  }
  if (!project.design && item.kind === "question" && page.layout === "hero" && item.correct !== null && step > 0) {
    page.data.badge = "Правильный ответ";
    page.data.highlights = [item.choices[item.correct]];
  }
  const deck: PublicPresentationConfig = {
    title: project.title,
    subtitle: "",
    year: new Date().getFullYear(),
    stageKey: "",
    curtain: { badge: "", title: "", subtitle: "", effect: "prism" },
    speakers: [],
    products: [],
    slides: project.slides.map((s, i) => (i === index ? page : toSlide(s, project.theme, "other-",project.design))),
    polls: {},
    quizzes: {},
  };
  const snapshot: PresentationSnapshot = {
    activeDeckId: "local",
    currentSlideIndex: index,
    currentStepIndex: step,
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
  return (
    <StageCanvas enableCurtain={false} deck={deck} snapshot={snapshot}>
      <SlideRenderer deck={deck} snapshot={snapshot} animate={!small} />
    </StageCanvas>
  );
}

import { audienceLink, needsLocalViewer } from "./audienceLink";
import type { InteractiveSnapshot, PublicPresentationConfig, Slide } from "@annual/shared";
import { PollStageWidget } from "./modules/poll/PollStageWidget";
import { PollAudienceWidget } from "./modules/poll/PollAudienceWidget";
import { PollDirectorControls } from "./modules/poll/PollDirectorControls";
import { QuizStageWidget } from "./modules/quiz/QuizStageWidget";
import { QuizAudienceWidget } from "./modules/quiz/QuizAudienceWidget";
import { QuizDirectorControls } from "./modules/quiz/QuizDirectorControls";

export function renderInteractiveStage(
  slide: Extract<Slide, { layout: "interactive" }>,
  deck: PublicPresentationConfig,
  interactive: InteractiveSnapshot
) {
  const url = audienceLink(deck);
  const joinUrl = deck.id && !needsLocalViewer(url) ? url : undefined;
  if (slide.data.interactiveType === "poll") {
    const cfg = deck.polls[slide.data.interactiveId];
    const st = interactive.polls[slide.data.interactiveId];
    if (!cfg || !st) return null;
    return (
      <PollStageWidget
        config={cfg}
        state={st}
        design={slide.design}
        joinUrl={joinUrl}
      />
    );
  }

  const cfg = deck.quizzes[slide.data.interactiveId];
  const st = interactive.quizzes[slide.data.interactiveId];
  if (!cfg || !st) return null;
  return <QuizStageWidget design={slide.design} joinUrl={joinUrl} config={cfg} state={st} leaderboard={interactive.leaderboard} />;
}

export function renderActiveAudienceInteractive(
  deck: PublicPresentationConfig,
  interactive: InteractiveSnapshot,
  slide?: Slide,
) {
  const { quizzes, polls, leaderboard } = interactive;
  const current = slide?.layout === "interactive" ? slide.data : null;
  const quizId = current?.interactiveType === "quiz" ? current.interactiveId : interactive.activeQuizId;
  const pollId = current?.interactiveType === "poll" ? current.interactiveId : interactive.activePollId;
  const quiz = quizId && quizzes[quizId];
  const poll = pollId && polls[pollId];
  if (quiz && deck.quizzes[quiz.id] && (current?.interactiveType === "quiz" || (!current && quiz.phase === "open"))) {
    return <QuizAudienceWidget key={quiz.id + ":" + quiz.startedAt} config={deck.quizzes[quiz.id]} state={quiz} leaderboard={leaderboard} />;
  }
  if (poll && deck.polls[poll.id] && (current?.interactiveType === "poll" || (!current && poll.phase === "open"))) {
    return <PollAudienceWidget key={poll.id + ":" + (poll.phase === "idle")} config={deck.polls[poll.id]} state={poll} />;
  }
  return null;
}

export function renderDirectorInteractiveControls(
  slide: Slide | undefined,
  deck: PublicPresentationConfig,
  interactive: InteractiveSnapshot
) {
  if (slide?.layout === "interactive") {
    if (slide.data.interactiveType === "poll") {
      const cfg = deck.polls[slide.data.interactiveId];
      const st = interactive.polls[slide.data.interactiveId];
      if (cfg && st) return <PollDirectorControls key={st.id} state={st} />;
    } else {
      const cfg = deck.quizzes[slide.data.interactiveId];
      const st = interactive.quizzes[slide.data.interactiveId];
      if (cfg && st) return <QuizDirectorControls key={st.id} config={cfg} state={st} />;
    }
  }

  return null;
}

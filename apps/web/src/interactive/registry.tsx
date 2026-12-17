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
  const base = deck.publicUrl || (typeof window !== "undefined" ? window.location.origin : "");
  const joinUrl = deck.id ? base.replace(/\/$/, "") + "/join/" + encodeURIComponent(deck.id) : undefined;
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
  interactive: InteractiveSnapshot
) {
  // Prioritize any currently open quiz or poll, else fall back to slide's active interactive
  const openQuiz = Object.values(interactive.quizzes).find((q) => q.phase === "open");
  if (openQuiz && deck.quizzes[openQuiz.id]) {
    return (
      <QuizAudienceWidget
        config={deck.quizzes[openQuiz.id]}
        state={openQuiz}
        leaderboard={interactive.leaderboard}
      />
    );
  }

  const openPoll = Object.values(interactive.polls).find((p) => p.phase === "open");
  if (openPoll && deck.polls[openPoll.id]) {
    return <PollAudienceWidget config={deck.polls[openPoll.id]} state={openPoll} />;
  }

  if (interactive.activeQuizId && deck.quizzes[interactive.activeQuizId] && interactive.quizzes[interactive.activeQuizId]) {
    return (
      <QuizAudienceWidget
        config={deck.quizzes[interactive.activeQuizId]}
        state={interactive.quizzes[interactive.activeQuizId]}
        leaderboard={interactive.leaderboard}
      />
    );
  }

  if (interactive.activePollId && deck.polls[interactive.activePollId] && interactive.polls[interactive.activePollId]) {
    return (
      <PollAudienceWidget
        config={deck.polls[interactive.activePollId]}
        state={interactive.polls[interactive.activePollId]}
      />
    );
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
      if (cfg && st) return <PollDirectorControls config={cfg} state={st} />;
    } else {
      const cfg = deck.quizzes[slide.data.interactiveId];
      const st = interactive.quizzes[slide.data.interactiveId];
      if (cfg && st) return <QuizDirectorControls config={cfg} state={st} />;
    }
  }

  if (interactive.activePollId && deck.polls[interactive.activePollId] && interactive.polls[interactive.activePollId]) {
    return (
      <PollDirectorControls
        config={deck.polls[interactive.activePollId]}
        state={interactive.polls[interactive.activePollId]}
      />
    );
  }

  return null;
}

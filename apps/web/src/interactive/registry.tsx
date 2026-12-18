import {
  getQuizQuestionPosition,
  type InteractiveSnapshot,
  type LeaderboardEntry,
  type PublicPresentationConfig,
  type Slide
} from "@annual/shared";
import { audienceLink, needsLocalViewer } from "./audienceLink";
import { PollStageWidget } from "./modules/poll/PollStageWidget";
import { PollAudienceWidget } from "./modules/poll/PollAudienceWidget";
import { PollDirectorControls } from "./modules/poll/PollDirectorControls";
import { QuizStageWidget } from "./modules/quiz/QuizStageWidget";
import { QuizAudienceWidget } from "./modules/quiz/QuizAudienceWidget";
import { QuizDirectorControls } from "./modules/quiz/QuizDirectorControls";
import {
  QuizResultsAudienceWidget,
  QuizResultsDirectorControls,
  QuizResultsStageWidget
} from "./modules/quiz/QuizResultsWidgets";

function quizDisplayMeta(
  deck: Pick<PublicPresentationConfig, "slides" | "quizzes">,
  interactive: InteractiveSnapshot,
  quizId: string
): { metaLabel: string; leaderboard: LeaderboardEntry[] } {
  const pos = getQuizQuestionPosition(deck, quizId);
  if (!pos) {
    return { metaLabel: "Квиз", leaderboard: interactive.leaderboard };
  }
  const metaLabel = pos.total > 1 ? `${pos.title} · Вопрос ${pos.index} из ${pos.total}` : pos.title;
  const leaderboard = interactive.leaderboardsByGroup?.[pos.groupId]?.leaderboard ?? interactive.leaderboard;
  return { metaLabel, leaderboard };
}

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
    return <PollStageWidget config={cfg} state={st} design={slide.design} joinUrl={joinUrl} />;
  }

  if (slide.data.interactiveType === "quiz-results") {
    return (
      <QuizResultsStageWidget
        groupId={slide.data.interactiveId}
        headline={slide.data.headline}
        subtitle={slide.data.subtitle}
        deck={deck}
        interactive={interactive}
        design={slide.design}
      />
    );
  }

  const cfg = deck.quizzes[slide.data.interactiveId];
  const st = interactive.quizzes[slide.data.interactiveId];
  if (!cfg || !st) return null;
  const { metaLabel, leaderboard } = quizDisplayMeta(deck, interactive, cfg.id);
  return (
    <QuizStageWidget
      design={slide.design}
      joinUrl={joinUrl}
      config={cfg}
      state={st}
      leaderboard={leaderboard}
      metaLabel={metaLabel}
    />
  );
}

export function renderActiveAudienceInteractive(
  deck: PublicPresentationConfig,
  interactive: InteractiveSnapshot,
  slide?: Slide
) {
  const { quizzes, polls } = interactive;
  const current = slide?.layout === "interactive" ? slide.data : null;
  if (current?.interactiveType === "quiz-results") {
    return (
      <QuizResultsAudienceWidget
        groupId={current.interactiveId}
        headline={current.headline}
        subtitle={current.subtitle}
        deck={deck}
        interactive={interactive}
      />
    );
  }

  const quizId = current?.interactiveType === "quiz" ? current.interactiveId : interactive.activeQuizId;
  const pollId = current?.interactiveType === "poll" ? current.interactiveId : interactive.activePollId;
  const quiz = quizId && quizzes[quizId];
  const poll = pollId && polls[pollId];
  if (quiz && deck.quizzes[quiz.id] && (current?.interactiveType === "quiz" || (!current && quiz.phase === "open"))) {
    const { metaLabel, leaderboard } = quizDisplayMeta(deck, interactive, quiz.id);
    return (
      <QuizAudienceWidget
        key={quiz.id + ":" + quiz.startedAt}
        config={deck.quizzes[quiz.id]}
        state={quiz}
        leaderboard={leaderboard}
        metaLabel={metaLabel}
      />
    );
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
    } else if (slide.data.interactiveType === "quiz-results") {
      return (
        <QuizResultsDirectorControls
          key={`qr:${slide.id}:${slide.data.interactiveId}`}
          groupId={slide.data.interactiveId}
          subtitle={slide.data.subtitle}
          deck={deck}
          interactive={interactive}
        />
      );
    } else {
      const cfg = deck.quizzes[slide.data.interactiveId];
      const st = interactive.quizzes[slide.data.interactiveId];
      if (cfg && st) {
        const { metaLabel } = quizDisplayMeta(deck, interactive, cfg.id);
        return <QuizDirectorControls key={st.id} config={cfg} state={st} metaLabel={metaLabel} />;
      }
    }
  }

  return null;
}

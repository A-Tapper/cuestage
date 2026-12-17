import type { InteractiveSnapshot, PresentationConfig, Slide } from "@annual/shared";
import type { AppDatabase } from "../db/database.js";
import { PollPlugin } from "./plugins/poll.plugin.js";
import { QaPlugin } from "./plugins/qa.plugin.js";
import { QuizPlugin } from "./plugins/quiz.plugin.js";
import { ReactionsPlugin } from "./plugins/reactions.plugin.js";

export class InteractiveEngine {
  readonly poll: PollPlugin;
  readonly qa: QaPlugin;
  readonly quiz: QuizPlugin;
  readonly reactions: ReactionsPlugin;

  private activePollId: string | null = null;
  private activeQuizId: string | null = null;

  constructor(
    private readonly db: AppDatabase,
    config: PresentationConfig,
    scopeKey = ""
  ) {
    this.poll = new PollPlugin(db, config.polls, scopeKey);
    this.qa = new QaPlugin(db, scopeKey);
    this.quiz = new QuizPlugin(db, config.quizzes, scopeKey);
    this.reactions = new ReactionsPlugin(db, scopeKey);

    this.poll.hydrate();
    this.qa.hydrate();
    this.quiz.hydrate();
    this.reactions.hydrate();
  }

  syncConfig(config: PresentationConfig): void {
    this.poll.syncConfigs(config.polls);
    this.quiz.syncConfigs(config.quizzes);
  }

  syncToSlide(slide: Slide | undefined): void {
    if (!slide || slide.layout !== "interactive") {
      return;
    }
    if (slide.data.interactiveType === "poll") {
      this.activePollId = slide.data.interactiveId;
    } else if (slide.data.interactiveType === "quiz") {
      this.activeQuizId = slide.data.interactiveId;
    }
  }

  setActivePoll(pollId: string | null): void {
    this.activePollId = pollId;
  }

  setActiveQuiz(quizId: string | null): void {
    this.activeQuizId = quizId;
  }

  getSnapshot(currentSlide: Slide | undefined): InteractiveSnapshot {
    const qaData = this.qa.getQuestions();
    let slidePollId = this.activePollId;
    let slideQuizId = this.activeQuizId;

    if (currentSlide?.layout === "interactive") {
      if (currentSlide.data.interactiveType === "poll") {
        slidePollId = currentSlide.data.interactiveId;
      } else {
        slideQuizId = currentSlide.data.interactiveId;
      }
    }

    return {
      activePollId: slidePollId,
      polls: this.poll.getStates(),
      activeQuizId: slideQuizId,
      quizzes: this.quiz.getStates(),
      leaderboard: this.quiz.getLeaderboard(),
      qa: qaData.list,
      featuredQaId: qaData.featuredQaId,
      reactionsEnabled: this.reactions.isEnabled()
    };
  }

  getExportBundle() {
    return {
      exportedAt: new Date().toISOString(),
      polls: this.poll.getExportData(),
      qa: this.qa.getExportData(),
      quiz: this.quiz.getExportData(),
      reactions: this.reactions.getExportData()
    };
  }
}

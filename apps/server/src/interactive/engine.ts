import type { InteractiveSnapshot, PresentationConfig, Slide } from "@annual/shared";
import type { AppDatabase } from "../db/database.js";
import { deleteParticipation } from "./participation.js";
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
  private orderedQuizIds: string[] = [];

  private static extractOrderedQuizIds(config: PresentationConfig): string[] {
    const ids: string[] = [];
    const seen = new Set<string>();
    for (const slide of config.slides ?? []) {
      if (slide.layout === "interactive" && slide.data.interactiveType === "quiz") {
        const qid = slide.data.interactiveId;
        if (config.quizzes?.[qid] && !seen.has(qid)) {
          seen.add(qid);
          ids.push(qid);
        }
      }
    }
    for (const qid of Object.keys(config.quizzes ?? {})) {
      if (!seen.has(qid)) ids.push(qid);
    }
    return ids;
  }

  constructor(
    private readonly db: AppDatabase,
    config: PresentationConfig,
    private readonly scopeKey = ""
  ) {
    this.orderedQuizIds = InteractiveEngine.extractOrderedQuizIds(config);
    this.poll = new PollPlugin(db, config.polls, scopeKey);
    this.qa = new QaPlugin(db, scopeKey);
    this.qa.syncProducts(config.products);
    this.quiz = new QuizPlugin(db, config.quizzes, scopeKey);
    this.reactions = new ReactionsPlugin(db, scopeKey);

    this.poll.hydrate();
    this.quiz.hydrate();
    this.reactions.hydrate();
  }

  /** Clear all participation, including rounds no longer present in the deck. */
  resetParticipation(): void {
    const db = this.db.db;
    db.exec("BEGIN IMMEDIATE");
    try {
      deleteParticipation(this.db, this.scopeKey);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    // Only change live state after every write succeeds. Keep the director's settings.
    this.poll.resetPhases();
    this.quiz.resetRounds();
    this.reactions.resetActivity();
    this.qa.screenOpen = false;
    this.activePollId = null;
    this.activeQuizId = null;
  }

  syncConfig(config: PresentationConfig): void {
    this.orderedQuizIds = InteractiveEngine.extractOrderedQuizIds(config);
    this.poll.syncConfigs(config.polls);
    this.quiz.syncConfigs(config.quizzes);
    this.qa.syncProducts(config.products);
  }

  syncToSlide(slide: Slide | undefined): void {
    if (!slide || slide.layout !== "interactive") {
      return;
    }
    if (slide.data.interactiveType === "poll") {
      this.setActivePoll(slide.data.interactiveId);
    } else if (slide.data.interactiveType === "quiz") {
      this.setActiveQuiz(slide.data.interactiveId);
    } else {
      this.activePollId = null;
      this.activeQuizId = null;
    }
  }

  setActivePoll(pollId: string | null): void {
    this.activePollId = pollId;
    this.activeQuizId = null;
  }

  setActiveQuiz(quizId: string | null): void {
    this.activeQuizId = quizId;
    this.activePollId = null;
  }

  lockOthers(keep?: { kind:"poll"|"quiz"; id:string }): void {
    for(const poll of Object.values(this.poll.getStates())) {
      if(poll.phase==="open" && !(keep?.kind==="poll" && keep.id===poll.id)) this.poll.setPhase(poll.id,"locked");
    }
    for(const quiz of Object.values(this.quiz.getStates())) {
      if(quiz.phase==="open" && !(keep?.kind==="quiz" && keep.id===quiz.id)) this.quiz.setPhase(quiz.id,"locked");
    }
  }

  getSnapshot(currentSlide: Slide | undefined): InteractiveSnapshot {
    const qaData = this.qa.getQuestions();
    let slidePollId = this.activePollId;
    let slideQuizId = this.activeQuizId;

    if (currentSlide?.layout === "interactive") {
      if (currentSlide.data.interactiveType === "poll") {
        slidePollId = currentSlide.data.interactiveId;
        slideQuizId = null;
      } else if (currentSlide.data.interactiveType === "quiz") {
        slideQuizId = currentSlide.data.interactiveId;
        slidePollId = null;
      } else {
        slidePollId = null;
        slideQuizId = null;
      }
    }

    return {
      activePollId: slidePollId,
      polls: this.poll.getStates(),
      activeQuizId: slideQuizId,
      quizzes: this.quiz.getStates(),
      leaderboard: this.quiz.getLeaderboard(true),
      leaderboardsByGroup: this.quiz.getLeaderboardsByGroup(true, this.orderedQuizIds),
      qa: qaData.list,
      qaScreenOpen: this.qa.screenOpen,
      qaTickerEnabled: this.qa.tickerEnabled,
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

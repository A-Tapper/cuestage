export type InteractivePhase = "idle" | "open" | "locked" | "revealed";

export interface PollConfig {
  id: string;
  productId: string | null;
  question: string;
  options: string[];
  multiSelect?: boolean;
}

export interface PollState {
  id: string;
  phase: InteractivePhase;
  counts: number[];
  totalVotes: number;
}

export interface QaQuestion {
  id: string;
  productId: string | null;
  author: string;
  text: string;
  upvotes: number;
  upvotedBy?: string[];
  featured: boolean;
  answered: boolean;
  hidden: boolean;
  createdAt: number;
}

export interface QuizConfig {
  id: string;
  productId: string | null;
  question: string;
  options: string[];
  correctIndex: number;
  durationSec: number;
}

export interface QuizState {
  id: string;
  phase: InteractivePhase;
  startedAt: number | null;
  endsAt: number | null;
  counts: number[];
  totalAnswers: number;
  correctIndex?: number;
}

export interface LeaderboardEntry {
  audienceId: string;
  name: string;
  score: number;
  correctCount: number;
}

export type ReactionEmoji = "👏" | "🔥" | "🚀" | "❤️" | "✨";

export const REACTION_EMOJIS: ReactionEmoji[] = ["👏", "🔥", "🚀", "❤️", "✨"];

export interface InteractiveSnapshot {
  activePollId: string | null;
  polls: Record<string, PollState>;
  activeQuizId: string | null;
  quizzes: Record<string, QuizState>;
  leaderboard: LeaderboardEntry[];
  qa: QaQuestion[];
  featuredQaId: string | null;
  reactionsEnabled: boolean;
}

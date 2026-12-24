import type { Slide } from "./deck.js";

export type InteractivePhase = "idle" | "open" | "locked" | "revealed";

export type PollMode = "choice" | "rating" | "wordcloud" | "scale" | "guess" | "wheel";

export interface PollConfig {
  id: string;
  productId: string | null;
  question: string;
  options: string[];
  multiSelect?: boolean;
  pollMode?: PollMode;
  ratingMinLabel?: string;
  ratingMaxLabel?: string;
  maxWordsPerUser?: number;
  targetNumber?: number;
}

export function validGuess(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && Math.abs(value) <= 999999;
}

export function gameConfigError(cfg: PollConfig): string | undefined {
  const mode = cfg.pollMode;
  if (mode !== "guess" && mode !== "wheel" && mode !== "scale") return;
  if (typeof cfg.question !== "string" || !cfg.question.trim()) return "Сформулируйте вопрос для зала.";
  if (mode === "guess" && !validGuess(cfg.targetNumber)) return "Задайте целое число от −999999 до 999999.";
  if (!Array.isArray(cfg.options) || (mode === "scale"
    ? cfg.options.length !== 10 || cfg.options.some((v,i) => v !== String(i+1))
    : cfg.options.length !== 0)) return "Некорректные варианты для выбранного интерактива.";
}

export interface PollWordEntry {
  word: string;
  count: number;
}

export interface PollState {
  id: string;
  phase: InteractivePhase;
  counts: number[];
  totalVotes: number;
  words?: PollWordEntry[];
  averageRating?: number;
  targetNumber?: number;
  winnerGuess?: number;
  winnerName?: string;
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
  quizGroupId?: string;
  quizGroupTitle?: string;
}

export interface QuizGroupLeaderboard {
  groupId: string;
  title: string;
  questionIds: string[];
  completedCount: number;
  revealedCount: number;
  leaderboard: LeaderboardEntry[];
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
export const MAX_VISIBLE_REACTIONS = 15;
export const REACTION_LIFETIME_MS = 2000;
export const QA_PAGE_SIZE = 15;

export interface InteractiveSnapshot {
  activePollId: string | null;
  polls: Record<string, PollState>;
  activeQuizId: string | null;
  quizzes: Record<string, QuizState>;
  leaderboard: LeaderboardEntry[];
  leaderboardsByGroup?: Record<string, QuizGroupLeaderboard>;
  qa: QaQuestion[];
  qaScreenOpen?: boolean;
  qaTickerEnabled?: boolean;
  qaTotal?: number;
  qaPage?: number;
  featuredQaId: string | null;
  reactionsEnabled: boolean;
}

export const DEFAULT_QUIZ_GROUP_ID = "default";
export const DEFAULT_QUIZ_GROUP_TITLE = "Квиз";
export const ALL_QUIZ_GROUPS_ID = "__all__";

export function quizGroupIdForTitle(title?: string): string {
  const clean = (title || "").trim();
  if (
    !clean ||
    clean.toLowerCase() === DEFAULT_QUIZ_GROUP_TITLE.toLowerCase() ||
    clean.toLowerCase() === "викторина"
  ) {
    return DEFAULT_QUIZ_GROUP_ID;
  }
  if (clean === ALL_QUIZ_GROUPS_ID) return ALL_QUIZ_GROUPS_ID;
  const ascii = clean.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  let hash = 0x811c9dc5;
  for (let i = 0; i < clean.length; i++) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, "0");
  return ascii ? `qg-${ascii.slice(0, 18)}-${hex.slice(0, 4)}` : `qg-${hex}`;
}

export function getQuizGroupMeta(cfg: QuizConfig): { groupId: string; title: string } {
  const title = cfg.quizGroupTitle?.trim() || DEFAULT_QUIZ_GROUP_TITLE;
  const groupId = cfg.quizGroupId?.trim() || quizGroupIdForTitle(title);
  return { groupId, title };
}

export function getQuizGroupsFromDeck(deck: {
  slides: Slide[];
  quizzes: Record<string, QuizConfig>;
}): Array<{ groupId: string; title: string; questionIds: string[] }> {
  const orderedIds: string[] = [];
  const seen = new Set<string>();
  for (const slide of deck.slides) {
    if (slide.layout === "interactive" && slide.data.interactiveType === "quiz") {
      const qid = slide.data.interactiveId;
      if (deck.quizzes[qid] && !seen.has(qid)) {
        seen.add(qid);
        orderedIds.push(qid);
      }
    }
  }
  for (const qid of Object.keys(deck.quizzes)) {
    if (!seen.has(qid)) orderedIds.push(qid);
  }

  const groups = new Map<string, { groupId: string; title: string; questionIds: string[] }>();
  for (const qid of orderedIds) {
    const cfg = deck.quizzes[qid];
    if (!cfg) continue;
    const { groupId, title } = getQuizGroupMeta(cfg);
    let entry = groups.get(groupId);
    if (!entry) {
      entry = { groupId, title, questionIds: [] };
      groups.set(groupId, entry);
    }
    entry.questionIds.push(qid);
  }
  return Array.from(groups.values());
}

export function getQuizQuestionPosition(
  deck: { slides: Slide[]; quizzes: Record<string, QuizConfig> },
  quizId: string
): { groupId: string; title: string; index: number; total: number } | null {
  const cfg = deck.quizzes[quizId];
  if (!cfg) return null;
  const meta = getQuizGroupMeta(cfg);
  const group = getQuizGroupsFromDeck(deck).find((g) => g.groupId === meta.groupId);
  if (!group) return { groupId: meta.groupId, title: meta.title, index: 1, total: 1 };
  const idx = group.questionIds.indexOf(quizId);
  return {
    groupId: group.groupId,
    title: group.title,
    index: idx >= 0 ? idx + 1 : 1,
    total: group.questionIds.length
  };
}

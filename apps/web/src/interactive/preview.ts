import { getQuizGroupsFromDeck, type InteractiveSnapshot, type PublicPresentationConfig } from "@annual/shared";

export const previewPhases = { idle: "Ожидание", open: "Голосование", revealed: "Итоги" };
export type PreviewPhase = keyof typeof previewPhases;
const sum = (values: number[]) => values.reduce((total, n) => total + n, 0);

// Never expose a live room or start real countdowns in the editor.
export function previewActivities(deck: PublicPresentationConfig, phase: PreviewPhase): InteractiveSnapshot {
  const polls: InteractiveSnapshot["polls"] = {};
  const quizzes: InteractiveSnapshot["quizzes"] = {};
  for (const [id, cfg] of Object.entries(deck.polls)) {
    if (cfg.pollMode === "wheel" || cfg.pollMode === "guess") {
      polls[id] = {id,phase,counts:[],totalVotes:phase === "idle" ? 0 : 32,
        ...(phase === "revealed" ? {winnerName:"Анна"} : {}),
        ...(phase === "revealed" && cfg.pollMode === "guess" ? {targetNumber:cfg.targetNumber,winnerGuess:cfg.targetNumber} : {})};
      continue;
    }
    const counts = cfg.options.map((_, i) => phase === "idle" ? 0 : [42, 28, 15, 9, 5, 1][i] ?? 1);
    const words = cfg.pollMode === "wordcloud" && phase !== "idle"
      ? [{word:"Команда",count:12},{word:"Развитие",count:9},{word:"Идеи",count:7},{word:"Опыт",count:4}] : undefined;
    const totalVotes = words ? sum(words.map(w => w.count)) : sum(counts);
    polls[id] = { id, phase, counts, totalVotes, words,
      averageRating: (cfg.pollMode === "rating" || cfg.pollMode === "scale") && totalVotes ? sum(counts.map((n,i) => n * (i+1))) / totalVotes : undefined };
  }
  for (const [id, cfg] of Object.entries(deck.quizzes)) {
    const counts = cfg.options.map((_,i) => phase === "idle" ? 0 : i === cfg.correctIndex ? 30 : 8);
    quizzes[id] = { id, phase, counts, totalAnswers: sum(counts), startedAt: null, endsAt: null,
      correctIndex: phase === "revealed" ? cfg.correctIndex : undefined };
  }
  const leaderboard = phase === "revealed" ? [
    { audienceId: "1", name: "Анна", score: 940, correctCount: 1 },
    { audienceId: "2", name: "Дмитрий", score: 880, correctCount: 1 }
  ] : [];
  const leaderboardsByGroup: NonNullable<InteractiveSnapshot["leaderboardsByGroup"]> = {};
  for (const g of getQuizGroupsFromDeck(deck)) {
    const completed = phase === "revealed" ? g.questionIds.length : 0;
    leaderboardsByGroup[g.groupId] = { ...g, completedCount: completed, revealedCount: completed, leaderboard };
  }
  return { activeQuizId:null, activePollId:null, quizzes, polls, leaderboard, leaderboardsByGroup,
    qa:[], featuredQaId:null, reactionsEnabled:false };
}

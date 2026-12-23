import {
  getQuizGroupsFromDeck, getSlideMaxStep,
  type InteractivePhase, type LeaderboardEntry, type PollConfig, type PollState,
  type PresentationSnapshot, type PublicPresentationConfig as Deck, type QaQuestion, type QuizState
} from "@annual/shared";

// A virtual answer is a function of the round seed and the seat number. Re-rendering,
// changing slides or revealing results never re-rolls a vote or scores it twice.
type Round = { phase: InteractivePhase; seed: number; count: number; since: number; baseline: number; deadline?: number };
export type Room = {
  size: number; index: number; step: number; curtain: boolean; blackout: boolean;
  board: boolean; featured: string | null; questions: QaQuestion[];
  rounds: Record<string, Round>; now: number;
};

const questions = ["Где можно будет посмотреть запись?", "Какой следующий шаг?", "Можно разобрать ещё один пример?",
  "Как вы измеряете результат?", "Когда появятся первые данные?", "Будет ли время на обсуждение?"];
const words = ["Команда", "Идеи", "Опыт", "Рост", "Практика", "Развитие", "Люди", "Поддержка", "Доверие", "Успех"];
const name = (seat: number) => `Зритель ${seat + 1}`;
function draw(round: Round, seat: number, limit: number) {
  const n = Math.sin(round.seed % 100003 + seat * 73) * 10000;
  return Math.floor((n - Math.floor(n)) * limit);
}

export function newRoom(deck: Deck, index: number, size: number, now: number): Room {
  return { size, index: Math.max(0, Math.min(deck.slides.length - 1, index)), step: 0, now,
    curtain: true, blackout: false, board: false, featured: null, questions: [], rounds: {} };
}

export function ask(room: Room, now: number): Room {
  const i = room.questions.length;
  const question: QaQuestion = { id: `test-${i}`, productId: null, author: name(i % room.size),
    text: questions[i % questions.length], upvotes: (i * 11 + 3) % room.size, createdAt: now,
    featured: false, answered: false, hidden: false };
  return { ...room, questions: [question, ...room.questions] };
}

export function activity(deck: Deck, index: number) {
  const slide = deck.slides[index];
  if (slide?.layout !== "interactive" || slide.data.interactiveType === "quiz-results") return;
  const { interactiveType: kind, interactiveId: id } = slide.data;
  const cfg = kind === "quiz" ? deck.quizzes[id] : deck.polls[id];
  if (cfg) return { kind, id, key: `${kind}:${id}`, cfg };
}

export function tick(deck: Deck, room: Room, now: number): Room {
  const active = activity(deck, room.index);
  if (!active) return room;
  const r = room.rounds[active.key];
  if (r?.phase !== "open") return room;
  const duration = Math.min(6000, (r.deadline ?? Infinity) - r.since);
  const count = Math.min(room.size, r.baseline + Math.floor((room.size - r.baseline) * Math.max(0, now - r.since) / duration));
  const expired = r.deadline !== undefined && now >= r.deadline;
  if (!expired && count === r.count && !r.deadline) return room;
  return { ...room, now, rounds: { ...room.rounds, [active.key]: { ...r, count, phase: expired ? "locked" : "open" } } };
}

export function changePhase(deck: Deck, current: Room, phase: InteractivePhase, now: number): Room {
  const active = activity(deck, current.index);
  if (!active) return current;
  const room = tick(deck, current, now);
  const rounds = { ...room.rounds };
  const r = rounds[active.key];
  if (phase === "idle") delete rounds[active.key];
  else if (phase === "open") {
    const count = r?.count ?? 0;
    rounds[active.key] = { phase, count, baseline: count, since: now, seed: r?.seed ?? now,
      deadline: active.kind === "quiz" ? now + Math.max(1, deck.quizzes[active.id].durationSec) * 1000 : undefined };
  } else if (r) rounds[active.key] = { ...r, phase };
  return { ...room, rounds, now, board: false, blackout: false, curtain: true, featured: null };
}

export function move(deck: Deck, room: Room, index: number, step: number, now: number): Room {
  if (!deck.slides[index]) return room;
  const key = activity(deck, room.index)?.key;
  const left = key && index !== room.index && room.rounds[key]?.phase === "open"
    ? changePhase(deck, room, "locked", now) : room;
  return { ...left, index, step: Math.min(step, getSlideMaxStep(deck.slides[index])),
    board: false, featured: null, blackout: false, curtain: true };
}

function pollResult(cfg: PollConfig, r?: Round): PollState {
  const state: PollState = { id: cfg.id, phase: r?.phase ?? "idle", counts: cfg.options.map(() => 0), totalVotes: r?.count ?? 0 };
  if (!r?.count) return state;
  const mode = cfg.pollMode;
  if (mode === "wordcloud") {
    const tally = words.map(() => 0);
    for (let i = 0; i < r.count; i++) tally[draw(r, i, words.length)]++;
    state.words = words.map((word, i) => ({ word, count: tally[i] })).filter(w => w.count).sort((a,b) => b.count - a.count);
  } else if (mode === "wheel" || mode === "guess") {
    if (r.phase === "revealed") {
      let winner = draw(r, r.count, r.count);
      if (mode === "guess") {
        const target = cfg.targetNumber ?? 0;
        let best = Infinity;
        for (let i = 0; i < r.count; i++) {
          const guess = Math.max(-999999, Math.min(999999, target + draw(r, i, 101) - 50));
          if (Math.abs(guess - target) < best) {
            best = Math.abs(guess - target);
            state.winnerGuess = guess;
            winner = i;
          }
        }
        state.targetNumber = target;
      }
      state.winnerName = name(winner);
    }
  } else if (state.counts.length) {
    let sum = 0;
    for (let i = 0; i < r.count; i++) {
      const choice = draw(r, i, state.counts.length);
      state.counts[choice]++;
      sum += choice + 1;
    }
    if (mode === "rating" || mode === "scale") state.averageRating = Math.round(sum * 100 / r.count) / 100;
  }
  return state;
}

export function preview(deck: Deck, room: Room): PresentationSnapshot {
  const quizzes: Record<string, QuizState> = {};
  const scores = new Map<string, number[]>();
  for (const cfg of Object.values(deck.quizzes)) {
    const r = room.rounds[`quiz:${cfg.id}`];
    const counts = cfg.options.map(() => 0);
    const points: number[] = [];
    for (let i = 0; r && i < r.count && counts.length; i++) {
      const choice = draw(r, i, counts.length);
      counts[choice]++;
      if (r.phase === "revealed") points.push(choice === cfg.correctIndex ? 1000 - Math.round(500 * i / room.size) : 0);
    }
    if (points.length) scores.set(cfg.id, points);
    quizzes[cfg.id] = { id: cfg.id, counts, totalAnswers: r?.count ?? 0, phase: r?.phase ?? "idle",
      startedAt: r?.since ?? null, endsAt: r?.deadline ?? null, correctIndex: r?.phase === "revealed" ? cfg.correctIndex : undefined };
  }
  function leaderboard(ids: string[]) {
    const players: LeaderboardEntry[] = [];
    for (const id of ids) scores.get(id)?.forEach((score, i) => {
      const player = players[i] ??= { audienceId: `virtual-${i}`, name: name(i), score: 0, correctCount: 0 };
      player.score += score;
      if (score) player.correctCount++;
    });
    return players.sort((a,b) => b.score - a.score).slice(0, 10);
  }
  const groups = getQuizGroupsFromDeck(deck).map(group => {
    const phases = group.questionIds.map(id => quizzes[id].phase);
    return [group.groupId, { ...group, leaderboard: leaderboard(group.questionIds),
      completedCount: phases.filter(p => p === "revealed" || p === "locked").length,
      revealedCount: phases.filter(p => p === "revealed").length }];
  });
  const active = activity(deck, room.index);
  return { activeDeckId: deck.id ?? "rehearsal", currentSlideIndex: room.index, currentStepIndex: room.step,
    curtainOpen: room.curtain, curtainEffect: deck.curtain.effect, blackout: room.blackout,
    floorMode: "open", manualSpeakerId: null, activeSpeakerIds: [], connectedSpeakers: [],
    audienceCount: room.size, updatedAt: room.now, interactive: {
      activePollId: active?.kind === "poll" ? active.id : null, activeQuizId: active?.kind === "quiz" ? active.id : null,
      polls: Object.fromEntries(Object.values(deck.polls).map(p => [p.id, pollResult(p, room.rounds[`poll:${p.id}`])])),
      quizzes, leaderboard: leaderboard(Object.keys(quizzes)), leaderboardsByGroup: Object.fromEntries(groups),
      qa: room.questions, qaScreenOpen: room.board, featuredQaId: room.featured, reactionsEnabled: false
    } };
}

import {
  ALL_QUIZ_GROUPS_ID,
  getQuizGroupMeta,
  type AudienceChoices,
  type InteractivePhase,
  type LeaderboardEntry,
  type QuizConfig,
  type QuizGroupLeaderboard,
  type QuizState
} from "@annual/shared";
import type { AppDatabase } from "../../db/database.js";
import type { ServerInteractivePlugin } from "../pluginTypes.js";

type QuizRanks = NonNullable<AudienceChoices["quizRanks"]>;

interface StoredQuizMeta {
  phase: InteractivePhase;
  startedAt: number | null;
  endsAt: number | null;
}

export interface QuizExportBundle {
  quizzes: {
    id: string;
    quizGroupId: string;
    quizGroupTitle: string;
    question: string;
    phase: InteractivePhase;
    totalAnswers: number;
    counts: number[];
    options: string[];
    correctIndex: number;
  }[];
  leaderboard: LeaderboardEntry[];
  groups: QuizGroupLeaderboard[];
}

export class QuizPlugin implements ServerInteractivePlugin<QuizExportBundle> {
  readonly id = "quiz";
  private meta: Record<string, StoredQuizMeta> = {};
  // Every player's place by quiz group. Revealed rounds take no answers, so it only changes with phases or the deck.
  private ranks: Map<string, QuizRanks> | null = null;

  constructor(
    private readonly db: AppDatabase,
    private configs: Record<string, QuizConfig>,
    private readonly scopeKey = ""
  ) {}

  private kvKey(): string {
    return this.scopeKey ? `quiz_meta:${this.scopeKey}` : "quiz_meta";
  }

  private dbQuizId(quizId: string): string {
    return this.scopeKey ? `${this.scopeKey}::${quizId}` : quizId;
  }

  syncConfigs(configs: Record<string, QuizConfig>): void {
    this.configs = configs;
    this.ranks = null;
    for (const quizId of Object.keys(this.configs)) {
      if (!this.meta[quizId]) {
        this.meta[quizId] = { phase: "idle", startedAt: null, endsAt: null };
      }
    }
  }

  resetRounds(): void {
    this.meta = {};
    this.syncConfigs(this.configs);
  }

  hydrate(): void {
    const saved = this.db.getKv<Record<string, StoredQuizMeta>>(this.kvKey(), {});
    for (const [quizId] of Object.entries(this.configs)) {
      this.meta[quizId] = saved[quizId] ?? { phase: "idle", startedAt: null, endsAt: null };
    }
  }

  setPhase(quizId: string, phase: InteractivePhase): { ok: true } | { ok: false; message: string } {
    if (typeof quizId !== "string" || !Object.hasOwn(this.configs, quizId)) return { ok: false, message: "Квиз не найден" };
    const cfg = this.configs[quizId];

    if (!["open","idle","locked","revealed"].includes(phase)) return {ok:false,message:"Неизвестный этап квиза"};
    if (phase === "open" && this.meta[quizId]?.phase === "open") return {ok:true};
    this.ranks = null;
    const now = Date.now();
    if (phase === "idle") {
      this.db.db.prepare("DELETE FROM quiz_answers WHERE quiz_id = ?").run(this.dbQuizId(quizId));
      this.meta[quizId] = { phase: "idle", startedAt: null, endsAt: null };
    } else if (phase === "open") {
      this.meta[quizId] = {
        phase: "open",
        startedAt: now,
        endsAt: now + cfg.durationSec * 1000
      };
    } else {
      const prev = this.meta[quizId] ?? { startedAt: null, endsAt: null };
      this.meta[quizId] = {
        phase,
        startedAt: prev.startedAt,
        endsAt: prev.endsAt
      };
    }

    this.db.setKv(this.kvKey(), this.meta);
    return { ok: true };
  }

  answer(payload: {
    quizId: string;
    optionIndex: number;
    audienceId: string;
    name: string;
  }): { ok: true } | { ok: false; message: string } {
    const cfg = this.configs[payload.quizId];
    if (!cfg) return { ok: false, message: "Квиз не найден" };

    const m = this.meta[payload.quizId];
    if (!m || m.phase !== "open") {
      return { ok: false, message: "Раунд квиза не открыт" };
    }
    const now = Date.now();
    if (m.endsAt && now >= m.endsAt) {
      return { ok: false, message: "Время на ответ вышло" };
    }
    if (!Number.isInteger(payload.optionIndex) || payload.optionIndex < 0 || payload.optionIndex >= cfg.options.length) {
      return { ok: false, message: "Некорректный вариант ответа" };
    }

    const cleanAudience = payload.audienceId.trim().slice(0, 80);
    if (!cleanAudience) return { ok: false, message: "Не задан идентификатор зрителя" };
    const cleanName = (payload.name || "").replace(/\s+/g, " ").trim().slice(0, 40);
    if (cleanName.length < 2) {
      return { ok: false, message: "Укажите ваше имя (минимум 2 символа)" };
    }

    const dbId = this.dbQuizId(payload.quizId);
    const existing = this.db.db
      .prepare("SELECT 1 FROM quiz_answers WHERE quiz_id = ? AND audience_id = ?")
      .get(dbId, cleanAudience);
    if (existing) {
      return { ok: false, message: "Вы уже ответили в этом раунде" };
    }

    const isCorrect = payload.optionIndex === cfg.correctIndex;
    let points = 0;
    if (isCorrect) {
      const totalMs = Math.max(1000, cfg.durationSec * 1000);
      const remaining = m.endsAt ? Math.max(0, m.endsAt - now) : 0;
      const ratio = Math.min(1, remaining / totalMs);
      points = 500 + Math.round(500 * ratio);
    }

    this.db.db
      .prepare(
        "INSERT INTO quiz_answers (quiz_id, audience_id, name, option_index, is_correct, points, answered_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
      )
      .run(dbId, cleanAudience, cleanName, payload.optionIndex, isCorrect ? 1 : 0, points, now);

    return { ok: true };
  }

  expireDue(now = Date.now()): boolean {
    let changed=false;
    for(const [id, m] of Object.entries(this.meta)) {
      if(this.configs[id] && m.phase==="open" && m.endsAt!==null && m.endsAt<=now) {
        m.phase="locked";
        changed=true;
      }
    }
    if(changed) {
      // The round is already closed in memory, and a restart closes it again from endsAt.
      try { this.db.setKv(this.kvKey(),this.meta); }
      catch(error) { console.error("Quiz expiry was not saved",error); }
    }
    return changed;
  }

  choicesFor(audienceId: string): Record<string,number> {
    const scoped=new Map(Object.keys(this.configs).map(id=>[this.dbQuizId(id),id]));
    if(!scoped.size || !audienceId) return {};
    const rows=this.db.db.prepare(
      `SELECT quiz_id, option_index FROM quiz_answers WHERE audience_id=? AND quiz_id IN (${Array.from(scoped,()=>"?").join(",")})`
    ).all(audienceId,...scoped.keys()) as { quiz_id:string; option_index:number }[];
    return Object.fromEntries(rows.map(r=>[scoped.get(r.quiz_id)!,Number(r.option_index)]));
  }

  getStates(): Record<string, QuizState> {
    const ids=Object.keys(this.configs).map(id=>this.dbQuizId(id));
    if(!ids.length) return {};
    const rows = this.db.db.prepare(
      `SELECT quiz_id, option_index, COUNT(*) AS cnt FROM quiz_answers
        WHERE quiz_id IN (${ids.map(()=>"?").join(",")}) GROUP BY quiz_id, option_index`
    ).all(...ids) as { quiz_id: string; option_index:number; cnt:number }[];
    const result: Record<string, QuizState> = {};
    for (const [quizId, cfg] of Object.entries(this.configs)) {
      const dbId = this.dbQuizId(quizId);
      const counts = new Array<number>(cfg.options.length).fill(0);
      let totalAnswers = 0;
      for (const r of rows) {
        if (r.quiz_id === dbId && r.option_index >= 0 && r.option_index < counts.length) {
          counts[r.option_index] = Number(r.cnt);
          totalAnswers += Number(r.cnt);
        }
      }
      const m = this.meta[quizId] ?? { phase: "idle", startedAt: null, endsAt: null };
      result[quizId] = {
        id: quizId,
        phase: m.phase,
        startedAt: m.startedAt,
        endsAt: m.endsAt,
        counts,
        totalAnswers,
        correctIndex: m.phase === "revealed" ? cfg.correctIndex : undefined
      };
    }
    return result;
  }

  private resolveGroupQuestionIds(groupId: string, orderedQuizIds?: string[]): string[] {
    const baseIds: string[] = [];
    const seen = new Set<string>();
    if (orderedQuizIds) {
      for (const id of orderedQuizIds) {
        if (this.configs[id] && !seen.has(id)) {
          seen.add(id);
          baseIds.push(id);
        }
      }
    }
    for (const id of Object.keys(this.configs)) {
      if (!seen.has(id)) {
        seen.add(id);
        baseIds.push(id);
      }
    }
    if (groupId === ALL_QUIZ_GROUPS_ID) return baseIds;
    return baseIds.filter((id) => getQuizGroupMeta(this.configs[id]).groupId === groupId);
  }

  private queryLeaderboard(dbIds: string[], limit = 10): LeaderboardEntry[] {
    if (dbIds.length === 0) return [];
    const placeholders = dbIds.map(() => "?").join(", ");
    const rows = this.db.db
      .prepare(
        `SELECT audience_id,
                MAX(name) as name,
                SUM(points) as score,
                SUM(is_correct) as correct_count,
                MIN(answered_at) as first_at
         FROM quiz_answers
         WHERE quiz_id IN (${placeholders})
         GROUP BY audience_id
         ORDER BY score DESC, correct_count DESC, first_at ASC, audience_id ASC
         LIMIT ?`
      )
      .all(...dbIds, limit) as { audience_id: string; name: string; score: number; correct_count: number }[];

    return rows.map((r) => ({
      audienceId: r.audience_id,
      name: r.name,
      score: Number(r.score),
      correctCount: Number(r.correct_count)
    }));
  }

  getLeaderboard(onlyRevealed = false): LeaderboardEntry[] {
    const scopedIds = Object.keys(this.configs)
      .filter((id) => !onlyRevealed || this.meta[id]?.phase === "revealed")
      .map((id) => this.dbQuizId(id));
    return this.queryLeaderboard(scopedIds);
  }

  isRevealed(quizId: string): boolean {
    return this.meta[quizId]?.phase === "revealed";
  }

  ranksFor(audienceId: string): QuizRanks {
    if (!this.ranks) {
      this.ranks = new Map();
      const revealed = Object.keys(this.configs).filter((id) => this.isRevealed(id));
      const groups = new Map<string, string[]>([[ALL_QUIZ_GROUPS_ID, revealed]]);
      for (const id of revealed) {
        const { groupId } = getQuizGroupMeta(this.configs[id]);
        if (groupId !== ALL_QUIZ_GROUPS_ID) groups.set(groupId, [...(groups.get(groupId) ?? []), id]);
      }
      for (const [groupId, ids] of groups) {
        const players = this.queryLeaderboard(ids.map((id) => this.dbQuizId(id)), -1);
        for (const [i, player] of players.entries()) {
          const own = this.ranks.get(player.audienceId) ?? {};
          own[groupId] = { rank: i + 1, score: player.score };
          this.ranks.set(player.audienceId, own);
        }
      }
    }
    return this.ranks.get(audienceId) ?? {};
  }

  getLeaderboardsByGroup(onlyRevealed = false, orderedQuizIds?: string[]): Record<string, QuizGroupLeaderboard> {
    const orderedIds = this.resolveGroupQuestionIds(ALL_QUIZ_GROUPS_ID, orderedQuizIds);
    const groupMap = new Map<string, { title: string; questionIds: string[] }>();
    for (const qid of orderedIds) {
      const cfg = this.configs[qid];
      if (!cfg) continue;
      const meta = getQuizGroupMeta(cfg);
      let entry = groupMap.get(meta.groupId);
      if (!entry) {
        entry = { title: meta.title, questionIds: [] };
        groupMap.set(meta.groupId, entry);
      }
      entry.questionIds.push(qid);
    }

    const result: Record<string, QuizGroupLeaderboard> = {};
    for (const [groupId, entry] of groupMap) {
      let completedCount = 0;
      let revealedCount = 0;
      const scoredDbIds: string[] = [];
      for (const qid of entry.questionIds) {
        const phase = this.meta[qid]?.phase ?? "idle";
        if (phase === "locked" || phase === "revealed") completedCount += 1;
        if (phase === "revealed") revealedCount += 1;
        if (!onlyRevealed || phase === "revealed") {
          scoredDbIds.push(this.dbQuizId(qid));
        }
      }
      result[groupId] = {
        groupId,
        title: entry.title,
        questionIds: entry.questionIds,
        completedCount,
        revealedCount,
        leaderboard: this.queryLeaderboard(scoredDbIds)
      };
    }
    return result;
  }

  revealGroup(groupId: string): { ok: true; revealedIds: string[] } | { ok: false; message: string } {
    const ids = this.resolveGroupQuestionIds(groupId);
    if (ids.length === 0) {
      return { ok: false, message: "Вопросы выбранного квиза не найдены" };
    }
    const revealedIds: string[] = [];
    for (const id of ids) {
      const cur = this.meta[id];
      if (cur && (cur.phase === "open" || cur.phase === "locked")) {
        this.meta[id] = {
          phase: "revealed",
          startedAt: cur.startedAt,
          endsAt: cur.endsAt
        };
        revealedIds.push(id);
      }
    }
    if (revealedIds.length > 0) {
      this.ranks = null;
      this.db.setKv(this.kvKey(), this.meta);
    }
    return { ok: true, revealedIds };
  }

  resetGroup(groupId: string): { ok: true; resetIds: string[] } | { ok: false; message: string } {
    const ids = this.resolveGroupQuestionIds(groupId);
    if (ids.length === 0) {
      return { ok: false, message: "Вопросы выбранного квиза не найдены" };
    }
    for (const id of ids) {
      this.setPhase(id, "idle");
    }
    return { ok: true, resetIds: ids };
  }

  getExportData(): QuizExportBundle {
    const states = this.getStates();
    const groupsMap = this.getLeaderboardsByGroup(false);
    return {
      quizzes: Object.values(this.configs).map((cfg) => {
        const st = states[cfg.id];
        const groupMeta = getQuizGroupMeta(cfg);
        return {
          id: cfg.id,
          quizGroupId: groupMeta.groupId,
          quizGroupTitle: groupMeta.title,
          question: cfg.question,
          phase: st?.phase ?? "idle",
          options: cfg.options,
          correctIndex: cfg.correctIndex,
          totalAnswers: st?.totalAnswers ?? 0,
          counts: st?.counts ?? new Array(cfg.options.length).fill(0)
        };
      }),
      leaderboard: this.getLeaderboard(),
      groups: Object.values(groupsMap)
    };
  }
}

import type { InteractivePhase, LeaderboardEntry, QuizConfig, QuizState } from "@annual/shared";
import type { AppDatabase } from "../../db/database.js";
import type { ServerInteractivePlugin } from "../pluginTypes.js";

interface StoredQuizMeta {
  phase: InteractivePhase;
  startedAt: number | null;
  endsAt: number | null;
}

export interface QuizExportBundle {
  quizzes: {
    id: string;
    question: string;
    phase: InteractivePhase;
    totalAnswers: number;
    counts: number[];
    options: string[];
    correctIndex: number;
  }[];
  leaderboard: LeaderboardEntry[];
}

export class QuizPlugin implements ServerInteractivePlugin<QuizExportBundle> {
  readonly id = "quiz";
  private meta: Record<string, StoredQuizMeta> = {};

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
    for (const quizId of Object.keys(this.configs)) {
      if (!this.meta[quizId]) {
        this.meta[quizId] = { phase: "idle", startedAt: null, endsAt: null };
      }
    }
  }

  hydrate(): void {
    const saved = this.db.getKv<Record<string, StoredQuizMeta>>(this.kvKey(), {});
    for (const [quizId] of Object.entries(this.configs)) {
      this.meta[quizId] = saved[quizId] ?? { phase: "idle", startedAt: null, endsAt: null };
    }
  }

  setPhase(quizId: string, phase: InteractivePhase): { ok: true } | { ok: false; message: string } {
    const cfg = this.configs[quizId];
    if (!cfg) return { ok: false, message: "Квиз не найден" };

    if (!["open","idle","locked","revealed"].includes(phase)) return {ok:false,message:"Неизвестный этап квиза"};
    if (phase === "open" && this.meta[quizId]?.phase === "open") return {ok:true};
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
    if(changed) this.db.setKv(this.kvKey(),this.meta);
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

  getLeaderboard(onlyRevealed = false): LeaderboardEntry[] {
    const scopedIds = Object.keys(this.configs)
      .filter(id => !onlyRevealed || this.meta[id]?.phase === "revealed")
      .map((id) => this.dbQuizId(id));
    if (scopedIds.length === 0) return [];
    const placeholders = scopedIds.map(() => "?").join(", ");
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
         ORDER BY score DESC, correct_count DESC, first_at ASC
         LIMIT 10`
      )
      .all(...scopedIds) as { audience_id: string; name: string; score: number; correct_count: number }[];

    return rows.map((r) => ({
      audienceId: r.audience_id,
      name: r.name,
      score: Number(r.score),
      correctCount: Number(r.correct_count)
    }));
  }

  getExportData(): QuizExportBundle {
    const states = this.getStates();
    return {
      quizzes: Object.values(this.configs).map((cfg) => {
        const st = states[cfg.id];
        return {
          id: cfg.id,
          question: cfg.question,
          phase: st?.phase ?? "idle",
          options: cfg.options,
          correctIndex: cfg.correctIndex,
          totalAnswers: st?.totalAnswers ?? 0,
          counts: st?.counts ?? new Array(cfg.options.length).fill(0)
        };
      }),
      leaderboard: this.getLeaderboard()
    };
  }
}

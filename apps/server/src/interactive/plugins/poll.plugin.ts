import type { InteractivePhase, PollConfig, PollMode, PollState, PollWordEntry } from "@annual/shared";
import { validGuess, gameConfigError } from "@annual/shared";
import type { AppDatabase } from "../../db/database.js";
import type { ServerInteractivePlugin } from "../pluginTypes.js";

export interface PollExportItem {
  id: string;
  question: string;
  pollMode?: PollMode;
  phase: InteractivePhase;
  totalVotes: number;
  averageRating?: number;
  winnerName?: string;
  winnerGuess?: number;
  targetNumber?: number;
  words?: PollWordEntry[];
  options: { label: string; votes: number }[];
}

const MAX_WORDS_ON_SCREEN = 40;

// SQLite's LOWER folds only ASCII, so Russian spellings are merged here. Expects the most frequent spelling first.
export function mergeWords(rows: PollWordEntry[]): PollWordEntry[] {
  const merged = new Map<string, PollWordEntry>();
  for (const { word, count } of rows) {
    const key = word.toLowerCase();
    const entry = merged.get(key);
    if (entry) entry.count += count;
    else merged.set(key, { word, count });
  }
  return [...merged.values()].sort((a, b) => b.count - a.count || (a.word < b.word ? -1 : 1));
}

export class PollPlugin implements ServerInteractivePlugin<PollExportItem[]> {
  readonly id = "poll";
  private phases: Record<string, InteractivePhase> = {};

  constructor(
    private readonly db: AppDatabase,
    private configs: Record<string, PollConfig>,
    private readonly scopeKey = ""
  ) {}

  private kvKey(): string {
    return this.scopeKey ? `poll_phases:${this.scopeKey}` : "poll_phases";
  }

  private dbPollId(pollId: string): string {
    return this.scopeKey ? `${this.scopeKey}::${pollId}` : pollId;
  }

  syncConfigs(configs: Record<string, PollConfig>): void {
    this.configs = configs;
    for (const pollId of Object.keys(this.configs)) {
      if (!this.phases[pollId]) {
        this.phases[pollId] = "idle";
      }
    }
  }

  resetPhases(): void {
    this.phases = {};
    this.syncConfigs(this.configs);
  }

  hydrate(): void {
    const saved = this.db.getKv<Record<string, InteractivePhase>>(this.kvKey(), {});
    for (const pollId of Object.keys(this.configs)) {
      this.phases[pollId] = saved[pollId] ?? "idle";
    }
  }

  setPhase(pollId: string, phase: InteractivePhase): { ok: true } | { ok: false; message: string } {
    if (typeof pollId !== "string" || !Object.hasOwn(this.configs, pollId)) {
      return { ok: false, message: "Опрос не найден" };
    }
    if (!["open","idle","locked","revealed"].includes(phase)) return {ok:false,message:"Неизвестный этап опроса"};
    const cfg = this.configs[pollId];
    const dbId = this.dbPollId(pollId);
    const game = cfg.pollMode === "guess" || cfg.pollMode === "wheel";
    if (phase !== "idle") {
      const error = gameConfigError(cfg);
      if (error) return { ok:false, message:error };
      if (game && this.phases[pollId] === "revealed") {
        return phase === "revealed" ? {ok:true} : {ok:false, message:"Сначала сбросьте раунд"};
      }
    }
    const next = {...this.phases, [pollId]:phase};
    this.db.db.exec("SAVEPOINT poll_phase");
    try {
      if (phase === "idle") {
        this.db.db.prepare("DELETE FROM poll_votes WHERE poll_id = ?").run(dbId);
        this.db.db.prepare("DELETE FROM poll_words WHERE poll_id = ?").run(dbId);
      } else if (game && phase === "revealed") {
        // Resolve once, in the same transaction as the phase. Ties go to the first submission.
        const order = cfg.pollMode === "guess" ? "ABS(option_index - ?), updated_at, rowid" : "random()";
        this.db.db.prepare(`UPDATE poll_votes SET is_winner=1 WHERE rowid=(
          SELECT rowid FROM poll_votes WHERE poll_id=? ORDER BY ${order} LIMIT 1
        )`).run(dbId, ...(cfg.pollMode === "guess" ? [cfg.targetNumber!] : []));
      }
      this.db.setKv(this.kvKey(), next);
      this.db.db.exec("RELEASE poll_phase");
      this.phases = next;
    } catch (error) {
      this.db.db.exec("ROLLBACK TO poll_phase; RELEASE poll_phase");
      throw error;
    }
    return { ok: true };
  }

  vote(pollId: string, optionIndex: number, audienceId: string, name = ""): { ok: true } | { ok: false; message: string } {
    const cfg = typeof pollId === "string" && Object.hasOwn(this.configs,pollId) && this.configs[pollId];
    if (!cfg) return { ok: false, message: "Опрос не найден" };
    if (cfg.pollMode === "wordcloud") {
      return { ok: false, message: "Для этого опроса отправляются слова" };
    }
    if (this.phases[pollId] !== "open") {
      return { ok: false, message: "Приём голосов сейчас закрыт" };
    }
    const cleanAudience = audienceId.trim().slice(0, 80);
    if (!cleanAudience) return { ok: false, message: "Не задан идентификатор зрителя" };
    if (cfg.pollMode === "guess" || cfg.pollMode === "wheel") {
      if (cfg.pollMode === "guess" ? !validGuess(optionIndex) : optionIndex !== 0) {
        return {ok:false, message:"Некорректный ответ"};
      }
      const player = name.trim().replace(/\s+/gu," ").slice(0,48);
      if (!player) return {ok:false,message:"Укажите имя для участия"};
      const result = this.db.db.prepare(`INSERT INTO poll_votes
        (poll_id,audience_id,option_index,updated_at,player_name) VALUES (?,?,?,?,?)
        ON CONFLICT(poll_id,audience_id) DO NOTHING`).run(this.dbPollId(pollId),cleanAudience,optionIndex,Date.now(),player);
      return result.changes ? {ok:true} : {ok:false,message:"Вы уже участвуете"};
    }
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= cfg.options.length) {
      return { ok: false, message: "Некорректный вариант ответа" };
    }
    this.db.db
      .prepare(
        "INSERT INTO poll_votes (poll_id, audience_id, option_index, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(poll_id, audience_id) DO UPDATE SET option_index = excluded.option_index, updated_at = excluded.updated_at"
      )
      .run(this.dbPollId(pollId), cleanAudience, optionIndex, Date.now());
    return { ok: true };
  }

  submitWord(pollId: string, rawWord: string, audienceId: string): { ok: true } | { ok: false; message: string } {
    const cfg = this.configs[pollId];
    if (!cfg) return { ok: false, message: "Опрос не найден" };
    if (cfg.pollMode !== "wordcloud") {
      return { ok: false, message: "Этот опрос не является облаком слов" };
    }
    if (this.phases[pollId] !== "open") {
      return { ok: false, message: "Приём ответов сейчас закрыт" };
    }
    const cleanAudience = audienceId.trim().slice(0, 80);
    if (!cleanAudience) return { ok: false, message: "Не задан идентификатор зрителя" };

    const word = String(rawWord || "").replace(/\s+/g, " ").trim().slice(0, 32);
    if (word.length < 1) {
      return { ok: false, message: "Введите слово или короткую фразу" };
    }

    const dbId = this.dbPollId(pollId);
    const maxPerUser = Math.max(1, Math.min(10, Number(cfg.maxWordsPerUser ?? 3) || 3));
    const existing = this.db.db
      .prepare("SELECT word FROM poll_words WHERE poll_id = ? AND audience_id = ?")
      .all(dbId, cleanAudience) as { word: string }[];
    if (existing.length >= maxPerUser) {
      return { ok: false, message: `Можно отправить не более ${maxPerUser} ответов` };
    }
    const lower = word.toLowerCase();
    if (existing.some((r) => r.word.toLowerCase() === lower)) {
      return { ok: false, message: "Вы уже отправили это слово" };
    }

    this.db.db
      .prepare("INSERT INTO poll_words (poll_id, audience_id, word, created_at) VALUES (?, ?, ?, ?)")
      .run(dbId, cleanAudience, word, Date.now());
    return { ok: true };
  }

  choicesFor(audienceId: string): Record<string,number> {
    const scoped=new Map(Object.keys(this.configs).map(id=>[this.dbPollId(id),id]));
    if(!scoped.size || !audienceId) return {};
    const rows=this.db.db.prepare(
      `SELECT poll_id, option_index FROM poll_votes WHERE audience_id=? AND poll_id IN (${Array.from(scoped,()=>"?").join(",")})`
    ).all(audienceId,...scoped.keys()) as { poll_id:string; option_index:number }[];
    return Object.fromEntries(rows.map(r=>[scoped.get(r.poll_id)!,Number(r.option_index)]));
  }

  wordsFor(audienceId: string): Record<string, string[]> {
    const scoped = new Map(Object.keys(this.configs).map((id) => [this.dbPollId(id), id]));
    if (!scoped.size || !audienceId) return {};
    const rows = this.db.db.prepare(
      `SELECT poll_id, word FROM poll_words WHERE audience_id=? AND poll_id IN (${Array.from(scoped, () => "?").join(",")}) ORDER BY id ASC`
    ).all(audienceId, ...scoped.keys()) as { poll_id: string; word: string }[];
    const out: Record<string, string[]> = {};
    for (const r of rows) {
      const pid = scoped.get(r.poll_id);
      if (!pid) continue;
      (out[pid] ??= []).push(r.word);
    }
    return out;
  }

  getStates(maxWords = MAX_WORDS_ON_SCREEN): Record<string, PollState> {
    const ids = Object.keys(this.configs).map((id) => this.dbPollId(id));
    if (!ids.length) return {};
    const placeholders = ids.map(() => "?").join(",");
    const rows = this.db.db.prepare(
      `SELECT poll_id, option_index, COUNT(*) AS cnt FROM poll_votes
        WHERE poll_id IN (${placeholders}) GROUP BY poll_id, option_index`
    ).all(...ids) as { poll_id: string; option_index: number; cnt: number }[];
    const wordRows = this.db.db.prepare(
      `SELECT poll_id, word, COUNT(*) AS count FROM poll_words
        WHERE poll_id IN (${placeholders}) GROUP BY poll_id, word
        ORDER BY count DESC, word ASC`
    ).all(...ids) as { poll_id: string; word: string; count: number }[];
    const result: Record<string, PollState> = {};
    for (const [pollId, cfg] of Object.entries(this.configs)) {
      const dbId = this.dbPollId(pollId);
      const mode: PollMode = cfg.pollMode ?? "choice";
      if (mode === "guess" || mode === "wheel") {
        const phase = this.phases[pollId] ?? "idle";
        const totalVotes = rows.reduce((n,r) => r.poll_id === dbId ? n + Number(r.cnt) : n, 0);
        const state: PollState = {id:pollId,phase,totalVotes,counts:[]};
        if (phase === "revealed") {
          const winner = this.db.db.prepare("SELECT player_name,option_index FROM poll_votes WHERE poll_id=? AND is_winner=1")
            .get(dbId) as {player_name:string;option_index:number} | undefined;
          if (mode === "guess") state.targetNumber = cfg.targetNumber;
          if (winner) {
            state.winnerName = winner.player_name;
            if (mode === "guess") state.winnerGuess = winner.option_index;
          }
        }
        result[pollId] = state;
        continue;
      }
      if (mode === "wordcloud") {
        const list = mergeWords(wordRows.filter((r) => r.poll_id === dbId));
        const totalWordCount = list.reduce((sum, r) => sum + r.count, 0);
        result[pollId] = {
          id: pollId,
          phase: this.phases[pollId] ?? "idle",
          counts: [],
          totalVotes: totalWordCount,
          words: list.slice(0, maxWords)
        };
        continue;
      }

      const counts = new Array<number>(cfg.options.length).fill(0);
      let totalVotes = 0;
      let ratingSum = 0;
      for (const r of rows) {
        if (r.poll_id === dbId && r.option_index >= 0 && r.option_index < counts.length) {
          const cnt = Number(r.cnt);
          counts[r.option_index] = cnt;
          totalVotes += cnt;
          ratingSum += cnt * (r.option_index + 1);
        }
      }
      result[pollId] = {
        id: pollId,
        phase: this.phases[pollId] ?? "idle",
        counts,
        totalVotes,
        ...((mode === "rating" || mode === "scale") && totalVotes > 0
          ? { averageRating: Math.round((ratingSum / totalVotes) * 100) / 100 }
          : {})
      };
    }
    return result;
  }

  getExportData(): PollExportItem[] {
    const states = this.getStates(Infinity);
    return Object.values(this.configs).map((cfg) => {
      const st = states[cfg.id];
      const pollMode = cfg.pollMode ?? "choice";
      return {
        id: cfg.id,
        question: cfg.question,
        pollMode,
        phase: st?.phase ?? "idle",
        totalVotes: st?.totalVotes ?? 0,
        ...(st?.averageRating !== undefined ? { averageRating: st.averageRating } : {}),
        ...(st?.words ? { words: st.words } : {}),
        ...(st?.targetNumber !== undefined ? {targetNumber:st.targetNumber} : {}),
        ...(st?.winnerGuess !== undefined ? {winnerGuess:st.winnerGuess} : {}),
        ...(st?.winnerName ? {winnerName:st.winnerName} : {}),
        options: cfg.options.map((label, idx) => ({
          label,
          votes: st?.counts[idx] ?? 0
        }))
      };
    });
  }
}

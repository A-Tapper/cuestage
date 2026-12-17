import type { InteractivePhase, PollConfig, PollState } from "@annual/shared";
import type { AppDatabase } from "../../db/database.js";
import type { ServerInteractivePlugin } from "../pluginTypes.js";

export interface PollExportItem {
  id: string;
  question: string;
  phase: InteractivePhase;
  totalVotes: number;
  options: { label: string; votes: number }[];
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

  hydrate(): void {
    const saved = this.db.getKv<Record<string, InteractivePhase>>(this.kvKey(), {});
    for (const pollId of Object.keys(this.configs)) {
      this.phases[pollId] = saved[pollId] ?? "idle";
    }
  }

  setPhase(pollId: string, phase: InteractivePhase): { ok: true } | { ok: false; message: string } {
    if (!this.configs[pollId]) {
      return { ok: false, message: "Опрос не найден" };
    }
    if (!["open","idle","locked","revealed"].includes(phase)) return {ok:false,message:"Неизвестный этап опроса"};
    if (phase === "idle") {
      this.db.db.prepare("DELETE FROM poll_votes WHERE poll_id = ?").run(this.dbPollId(pollId));
    }
    this.phases[pollId] = phase;
    this.db.setKv(this.kvKey(), this.phases);
    return { ok: true };
  }

  vote(pollId: string, optionIndex: number, audienceId: string): { ok: true } | { ok: false; message: string } {
    const cfg = this.configs[pollId];
    if (!cfg) return { ok: false, message: "Опрос не найден" };
    if (this.phases[pollId] !== "open") {
      return { ok: false, message: "Приём голосов сейчас закрыт" };
    }
    if (!Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= cfg.options.length) {
      return { ok: false, message: "Некорректный вариант ответа" };
    }
    const cleanAudience = audienceId.trim().slice(0, 80);
    if (!cleanAudience) return { ok: false, message: "Не задан идентификатор зрителя" };

    this.db.db
      .prepare(
        "INSERT INTO poll_votes (poll_id, audience_id, option_index, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(poll_id, audience_id) DO UPDATE SET option_index = excluded.option_index, updated_at = excluded.updated_at"
      )
      .run(this.dbPollId(pollId), cleanAudience, optionIndex, Date.now());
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

  getStates(): Record<string, PollState> {
    const ids=Object.keys(this.configs).map(id=>this.dbPollId(id));
    if(!ids.length) return {};
    const rows = this.db.db.prepare(
      `SELECT poll_id, option_index, COUNT(*) AS cnt FROM poll_votes
        WHERE poll_id IN (${ids.map(()=>"?").join(",")}) GROUP BY poll_id, option_index`
    ).all(...ids) as { poll_id: string; option_index:number; cnt:number }[];
    const result: Record<string, PollState> = {};
    for (const [pollId, cfg] of Object.entries(this.configs)) {
      const dbId = this.dbPollId(pollId);
      const counts = new Array<number>(cfg.options.length).fill(0);
      let totalVotes = 0;
      for (const r of rows) {
        if (r.poll_id === dbId && r.option_index >= 0 && r.option_index < counts.length) {
          counts[r.option_index] = Number(r.cnt);
          totalVotes += Number(r.cnt);
        }
      }
      result[pollId] = {
        id: pollId,
        phase: this.phases[pollId] ?? "idle",
        counts,
        totalVotes
      };
    }
    return result;
  }

  getExportData(): PollExportItem[] {
    const states = this.getStates();
    return Object.values(this.configs).map((cfg) => {
      const st = states[cfg.id];
      return {
        id: cfg.id,
        question: cfg.question,
        phase: st?.phase ?? "idle",
        totalVotes: st?.totalVotes ?? 0,
        options: cfg.options.map((label, idx) => ({
          label,
          votes: st?.counts[idx] ?? 0
        }))
      };
    });
  }
}

import type { PollConfig, PollState } from "@annual/shared";
import { QrCard } from "../../../design-system/QrCard";

interface PollStageWidgetProps {
  config: PollConfig;
  state: PollState;
  headline: string;
  subtitle: string;
}

const PHASE_LABELS: Record<PollState["phase"], string> = {
  idle: "Ожидает старта",
  open: "Открыт приём голосов",
  locked: "Голосование закрыто",
  revealed: "Итоги голосования"
};

export function PollStageWidget({ config, state }: PollStageWidgetProps) {
  const maxVote = Math.max(...state.counts, 1);

  return (
    <div className="flex-1 grid grid-cols-12 gap-7 items-stretch py-1">
      <div className="col-span-8 flex flex-col justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <span className="st-pill px-3.5 py-1 text-xs font-semibold uppercase tracking-wider">
              {PHASE_LABELS[state.phase]}
            </span>
            <span className="text-xs st-muted tabular">
              Ответов: {state.totalVotes}
            </span>
          </div>
          <h2 className="text-[34px] font-extrabold tracking-tight leading-tight mt-2.5 st-text">
            {config.question}
          </h2>
        </div>

        <div className="space-y-3">
          {config.options.map((opt, idx) => {
            const votes = state.counts[idx] ?? 0;
            const pct = state.totalVotes > 0 ? Math.round((votes / state.totalVotes) * 100) : 0;
            const isLeader = state.totalVotes > 0 && votes === maxVote;

            return (
              <div key={idx} className="st-card-subtle px-5 py-3.5">
                <div className="flex items-center justify-between text-[17px] font-medium mb-2">
                  <span className="flex items-center gap-2.5 st-text">
                    <span className="text-xs font-mono st-muted">0{idx + 1}</span>
                    <span>{opt}</span>
                  </span>
                  <span className={`tabular font-bold ${isLeader ? "st-accent-text" : "st-text"}`}>
                    {pct}% <span className="text-xs font-normal st-muted ml-1">({votes})</span>
                  </span>
                </div>
                <div className="w-full h-3 rounded-full overflow-hidden st-track">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isLeader ? "st-accent-bg" : "opacity-35 st-accent-bg"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="col-span-4 flex flex-col justify-end pt-28 pb-1">
        <QrCard size={172} />
      </div>
    </div>
  );
}

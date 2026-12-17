import { useState } from "react";
import type { PollConfig, PollState } from "@annual/shared";
import { CheckCircle2 } from "lucide-react";
import { getSocket } from "../../../app/socketClient";
import { usePresentationStore } from "../../../store/presentationStore";

interface PollAudienceWidgetProps {
  config: PollConfig;
  state: PollState;
}

export function PollAudienceWidget({ config, state }: PollAudienceWidgetProps) {
  const audienceId = usePresentationStore((s) => s.audienceId);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const handleVote = (optionIndex: number) => {
    if (state.phase !== "open") return;
    setSelectedIdx(optionIndex);
    getSocket()?.emit("poll:vote", {
      pollId: config.id,
      optionIndex,
      audienceId
    });
  };

  return (
    <div className="aurora-card p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <span className="aurora-pill px-3 py-1 text-xs font-semibold uppercase tracking-wider">
          {state.phase === "open"
            ? "Опрос открыт"
            : state.phase === "idle"
              ? "Скоро начнётся"
              : "Опрос завершён"}
        </span>
        <span className="text-xs text-slate-400 tabular">Голосов: {state.totalVotes}</span>
      </div>

      <h3 className="text-lg font-bold text-white leading-snug">{config.question}</h3>

      <div className="space-y-2.5">
        {config.options.map((opt, idx) => {
          const votes = state.counts[idx] ?? 0;
          const pct = state.totalVotes > 0 ? Math.round((votes / state.totalVotes) * 100) : 0;
          const isPicked = selectedIdx === idx;
          const showBars = state.phase === "revealed" || isPicked || state.phase === "locked";

          return (
            <button
              key={idx}
              type="button"
              disabled={state.phase !== "open"}
              onClick={() => handleVote(idx)}
              className={`w-full text-left p-3.5 rounded-xl border transition-all relative overflow-hidden ${
                isPicked
                  ? "border-amber-400 bg-amber-500/15"
                  : state.phase === "open"
                    ? "border-white/15 bg-white/5 hover:bg-white/10 active:scale-[0.99]"
                    : "border-white/10 bg-white/5 opacity-80"
              }`}
            >
              {showBars && (
                <div
                  className="absolute inset-y-0 left-0 bg-amber-400/15 transition-all duration-500"
                  style={{ width: `${pct}%` }}
                />
              )}
              <div className="relative z-10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  {isPicked && <CheckCircle2 className="w-4 h-4 text-amber-300 shrink-0" />}
                  <span className="text-sm font-medium text-slate-100">{opt}</span>
                </div>
                {showBars && (
                  <span className="text-xs font-bold tabular text-amber-300 shrink-0">{pct}%</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {state.phase === "idle" && (
        <p className="text-xs text-slate-400">
          Ожидайте, когда спикер или режиссёр откроет голосование на экране.
        </p>
      )}
    </div>
  );
}

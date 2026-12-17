import { useEffect, useState } from "react";
import type { LeaderboardEntry, QuizConfig, QuizState } from "@annual/shared";
import { Trophy } from "lucide-react";
import { QrCard } from "../../../design-system/QrCard";

interface QuizStageWidgetProps {
  config: QuizConfig;
  state: QuizState;
  leaderboard: LeaderboardEntry[];
}

export function QuizStageWidget({ config, state, leaderboard }: QuizStageWidgetProps) {
  const [secondsLeft, setSecondsLeft] = useState(config.durationSec);

  useEffect(() => {
    if (state.phase !== "open" || !state.endsAt) {
      setSecondsLeft(state.phase === "idle" ? config.durationSec : 0);
      return;
    }
    const tick = () => {
      const diff = Math.max(0, Math.ceil((state.endsAt! - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [state.phase, state.endsAt, config.durationSec]);

  const progressPct =
    state.phase === "open"
      ? Math.max(0, Math.min(100, (secondsLeft / config.durationSec) * 100))
      : state.phase === "idle"
        ? 100
        : 0;

  return (
    <div className="flex-1 grid grid-cols-12 gap-7 items-stretch py-1">
      <div className="col-span-8 flex flex-col justify-between gap-4">
        <div>
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <span className="st-pill px-3.5 py-1 text-xs font-semibold uppercase tracking-wider">
                {state.phase === "idle" && "Мини-квиз · Готов к запуску"}
                {state.phase === "open" && `Раунд идёт · ${secondsLeft} сек`}
                {state.phase === "locked" && "Приём ответов остановлен"}
                {state.phase === "revealed" && "Правильный ответ раскрыт"}
              </span>
              <span className="text-xs st-muted tabular">Ответили: {state.totalAnswers}</span>
            </div>
            {state.phase === "open" && (
              <div className="w-40 h-2.5 rounded-full st-track overflow-hidden">
                <div
                  className="h-full st-accent-bg transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            )}
          </div>

          <h2 className="text-[32px] font-extrabold tracking-tight leading-tight mt-2.5 st-text">
            {config.question}
          </h2>
        </div>

        <div className="grid grid-cols-2 gap-3.5">
          {config.options.map((opt, idx) => {
            const count = state.counts[idx] ?? 0;
            const isCorrect = state.phase === "revealed" && state.correctIndex === idx;
            const isDimmed = state.phase === "revealed" && state.correctIndex !== idx;

            return (
              <div
                key={idx}
                className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-2 ${
                  isCorrect
                    ? "bg-emerald-500/20 border-emerald-400 shadow-[0_0_24px_rgba(16,185,129,0.25)]"
                    : isDimmed
                      ? "st-card-subtle opacity-50"
                      : "st-card-subtle"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold st-accent-text">
                    Вариант {String.fromCharCode(65 + idx)}
                  </span>
                  {(state.phase === "locked" || state.phase === "revealed") && (
                    <span className="text-xs font-bold tabular st-muted">{count} отв.</span>
                  )}
                </div>
                <div className="text-[18px] font-semibold st-text leading-snug">{opt}</div>
              </div>
            );
          })}
        </div>

        {/* Top-5 Leaderboard */}
        <div className="st-card px-5 py-3.5">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2 text-xs uppercase tracking-wider font-semibold st-accent-text">
              <Trophy className="w-4 h-4" />
              <span>Лидеры викторины (Топ-5)</span>
            </div>
            <span className="text-[11px] st-muted">Очки за точность и скорость</span>
          </div>
          {leaderboard.length === 0 ? (
            <div className="text-sm st-muted">Рейтинг заполнится после первых ответов зрителей.</div>
          ) : (
            <div className="grid grid-cols-5 gap-2.5">
              {leaderboard.slice(0, 5).map((entry, rank) => (
                <div key={entry.audienceId} className="st-card-subtle px-3 py-2 flex flex-col">
                  <div className="text-[11px] st-accent-text font-bold">#{rank + 1}</div>
                  <div className="text-sm font-semibold st-text truncate">{entry.name}</div>
                  <div className="text-xs st-muted tabular">{entry.score} pts</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="col-span-4 flex flex-col justify-end pt-28 pb-1">
        <QrCard size={172} />
      </div>
    </div>
  );
}

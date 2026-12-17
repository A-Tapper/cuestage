import { useEffect, useState } from "react";
import type { LeaderboardEntry, QuizConfig, QuizState } from "@annual/shared";
import { Trophy } from "lucide-react";
import { getSocket } from "../../../app/socketClient";
import { usePresentationStore } from "../../../store/presentationStore";

interface QuizAudienceWidgetProps {
  config: QuizConfig;
  state: QuizState;
  leaderboard: LeaderboardEntry[];
}

export function QuizAudienceWidget({ config, state, leaderboard }: QuizAudienceWidgetProps) {
  const audienceId = usePresentationStore((s) => s.audienceId);
  const audienceName = usePresentationStore((s) => s.audienceName);
  const [picked, setPicked] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(config.durationSec);

  useEffect(() => {
    if (state.phase === "idle") {
      setPicked(null);
    }
  }, [state.phase, config.id]);

  useEffect(() => {
    if (state.phase !== "open" || !state.endsAt) {
      setSecondsLeft(state.phase === "idle" ? config.durationSec : 0);
      return;
    }
    const tick = () => {
      setSecondsLeft(Math.max(0, Math.ceil((state.endsAt! - Date.now()) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [state.phase, state.endsAt, config.durationSec]);

  const handleAnswer = (idx: number) => {
    if (state.phase !== "open" || picked !== null || secondsLeft === 0) return;
    setPicked(idx);
    getSocket()?.emit("quiz:answer", {
      quizId: config.id,
      optionIndex: idx,
      audienceId,
      name: audienceName.trim() || "Гость"
    });
  };

  const myRankIdx = leaderboard.findIndex((e) => e.audienceId === audienceId);

  return (
    <div className="aurora-card p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <span className="aurora-pill px-3 py-1 text-xs font-semibold uppercase tracking-wider">
          {state.phase === "open" ? `Таймер: ${secondsLeft}с` : state.phase === "revealed" ? "Итоги раунда" : "Викторина"}
        </span>
        <span className="text-xs text-slate-400 tabular">Ответов: {state.totalAnswers}</span>
      </div>

      <h3 className="text-lg font-bold text-white leading-snug">{config.question}</h3>

      <div className="space-y-2.5">
        {config.options.map((opt, idx) => {
          const isPicked = picked === idx;
          const isCorrect = state.phase === "revealed" && state.correctIndex === idx;
          const isWrongPicked = state.phase === "revealed" && isPicked && state.correctIndex !== idx;

          return (
            <button
              key={idx}
              type="button"
              disabled={state.phase !== "open" || picked !== null || secondsLeft === 0}
              onClick={() => handleAnswer(idx)}
              className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                isCorrect
                  ? "border-emerald-400 bg-emerald-500/20 text-emerald-100"
                  : isWrongPicked
                    ? "border-rose-400 bg-rose-500/20 text-rose-100"
                    : isPicked
                      ? "border-amber-400 bg-amber-500/20 text-amber-100"
                      : state.phase === "open" && picked === null
                        ? "border-white/15 bg-white/5 hover:bg-white/10 active:scale-[0.99]"
                        : "border-white/10 bg-white/5 opacity-75"
              }`}
            >
              <span className="text-sm font-medium">
                <span className="font-mono text-amber-300 mr-2">{String.fromCharCode(65 + idx)}.</span>
                {opt}
              </span>
              {isCorrect && <span className="text-xs font-bold text-emerald-300">Верно!</span>}
            </button>
          );
        })}
      </div>

      {picked !== null && state.phase === "open" && (
        <p className="text-xs text-amber-300">Ответ принят! Ожидаем раскрытия правильного варианта.</p>
      )}

      {leaderboard.length > 0 && (
        <div className="pt-3 border-t border-white/10 space-y-2">
          <div className="flex items-center justify-between text-xs text-amber-300 font-semibold">
            <span className="flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5" />
              Топ участников
            </span>
            {myRankIdx >= 0 && (
              <span className="text-slate-300">Вы на #{myRankIdx + 1} ({leaderboard[myRankIdx].score} pts)</span>
            )}
          </div>
          <div className="space-y-1">
            {leaderboard.slice(0, 3).map((e, i) => (
              <div key={e.audienceId} className="flex items-center justify-between text-xs text-slate-300">
                <span>#{i + 1} {e.name}</span>
                <span className="tabular font-semibold text-white">{e.score} pts</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

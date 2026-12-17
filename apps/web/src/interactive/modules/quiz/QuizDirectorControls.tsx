import type { InteractivePhase, QuizConfig, QuizState } from "@annual/shared";
import { getSocket } from "../../../app/socketClient";

interface QuizDirectorControlsProps {
  config: QuizConfig;
  state: QuizState;
}

export function QuizDirectorControls({ config, state }: QuizDirectorControlsProps) {
  const setPhase = (phase: InteractivePhase) => {
    getSocket()?.emit("quiz:setPhase", { quizId: config.id, phase });
  };

  return (
    <div className="aurora-card-subtle p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
          Квиз · {config.durationSec}с
        </span>
        <span className="text-xs text-slate-400 tabular">Ответов: {state.totalAnswers}</span>
      </div>
      <p className="text-xs text-slate-200 font-medium leading-snug">{config.question}</p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setPhase("open")}
          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
            state.phase === "open"
              ? "bg-emerald-500/25 border-emerald-400 text-emerald-200"
              : "bg-white/5 border-white/15 text-slate-200 hover:bg-white/10"
          }`}
        >
          Запустить раунд
        </button>
        <button
          type="button"
          onClick={() => setPhase("locked")}
          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
            state.phase === "locked"
              ? "bg-amber-500/25 border-amber-400 text-amber-200"
              : "bg-white/5 border-white/15 text-slate-200 hover:bg-white/10"
          }`}
        >
          Стоп-приём
        </button>
        <button
          type="button"
          onClick={() => setPhase("revealed")}
          className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition ${
            state.phase === "revealed"
              ? "bg-indigo-500/25 border-indigo-400 text-indigo-200"
              : "bg-white/5 border-white/15 text-slate-200 hover:bg-white/10"
          }`}
        >
          Ответ + Рейтинг
        </button>
        <button
          type="button"
          onClick={() => setPhase("idle")}
          className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-white/15 bg-white/5 text-slate-300 hover:bg-white/10 transition"
        >
          Сбросить
        </button>
      </div>
    </div>
  );
}

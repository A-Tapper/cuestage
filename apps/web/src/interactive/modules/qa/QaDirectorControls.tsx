import type { Product, QaQuestion } from "@annual/shared";
import { Check, Eye, EyeOff, MonitorPlay } from "lucide-react";
import { getSocket } from "../../../app/socketClient";

interface QaDirectorControlsProps {
  questions: QaQuestion[];
  products: Product[];
}

export function QaDirectorControls({ questions, products }: QaDirectorControlsProps) {
  const activeList = questions.filter((q) => !q.hidden);
  const hiddenCount = questions.length - activeList.length;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
          Очередь Q&A ({activeList.length})
        </span>
        {hiddenCount > 0 && (
          <span className="text-[11px] text-slate-400">Скрыто: {hiddenCount}</span>
        )}
      </div>

      {activeList.length === 0 ? (
        <div className="aurora-card-subtle p-3 text-xs text-slate-400">
          Вопросы зрителей появятся здесь в реальном времени.
        </div>
      ) : (
        <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
          {activeList.map((q) => {
            const prod = q.productId ? products.find((p) => p.id === q.productId) : undefined;
            return (
              <div
                key={q.id}
                className={`p-2.5 rounded-xl border space-y-2 ${
                  q.featured
                    ? "bg-amber-500/15 border-amber-400"
                    : q.answered
                      ? "bg-white/3 border-white/10 opacity-65"
                      : "aurora-card-subtle"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span className="font-semibold text-slate-200 truncate">
                    {q.author} {prod ? `· ${prod.code} ${prod.name}` : ""}
                  </span>
                  <span className="text-amber-300 font-bold tabular shrink-0">▲ {q.upvotes}</span>
                </div>
                <p className="text-xs text-slate-100 leading-snug">{q.text}</p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => getSocket()?.emit("qa:feature", { questionId: q.featured ? null : q.id })}
                    className={`flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border transition ${
                      q.featured
                        ? "bg-amber-400 text-slate-950 border-amber-300"
                        : "bg-white/5 border-white/15 text-slate-200 hover:bg-white/10"
                    }`}
                  >
                    <MonitorPlay className="w-3 h-3" />
                    {q.featured ? "Убрать с экрана" : "На экран"}
                  </button>
                  <button
                    type="button"
                    title="Отметить отвеченным"
                    onClick={() => getSocket()?.emit("qa:markAnswered", { questionId: q.id, answered: !q.answered })}
                    className={`px-2 py-1 rounded-md text-[11px] border transition ${
                      q.answered
                        ? "bg-emerald-500/20 border-emerald-400 text-emerald-200"
                        : "bg-white/5 border-white/15 text-slate-300 hover:bg-white/10"
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Скрыть вопрос"
                    onClick={() => getSocket()?.emit("qa:hide", { questionId: q.id, hidden: true })}
                    className="px-2 py-1 rounded-md text-[11px] border border-white/15 bg-white/5 text-slate-300 hover:text-rose-300 transition"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => {
            questions
              .filter((q) => q.hidden)
              .forEach((q) => getSocket()?.emit("qa:hide", { questionId: q.id, hidden: false }));
          }}
          className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
        >
          <Eye className="w-3 h-3" /> Вернуть скрытые ({hiddenCount})
        </button>
      )}
    </div>
  );
}

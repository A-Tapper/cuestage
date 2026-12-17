import { useState, type FormEvent } from "react";
import type { Product, QaQuestion } from "@annual/shared";
import { ArrowBigUp, Check, Send } from "lucide-react";
import { getSocket } from "../../../app/socketClient";
import { usePresentationStore } from "../../../store/presentationStore";

interface QaAudienceWidgetProps {
  questions: QaQuestion[];
  products: Product[];
  currentProductId: string | null;
}

export function QaAudienceWidget({ questions, products, currentProductId }: QaAudienceWidgetProps) {
  const audienceId = usePresentationStore((s) => s.audienceId);
  const audienceName = usePresentationStore((s) => s.audienceName);
  const [text, setText] = useState("");
  const [selectedProd, setSelectedProd] = useState<string>(currentProductId ?? "");

  const visibleQuestions = questions.filter((q) => !q.hidden);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = text.trim();
    if (clean.length < 3) return;

    getSocket()?.emit("qa:submit", {
      productId: selectedProd || currentProductId || null,
      author: audienceName.trim() || "Зритель",
      text: clean,
      audienceId
    });
    setText("");
  };

  const handleUpvote = (questionId: string) => {
    getSocket()?.emit("qa:upvote", { questionId, audienceId });
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} className="aurora-card p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
            Задать вопрос спикерам
          </span>
          <select
            value={selectedProd}
            onChange={(e) => setSelectedProd(e.target.value)}
            className="bg-white/5 border border-white/15 rounded-lg px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-amber-400"
          >
            <option value="" className="bg-[#0B1121]">Текущий блок / Общее</option>
            {products.map((p) => (
              <option key={p.id} value={p.id} className="bg-[#0B1121]">
                {p.code} · {p.name}
              </option>
            ))}
          </select>
        </div>

        <textarea
          rows={2}
          maxLength={280}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Напишите вопрос по продукту или итогам года..."
          className="w-full rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 resize-none"
        />

        <div className="flex items-center justify-between">
          <span className="text-[11px] text-slate-400 tabular">{text.length}/280</span>
          <button
            type="submit"
            disabled={text.trim().length < 3}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold aurora-accent-gradient text-slate-950 disabled:opacity-40 transition"
          >
            <Send className="w-3.5 h-3.5" />
            Отправить вопрос
          </button>
        </div>
      </form>

      <div className="space-y-2.5">
        {visibleQuestions.length === 0 ? (
          <div className="aurora-card-subtle p-5 text-center text-sm text-slate-400">
            Пока нет вопросов — станьте первым!
          </div>
        ) : (
          visibleQuestions.map((q) => {
            const prod = q.productId ? products.find((p) => p.id === q.productId) : undefined;
            const voted = q.upvotedBy?.includes(audienceId) ?? false;

            return (
              <div
                key={q.id}
                className={`p-3.5 rounded-2xl border transition flex items-start justify-between gap-3 ${
                  q.featured
                    ? "bg-amber-500/15 border-amber-400"
                    : "aurora-card-subtle"
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                    <span className="font-semibold text-slate-200">{q.author}</span>
                    {prod && (
                      <span className="px-1.5 py-0.5 rounded bg-white/10 text-amber-300">
                        {prod.code} {prod.name}
                      </span>
                    )}
                    {q.featured && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 font-bold">
                        На экране
                      </span>
                    )}
                    {q.answered && (
                      <span className="inline-flex items-center gap-0.5 text-emerald-400">
                        <Check className="w-3 h-3" /> Отвечен
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-slate-100 leading-snug">{q.text}</p>
                </div>

                <button
                  type="button"
                  onClick={() => handleUpvote(q.id)}
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold tabular flex flex-col items-center shrink-0 transition ${
                    voted
                      ? "border-amber-400 bg-amber-500/20 text-amber-300"
                      : "border-white/15 bg-white/5 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  <ArrowBigUp className={`w-4 h-4 ${voted ? "fill-amber-300" : ""}`} />
                  <span>{q.upvotes}</span>
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

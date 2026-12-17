import { AnimatePresence, motion } from "framer-motion";
import type { Product, QaQuestion } from "@annual/shared";
import { MessageSquareQuote } from "lucide-react";

interface QaStageOverlayProps {
  question: QaQuestion | undefined;
  products: Product[];
}

export function QaStageOverlay({ question, products }: QaStageOverlayProps) {
  const prod = question?.productId ? products.find((p) => p.id === question.productId) : undefined;

  return (
    <AnimatePresence>
      {question && (
        <motion.div
          key={question.id}
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          transition={{ duration: 0.28 }}
          className="absolute left-14 right-14 bottom-[54px] z-30 pointer-events-none"
        >
          <div className="aurora-card px-6 py-4 flex items-center justify-between gap-6 border border-amber-400/45 shadow-2xl">
            <div className="flex items-start gap-4 min-w-0">
              <div className="w-10 h-10 rounded-xl aurora-accent-gradient flex items-center justify-center text-slate-950 shrink-0 mt-0.5">
                <MessageSquareQuote className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs uppercase tracking-wider font-semibold text-amber-300">
                  <span>Вопрос из зала</span>
                  <span>·</span>
                  <span>{question.author}</span>
                  {prod && (
                    <>
                      <span>·</span>
                      <span>{prod.code} {prod.name}</span>
                    </>
                  )}
                </div>
                <p className="text-[20px] font-semibold text-white leading-snug mt-0.5">
                  «{question.text}»
                </p>
              </div>
            </div>
            <div className="aurora-card-subtle px-4 py-2 text-center shrink-0">
              <div className="text-sm font-bold text-amber-300 tabular">▲ {question.upvotes}</div>
              <div className="text-[10px] text-slate-400 uppercase tracking-wider">поддержали</div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

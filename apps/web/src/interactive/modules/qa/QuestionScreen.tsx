import { useEffect, useRef, useState } from "react";
import type { QaQuestion } from "@annual/shared";
import { ArrowBigUp, MessageCircleQuestion } from "lucide-react";

export function QuestionScreen({ questions, selected }: { questions: QaQuestion[]; selected?: QaQuestion }) {
  const waiting = questions.filter(q => !q.hidden && !q.answered);
  const items = selected ? [selected] : waiting.slice(0, 3);
  return <section className="qa-board" aria-label="Экран вопросов">
    <header><MessageCircleQuestion/><h1>Вопросы из зала</h1><span>В очереди · {waiting.length}</span></header>
    <div className="qa-cards" data-single={items.length === 1}>
      {items.map(q => <article key={q.id}>
        <b><ArrowBigUp/>{q.upvotes}</b>
        <p dir="auto" style={items.length === 1 ? { fontSize: q.text.length > 160 ? "2.6cqw" : q.text.length > 90 ? "3.4cqw" : "4.2cqw" } : {}}>
          {q.text.replace(/\s+/g," ")}
        </p>
      </article>)}
      {!items.length && <h2>О чём вы хотите спросить?</h2>}
    </div>
    <footer>Откройте «Вопросы» на телефоне, чтобы задать свой вопрос или поддержать другой.</footer>
  </section>;
}

// Keep the queue outside the transitioning slide. Never replay a room's history
// on entry, and remove hidden or answered questions even while they are moving.
export function QuestionTicker({ questions, enabled }: { questions: QaQuestion[]; enabled: boolean }) {
  const seen = useRef<Set<string> | null>(null);
  const [queue, setQueue] = useState<QaQuestion[]>([]);
  const track = useRef<HTMLDivElement>(null);
  const active = queue[0]?.id;
  useEffect(() => {
    const known = seen.current;
    const visible = new Set(questions.filter(q => !q.hidden && !q.answered).map(q => q.id));
    if (!known) {
      seen.current = new Set(questions.map(q => q.id));
      return;
    }
    const added = questions.filter(q => visible.has(q.id) && !known.has(q.id)).sort((a,b) => a.createdAt - b.createdAt);
    questions.forEach(q => known.add(q.id));
    setQueue(previous => {
      if (!enabled) return previous.length ? [] : previous;
      const kept = previous.filter(q => visible.has(q.id));
      return added.length || kept.length !== previous.length ? [...kept, ...added] : previous;
    });
  }, [questions, enabled]);

  useEffect(() => {
    const line = track.current;
    const first = line?.firstElementChild as HTMLElement | null;
    if (!first || !line || !active) return;
    const done = () => setQueue(old => old[0]?.id === active ? old.slice(1) : old);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const timer = window.setTimeout(done, Math.max(5500, (first.textContent?.length ?? 0) * 55));
      return () => clearTimeout(timer);
    }
    const width = line.parentElement!.clientWidth;
    // The following question is already entering when the first one exits.
    if (!width) return;
    const start = Number(line.dataset.offset ?? width * .74);
    const distance = first.offsetWidth;
    const animation = line.animate([
      {transform: "translateX(" + start + "px)"}, {transform: "translateX(" + -distance + "px)"}
    ], {duration: (distance + start) / Math.max(1, width) * 7300, easing:"linear", fill:"both"});
    animation.onfinish = () => {
      line.dataset.offset = "0";
      done();
    };
    return () => animation.cancel();
  }, [active]);
  if (!enabled || !active) return null;
  return <div className="qa-ticker" aria-label="Новые вопросы из зала">
    <strong>Вопросы из зала</strong>
    <div><div ref={track}>{queue.slice(0, 8).map(q =>
      <span key={q.id} dir="auto">{q.text.replace(/\s+/g," ")}</span>)}</div></div>
  </div>;
}

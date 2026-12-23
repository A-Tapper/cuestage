import { useEffect, useRef, useState } from "react";
import { Wand2 } from "lucide-react";
import type { Slide } from "@annual/shared";
import { applySelected, isStale, propose, type Proposal } from "./proposal";
import "./editor.css";

interface Props {
  slides: Slide[];
  currentId: string;
  headline: (slide: Slide) => string;
  suggestions: string[];
  prompt: string;
  setPrompt: (value: string) => void;
  missing?: string;
  request: (slide: Slide, signal: AbortSignal) => Promise<unknown>;
  onApply: (updates: Slide[]) => void;
}
const MAX_SLIDES = 6;

export function AiSlideEditor({ slides, currentId, headline, suggestions, prompt, setPrompt, missing, request, onApply }: Props) {
  const [ids, setIds] = useState([currentId]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState("");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  const targets = slides.filter(s => ids.includes(s.id));
  const blocked = missing || (!prompt.trim() && "Напишите, что изменить.") ||
    (!targets.length && "Выберите слайды.") || (targets.length !== ids.length && "Список слайдов изменился. Откройте помощник заново.");
  const stale = proposals.map(p => isStale(p, slides));
  const selected = proposals.reduce((n, p, i) => n + (stale[i] ? 0 : p.changes.filter(c => c.selected).length), 0);
  const count = proposals.reduce((n, p, i) => n + (stale[i] ? 0 : p.changes.length), 0);

  function reset() {
    active.current?.abort();
    setProposals([]);
    setError("");
    setProgress("");
  }
  async function run() {
    if (blocked || progress) return;
    reset();
    const controller = new AbortController();
    active.current = controller;
    const batch = structuredClone(targets);
    try {
      for (const [i, slide] of batch.entries()) {
        setProgress(`ИИ готовит правки: ${i + 1} из ${batch.length}`);
        const result = await request(slide, controller.signal);
        if (controller.signal.aborted) return;
        const proposal = propose(slide, result);
        setProposals(prev => [...prev, proposal]);
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Не удалось получить правки.");
    } finally {
      if (!controller.signal.aborted) setProgress("");
    }
  }
  function toggle(value: boolean, slideIndex?: number, fieldIndex?: number) {
    setProposals(prev => prev.map((p, i) => slideIndex !== undefined && i !== slideIndex ? p : {
      ...p, changes: p.changes.map((c, j) => fieldIndex !== undefined && j !== fieldIndex ? c : { ...c, selected: value })
    }));
  }
  function apply() {
    try {
      const updates = applySelected(proposals.filter((_, i) => !stale[i]), slides);
      if (updates.length) onApply(updates);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось применить предложения.");
    }
  }

  return <section className="ai-edit space-y-3 text-xs">
    {!proposals.length && !progress && <>
      <details>
        <summary>Выбрано слайдов: {targets.length} из {MAX_SLIDES} · {targets.map(s => headline(s).slice(0, 40)).join(", ")}</summary>
        <div className="ai-targets">
          {slides.map((slide, i) => <label key={slide.id}>
            <input type="checkbox" checked={ids.includes(slide.id)} disabled={ids.length >= MAX_SLIDES && !ids.includes(slide.id)}
              onChange={e => setIds(e.target.checked ? [...ids, slide.id] : ids.filter(id => id !== slide.id))} />
            {i + 1}. {headline(slide)}
          </label>)}
        </div>
      </details>
      <label className="block">Что изменить в тексте или заметках ведущего
        <textarea rows={3} value={prompt} maxLength={4000} onChange={e => setPrompt(e.target.value)}
          className="block w-full mt-1.5 rounded-xl border px-3 py-2 text-xs" />
      </label>
      <div className="flex flex-wrap gap-1.5">
        {suggestions.map(chip => <button key={chip} type="button" aria-pressed={prompt === chip} onClick={() => setPrompt(chip)}
          className="min-h-8 px-3 py-1 rounded-lg bg-white/5 border border-white/10 text-left text-xs text-slate-200">{chip}</button>)}
      </div>
      <p>{blocked || `Выбранная модель получит слайды с заметками. Запросов: ${targets.length}. Правки не применятся автоматически.`}</p>
      <button type="button" className="le-button le-play" disabled={!!blocked} onClick={run}><Wand2 />Предложить правки</button>
    </>}
    {progress && <div className="flex flex-wrap items-center gap-2">
      <span role="status">{progress}</span><button type="button" className="le-button" onClick={reset}>Отменить</button>
    </div>}
    {error && <p role="alert">{error}</p>}
    {!progress && proposals.length > 0 && <>
      <p>Задача: {prompt}</p>
      <div className="flex flex-wrap items-center gap-3">
        <strong role="status">Выбрано правок: {selected} из {count}</strong>
        {count > 0 && <button type="button" className="le-link" onClick={() => toggle(selected !== count)}>{selected === count ? "Снять все" : "Выбрать все"}</button>}
      </div>
      {proposals.map((p, i) => <article key={p.source.id}>
        <strong>Слайд {slides.findIndex(s => s.id === p.source.id) + 1 || "удалён"} · {headline(p.source)}</strong>
        {stale[i] ? <p role="alert">Слайд изменился или удалён. Правки исключены. Запросите их заново.</p> :
          !p.changes.length ? <p>Нет изменений в редактируемых текстах.</p> : <>
            <label><input type="checkbox" checked={p.changes.every(c => c.selected)} onChange={e => toggle(e.target.checked, i)} />Все правки слайда</label>
            {p.changes.map((c, j) => <div key={j} className="ai-change">
              <label><input type="checkbox" checked={c.selected} onChange={e => toggle(e.target.checked, i, j)} />{c.label}</label>
              <div className="ai-diff">
                <div><b>Было</b>{c.before || "—"}</div>
                <div><b>Стало</b>{c.after}</div>
              </div>
            </div>)}
          </>}
      </article>)}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={reset} className="le-button">Назад к задаче</button>
        <button type="button" onClick={apply} disabled={!selected} className="le-button le-play">Применить выбранное ({selected})</button>
      </div>
    </>}
  </section>;
}

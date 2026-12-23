import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, RotateCcw, Users, X } from "lucide-react";
import { ALL_QUIZ_GROUPS_ID, getSlideMaxStep, type PublicPresentationConfig } from "@annual/shared";
import { ShowScreen } from "../interactive/ShowScreen";
import { Filmstrip, slideTitle } from "../interactive/Filmstrip";
import { RoundControls } from "../interactive/RoundControls";
import { DirectorDialog } from "../interactive/DirectorDialog";
import { activity, ask, changePhase, move, newRoom, preview, tick, type Room } from "./simulation";
import "../interactive/director.css";
import "./rehearsal.css";

type Props = { deck: PublicPresentationConfig; initialIndex?: number; onClose: () => void };

export function Rehearsal({ deck: draft, initialIndex = 0, onClose }: Props) {
  // Pin the draft seen at entry. A local-only URL also suppresses real audience QR codes
  // inside the stage widgets, including quiz group results and the curtain.
  const [deck] = useState(() => ({ ...draft, publicUrl: "http://localhost" }));
  const [room, setRoom] = useState(() => newRoom(deck, initialIndex, 50, Date.now()));
  const [session, setSession] = useState(0);
  const [resetSize, setResetSize] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const snapshot = preview(deck, room);
  const { interactive } = snapshot;
  const slide = deck.slides[room.index];
  const maxStep = getSlideMaxStep(slide);
  const active = activity(deck, room.index);
  const round = active && (active.kind === "quiz" ? interactive.quizzes : interactive.polls)[active.id];
  const running = round?.phase === "open";
  const group = slide?.layout === "interactive" && slide.data.interactiveType === "quiz-results" ? slide.data.interactiveId : null;
  const ids = group === ALL_QUIZ_GROUPS_ID ? Object.keys(deck.quizzes) : group ? interactive.leaderboardsByGroup?.[group]?.questionIds ?? [] : [];
  const pending = ids.filter(id => interactive.quizzes[id]?.phase === "locked");
  const waiting = room.questions.filter(q => !q.answered && !q.hidden);

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setRoom(r => tick(deck, r, Date.now())), 250);
    return () => window.clearInterval(timer);
  }, [deck, running]);

  function patch(changes: Partial<Room>) { setRoom(r => ({ ...r, ...changes })); }
  function jump(index: number, step = 0) { setRoom(r => move(deck, r, index, step, Date.now())); }
  function next() { room.step < maxStep ? jump(room.index, room.step + 1) : jump(room.index + 1); }
  function back() { room.step ? jump(room.index, room.step - 1) : jump(room.index - 1, getSlideMaxStep(deck.slides[room.index - 1])); }
  function reset(size: number) {
    setSession(n => n + 1);
    setRoom(newRoom(deck, initialIndex, size, Date.now()));
    setResetSize(null);
  }
  function moderate(id: string, action: "answered" | "hidden") {
    patch({ questions: room.questions.map(q => q.id === id ? { ...q, [action]: true } : q),
      featured: room.featured === id ? null : room.featured });
  }

  return createPortal(<dialog className="vr-dialog" ref={dialog} aria-label="Виртуальный зал"
    onCancel={e => { if (e.target === e.currentTarget) onClose(); }}
    onClick={e => e.stopPropagation()}
    onKeyDown={e => {
      e.stopPropagation();
      if (e.ctrlKey || e.altKey || e.metaKey || (e.target as HTMLElement).closest("dialog,select") !== e.currentTarget) return;
      if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); next(); }
      if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); back(); }
    }}>
    <div className="dc vr">
      <header className="dc-head">
        <div className="dc-title"><h1>Виртуальный зал</h1><p>Репетиция без эфира. Ответы и вопросы исчезнут при выходе.</p></div>
        <label className="dc-btn"><Users/><select aria-label="Виртуальные зрители" value={room.size} onChange={e => {
          const size = Number(e.target.value);
          if (room.questions.length || Object.keys(room.rounds).length) setResetSize(size);
          else patch({ size });
        }}>{[10, 50, 100, 500, 1000].map(n => <option value={n} key={n}>{n} зрителей</option>)}</select></label>
        <button className="dc-btn" onClick={() => setResetSize(room.size)}><RotateCcw/>Сбросить</button>
        <button className="dc-btn dc-icon" title="Выйти из репетиции (Esc)" aria-label="Выйти из репетиции" onClick={onClose}><X/></button>
      </header>
      <div className="dc-work">
        <div className="dc-main">
          <div className="dc-monitor">
            <div className="dc-row dc-caption">
              <strong>{slide ? slideTitle(slide, deck) : "Нет слайдов"}</strong>
              <button className="dc-btn" aria-pressed={!room.curtain} onClick={() => patch({ curtain: !room.curtain, blackout: false })}>Заставка</button>
              <button className="dc-btn" aria-pressed={room.blackout} onClick={() => patch({ blackout: !room.blackout })}>Чёрный экран</button>
            </div>
            <div className="dc-screen">{slide && <ShowScreen key={session} deck={deck} snapshot={snapshot} safe={false}/>}</div>
            <div className="dc-row dc-controls">
              <button className="dc-btn" onClick={back} disabled={!room.index && !room.step}><ChevronLeft/>Назад</button>
              <div className="dc-number dc-row"><b>{slide ? room.index + 1 : 0} / {deck.slides.length}</b>
                {maxStep > 0 && <span>Шаг {room.step + 1} / {maxStep + 1}</span>}
              </div>
              <button className="dc-btn dc-primary" onClick={next} disabled={room.index >= deck.slides.length - 1 && room.step >= maxStep}>Далее<ChevronRight/></button>
            </div>
          </div>
          <Filmstrip deck={deck} snapshot={snapshot} jump={jump}/>
        </div>
        <aside className="dc-aside"><div className="dc-pane">
          {round && active ? <>
            <RoundControls key={active.key} state={round} pollMode={deck.polls[active.id]?.pollMode ?? "choice"}
              seconds={"durationSec" in active.cfg ? running && "endsAt" in round && round.endsAt ? Math.ceil((round.endsAt - room.now) / 1000) : active.cfg.durationSec : undefined}
              onPhase={phase => setRoom(r => changePhase(deck, r, phase, Date.now()))}/>
            <p className="vr-hint">Зрители отвечают автоматически. При переходе на другой слайд приём закроется.</p>
          </> : group ? <>
            <h2>Итоги квиза</h2>
            {pending.length > 0 ? <button className="dc-btn dc-primary" onClick={() => {
              const rounds = { ...room.rounds };
              for (const id of pending) rounds[`quiz:${id}`] = { ...rounds[`quiz:${id}`], phase: "revealed" };
              patch({ rounds, board: false, featured: null, curtain: true, blackout: false });
            }}>Показать итоги ({pending.length})</button> : <p className="vr-hint">Рейтинг учитывает раунды с открытыми результатами.</p>}
          </> : <p className="vr-hint">Для сбора ответов перейдите к слайду с опросом или квизом. Листайте слайды стрелками ← →.</p>}
          {slide?.speakerNotes && <details><summary>Заметки ведущего</summary><p>{slide.speakerNotes}</p></details>}
          <h2>Вопросы из зала · {waiting.length}</h2>
          <div className="vr-tools">
            <button className="dc-btn dc-primary" onClick={() => setRoom(r => ask(r, Date.now()))}>Добавить вопрос</button>
            <button className="dc-btn" aria-pressed={room.board} onClick={() => patch({ board: !room.board, featured: null, curtain: true, blackout: false })}>Экран вопросов</button>
          </div>
          {!waiting.length && <p className="vr-hint">Добавьте тестовый вопрос, чтобы вывести его на экран или отметить отвеченным.</p>}
          {waiting.map(q => <article key={q.id}>
            <span>{q.author} · Голосов: {q.upvotes}</span><p>{q.text}</p>
            <div className="vr-tools">
              <button className="dc-btn" aria-pressed={room.featured === q.id} onClick={() => patch({ featured: room.featured === q.id ? null : q.id, curtain: true, blackout: false })}>{room.featured === q.id ? "Убрать" : "На экран"}</button>
              <button className="dc-btn" onClick={() => moderate(q.id, "answered")}>Отвечено</button>
              <button className="dc-btn dc-quiet" onClick={() => moderate(q.id, "hidden")}>Скрыть</button>
            </div>
          </article>)}
        </div></aside>
      </div>
      {resetSize !== null && <DirectorDialog title="Начать репетицию заново?" close={() => setResetSize(null)}>
        <p>Тестовые ответы, баллы и вопросы исчезнут. В новом зале будет {resetSize} зрителей. Данные эфира не изменятся.</p>
        <footer><button className="dc-btn" onClick={() => setResetSize(null)}>Отмена</button>
          <button className="dc-btn dc-primary" onClick={() => reset(resetSize)}>Начать заново</button></footer>
      </DirectorDialog>}
    </div>
  </dialog>, document.body);
}

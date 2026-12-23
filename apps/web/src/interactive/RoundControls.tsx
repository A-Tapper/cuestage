import { useState } from "react";
import { BarChart3, CircleStop, Play, Timer, Trash2 } from "lucide-react";
import type { InteractivePhase, PollMode, PollState, QuizState } from "@annual/shared";
import { usePresentationStore } from "../store/presentationStore";
import { getSocket } from "../app/socketClient";
import { DirectorDialog } from "./DirectorDialog";

export function RoundControls({state,seconds,metaLabel,onPhase,pollMode}: {state: PollState | QuizState; seconds?:number; metaLabel?: string; onPhase?: (next: InteractivePhase)=>void; pollMode?: PollMode}) {
  const deckId = usePresentationStore(s=>s.deck?.id);
  const [confirm, setConfirm] = useState(false);
  const {phase, id} = state;
  const quiz = "totalAnswers" in state;
  const storeMode = usePresentationStore(s => s.deck?.polls[id]?.pollMode);
  const mode = pollMode ?? storeMode;
  const wheel = !quiz && mode === "wheel";
  const game = !quiz && (wheel || mode === "guess");
  const label = wheel ? "Колесо фортуны" : game ? "Угадай число" : mode === "scale" ? "Шкала 1–10" : "Опрос";
  const expired = phase === "open" && quiz && seconds === 0;
  function change(next:InteractivePhase) {
    if (onPhase) return onPhase(next);
    const socket = getSocket();
    if (!socket?.connected) return;
    if (next === "open" || next === "revealed") {
      const snapshot = usePresentationStore.getState().snapshot;
      if (!snapshot?.curtainOpen) socket.emit("curtain:setOpen", {open:true});
      if (snapshot?.interactive.featuredQaId) socket.emit("qa:feature", {questionId:null});
    }
    if (quiz) socket.emit("quiz:setPhase",{quizId:id,phase:next});
    else socket.emit("poll:setPhase",{pollId:id,phase:next});
  }
  return <section className="dc-round">
    <div>
      <strong>{quiz ? <><Timer size={17}/>{metaLabel || "Квиз"}</> : <><BarChart3 size={17}/>{metaLabel || label}</>}
        {phase === "revealed" ? " · Итоги" : phase === "locked" ? " · Приём закрыт" : expired ? " · Время вышло"
          : quiz ? " · " + seconds + " с" : phase === "open" ? " · Открыт" : ""}</strong>
      <span>{quiz ? "Ответов: " + state.totalAnswers : (game ? "Участников: " : "Голосов: ") + state.totalVotes}</span>
      {phase !== "idle" && phase !== "revealed" &&
        <button className="dc-btn dc-icon dc-quiet" title="Сбросить ответы" aria-label="Сбросить ответы" onClick={()=>setConfirm(true)}><Trash2/></button>}
    </div>
    <div>
      {phase === "idle" ? <button className="dc-btn" onClick={()=>change("open")}>
        <Play/>{quiz || game ? "Запустить раунд" : "Открыть опрос"}
      </button> : phase === "open" && !expired ? <button className="dc-btn" onClick={()=>change("locked")}>
        <CircleStop/>Закрыть приём
      </button> : phase !== "revealed" ? <button className="dc-btn" onClick={()=>change("revealed")}>
        <BarChart3/>{wheel && !quiz && state.totalVotes ? "Крутить колесо" : "Показать итоги"}
      </button> : <button className="dc-btn" onClick={()=>setConfirm(true)}>Новый раунд</button>}
      {phase === "locked" && !quiz && <button className="dc-btn" onClick={()=>change("open")}>Продолжить</button>}
    </div>
    {confirm && <DirectorDialog title="Сбросить ответы?" close={()=>setConfirm(false)}>
      <p>Ответы на этот вопрос удалятся{quiz ? " вместе с баллами за раунд" : ""}. После сброса можно запустить новый раунд.</p>
      {!onPhase && deckId && <a className="dc-btn" target="_blank" rel="noreferrer" href={"/results/"+encodeURIComponent(deckId)}>
        Открыть результаты перед сбросом
      </a>}
      <footer><button className="dc-btn" onClick={()=>setConfirm(false)}>Отмена</button>
        <button className="dc-btn dc-danger" onClick={()=>{change("idle"); setConfirm(false);}}>Сбросить ответы</button>
      </footer>
    </DirectorDialog>}
  </section>;
}

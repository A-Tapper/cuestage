import { useState } from "react";
import { BarChart3, CircleStop, Play, RotateCcw, Timer } from "lucide-react";
import type { InteractivePhase, PollState, QuizState } from "@annual/shared";
import { usePresentationStore } from "../store/presentationStore";
import { getSocket } from "../app/socketClient";
import { DirectorDialog } from "./DirectorDialog";

export function RoundControls({state,seconds,metaLabel}: {state: PollState | QuizState; seconds?:number; metaLabel?: string}) {
  const deckId = usePresentationStore(s=>s.deck?.id);
  const [confirm, setConfirm] = useState(false);
  const {phase, id} = state;
  const quiz = "totalAnswers" in state;
  const expired = phase === "open" && quiz && seconds === 0;
  function change(next:InteractivePhase) {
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
      <strong>{quiz ? <><Timer size={17}/>{metaLabel || "Квиз"}</> : <><BarChart3 size={17}/>{metaLabel || "Опрос"}</>}
        {phase === "revealed" ? " · Итоги" : phase === "locked" ? " · Приём закрыт" : expired ? " · Время вышло"
          : quiz ? " · " + seconds + " с" : phase === "open" ? " · Открыт" : ""}</strong>
      <span>{quiz ? "Ответов: " + state.totalAnswers : "Голосов: " + state.totalVotes}</span>
    </div>
    <div>
      {phase === "idle" ? <button className="dc-btn dc-primary" onClick={()=>change("open")}>
        <Play/>{quiz ? "Запустить раунд" : "Открыть опрос"}
      </button> : phase === "open" && !expired ? <button className="dc-btn dc-primary" onClick={()=>change("locked")}>
        <CircleStop/>Закрыть приём
      </button> : phase !== "revealed" ? <button className="dc-btn dc-primary" onClick={()=>change("revealed")}>
        <BarChart3/>Показать итоги
      </button> : <button className="dc-btn" onClick={()=>setConfirm(true)}><RotateCcw/>Новый раунд</button>}
      {phase === "locked" && !quiz && <button className="dc-btn" onClick={()=>change("open")}>Продолжить</button>}
      {phase !== "idle" && phase !== "revealed" &&
        <button className="dc-btn dc-icon" title="Сбросить ответы" aria-label="Сбросить ответы" onClick={()=>setConfirm(true)}><RotateCcw/></button>}
    </div>
    {confirm && <DirectorDialog title="Сбросить ответы?" close={()=>setConfirm(false)}>
      <p>Ответы на этот вопрос удалятся{quiz ? " вместе с баллами за раунд" : ""}. После сброса можно запустить новый раунд.</p>
      {deckId && <a className="dc-btn" target="_blank" rel="noreferrer" href={"/results/"+encodeURIComponent(deckId)}>
        Открыть результаты перед сбросом
      </a>}
      <footer><button className="dc-btn" onClick={()=>setConfirm(false)}>Отмена</button>
        <button className="dc-btn dc-danger" onClick={()=>{change("idle"); setConfirm(false);}}>Сбросить ответы</button>
      </footer>
    </DirectorDialog>}
  </section>;
}

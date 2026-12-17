import { artworkUrl } from "../../../handoff/artwork";
import { useState } from "react";
import type { Product, QaQuestion } from "@annual/shared";
import { ArrowBigUp, Check, Eye, EyeOff, MonitorPlay } from "lucide-react";
import { getSocket } from "../../../app/socketClient";

function feature(question:QaQuestion) {
  const socket = getSocket();
  if (!socket?.connected) return;
  if (!question.featured) socket.emit("curtain:setOpen", {open:true});
  socket.emit("qa:feature",{questionId:question.featured ? null : question.id});
}

export function QaDirectorControls({ questions, products }: {questions: QaQuestion[]; products: Product[]}) {
  const [showHidden,setShowHidden] = useState(false);
  const hiddenCount = questions.filter(q=>q.hidden).length;
  const visible = questions.filter(q=>!q.hidden || showHidden)
    .sort((a,b)=>Number(b.featured)-Number(a.featured) || Number(a.hidden)-Number(b.hidden)
      || Number(a.answered)-Number(b.answered) || b.upvotes-a.upvotes || b.createdAt-a.createdAt);

  return <div className="dc-qa">
    <div className="dc-row"><h2>Вопросы из зала</h2>
      {hiddenCount > 0 && <button className="dc-btn" aria-pressed={showHidden} onClick={()=>setShowHidden(!showHidden)}>
        <EyeOff/>{hiddenCount}
      </button>}
    </div>
    {visible.length === 0 && <div className="dc-empty"><img src={artworkUrl("spot/question")} alt=""/>
      <p>Здесь появятся вопросы участников. Любой из них можно вывести на экран.</p></div>}
    {visible.map(q => {
      const prod = products.find(p => p.id === q.productId);
      return <article key={q.id} data-featured={q.featured}>
        <div className="dc-row"><span>{[q.author,prod?.name,q.hidden?"Скрыт":q.answered?"Есть ответ":""].filter(Boolean).join(" · ")}</span>
          <b><ArrowBigUp size={17}/>{q.upvotes}</b></div>
        <p>{q.text}</p>
        <footer>
          {!q.hidden && <>
            <button className="dc-btn" onClick={()=>feature(q)}><MonitorPlay/>{q.featured?"Убрать с экрана":"На экран"}</button>
            <button className="dc-btn dc-icon" aria-pressed={q.answered}
              title={q.answered?"Вернуть в очередь":"Отметить отвеченным"}
              onClick={()=>getSocket()?.connected && getSocket()?.emit("qa:markAnswered",{questionId:q.id,answered:!q.answered})}>
              <Check/>
            </button>
          </>}
          <button className="dc-btn" title={q.hidden?"Вернуть вопрос":"Скрыть вопрос"}
            onClick={()=>getSocket()?.connected && getSocket()?.emit("qa:hide",{questionId:q.id,hidden:!q.hidden})}>
            {q.hidden ? <><Eye/>Вернуть вопрос</> : <EyeOff/>}
          </button>
        </footer>
      </article>;
    })}
    {hiddenCount > 0 && showHidden && <button className="dc-btn" onClick={()=>{
      const socket = getSocket();
      if (socket?.connected) questions.filter(q=>q.hidden).forEach(q=>socket.emit("qa:hide",{questionId:q.id,hidden:false}));
    }}>Вернуть все скрытые ({hiddenCount})</button>}
  </div>;
}

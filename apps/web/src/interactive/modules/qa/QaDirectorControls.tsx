import { artworkUrl } from "../../../handoff/artwork";
import { useState } from "react";
import type { Product, QaQuestion } from "@annual/shared";
import { ArrowBigUp, Check, Eye, EyeOff, MonitorPlay, MessageSquareText } from "lucide-react";
import { getSocket } from "../../../app/socketClient";

function feature(question:QaQuestion) {
  const socket = getSocket();
  if (!socket?.connected) return;
  if (!question.featured) socket.emit("curtain:setOpen", {open:true});
  socket.emit("qa:feature",{questionId:question.featured ? null : question.id});
}

export function QaDirectorControls({ questions, products, screen, ticker }: {
  questions: QaQuestion[]; products: Product[]; screen: boolean; ticker: boolean
}) {
  const [filter,setFilter] = useState<"queue"|"answered"|"hidden">("queue");
  const [limit, setLimit] = useState(30);
  const groups = {
    queue:questions.filter(q=>!q.hidden && !q.answered),
    answered:questions.filter(q=>!q.hidden && q.answered),
    hidden:questions.filter(q=>q.hidden),
  };
  const visible = groups[filter].sort((a,b)=>Number(b.featured)-Number(a.featured)
    || b.upvotes-a.upvotes || b.createdAt-a.createdAt);

  return <div className="dc-qa">
    <h2>Вопросы из зала</h2>
    <button className="dc-btn dc-open-qa" aria-pressed={screen}
      onClick={() => getSocket()?.emit("qa:screen", { open: !screen })}>
      <MonitorPlay/>{screen ? "Вернуться к слайду" : "Показать экран вопросов"}
    </button>
    <button className="dc-toggle" role="switch" aria-checked={ticker}
      onClick={() => getSocket()?.emit("qa:ticker", {enabled: !ticker})}>
      <MessageSquareText size={18}/>Бегущая строка<span/>
    </button>
    <small>{ticker ? "Новые вопросы сразу видны в зале без имени автора." : "Новые вопросы поступают только в очередь."}</small>
    <div className="dc-queue" role="group" aria-label="Фильтр вопросов">
      {(["queue","answered","hidden"] as const).map(key=><button key={key}
        className="dc-btn" aria-pressed={filter===key} onClick={()=>{setFilter(key);setLimit(30)}}>
        {key==="queue"?"В очереди":key==="answered"?"Отвечено":"Скрыто"} {groups[key].length}
      </button>)}
    </div>
    {visible.length === 0 && <div className="dc-empty"><img src={artworkUrl("spot/question")} alt=""/>
      <p>{filter==="hidden"?"Скрытых вопросов нет.":filter==="answered"?"Здесь будут вопросы, которые вы отметили как отвеченные.":
        questions.length?"Все вопросы разобраны.":"Здесь появятся вопросы участников. Любой из них можно вывести на экран."}</p></div>}
    {visible.slice(0, limit).map(q => {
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
          <button className={q.hidden?"dc-btn":"dc-btn dc-icon"} title={q.hidden?"Вернуть вопрос":"Скрыть вопрос"}
            onClick={()=>getSocket()?.connected && getSocket()?.emit("qa:hide",{questionId:q.id,hidden:!q.hidden})}>
            {q.hidden ? <><Eye/>Вернуть вопрос</> : <EyeOff/>}
          </button>
        </footer>
      </article>;
    })}
    {visible.length > limit && <button className="dc-btn dc-open-qa" onClick={()=>setLimit(n=>n+30)}>Показать ещё</button>}
    {groups.hidden.length > 1 && filter==="hidden" && <button className="dc-btn" onClick={()=>{
      const socket = getSocket();
      if (socket?.connected) groups.hidden.forEach(q=>socket.emit("qa:hide",{questionId:q.id,hidden:false}));
    }}>Вернуть все скрытые ({groups.hidden.length})</button>}
  </div>;
}

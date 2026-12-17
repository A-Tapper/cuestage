import { useState } from "react";
import type { Product, QaQuestion } from "@annual/shared";
import { ArrowBigUp, Send } from "lucide-react";
import { getSocket } from "../../../app/socketClient";
import { usePresentationStore } from "../../../store/presentationStore";

interface Props {
  questions: QaQuestion[];
  products: Product[];
  currentProductId: string | null;
}

export function QaAudienceWidget({ questions, products, currentProductId }: Props) {
  const audienceId = usePresentationStore(s => s.audienceId);
  const audienceName = usePresentationStore(s => s.audienceName);
  const [text, setText] = useState("");
  const [topic, setTopic] = useState("");
  const visible = questions.filter(q => !q.hidden);
  return <>
    <form className="aud-card aud-form" onSubmit={e => {
      e.preventDefault();
      const socket = getSocket();
      if (!socket?.connected || text.trim().length < 3) return;
      socket.emit("qa:submit", { productId: topic || currentProductId, author: audienceName, text: text.trim(), audienceId });
      setText("");
    }}>
      <h2>Вопрос спикеру</h2>
      {products.length > 0 && <select aria-label="Тема вопроса" value={topic} onChange={e => setTopic(e.target.value)}>
        <option value="">{currentProductId ? "Текущий раздел" : "Общий вопрос"}</option>
        {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>}
      <textarea aria-label="Ваш вопрос" rows={3} maxLength={280} value={text}
        onChange={e => setText(e.target.value)} placeholder="Что хотите узнать?" />
      <div className="aud-flex">
        <small>{text.length} / 280</small>
        <button className="aud-primary" disabled={text.trim().length < 3}><Send size={17}/>Отправить вопрос</button>
      </div>
    </form>
    {!visible.length && <p className="aud-muted">Здесь появятся вопросы участников.</p>}
    {visible.map(q => {
      const product = products.find(p => p.id === q.productId);
      const voted = q.upvotedBy?.includes(audienceId);
      return <article key={q.id} className="aud-card aud-flex">
        <div>
          <small>{[q.author, product?.name, q.featured && "На экране", q.answered && "Есть ответ"].filter(Boolean).join(" · ")}</small>
          <div>{q.text}</div>
        </div>
        <button onClick={() => getSocket()?.emit("qa:upvote", {questionId:q.id, audienceId})}
          className="aud-vote" aria-label="Поддержать вопрос" aria-pressed={!!voted}>
          <ArrowBigUp size={20}/>{q.upvotes}
        </button>
      </article>;
    })}
  </>;
}

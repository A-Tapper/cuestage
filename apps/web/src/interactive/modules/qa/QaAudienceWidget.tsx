import { useState } from "react";
import type { Product, QaQuestion } from "@annual/shared";
import { ArrowBigUp, CheckCircle2, Send } from "lucide-react";
import { usePresentationStore } from "../../../store/presentationStore";
import { useSubmission } from "../../useSubmission";

type Draft = {text:string; topic:string | null};
interface Props {
  questions: QaQuestion[];
  products: Product[];
  currentProductId: string | null;
  draft: Draft;
  onDraft: (next:Draft) => void;
}

export function QaAudienceWidget({ questions, products, currentProductId, draft, onDraft }: Props) {
  const audienceId = usePresentationStore(s => s.audienceId);
  const participantId = usePresentationStore(s => s.participantId);
  const audienceName = usePresentationStore(s => s.audienceName);
  const {text, topic} = draft;
  const [sent, setSent] = useState(false);
  const submit = useSubmission();
  const upvote = useSubmission();
  const visible = questions.filter(q => !q.hidden);
  const cleaned = text.replace(/\s+/g, " ").trim();
  return <>
    <form className="aud-card aud-form" onSubmit={e => {
      e.preventDefault();
      if (cleaned.length < 3 || submit.pending) return;
      submit.send((socket, ack) => socket.emit("qa:submit", {
        productId: (topic ?? currentProductId) || null, author: audienceName, text: cleaned, audienceId
      }, ack), () => {
        onDraft({text:"",topic:null});
        setSent(true);
      });
    }}>
      <h2>Вопрос спикеру</h2>
      {products.length > 0 && <select aria-label="Тема вопроса" disabled={submit.pending}
        value={topic ?? currentProductId ?? ""} onChange={e => onDraft({text,topic:e.target.value})}>
        <option value="">Общий вопрос</option>
        {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>}
      <textarea aria-label="Ваш вопрос" rows={3} maxLength={280} value={text} disabled={submit.pending}
        onChange={e => {
          setSent(false);
          onDraft({text:e.target.value, topic:topic ?? currentProductId ?? ""});
        }} placeholder="Что хотите узнать?" />
      <div className="aud-flex">
        <small>{text && cleaned.length < 3 ? "От 3 символов" : text.length+" / 280"}</small>
        <button className="aud-primary" disabled={cleaned.length < 3 || submit.pending}><Send size={17}/>{submit.pending ? "Отправляем…" : "Отправить вопрос"}</button>
      </div>
      {sent && <div role="status" className="aud-helper" data-success="true"><CheckCircle2 size={17}/>Вопрос отправлен</div>}
      {submit.error && <div role="alert" className="aud-error">{submit.error}</div>}
    </form>
    {!visible.length && <p className="aud-muted">Здесь появятся вопросы участников.</p>}
    {upvote.error && <div role="alert" className="aud-error">{upvote.error}</div>}
    {visible.map(q => {
      const product = products.find(p => p.id === q.productId);
      const voted = q.upvotedBy?.includes(participantId);
      return <article key={q.id} className="aud-card aud-flex">
        <div>
          <small>{[q.author, product?.name, q.featured && "На экране", q.answered && "Есть ответ"].filter(Boolean).join(" · ")}</small>
          <div>{q.text}</div>
        </div>
        <button disabled={upvote.pending} onClick={() => upvote.send((socket,ack) => socket.emit("qa:upvote", {questionId:q.id, audienceId}, ack))}
          className="aud-vote" aria-label={voted ? "Убрать голос" : "Поддержать вопрос"} aria-pressed={!!voted}>
          <ArrowBigUp size={20}/>{q.upvotes}
        </button>
      </article>;
    })}
  </>;
}

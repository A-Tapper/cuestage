import { useState } from "react";
import { QA_PAGE_SIZE } from "@annual/shared";
import { getSocket } from "../../../app/socketClient";
import type { Product, QaQuestion } from "@annual/shared";
import { ArrowBigUp, CheckCircle2, Send } from "lucide-react";
import { usePresentationStore } from "../../../store/presentationStore";
import { useSubmission } from "../../useSubmission";

type Draft = {text:string; topic:string | null};
interface Props {
  questions: QaQuestion[];
  page?: number;
  total?: number;
  products: Product[];
  currentProductId: string | null;
  draft: Draft;
  onDraft: (next:Draft) => void;
}

export function QaAudienceWidget({ questions, page = 0, total = 0, products, currentProductId, draft, onDraft }: Props) {
  const audienceId = usePresentationStore(s => s.audienceId);
  const participantId = usePresentationStore(s => s.participantId);
  const myVotes = usePresentationStore(s => s.choices?.qaVotes);
  const audienceName = usePresentationStore(s => s.audienceName);
  const {text, topic} = draft;
  const [sent, setSent] = useState(false);
  const submit = useSubmission();
  const upvote = useSubmission();
  const visible = questions.filter(q => !q.hidden);
  const cleaned = text.trim();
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
    {total > QA_PAGE_SIZE && page >= 0 && <div className="aud-flex aud-pages">
      <button disabled={page === 0} onClick={() => getSocket()?.emit("qa:page",{page:page - 1})}>Назад</button>
      <span>{page + 1} из {Math.ceil(total / QA_PAGE_SIZE)}</span>
      <button disabled={(page + 1) * QA_PAGE_SIZE >= total} onClick={() => getSocket()?.emit("qa:page",{page:page + 1})}>Далее</button>
    </div>}
    {!visible.length && <p className="aud-muted">{total ? "Загружаем вопросы…" : "Здесь появятся вопросы участников."}</p>}
    {upvote.error && <div role="alert" className="aud-error">{upvote.error}</div>}
    {visible.map(q => {
      const product = products.find(p => p.id === q.productId);
      const voted = q.upvotedBy?.includes(participantId) ?? myVotes?.includes(q.id);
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

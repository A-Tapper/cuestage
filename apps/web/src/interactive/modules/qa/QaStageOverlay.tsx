import type { Product, QaQuestion } from "@annual/shared";
import { ArrowBigUp, MessageSquareQuote } from "lucide-react";
import "../../show.css";

export function QaStageOverlay({ question, products }: {question?:QaQuestion; products:Product[]}) {
  if (!question) return null;
  const prod = products.find(p => p.id === question.productId);
  return <section className="show-question" key={question.id}>
    <MessageSquareQuote size={36}/>
    <div>
      <strong>{["Вопрос из зала", question.author, prod?.name].filter(Boolean).join(" · ")}</strong>
      <p>{question.text}</p>
    </div>
    <b><ArrowBigUp size={23}/>{question.upvotes}</b>
  </section>;
}

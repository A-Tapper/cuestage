import { Check, X } from "lucide-react";
import type { PollState, QuizState } from "@annual/shared";

type Props = {
  state: PollState | QuizState;
  selected: number | null;
  options: string[];
  onPick: (i: number) => void;
  disabled: boolean;
};

export function AnswerOptions({state, selected, options, onPick, disabled}: Props) {
  const quiz = "totalAnswers" in state;
  const total = quiz ? state.totalAnswers : state.totalVotes;
  const revealed = state.phase === "revealed";
  const results = revealed || state.phase === "locked" || (!quiz && selected !== null);

  return <div className="aud-options">{options.map((text, i) => {
    const picked = selected === i;
    const correct = quiz && revealed && state.correctIndex === i;
    const wrong = quiz && revealed && picked && !correct;
    const count = state.counts[i] ?? 0;
    const percentage = total ? Math.round(count / total * 100) : 0;
    return <button type="button" key={i} aria-pressed={picked}
      className={correct ? "aud-right" : wrong ? "aud-wrong" : picked ? "aud-picked" : ""}
      disabled={disabled} onClick={() => onPick(i)}>
      <span className="aud-choice">
        <b>{quiz ? String.fromCharCode(65 + i) : i+1}</b>
        <span>{text}</span>
        {wrong ? <X size={19} aria-label="Неверный ответ" /> :
          (correct || picked) && <Check size={19} aria-label={correct ? "Верный ответ" : "Ваш выбор"} />}
      </span>
      {results && <span className="aud-results">
        <span><i style={{width:percentage+"%"}} /></span>
        <small>{count}</small><strong>{percentage}%</strong>
      </span>}
      {(correct || wrong) && <small>{correct ? picked ? "Ваш ответ верный" : "Правильный ответ" : "Ваш ответ"}</small>}
    </button>;
  })}</div>;
}

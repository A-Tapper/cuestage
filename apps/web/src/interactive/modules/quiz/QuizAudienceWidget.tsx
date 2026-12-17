import type { LeaderboardEntry, QuizConfig, QuizState } from "@annual/shared";
import { CheckCircle2, Timer, Trophy } from "lucide-react";
import { usePresentationStore } from "../../../store/presentationStore";
import { AnswerOptions } from "../../AnswerOptions";
import { useRoundTimer } from "../../useRoundTimer";
import { useSubmission } from "../../useSubmission";

interface Props {config: QuizConfig; state: QuizState; leaderboard: LeaderboardEntry[]}

export function QuizAudienceWidget({config, state, leaderboard}: Props) {
  const audienceId = usePresentationStore(s => s.audienceId);
  const participantId = usePresentationStore(s => s.participantId);
  const name = usePresentationStore(s => s.audienceName);
  const choices = usePresentationStore(s => s.choices);
  const picked = choices?.quizzes[config.id] ?? null;
  const {pending, error, send} = useSubmission();
  const seconds = useRoundTimer(state);
  const open = state.phase === "open";
  const enabled = open && seconds > 0 && picked === null && !!choices && !pending;
  const rank = leaderboard.findIndex(e => e.audienceId === participantId);
  const revealed = state.phase === "revealed";
  return <>
    <section className="aud-card">
      <div className="aud-flex aud-meta">
        <strong data-urgent={open && seconds <= 5}>{open ? <><Timer size={17}/>{seconds ? seconds + " с" : "Время вышло"}</>
          : state.phase === "idle" ? "Квиз" : state.phase === "locked" ? "Ответы собраны" : "Итоги раунда"}</strong>
        <span>Ответов {state.totalAnswers}</span>
      </div>
      {open && <progress aria-label="Осталось времени" value={seconds} max={config.durationSec} />}
      <h2>{config.question}</h2>
      {!revealed && <div className="aud-helper" role="status" data-success={picked !== null}>
        {picked !== null ? <><CheckCircle2 size={17}/>Ответ принят. Ждём итогов.</>
          : !choices ? "Сверяем ответы…" : pending ? "Отправляем ответ…"
          : state.phase === "idle" ? "Ведущий скоро запустит таймер."
          : enabled ? "Ответить можно один раз." : "Ждём итогов раунда."}
      </div>}
      {picked === null && revealed && choices && <div className="aud-helper">Вы пропустили этот раунд.</div>}
      {error && picked === null && open && <div className="aud-error" role="alert">{error}</div>}
      <AnswerOptions options={config.options} selected={picked} state={state} disabled={!enabled}
        onPick={optionIndex => {
          if (enabled) send((socket, ack) => socket.emit("quiz:answer", {quizId:config.id, optionIndex, audienceId, name}, ack));
        }} />
    </section>
    {revealed && leaderboard.length > 0 && <section className="aud-card aud-ranking">
      <div className="aud-flex aud-meta">
        <strong><Trophy size={17}/> Рейтинг</strong>
        {rank >= 0 && <span>Вы на {rank+1}-м месте</span>}
      </div>
      {leaderboard.slice(0,3).map((entry,i) => <div key={entry.audienceId} className="aud-flex" data-self={rank === i}>
        <span>{i+1}. {entry.name}</span><b>{entry.score}</b>
      </div>)}
      {rank >= 3 && <div className="aud-flex" data-self="true"><span>Ваш результат</span><b>{leaderboard[rank].score}</b></div>}
    </section>}
  </>;
}

import { useEffect, useState } from "react";
import type { LeaderboardEntry, QuizConfig, QuizState } from "@annual/shared";
import { Timer, Trophy } from "lucide-react";
import { getSocket } from "../../../app/socketClient";
import { usePresentationStore } from "../../../store/presentationStore";
import { AnswerOptions } from "../../AnswerOptions";
import { useRoundTimer } from "../../useRoundTimer";

interface Props {config: QuizConfig; state: QuizState; leaderboard: LeaderboardEntry[]}

export function QuizAudienceWidget({config, state, leaderboard}: Props) {
  const audienceId = usePresentationStore(s => s.audienceId);
  const name = usePresentationStore(s => s.audienceName);
  const [picked, setPicked] = useState<number | null>(null);
  const seconds = useRoundTimer(state);
  const open = state.phase === "open";
  const enabled = open && seconds > 0 && picked === null;
  const rank = leaderboard.findIndex(e => e.audienceId === audienceId);
  useEffect(() => { setPicked(null); }, [config.id, state.startedAt]);
  return <>
    <section className="aud-card">
      <div className="aud-flex aud-meta">
        <strong>{open ? <><Timer size={17}/>{seconds ? seconds + " с" : "Время вышло"}</>
          : state.phase === "idle" ? "Квиз" : state.phase === "locked" ? "Ответы собраны" : "Итоги раунда"}</strong>
        <span>Ответов {state.totalAnswers}</span>
      </div>
      {open && <progress aria-label="Осталось времени" value={seconds} max={config.durationSec} />}
      <h2>{config.question}</h2>
      <AnswerOptions options={config.options} selected={picked} state={state} disabled={!enabled}
        onPick={optionIndex => {
          const socket = getSocket();
          if (!enabled || !socket?.connected) return;
          socket.emit("quiz:answer", {quizId:config.id, optionIndex, audienceId, name});
          setPicked(optionIndex);
        }} />
      {state.phase !== "revealed" && <p role="status">{enabled ? "Ответить можно один раз."
        : state.phase === "idle" ? "Ведущий скоро запустит таймер."
        : picked !== null ? "Ответ отправлен. Ждём итогов." : "Ждём итогов раунда."}</p>}
    </section>
    {leaderboard.length > 0 && <section className="aud-card aud-ranking">
      <div className="aud-flex aud-meta">
        <strong><Trophy size={17}/> Лидеры</strong>
        {rank >= 0 && <span>Вы на {rank+1}-м месте</span>}
      </div>
      {leaderboard.slice(0,3).map((entry,i) => <div key={entry.audienceId} className="aud-flex">
        <span>{i+1}. {entry.name}</span><b>{entry.score}</b>
      </div>)}
      {rank >= 3 && <div className="aud-flex"><span>Ваш результат</span><b>{leaderboard[rank].score}</b></div>}
    </section>}
  </>;
}

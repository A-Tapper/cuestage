import { useEffect, useState } from "react";
import type { PollConfig, PollState } from "@annual/shared";
import { getSocket } from "../../../app/socketClient";
import { usePresentationStore } from "../../../store/presentationStore";
import { AnswerOptions } from "../../AnswerOptions";

export function PollAudienceWidget({ config, state }: {config:PollConfig; state:PollState}) {
  const audienceId = usePresentationStore(s => s.audienceId);
  const [picked, setPicked] = useState<number | null>(null);
  useEffect(() => { setPicked(null); }, [config.id]);
  useEffect(() => { if (state.phase === "idle") setPicked(null); }, [state.phase]);
  return <section className="aud-card">
    <div className="aud-flex aud-meta">
      <strong>{state.phase === "open" ? "Опрос открыт" : state.phase === "idle" ? "Скоро начнём" : "Итоги опроса"}</strong>
      <span>Голосов {state.totalVotes}</span>
    </div>
    <h2>{config.question}</h2>
    <AnswerOptions options={config.options} selected={picked} state={state}
      disabled={state.phase !== "open"} onPick={optionIndex => {
        const socket = getSocket();
        if (!socket?.connected || state.phase !== "open") return;
        socket.emit("poll:vote", {pollId:config.id, optionIndex, audienceId});
        setPicked(optionIndex);
      }} />
    {state.phase === "open" && <p role="status">{picked === null ? "Выберите один вариант." : "До конца опроса можно изменить выбор."}</p>}
    {state.phase === "idle" && <p>Ведущий скоро откроет голосование.</p>}
  </section>;
}

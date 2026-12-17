import { CheckCircle2 } from "lucide-react";
import type { PollConfig, PollState } from "@annual/shared";
import { usePresentationStore } from "../../../store/presentationStore";
import { AnswerOptions } from "../../AnswerOptions";
import { useSubmission } from "../../useSubmission";

export function PollAudienceWidget({ config, state }: {config:PollConfig; state:PollState}) {
  const audienceId = usePresentationStore(s => s.audienceId);
  const choices = usePresentationStore(s => s.choices);
  const picked = choices?.polls[config.id] ?? null;
  const {pending, error, send} = useSubmission();
  const open = state.phase === "open";
  const enabled = open && !!choices && !pending;
  return <section className="aud-card">
    <div className="aud-flex aud-meta">
      <strong>{open ? "Опрос открыт" : state.phase === "idle" ? "Скоро начнём" : state.phase === "locked" ? "Опрос закрыт" : "Итоги опроса"}</strong>
      <span>Голосов {state.totalVotes}</span>
    </div>
    <h2>{config.question}</h2>
    <div className="aud-helper" role="status" data-success={picked !== null && !pending}>
      {!choices ? "Сверяем ответы…" : pending ? "Отправляем голос…" : state.phase === "idle" ? "Ведущий скоро откроет голосование."
        : picked !== null ? <><CheckCircle2 size={17}/>{open ? "Голос принят. Выбор можно изменить." : "Ваш голос учтён."}</>
        : open ? "Выберите один вариант." : state.phase === "locked" ? "Ждём итогов." : "Вы не голосовали."}
    </div>
    {open && error && <div className="aud-error" role="alert">{error}</div>}
    <AnswerOptions options={config.options} selected={picked} state={state}
      disabled={!enabled} onPick={optionIndex => {
        if (enabled && optionIndex !== picked) send((socket, ack) => socket.emit("poll:vote", {pollId:config.id, optionIndex, audienceId}, ack));
      }} />
  </section>;
}

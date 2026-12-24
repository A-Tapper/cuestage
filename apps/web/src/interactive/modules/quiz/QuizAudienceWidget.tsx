import { getQuizGroupMeta, type LeaderboardEntry, type QuizConfig, type QuizState } from "@annual/shared";
import { CheckCircle2, Timer, Trophy } from "lucide-react";
import { usePresentationStore } from "../../../store/presentationStore";
import { AnswerOptions } from "../../AnswerOptions";
import { useRoundTimer } from "../../useRoundTimer";
import { useSubmission } from "../../useSubmission";

interface Props {
  config: QuizConfig;
  state: QuizState;
  leaderboard: LeaderboardEntry[];
  metaLabel?: string;
}

export function QuizAudienceWidget({ config, state, leaderboard, metaLabel }: Props) {
  const audienceId = usePresentationStore((s) => s.audienceId);
  const participantId = usePresentationStore((s) => s.participantId);
  const name = usePresentationStore((s) => s.audienceName);
  const choices = usePresentationStore((s) => s.choices);
  const picked = choices?.quizzes[config.id] ?? null;
  const { pending, error, send } = useSubmission();
  const seconds = useRoundTimer(state);
  const open = state.phase === "open";
  const enabled = open && seconds > 0 && picked === null && !!choices && !pending;
  const own = choices?.quizRanks?.[getQuizGroupMeta(config).groupId];
  const revealed = state.phase === "revealed";
  return (
    <>
      <section className="aud-card">
        <div className="aud-flex aud-meta">
          <strong data-urgent={open && seconds <= 5}>
            {open ? (
              <>
                <Timer size={17} />
                {seconds ? seconds + " с" : "Время вышло"}
              </>
            ) : state.phase === "idle" ? (
              metaLabel || "Квиз"
            ) : state.phase === "locked" ? (
              "Ответы собраны"
            ) : (
              "Итоги раунда"
            )}
          </strong>
          <span>{open && metaLabel ? metaLabel : `Ответов ${state.totalAnswers}`}</span>
        </div>
        {open && <progress aria-label="Осталось времени" value={seconds} max={config.durationSec} />}
        <h2>{config.question}</h2>
        {!revealed && (
          <div className="aud-helper" role="status" data-success={picked !== null}>
            {picked !== null ? (
              <>
                <CheckCircle2 size={17} />
                Ответ принят. Ждём итогов.
              </>
            ) : !choices ? (
              "Сверяем ответы…"
            ) : pending ? (
              "Отправляем ответ…"
            ) : state.phase === "idle" ? (
              "Ведущий скоро запустит таймер."
            ) : enabled ? (
              "Ответить можно один раз."
            ) : (
              "Ждём итогов раунда."
            )}
          </div>
        )}
        {revealed && choices && (
          <div role="status" className="aud-helper" data-success={picked === state.correctIndex}>
            {picked === null
              ? "Вы пропустили этот раунд."
              : picked === state.correctIndex
                ? "Верно."
                : "Не угадали. Верный вариант отмечен зелёным."}
            {own && " Всего баллов: " + own.score}
          </div>
        )}
        {error && picked === null && open && (
          <div className="aud-error" role="alert">
            {error}
          </div>
        )}
        <AnswerOptions
          options={config.options}
          selected={picked}
          state={state}
          disabled={!enabled}
          onPick={(optionIndex) => {
            if (enabled) {
              send((socket, ack) => socket.emit("quiz:answer", { quizId: config.id, optionIndex, audienceId, name }, ack));
            }
          }}
        />
      </section>
      {revealed && leaderboard.length > 0 && (
        <section className="aud-card aud-ranking">
          <div className="aud-flex aud-meta">
            <strong>
              <Trophy size={17} /> Топ-10
            </strong>
            {own && <span>Вы на {own.rank}-м месте</span>}
          </div>
          {leaderboard.map((entry, i) => (
            <div key={entry.audienceId} className="aud-flex" data-self={entry.audienceId === participantId}>
              <span>
                {i + 1}. {entry.name}
              </span>
              <b>{entry.score}</b>
            </div>
          ))}
        </section>
      )}
    </>
  );
}

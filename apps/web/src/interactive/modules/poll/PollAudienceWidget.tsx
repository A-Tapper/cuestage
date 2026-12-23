import { useState } from "react";
import { CheckCircle2, Send } from "lucide-react";
import { validGuess, type PollConfig, type PollState } from "@annual/shared";
import { usePresentationStore } from "../../../store/presentationStore";
import { AnswerOptions } from "../../AnswerOptions";
import { useSubmission } from "../../useSubmission";

export function PollAudienceWidget({ config, state }: {config:PollConfig; state:PollState}) {
  const audienceId = usePresentationStore(s => s.audienceId);
  const choices = usePresentationStore(s => s.choices);
  const [wordDraft, setWordDraft] = useState("");
  const picked = choices?.polls[config.id] ?? null;
  const sentWords = choices?.pollWords?.[config.id] ?? [];
  const {pending, error, send} = useSubmission();
  const open = state.phase === "open";
  const pollMode = config.pollMode ?? "choice";
  const maxWords = config.maxWordsPerUser ?? 3;
  const enabled = open && !!choices && !pending;

  if (pollMode === "guess" || pollMode === "wheel") {
    const guess = pollMode === "guess";
    return <section className="aud-card">
      <div className="aud-flex aud-meta">
        <strong>{guess ? "Угадай число" : "Колесо фортуны"}</strong>
        <span>Участников {state.totalVotes}</span>
      </div>
      <h2>{config.question}</h2>
      <div className="aud-helper" role="status" data-success={picked !== null}>
        {!choices ? "Сверяем ответы…" : pending ? "Отправляем…" : state.phase === "idle" ? "Скоро начнём"
          : picked !== null ? <><CheckCircle2 size={17}/>{guess ? `Ваш ответ: ${picked}` : "Вы участвуете!"}</>
          : !open ? "Приём закрыт" : guess ? "Одна попытка. Введите целое число от −999999 до 999999." : "Один шанс на участника."}
      </div>
      {open && error && <div className="aud-error" role="alert">{error}</div>}
      {open && picked === null && <form className="aud-form" key={config.id} onSubmit={e=>{
        e.preventDefault();
        const value = guess ? (e.currentTarget.elements.namedItem("guess") as HTMLInputElement).valueAsNumber : 0;
        if (enabled && validGuess(value)) send((socket,ack)=>socket.emit("poll:vote",{pollId:config.id,optionIndex:value,audienceId},ack));
      }}>
        {guess && <input type="number" required name="guess" aria-label="Ваш ответ" placeholder="Ваше число" step={1} min={-999999} max={999999} disabled={!enabled}/>}
        <button className="aud-primary" disabled={!enabled}><Send size={17}/>{guess ? "Ответить" : "Участвовать"}</button>
      </form>}
      {state.phase === "revealed" && <div role="status" style={{overflowWrap:"anywhere"}}>
        {guess && <p>Загаданное число: <b>{state.targetNumber}</b></p>}
        {state.winnerName ? <p>Победитель: <b>{state.winnerName}</b>{guess && ` · Ответ: ${state.winnerGuess}`}</p> : "Нет участников"}
      </div>}
    </section>;
  }

  if (pollMode === "wordcloud") {
    const canSendMore = enabled && sentWords.length < maxWords;
    return <section className="aud-card">
      <div className="aud-flex aud-meta">
        <strong>{open ? "Облако слов открыто" : state.phase === "idle" ? "Скоро начнём" : state.phase === "locked" ? "Приём закрыт" : "Итоги"}</strong>
        <span>Ответов {state.totalVotes}</span>
      </div>
      <h2>{config.question}</h2>
      <div className="aud-helper" role="status" data-success={sentWords.length > 0 && !pending}>
        {!choices ? "Сверяем ответы…" : pending ? "Отправляем…" : !open ? "Приём слов сейчас не идёт."
          : `Отправлено ${sentWords.length} из ${maxWords}. Напишите слово или короткую фразу.`}
      </div>
      {open && error && <div className="aud-error" role="alert">{error}</div>}
      <form
        className="aud-form"
        onSubmit={(e) => {
          e.preventDefault();
          const clean = wordDraft.replace(/\s+/g, " ").trim();
          if (!canSendMore || !clean) return;
          send((socket, ack) => {
            socket.emit("poll:submitWord", { pollId: config.id, word: clean, audienceId }, (res) => {
              if (res?.ok) setWordDraft("");
              ack?.(res);
            });
          });
        }}
      >
        <input
          type="text"
          maxLength={32}
          disabled={!canSendMore}
          value={wordDraft}
          placeholder="Например: Автоматизация"
          onChange={(e) => setWordDraft(e.target.value)}
        />
        <button className="aud-primary" disabled={!canSendMore || !wordDraft.trim()}>
          <Send size={17} />Отправить
        </button>
      </form>
      {sentWords.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
          {sentWords.map((w, i) => (
            <span key={i} style={{ padding: "4px 10px", borderRadius: 999, background: "#efeaff", color: "#4a27bf", fontSize: 13, fontWeight: 600 }}>
              {w}
            </span>
          ))}
        </div>
      )}
    </section>;
  }

  if (pollMode === "rating" || pollMode === "scale") {
    return <section className="aud-card">
      <div className="aud-flex aud-meta">
        <strong>{open ? "Оценка открыта" : state.phase === "idle" ? "Скоро начнём" : state.phase === "locked" ? "Оценка закрыта" : "Итоги"}</strong>
        <span>Голосов {state.totalVotes}{state.averageRating !== undefined ? ` · Среднее ${state.averageRating.toFixed(1)}` : ""}</span>
      </div>
      <h2>{config.question}</h2>
      <div className="aud-helper" role="status" data-success={picked !== null && !pending}>
        {!choices ? "Сверяем ответы…" : pending ? "Отправляем…" : state.phase === "idle" ? "Ведущий скоро откроет оценку."
          : picked !== null ? <><CheckCircle2 size={17}/>{open ? `Ваша оценка: ${config.options[picked]}. Можно изменить.` : `Ваша оценка: ${config.options[picked]}.`}</>
          : open ? "Выберите оценку." : "Оценка завершена."}
      </div>
      {open && error && <div className="aud-error" role="alert">{error}</div>}
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(5,config.options.length)}, 1fr)`, gap: 8, marginTop: 10 }}>
        {config.options.map((opt, optionIndex) => {
          const isPicked = picked === optionIndex;
          return (
            <button
              key={optionIndex}
              type="button"
              disabled={!enabled}
              aria-pressed={isPicked}
              onClick={() => {
                if (enabled && optionIndex !== picked) {
                  send((socket, ack) => socket.emit("poll:vote", { pollId: config.id, optionIndex, audienceId }, ack));
                }
              }}
              style={{
                minHeight: 52,
                borderRadius: 14,
                fontSize: 18,
                fontWeight: 700,
                border: isPicked ? "2px solid #5b36df" : "1px solid #dfdbe8",
                background: isPicked ? "#5b36df" : "#fff",
                color: isPicked ? "#fff" : "#211d31",
                cursor: enabled ? "pointer" : "default"
              }}
            >
              {opt}
            </button>
          );
        })}
      </div>
      {(config.ratingMinLabel || config.ratingMaxLabel) && (
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "#6a627f", marginTop: 8 }}>
          <span>{config.ratingMinLabel || ""}</span>
          <span>{config.ratingMaxLabel || ""}</span>
        </div>
      )}
    </section>;
  }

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

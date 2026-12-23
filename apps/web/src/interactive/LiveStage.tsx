import { artworkUrl } from "../handoff/artwork";
import type { DesignId, LeaderboardEntry, PollConfig, PollState, QuizConfig, QuizState } from "@annual/shared";
import { Check, Trophy } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import "./live.css";
import "./modules/poll/games.css";
import { ActivityIllustration, useActivityStyle } from "./LiveAppearance";

type Props = {
  config: PollConfig | QuizConfig;
  state: PollState | QuizState;
  design?: DesignId;
  joinUrl?: string;
  leaderboard?: LeaderboardEntry[];
  seconds?: number;
  metaLabel?: string;
};

export function LiveStage({ config, state, design = "bets", joinUrl, leaderboard, seconds, metaLabel }: Props) {
  const quiz = "totalAnswers" in state;
  const style = useActivityStyle();
  const timer = quiz && state.phase === "open" && Boolean(seconds);
  const pollCfg = !quiz ? (config as PollConfig) : null;
  const pollSt = !quiz ? (state as PollState) : null;
  const pollMode = pollCfg?.pollMode ?? "choice";
  const wheel = pollMode === "wheel";
  const game = wheel || pollMode === "guess";
  const total = quiz ? state.totalAnswers : state.totalVotes;
  const showResults = state.phase === "revealed";
  const meta = state.phase === "idle" ? "Скоро начнём"
    : state.phase === "open" ? quiz ? seconds ? "Осталось " + seconds + " с" : "Время вышло" : game ? "Приём открыт" : "Голосование открыто"
    : state.phase === "locked" ? "Приём ответов закрыт" : "Результаты";
  const top = leaderboard?.slice(0, 5);
  const high = Math.max(0, ...state.counts);
  const maxWordCount = Math.max(1, ...(pollSt?.words?.map((w) => w.count) ?? [1]));

  return <div className="live-frame">
    <div className={"live-slide live-" + design + (quiz ? " live-quiz" : "")}>
      <div className="live-body">
        <div className="live-meta" data-timer={timer ? style.timer ?? "inline" : undefined}>
          <span>
            {metaLabel || (quiz ? "Квиз" : wheel ? "Колесо фортуны" : game ? "Угадай число" : pollMode === "scale" ? "Шкала 1–10" : pollMode === "rating" ? "Оценка 1–5" : pollMode === "wordcloud" ? "Облако слов" : "Опрос")}
          </span>
          <strong>{timer && style.timer === "hidden" ? "Приём ответов" : meta}</strong>
          <span>Ответов {total}</span>
        </div>
        <h2 style={{fontSize:`calc(var(--act-size) * ${config.question.length > 90 ? 3 : config.question.length > 50 ? 3.55 : 4.2}cqw)`}}>{config.question}</h2>

        {game && pollSt ? (
          <div className="live-game" data-spin={wheel && showResults && !!pollSt.winnerName}>
            {wheel ? <div className="live-wheel" aria-hidden="true"><div/></div> :
              <strong className="live-number">{showResults ? pollSt.targetNumber : "?"}</strong>}
            <div className="live-game-copy">
              {showResults ? pollSt.winnerName ? <>
                Победитель<strong>{pollSt.winnerName}</strong>
                {!wheel && <>Ответ: {pollSt.winnerGuess}</>}
              </> : "Нет участников" : state.phase === "locked" ? "Ждём итогов…"
                : wheel ? "Нажмите «Участвовать» на телефоне. Победителя выберем случайно."
                : "Отправьте число с телефона. Победит ближайший ответ, при равенстве — первый."}
            </div>
          </div>
        ) : !quiz && pollMode === "wordcloud" ? (
          <div
            className="live-wordcloud"
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "center",
              gap: "12px 18px",
              padding: "18px 8px",
              flex: 1,
              minHeight: 0,
              alignContent: "center"
            }}
          >
            {!pollSt?.words?.length ? (
              <div style={{ opacity: 0.65, fontSize: "2cqw" }}>
                {state.phase === "idle" ? "Ждём начала сбора ответов…" : "Отправьте первое слово с телефона!"}
              </div>
            ) : (
              pollSt.words.map((w, i) => {
                const ratio = w.count / maxWordCount;
                const size = 1.55 + ratio * 2.8;
                return (
                  <span
                    key={w.word + "-" + i}
                    style={{
                      fontSize: `${size.toFixed(2)}cqw`,
                      fontWeight: ratio > 0.6 ? 900 : 700,
                      lineHeight: 1.05,
                      padding: "0.18em 0.45em",
                      borderRadius: "999px",
                      background: ratio > 0.65 ? "color-mix(in srgb,var(--live-highlight,#ffdd2d) 22%,transparent)" : "var(--live-track,rgba(255,255,255,0.1))",
                      border: "1px solid rgba(255,255,255,0.18)",
                      opacity: 0.65 + ratio * 0.35
                    }}
                  >
                    {w.word} <small style={{ fontSize: "0.52em", opacity: 0.72 }}>{w.count}</small>
                  </span>
                );
              })
            )}
          </div>
        ) : !quiz && (pollMode === "rating" || pollMode === "scale") ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "18px", flex: 1, justifyContent: "center" }}>
            <div style={{ display: "flex", alignItems: "baseline", gap: "14px" }}>
              <strong style={{ fontSize: "6.4cqw", fontWeight: 900, lineHeight: 1 }}>
                {pollSt?.averageRating !== undefined ? pollSt.averageRating.toFixed(1) : "—"}
              </strong>
              <span style={{ fontSize: "2cqw", opacity: 0.75 }}>из {config.options.length}</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: `repeat(${config.options.length}, 1fr)`, gap: "0.7cqw", alignItems: "end", height: "12cqw" }}>
              {config.options.map((opt, i) => {
                const count = state.counts[i] || 0;
                const pct = total ? Math.round((count / total) * 100) : 0;
                const barH = Math.max(8, pct);
                return (
                  <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "6px", height: "100%", justifyContent: "flex-end" }}>
                    <small style={{ fontSize: "1.2cqw", fontWeight: 700 }}>{count > 0 ? `${pct}%` : ""}</small>
                    <div style={{ width: "100%", flex: 1, display: "flex", alignItems: "flex-end", background: "var(--live-track,rgba(255,255,255,0.08))", borderRadius: "12px", overflow: "hidden" }}>
                      <div style={{ width: "100%", height: `${barH}%`, background: count > 0 && count === high ? "var(--live-highlight,#ffdd2d)" : "var(--live-bar,rgba(147,115,252,0.85))", transition: "height 0.35s ease" }} />
                    </div>
                    <b style={{ fontSize: "1.7cqw" }}>{opt}</b>
                  </div>
                );
              })}
            </div>
            {(pollCfg?.ratingMinLabel || pollCfg?.ratingMaxLabel) && (
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "1.25cqw", opacity: 0.75 }}>
                <span>{pollCfg?.ratingMinLabel || ""}</span>
                <span>{pollCfg?.ratingMaxLabel || ""}</span>
              </div>
            )}
          </div>
        ) : (
          <div className="live-options" data-dense={config.options.length > 4}>
            {config.options.map((option, i) => {
              const count = state.counts[i] || 0;
              const correct = quiz && state.phase === "revealed" && state.correctIndex === i;
              const winning = correct || (!quiz && count > 0 && count === high);
              const pct = total ? Math.round(count / total * 100) : 0;
              return <div key={i} className="live-answer" data-winner={winning}>
                <b>{quiz ? String.fromCharCode(65 + i) : i+1}</b>
                <span>{option}</span>
                {correct && <Check aria-label="Правильный ответ" strokeWidth={3} />}
                {(showResults || (!quiz && state.phase !== "idle")) && <>
                  <small>{count}</small><strong>{pct}%</strong>
                  <div><i style={{width:pct+"%"}} /></div>
                </>}
              </div>;
            })}
          </div>
        )}
      </div>
      <aside>
        {showResults && !!top?.length && style.side !== "qr" && style.side !== "image" ?
          <div className="live-ranks">
            <h3><Trophy /> Лидеры</h3>
            {top.map((entry, i) => <div key={entry.audienceId}>
              <small>{i+1}</small><span>{entry.name}</span><b>{entry.score}</b>
            </div>)}
          </div>
          : joinUrl && style.side !== "image" ? <div className="live-join">
            <h3>Участвуйте с телефона</h3>
            <QRCodeSVG value={joinUrl} size={260} level="M" fgColor="#1f1b2e" title="Войти по QR-коду" />
            <span>{joinUrl.replace(/^https?:\/\//, "")}</span>
          </div> : <ActivityIllustration fallback={<img src={artworkUrl(design === "juicy" ? "illus/rehearsal" : "spot/question")} alt="" />}/>}
      </aside>
    </div>
  </div>;
}

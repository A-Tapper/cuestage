import { artworkUrl } from "../handoff/artwork";
import type { DesignId, LeaderboardEntry, PollConfig, PollState, QuizConfig, QuizState } from "@annual/shared";
import { Check, Trophy } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import "./live.css";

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
  const total = quiz ? state.totalAnswers : state.totalVotes;
  const showResults = state.phase === "revealed";
  const meta = state.phase === "idle" ? "Скоро начнём"
    : state.phase === "open" ? quiz ? seconds ? "Осталось " + seconds + " с" : "Время вышло" : "Голосование открыто"
    : state.phase === "locked" ? "Приём ответов закрыт" : "Результаты";
  const top = leaderboard?.slice(0, 5);
  const high = Math.max(0, ...state.counts);
  return <div className="live-frame">
    <div className={"live-slide live-" + design + (quiz ? " live-quiz" : "")}>
      <div className="live-body">
        <div className="live-meta">
          <span>{metaLabel || (quiz ? "Квиз" : "Опрос")}</span>
          <strong>{meta}</strong>
          <span>Ответов {total}</span>
        </div>
        <h2 style={{fontSize:config.question.length > 90 ? "3cqw" : config.question.length > 50 ? "3.55cqw" : "4.2cqw"}}>{config.question}</h2>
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
      </div>
      <aside>
        {showResults && !!top?.length ?
          <div className="live-ranks">
            <h3><Trophy /> Лидеры</h3>
            {top.map((entry, i) => <div key={entry.audienceId}>
              <small>{i+1}</small><span>{entry.name}</span><b>{entry.score}</b>
            </div>)}
          </div>
          : joinUrl ? <div className="live-join">
            <h3>Участвуйте с телефона</h3>
            <QRCodeSVG value={joinUrl} size={260} level="M" fgColor="#1f1b2e" title="Войти по QR-коду" />
            <span>{joinUrl.replace(/^https?:\/\//, "")}</span>
          </div> : <img src={artworkUrl(design === "juicy" ? "illus/rehearsal" : "spot/question")} alt="" />}
      </aside>
    </div>
  </div>;
}

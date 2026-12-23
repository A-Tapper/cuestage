import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Download, RefreshCw, Trophy } from "lucide-react";
import type { LeaderboardEntry, QaQuestion, QuizGroupLeaderboard } from "@annual/shared";
import { Logo } from "../team/Logo";
import { useTeam } from "../team/api";
import { readPin } from "../interactive/useRoom";
import { ResetParticipation } from "../components/ResetParticipation";
import "../interactive/director.css";
import "../interactive/results.css";

type Option = { label:string; votes:number };
type Question = { id:string; question:string };
type Report = {
  title:string; deckId:string;
  polls: (Question & {
    pollMode?: "choice" | "rating" | "wordcloud";
    averageRating?: number;
    words?: { word: string; count: number }[];
    totalVotes: number;
    options: Option[];
  })[];
  quiz: {
    quizzes: (Question & {
      quizGroupId?: string;
      quizGroupTitle?: string;
      totalAnswers: number;
      counts: number[];
      options: string[];
      correctIndex: number;
    })[];
    leaderboard: LeaderboardEntry[];
    groups?: QuizGroupLeaderboard[];
  };
  qa: QaQuestion[];
  reactions: { totalSent:number; byEmoji:Partial<Record<string,number>> };
};

function Distribution({options,total,correct}:{options:Option[];total:number;correct?:number}) {
  return <ul>{options.map(({label,votes},i)=>{
    const percent = total ? Math.round(100*votes/total) : 0;
    return <li key={i} data-correct={correct===i}>
      <div className="dc-row">
        <span>{label}{correct===i && <strong><CheckCircle2 size={15}/>Верный ответ</strong>}</span>
        <b>{votes} <small>{total ? percent+"%" : "—"}</small></b>
      </div>
      <div className="rep-meter"><div style={{width:percent+"%"}}/></div>
    </li>;
  })}</ul>;
}

function Summary({data}:{data:Report}) {
  const {polls,quiz:{quizzes,leaderboard,groups},qa,reactions} = data;
  const quizGroups = groups && groups.length > 0 ? groups : undefined;
  const hidden = qa.filter(q=>q.hidden);
  const visible = qa.filter(q=>!q.hidden).sort((a,b)=>Number(a.answered)-Number(b.answered)||b.upvotes-a.upvotes);
  const stats = [
    ["Голоса в опросах",polls.reduce((sum,p)=>sum+p.totalVotes,0)],
    ["Ответы в квизах",quizzes.reduce((sum,q)=>sum+q.totalAnswers,0)],
    ["Вопросы из зала",qa.length],
    ["Реакции",reactions.totalSent],
  ] as const;
  function renderQuestion(q:QaQuestion) {
    return <article key={q.id}>
      <small>{[q.author,q.answered?"Есть ответ":"Без ответа","Голосов "+q.upvotes].filter(Boolean).join(" · ")}</small>
      <div>{q.text}</div>
    </article>;
  }
  return <>
    <dl>{stats.map(([label,count])=><div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
    <div className="rep-grid">
      <div>
        {!polls.length && !quizzes.length && <section>
          <h2>Голосования</h2><p>В этой презентации пока нет опросов и квизов.</p>
        </section>}
        {polls.map(p=><section key={"poll-"+p.id}>
          <small>
            {p.pollMode === "rating"
              ? `Оценка 1–5 · Ответов ${p.totalVotes}${p.averageRating !== undefined ? ` · Среднее ${p.averageRating.toFixed(2)}` : ""}`
              : p.pollMode === "wordcloud"
                ? `Облако слов · Ответов ${p.totalVotes}`
                : `Опрос · Голосов ${p.totalVotes}`}
          </small>
          <h2>{p.question}</h2>
          {p.pollMode === "wordcloud" ? (
            !p.words?.length ? <p>Ответов пока нет.</p> : (
              <div className="rep-actions" style={{ flexWrap: "wrap" }}>
                {p.words.map((w, i) => <span key={i}>{w.word} · {w.count}</span>)}
              </div>
            )
          ) : (
            <Distribution options={p.options} total={p.totalVotes}/>
          )}
        </section>)}
        {quizzes.map(q=>{
          const options = q.counts.map((votes,i)=>({label:q.options?.[i] ?? "Вариант "+(i+1),votes}));
          return <section key={"quiz-"+q.id}>
            <small>{q.quizGroupTitle || "Квиз"} · Ответов {q.totalAnswers}</small>
            <h2>{q.question}</h2>
            <Distribution options={options} total={q.totalAnswers} correct={q.correctIndex}/>
          </section>;
        })}
      </div>
      <div>
        {quizGroups ? (
          quizGroups.map((group) => (
            <section key={"group-" + group.groupId}>
              <small>Вопросов: {group.questionIds.length} · Раскрыто: {group.revealedCount}</small>
              <h2>
                <Trophy size={20} />
                {group.title}
              </h2>
              {!group.leaderboard.length ? (
                <p>Здесь появятся баллы участников после первых ответов.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Топ-10</th>
                      <th>Верно</th>
                      <th>Баллы</th>
                    </tr>
                  </thead>
                  <tbody>
                    {group.leaderboard.map((entry, i) => (
                      <tr key={entry.audienceId}>
                        <td>
                          {i + 1}. {entry.name}
                        </td>
                        <td>{entry.correctCount}</td>
                        <td>{entry.score}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          ))
        ) : (
          !!quizzes.length && (
            <section>
              <h2>
                <Trophy size={20} />
                Рейтинг квиза
              </h2>
              {!leaderboard.length ? (
                <p>Здесь появятся баллы участников после первых ответов.</p>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Топ-10</th>
                      <th>Верно</th>
                      <th>Баллы</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaderboard.map((entry, i) => (
                      <tr key={entry.audienceId}>
                        <td>
                          {i + 1}. {entry.name}
                        </td>
                        <td>{entry.correctCount}</td>
                        <td>{entry.score}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          )
        )}
        <section>
          <h2>Вопросы из зала</h2>
          {!qa.length && <p>Пока никто не задал вопрос.</p>}
          {visible.map(renderQuestion)}
          {!!hidden.length && <details><summary>Скрытые вопросы ({hidden.length})</summary>{hidden.map(renderQuestion)}</details>}
        </section>
        <section>
          <h2>Реакции</h2>
          {!reactions.totalSent ? <p>Участники пока не отправляли реакции.</p> :
            <div className="rep-actions">{Object.entries(reactions.byEmoji ?? {}).map(([emoji,count])=>
              <span key={emoji}>{emoji} {count}</span>)}</div>}
        </section>
        <p>Файлы CSV и JSON включают имена участников и скрытые вопросы.</p>
      </div>
    </div>
  </>;
}

export default function ResultsView() {
  const {deckId=""} = useParams();
  const { teamMode } = useTeam();
  const [search] = useSearchParams();
  const headers: Record<string, string> = {};
  if (!teamMode) {
    const key = search.get("key")?.trim();
    const pin = readPin();
    if (key) headers["x-director-key"] = key;
    if (pin) headers["x-director-pin"] = pin;
    try {
      const login = localStorage.getItem("annual_user_login")?.trim();
      if (login) headers["x-user-login"] = login;
    } catch { /* Local storage may be disabled. */ }
  }
  const id = encodeURIComponent(deckId);
  const url = "/api/decks/"+id+"/export/";
  const [report,setReport] = useState<Report>();
  const [error,setError] = useState("");
  const [attempt,setAttempt] = useState(0);
  const [busy,setBusy] = useState(true);
  const [resetDeck,setResetDeck] = useState("");
  useEffect(()=>{
    const controller = new AbortController();
    async function get(path:string) {
      const response = await fetch(path,{cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Не удалось загрузить результаты.");
      return json;
    }
    setBusy(true);
    setError("");
    get(url+"json")
      .then(data=>{if (!controller.signal.aborted) setReport(data);})
      .catch(e=>{if (!controller.signal.aborted) setError(e instanceof Error && e.name==="Error" ? e.message : "Проверьте соединение и обновите результаты.");})
      .finally(()=>{if (!controller.signal.aborted) setBusy(false);});
    return ()=>controller.abort();
  },[url,attempt]);
  const current = report?.deckId === deckId ? report : undefined;
  return <main className="dc report">
    <header className="dc-head">
      <Link className="dc-home" to="/" title="На главную"><Logo compact/></Link>
      <Link to="/studio" className="dc-btn"><ArrowLeft/>В Studio</Link>
      <Link className="dc-btn" to={"/director/"+id}>Пульт ведущего</Link>
    </header>
    <div className="rep-body">
      <div className="dc-row">
        <div><small>Результаты</small><h1>{current?.title || "Результаты презентации"}</h1></div>
        <div className="rep-actions">
          <button className="dc-btn" disabled={busy} onClick={()=>{setResetDeck("");setAttempt(a=>a+1);}}><RefreshCw/>{busy?"Загрузка…":"Обновить"}</button>
          {current && <><a className="dc-btn" href={url+"csv"} download><Download/>CSV</a>
            <a className="dc-btn" href={url+"json"} download><Download/>JSON</a></>}
          {current && (teamMode || Object.keys(headers).length > 0) && <ResetParticipation key={deckId} deckId={deckId}
            title={current.title} headers={headers} className="dc-btn" onReset={() => {
              setResetDeck(deckId); setReport(undefined); setAttempt(a=>a+1);
            }}/>}
        </div>
      </div>
      {error && <p role="alert">{error}</p>}
      {resetDeck === deckId && <p role="status">Данные аудитории сброшены.</p>}
      {current && <>
        <p>Данные всех показов этой презентации. При сбросе раунда его ответы и баллы удаляются.</p>
        <Summary data={current}/>
      </>}
    </div>
  </main>;
}

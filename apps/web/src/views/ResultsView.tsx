import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Download, RefreshCw, Trophy } from "lucide-react";
import type { LeaderboardEntry, QaQuestion, QuizGroupLeaderboard } from "@annual/shared";
import { Logo } from "../team/Logo";
import { useTeam } from "../team/api";
import { readPin } from "../interactive/useRoom";
import { ResetParticipation } from "../components/ResetParticipation";
import { ShowReport, date, sheets, type Show } from "../analytics/ShowReport";
import { workbook, type Sheet } from "../analytics/workbook";
import "../interactive/director.css";
import "../interactive/results.css";

type Option = { label:string; votes:number };
type Question = { id:string; question:string };
type Report = {
  title:string; deckId:string;
  shows?:Show[];
  polls: (Question & {
    pollMode?: "choice" | "rating" | "wordcloud" | "scale" | "guess" | "wheel";
    targetNumber?:number; winnerGuess?:number; winnerName?:string;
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

function pollTitle(p:Report['polls'][number]) {
  const label={rating:'Оценка 1–5',scale:'Шкала 1–10',guess:'Угадай число',wheel:'Колесо фортуны',wordcloud:'Облако слов',choice:'Опрос'}[p.pollMode??'choice'];
  return [label,`Ответов ${p.totalVotes}`,p.averageRating!==undefined?`Среднее ${p.averageRating.toFixed(2)}`:'',
    p.targetNumber!==undefined?`Загадано ${p.targetNumber}`:'',p.winnerGuess!==undefined?`Ответ победителя ${p.winnerGuess}`:'',
    p.winnerName?'Победитель выбран':''].filter(Boolean).join(' · ');
}
function totals(r:Report):Sheet[] {
  return [
    {name:'Все показы',rows:[[r.title,'Всего'],['Голоса',r.polls.reduce((n,p)=>n+p.totalVotes,0)],['Ответы',r.quiz.quizzes.reduce((n,q)=>n+q.totalAnswers,0)],['Реакции',r.reactions.totalSent],...Object.entries(r.reactions.byEmoji).map(([k,v])=>[k,v??0])]},
    {name:'Опросы и игры',rows:[['Вопрос','Результат','Ответов'],...r.polls.map(p=>[p.question,pollTitle(p),p.totalVotes])]},
    {name:'Распределение',rows:[['Вопрос','Вариант','Голоса'],...r.polls.flatMap(p=>p.pollMode==='wordcloud'?(p.words??[]).map(w=>[p.question,w.word,w.count]):p.options.map(o=>[p.question,o.label,o.votes]))]},
    {name:'Квизы',rows:[['Вопрос','Вариант','Ответов','Правильный'],...r.quiz.quizzes.flatMap(q=>q.options.map((o,i)=>[q.question,o,q.counts[i]??0,q.correctIndex===i?'Да':'Нет']))]},
    {name:'Рейтинг',rows:[['Место','Верно','Баллы'],...r.quiz.leaderboard.map((q,i)=>[i+1,q.correctCount,q.score])]},
    {name:'Вопросы',rows:[['Вопрос','Голоса','Статус'],...r.qa.filter(q=>!q.hidden).sort((a,b)=>b.upvotes-a.upvotes).map(q=>[q.text,q.upvotes,q.answered?'Есть ответ':'Без ответа'])]}
  ];
}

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
      <small><span className="rep-private">{q.author} · </span>{q.answered?"Есть ответ":"Без ответа"} · Голосов {q.upvotes}</small>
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
          <small>{pollTitle(p)} {p.winnerName && <span className="rep-private">· {p.winnerName}</span>}</small>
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
                          {i + 1}. <span className="rep-private">{entry.name}</span>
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
                          {i + 1}. <span className="rep-private">{entry.name}</span>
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
        <p className="rep-private">Файлы CSV и JSON включают имена участников и скрытые вопросы.</p>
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
  const [selected,select] = useState("all");
  const auth=JSON.stringify(headers);
  useEffect(()=>{
    const controller = new AbortController();
    async function get(path:string) {
      const response = await fetch(path,{headers:JSON.parse(auth),cache:"no-store",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(15000)])});
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Не удалось загрузить результаты.");
      return json;
    }
    setBusy(true);
    setError("");
    get(url+"json")
      .then(data=>{if (!controller.signal.aborted) setReport(data);})
      .catch(e=>{if (!controller.signal.aborted) {setReport(undefined);setError(e instanceof Error && e.name==="Error" ? e.message : "Проверьте соединение и обновите результаты.");}})
      .finally(()=>{if (!controller.signal.aborted) setBusy(false);});
    return ()=>controller.abort();
  },[url,attempt,auth]);
  const current = report?.deckId === deckId ? report : undefined;
  const show=selected==='all'?undefined:current?.shows?.find(s=>String(s.started)===selected)??current?.shows?.[0];
  async function excel(data:Report) {
    try {
      const blob=await workbook(show?sheets(show,data.title):totals(data));
      const a=document.createElement('a');
      a.href=URL.createObjectURL(blob); a.download=`CoreStudio-${show?.started??'all'}.xlsx`; a.click();
      setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    } catch {setError('Не удалось создать файл Excel.');}
  }
  function print() {
    const url=location.href;
    history.replaceState(history.state,'',location.pathname);
    try {window.print();} finally {history.replaceState(history.state,'',url);}
  }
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
          {current?.shows && <><button className="dc-btn" onClick={print}>Печать / PDF</button>
            <button className="dc-btn" onClick={()=>void excel(current)}><Download/>Excel</button></>}
          {current && !show && <><a className="dc-btn" href={url+"csv"} download><Download/>CSV</a>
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
        {!!current.shows?.length && <label className="rep-picker">Отчёт <select value={show?.started??'all'} onChange={e=>select(e.target.value)}>
          {current.shows.map(s=><option key={s.started} value={s.started}>{date(s.started)} {s.ended?'':' · В эфире'}</option>)}
          <option value="all">Все показы · итоги интерактивов</option>
        </select></label>}
        {show?<ShowReport show={show}/>:<>
          <p>Данные всех показов этой презентации. При сбросе раунда его ответы и баллы удаляются.</p>
          <Summary data={current}/>
        </>}
      </>}
    </div>
  </main>;
}

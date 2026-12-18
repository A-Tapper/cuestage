import { useEffect, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { getSlideMaxStep } from "@annual/shared";
import {
  BarChart3, ChevronLeft, ChevronRight, Copy, ExternalLink, EyeOff, MessageCircle, Monitor, Pencil, QrCode,
  Radio, RefreshCw, Settings2, Square, StickyNote, Type, Users, X
} from "lucide-react";
import { getSocket } from "../app/socketClient";
import { DirectorDialog } from "../interactive/DirectorDialog";
import { DirectorSettings } from "../interactive/DirectorSettings";
import { Filmstrip, slideTitle } from "../interactive/Filmstrip";
import { ShowScreen } from "../interactive/ShowScreen";
import { audienceLink, needsLocalViewer } from "../interactive/audienceLink";
import { readPin, savePin, useRoom } from "../interactive/useRoom";
import { QaDirectorControls } from "../interactive/modules/qa/QaDirectorControls";
import { renderDirectorInteractiveControls } from "../interactive/registry";
import { Logo } from "../team/Logo";
import { useTeam } from "../team/api";
import "../interactive/director.css";

function elapsed(start:number) {
  const seconds = Math.max(0,Math.floor((Date.now()-start)/1000));
  return [Math.floor(seconds/3600), Math.floor(seconds/60)%60,seconds%60]
    .slice(seconds>=3600?0:1).map(n=>String(n).padStart(2,"0")).join(":");
}
function Clock({start}:{start:number}) {
  const [time,setTime] = useState(()=>elapsed(start));
  useEffect(()=>{
    const id = window.setInterval(()=>setTime(elapsed(start)),1000);
    return ()=>window.clearInterval(id);
  },[start]);
  return <time>{time}</time>;
}
function legacyLogin() {
  try { return localStorage.getItem("annual_user_login")?.trim() || ""; } catch { return ""; }
}

export function DirectorView() {
  const {deckId} = useParams<{deckId?:string}>();
  const [search] = useSearchParams();
  const directorKey = search.get("key")?.trim() || undefined;
  const {user,teamMode} = useTeam();
  const login = user?.login || (!teamMode ? legacyLogin() : "") || undefined;
  const [input,setInput] = useState("");
  const [pin,setPin] = useState(()=>teamMode?"":readPin());
  const credentials = Boolean(login || directorKey || pin);
  const {deck,snapshot,ready,retry,phase,error,notice} = useRoom({role:"director",deckId,login,directorKey,pin},credentials);
  const [tab,setTab] = useState<"notes"|"qa"|"settings">("notes");
  const [large,setLarge] = useState(false);
  const [safe,setSafe] = useState(false);
  const [modal,setModal] = useState<"invite"|"stop"|null>(null);
  const [copy,setCopy] = useState("");
  const [stopped,setStopped] = useState(false);
  const [busy,setBusy] = useState(false);
  const [failure,setFailure] = useState("");
  const headers:Record<string,string> = {};
  if (!teamMode && login) headers["x-user-login"] = login;
  if (pin) headers["x-director-pin"] = pin;
  if (directorKey) headers["x-director-key"] = directorKey;
  const index = snapshot?.currentSlideIndex ?? 0;
  const current = deck?.slides[index];
  const max = getSlideMaxStep(current);
  const step = snapshot?.currentStepIndex ?? 0;
  const first = index===0 && step===0;
  const last = index+1===(deck?.slides.length ?? 0) && step>=max;
  const live = snapshot?.broadcastLive === true;
  const intro = !snapshot?.curtainOpen;

  useEffect(()=>{
    if (!live && modal==="stop") setModal(null);
  },[live, modal]);

  useEffect(()=>{
    if (!ready) return;
    const onKey = (event:KeyboardEvent)=>{
      const target = event.target as HTMLElement;
      if (event.defaultPrevented || event.repeat || event.altKey || event.metaKey || event.ctrlKey ||
        target?.closest("input,textarea,select,[contenteditable=true],dialog") || document.querySelector("dialog[open]")) return;
      if (event.code==="Space" && target?.closest("a,button")) return;
      const socket = getSocket();
      if (!socket?.connected) return;
      if (["ArrowRight","Space","PageDown"].includes(event.code)) {
        event.preventDefault();
        if (intro) socket.emit("curtain:setOpen",{open:true});
        else if (!last) socket.emit("step:next");
      } else if (event.code==="ArrowLeft" || event.code==="PageUp") {
        event.preventDefault();
        if (!first) socket.emit("step:prev");
      }
    };
    window.addEventListener("keydown",onKey);
    return ()=>window.removeEventListener("keydown",onKey);
  },[ready,first,last,intro]);

  async function broadcast(action:"start"|"stop") {
    if (!deckId || busy || !ready) return;
    setFailure("");
    setBusy(true);
    try {
      const res = await fetch("/api/studio/decks/"+encodeURIComponent(deckId)+"/broadcast/"+action,
        {method:"POST",headers,signal:AbortSignal.timeout(12000)});
      const data = await res.json();
      if (!res.ok || !data.broadcast) setFailure(data.error || "Не удалось изменить статус вещания.");
      else { setStopped(action==="stop"); setModal(null); }
    } catch {
      setFailure("Не удалось проверить статус вещания. Подключитесь снова.");
    } finally { setBusy(false); }
  }

  if (!deckId) return <Navigate to="/studio" replace/>;
  if (!credentials || !deck || !snapshot || phase==="denied" || !current) {
    const needPin = !teamMode && (!credentials || phase==="denied");
    return <main className="show-gate"><div>
      <Logo/>
      <h1>Пульт ведущего</h1>
      {needPin ? <form onSubmit={event=>{
        event.preventDefault();
        if (!input.trim()) return;
        savePin(input.trim());
        setPin(input.trim());
        retry();
      }}>
        <p>{phase==="denied" ? error : "Введите PIN ведущего."}</p>
        <input autoFocus value={input} aria-label="PIN ведущего" placeholder="PIN" type="password" onChange={e=>setInput(e.target.value)}/>
        <button disabled={!input.trim()}>Открыть пульт</button>
      </form> : <>
        <p role="status">{phase==="denied" ? error || "Нет доступа к презентации." : phase==="offline" ? "Связь прервалась. Подключаемся снова."
          : deck && snapshot && !current ? "В презентации нет слайдов. Добавьте слайд в Studio." : "Сверяем слайды с сервером…"}</p>
        {phase!=="connecting" && <button onClick={retry}><RefreshCw size={17}/>Подключиться снова</button>}
      </>}
      <Link to="/studio">Вернуться в Studio</Link>
    </div></main>;
  }

  const next = deck.slides[index+1];
  const product = deck.products.find(p=>p.id===current.productId);
  const url = audienceLink(deck);
  const urlLocal = needsLocalViewer(url);
  const {interactive} = snapshot;
  const waiting = interactive.qa.filter(q=>!q.hidden && !q.answered).length;
  const round = renderDirectorInteractiveControls(current,deck,interactive);
  // Changing slides does not close a running poll or quiz.
  const openSlide = deck.slides.findIndex(slide => {
    if (slide.layout !== "interactive") return false;
    const {interactiveId,interactiveType} = slide.data;
    if (interactiveType === "quiz-results") return false;
    return (interactiveType==="quiz" ? interactive.quizzes : interactive.polls)[interactiveId]?.phase === "open";
  });
  const jump = (slideIndex:number)=>{
    const socket = getSocket();
    if (!ready || !socket?.connected) return;
    socket.emit("slide:goto",{slideIndex});
  };
  const toggleIntro = ()=> {
    const socket = getSocket();
    if (ready && socket?.connected) socket.emit("curtain:setOpen",{open:intro});
  };
  const resultsPath = "/results/" + encodeURIComponent(deckId);
  const stagePath = "/stage/" + encodeURIComponent(deckId);
  const editPath = "/studio/" + encodeURIComponent(deckId);
  return <main className="dc" onClick={event=>{
    if (event.detail>0) (event.target as HTMLElement).closest("button")?.blur();
  }}>
    <header className="dc-head">
      <Link className="dc-home" to="/studio" title="В Studio"><Logo compact/></Link>
      <div className="dc-title">
        <h1 title={deck.title}>{deck.title}</h1>
        <Link to={editPath} target="_blank" rel="noreferrer"><Pencil size={13}/>Открыть в Studio</Link>
      </div>
      <div className="dc-status" data-live={ready && live}><i/>{!ready?"Нет связи":live?"В эфире":"Репетиция"}
        {ready && live && !!snapshot.broadcastStartedAt && <Clock start={snapshot.broadcastStartedAt}/>}
      </div>
      <button className="dc-btn dc-invite" aria-label={"Пригласить зрителей. В зале " + snapshot.audienceCount} onClick={()=>{setCopy(""); setModal("invite");}}>
        <Users/>{snapshot.audienceCount}<span>{urlLocal?"Зрители":"Пригласить"}</span>{!urlLocal && <QrCode/>}
      </button>
      <Link className="dc-btn dc-report" aria-label="Результаты" title="Результаты" to={resultsPath} target="_blank" rel="noreferrer"><BarChart3/><span>Результаты</span></Link>
      <a className="dc-btn" aria-label="Открыть экран" href={stagePath} target="_blank" rel="noreferrer" title="Открыть экран"><Monitor/><span>Открыть экран</span></a>
      <button className={"dc-btn dc-air "+(live?"dc-stop":"dc-primary")} disabled={!ready || busy}
        onClick={()=>{setFailure(""); if (live) setModal("stop"); else void broadcast("start");}}>
        {live?<Square/>:<Radio/>}{busy?"Подождите…":live?"Остановить вещание":"Начать вещание"}
      </button>
    </header>
    {(!ready || failure || notice) && !modal && <div className="dc-alert" role="alert">
      {!ready ? "Нет связи. Переключение слайдов приостановлено." : failure || notice?.message}
      {(!ready || failure) && <button className="dc-btn" onClick={()=>{setFailure(""); retry();}}>Подключиться снова</button>}
    </div>}
    {stopped && !live && <div role="status" className="dc-ended">
      Вещание завершено <Link to={resultsPath}>Посмотреть результаты</Link>
      <button className="dc-btn dc-icon" aria-label="Закрыть уведомление" onClick={()=>setStopped(false)}><X/></button>
    </div>}
    <fieldset className="dc-work" disabled={!ready}>
      <section className="dc-main">
        <div className="dc-monitor">
          <div className="dc-row dc-caption">
            <strong>{intro?"На экране заставка":live?"На экране":"Предпросмотр"}</strong>
            {interactive.featuredQaId && <button className="dc-btn" onClick={()=>getSocket()?.emit("qa:feature",{questionId:null})}><X/>Убрать вопрос</button>}
            {intro
              ? <button className="dc-btn" onClick={()=>setTab("settings")}><Settings2/>Настроить заставку</button>
              : <button className="dc-btn" onClick={toggleIntro}><EyeOff/>Показать заставку</button>}
          </div>
          <div className="dc-screen"><ShowScreen deck={deck} snapshot={snapshot} safe={safe}/></div>
          <div className="dc-controls">
            <button className="dc-btn" disabled={first} onClick={()=>getSocket()?.emit("step:prev")}><ChevronLeft/>Назад</button>
            <div aria-live="polite"><strong>Слайд {index+1} из {deck.slides.length}</strong>
              {max>0 && <span>Шаг {step+1} из {max+1}</span>}
            </div>
            <button className="dc-btn dc-primary" disabled={!intro && last} onClick={()=>intro ? toggleIntro() : getSocket()?.emit("step:next")}>
              {intro?"Показать":step<max?"Далее":last?"Конец":"Вперёд"}<ChevronRight/>
            </button>
          </div>
        </div>
        <Filmstrip deck={deck} snapshot={snapshot} jump={jump}/>
      </section>
      <aside className="dc-aside">
        {openSlide >= 0 && openSlide !== index && <section className="dc-round">
          <div><strong>Идёт голосование</strong><span>Слайд {openSlide+1}</span></div>
          <div><button className="dc-btn" onClick={()=>jump(openSlide)}>Вернуться к голосованию</button></div>
        </section>}
        {round}
        <nav aria-label="Панель ведущего">
          <button aria-pressed={tab==="notes"} onClick={()=>setTab("notes")}><StickyNote/>Заметки</button>
          <button aria-pressed={tab==="qa"} onClick={()=>setTab("qa")}><MessageCircle/>Вопросы{waiting>0 && <b>{waiting}</b>}</button>
          <button aria-label="Настройки" title="Настройки" aria-pressed={tab==="settings"} onClick={()=>setTab("settings")}><Settings2/></button>
        </nav>
        <section key={current.id} className="dc-pane dc-notes" hidden={tab!=="notes"}>
          <div className="dc-row"><span>{product?.name || "Текущий слайд"}</span>
            <button className="dc-btn dc-icon" title="Увеличить заметки" aria-pressed={large} onClick={()=>setLarge(!large)}><Type/></button>
          </div>
          <div key={current.id}>
            <h2>{slideTitle(current,deck)}</h2>
            {current.speakerNotes?.trim() ? <p data-large={large}>{current.speakerNotes}</p> :
              <div className="dc-placeholder">К этому слайду нет заметок.
                <Link to={editPath} target="_blank" rel="noreferrer">Добавить в Studio</Link>
              </div>}
          </div>
          <section>
            <span>{next?"Следующий слайд":"Последний слайд"}</span>
            {next && <>
              <h3>{slideTitle(next,deck)}</h3>
              {next.speakerNotes?.trim() && <p data-large={large}>{next.speakerNotes}</p>}
            </>}
          </section>
          {urlLocal && <div className="dc-demo">
            <strong>Демо на этом компьютере</strong>
            {live ? <>
              <p>Откройте зал в отдельной вкладке, чтобы ответить на вопрос или отправить реакцию.</p>
              <a className="dc-btn" href={url} target="_blank" rel="noreferrer">Открыть как зритель<ExternalLink/></a>
            </> : <p>Начните вещание, чтобы открыть зал в отдельной вкладке и проверить голосование.</p>}
          </div>}
          <div className="dc-tips">Листайте стрелками <kbd>←</kbd><kbd>→</kbd> или пробелом</div>
        </section>
        <section className="dc-pane" hidden={tab!=="qa"}><QaDirectorControls questions={interactive.qa} products={deck.products}/></section>
        <section className="dc-pane" hidden={tab!=="settings"}>
          <DirectorSettings deck={deck} snapshot={snapshot} headers={headers} safe={safe} toggleSafe={()=>setSafe(!safe)}/>
        </section>
      </aside>
    </fieldset>
    {modal==="invite" && <DirectorDialog title="Ссылка для зрителей" close={()=>setModal(null)}>
      <p>{urlLocal ? "Проверьте, как выглядит эфир со стороны участника." : live ? "Покажите QR-код или отправьте ссылку в чат встречи." : "Можно разослать приглашения сейчас. Зал откроется, когда вы начнёте вещание."}</p>
      {!urlLocal && <QRCodeSVG value={url} size={200} level="M" fgColor="#211d31" title="Войти в зал"/>}
      {urlLocal && live && <a className="dc-btn dc-primary" href={url} target="_blank" rel="noreferrer">Открыть как зритель<ExternalLink/></a>}
      {urlLocal && !live && <p>Начните вещание, чтобы войти в зал в отдельной вкладке.</p>}
      {urlLocal && <p className="dc-warning">Локальный адрес откроется только на этом компьютере. Для входа с телефона нужен доступный зрителям адрес сервера.</p>}
      <input aria-label="Ссылка для зрителей" readOnly value={url} onFocus={e=>e.target.select()}/>
      <button className={urlLocal?"dc-btn":"dc-btn dc-primary"} onClick={async()=>{
        try { await navigator.clipboard.writeText(url); setCopy("Ссылка скопирована"); }
        catch { setCopy("Выделите ссылку выше и скопируйте её."); }
      }}><Copy/>Скопировать ссылку</button>
      {copy && <p role="status">{copy}</p>}
      {live && !urlLocal && <a className="dc-btn" href={url} target="_blank" rel="noreferrer">Открыть как зритель</a>}
    </DirectorDialog>}
    {modal==="stop" && live && <DirectorDialog title="Остановить вещание?" close={()=>setModal(null)}>
      <p>Зрители отключатся от эфира. Ответы и вопросы сохранятся в результатах.</p>
      {(failure || !ready) && <p role="alert">{failure || "Ждём подключения к серверу."}</p>}
      <footer><button className="dc-btn" onClick={()=>setModal(null)}>Отмена</button>
        <button className="dc-btn dc-danger" disabled={busy || !ready} onClick={()=>void broadcast("stop")}>Остановить вещание</button>
      </footer>
    </DirectorDialog>}
  </main>;
}

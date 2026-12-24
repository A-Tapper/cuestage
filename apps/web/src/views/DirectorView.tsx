import { useEffect, useMemo, useState } from "react";
import { useDirectorPreferences } from "../interactive/DirectorPreferences";
import { StageLauncher } from "../components/StageLauncher";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import { checkPresentation, getSlideMaxStep } from "@annual/shared";
import {
  AArrowUp, AudioLines, BarChart3, ChevronLeft, ChevronRight, Copy, ExternalLink, Image, MessageCircle,
  Monitor, MonitorOff, MousePointer2, Pause, Pencil, Play, QrCode,
  Radio, RefreshCw, RotateCcw, Settings2, Square, StickyNote, Users, X, TreePine
} from "lucide-react";
import { getSocket } from "../app/socketClient";
import { Diagnostics } from "../diagnostics/Diagnostics";
import { DirectorDialog } from "../interactive/DirectorDialog";
import { DirectorSettings } from "../interactive/DirectorSettings";
import { Filmstrip, slideTitle } from "../interactive/Filmstrip";
import { ShowScreen } from "../interactive/ShowScreen";
import { WinterPanel } from "../winter/Winter";
import { audienceLink, needsLocalViewer } from "../interactive/audienceLink";
import { readPin, savePin, useRoom } from "../interactive/useRoom";
import { QaDirectorControls } from "../interactive/modules/qa/QaDirectorControls";
import { Soundboard } from "../interactive/modules/sounds/Soundboard";
import { renderDirectorInteractiveControls } from "../interactive/registry";
import { StageCanvas } from "../design-system/StageCanvas";
import { SlideRenderer } from "../slides/SlideRenderer";
import { isVideoMediaUrl } from "../slides/layouts/StyledMedia";
import { DirectorPreflight } from "../preload/Preflight";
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
  const {deck,snapshot,ready,retry,phase,error,notice,recovery} = useRoom({role:"director",deckId,login,directorKey,pin},credentials);
  const [tab,setTab] = useState<"notes"|"qa"|"sounds"|"settings"|"winter">("notes");
  const [large,setLarge] = useState(false);
  const [safe,setSafe] = useState(false);
  const [laserMode,setLaserMode] = useState(false);
  const [slotRunning,setSlotRunning] = useState(false);
  const [slotRemaining,setSlotRemaining] = useState(480);
  const [modal,setModal] = useState<"diagnostics"|"invite"|"stop"|"shortcuts"|"jump"|"next"|null>(null);
  const {keys, contrast, toggle, settings} = useDirectorPreferences();
  const issues = useMemo(()=>deck ? checkPresentation(deck) : [],[deck]);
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
  const winterOpen = !!snapshot?.winter && snapshot.winter.scene !== "off";
  const questionsOpen = winterOpen || (!!snapshot?.interactive.qaScreenOpen && snapshot.curtainOpen);
  const first = !questionsOpen && index===0 && step===0;
  const last = !questionsOpen && index+1===(deck?.slides.length ?? 0) && step>=max;
  const live = snapshot?.broadcastLive === true;
  const intro = !snapshot?.curtainOpen;
  const blackout = Boolean(snapshot?.blackout);
  const qrOverlayOpen = Boolean(snapshot?.qrOverlayOpen);
  const currentProduct = current?.productId ? deck?.products.find(p => p.id === current.productId) : undefined;
  const productDuration = currentProduct?.slotDurationSec ?? 480;
  const slideHasVideo = Boolean(
    current &&
      ((current.layout === "sandbox" && current.data.mode === "video" && current.data.mediaUrl) ||
        (current.layout === "canvas" &&
          ((current.data.backgroundMode === "video" && current.data.backgroundVideoUrl) ||
            current.data.elements?.some(e => e?.type === "video" && !e.hidden && e.mediaUrl))) ||
        (current.layout === "media" && isVideoMediaUrl(current.data.imageUrl)))
  );

  useEffect(() => {
    setSlotRemaining(productDuration);
    setSlotRunning(false);
  }, [currentProduct?.id, productDuration]);

  useEffect(() => {
    if (!slotRunning || !ready) return;
    const id = window.setInterval(() => setSlotRemaining(n => n - 1), 1000);
    return () => window.clearInterval(id);
  }, [slotRunning, ready]);

  useEffect(()=>{
    if (!live && modal==="stop") setModal(null);
  },[live, modal]);

  useEffect(()=>{
    if (!ready) return;
    const onKey = (event:KeyboardEvent)=>{
      const target = event.target as HTMLElement;
      if (event.defaultPrevented || event.repeat || event.altKey || event.metaKey || event.ctrlKey ||
        (target instanceof Element && target.closest("input,textarea,select,[contenteditable=true],dialog")) || document.querySelector("dialog[open]")) return;
      if (event.code==="Space" && target instanceof Element && target.closest("a,button")) return;
      const socket = getSocket();
      if (!socket?.connected) return;
      if (["ArrowRight","Space","PageDown","Key"+keys.next].includes(event.code)) {
        event.preventDefault();
        if (intro) socket.emit("curtain:setOpen",{open:true});
        else if (!last) socket.emit("step:next");
      } else if (event.code==="ArrowLeft" || event.code==="PageUp" || event.code==="Key"+keys.prev) {
        event.preventDefault();
        if (!first) socket.emit("step:prev");
      } else if (event.code === "Key"+keys.jump) {
        event.preventDefault();
        setModal("jump");
      } else if (event.code === "Key"+keys.pause) {
        event.preventDefault();
        socket.emit("stage:setBlackout", { enabled: !blackout });
      } else if (event.code === "Key"+keys.qr) {
        event.preventDefault();
        socket.emit("stage:setQrOverlay", { open: !qrOverlayOpen });
      } else if (event.code === "Key"+keys.laser) {
        event.preventDefault();
        setLaserMode(v => {
          if (v) socket.emit("stage:laser", { x: 0, y: 0, active: false });
          return !v;
        });
      } else if (event.key === "?") {
        event.preventDefault();
        setModal("shortcuts");
      }
    };
    window.addEventListener("keydown",onKey);
    return ()=>window.removeEventListener("keydown",onKey);
  },[ready,first,last,intro,blackout,qrOverlayOpen,keys]);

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
  const nextProblem = next && issues.find(i=>i.slideId===next.id);
  const nextType = next?.layout === "interactive" ? next.data.interactiveType : undefined;
  const nextPhase = next?.layout === "interactive" && nextType !== "quiz-results" ?
    (nextType==="quiz"?snapshot.interactive.quizzes:snapshot.interactive.polls)[next.data.interactiveId]?.phase : undefined;
  const product = deck.products.find(p=>p.id===current.productId);
  const url = audienceLink(deck);
  const urlLocal = needsLocalViewer(url);
  const {interactive} = snapshot;
  const alert = (!ready || failure || notice) && !modal;
  const waiting = interactive.qa.filter(q=>!q.hidden && !q.answered).length;
  const round = renderDirectorInteractiveControls(current,deck,interactive);
  // Changing slides does not close a running poll or quiz.
  const openSlide = deck.slides.findIndex(slide => {
    if (slide.layout !== "interactive") return false;
    const {interactiveId,interactiveType} = slide.data;
    if (interactiveType === "quiz-results") return false;
    return (interactiveType==="quiz" ? interactive.quizzes : interactive.polls)[interactiveId]?.phase === "open";
  });
  const openElsewhere = openSlide >= 0 && openSlide !== index;
  const jump = (slideIndex:number)=>{
    const socket = getSocket();
    if (!ready || !socket?.connected) return;
    socket.emit("slide:goto",{slideIndex});
  };
  const toggleIntro = ()=> {
    const socket = getSocket();
    if (ready && socket?.connected) socket.emit("curtain:setOpen",{open:intro});
  };
  const resultsPath = "/results/" + encodeURIComponent(deckId)
    + (!teamMode && directorKey ? "?key=" + encodeURIComponent(directorKey) : "");
  const editPath = "/studio/" + encodeURIComponent(deckId);
  return <main className="dc" data-contrast={contrast} onClick={event=>{
    if (event.detail>0) (event.target as HTMLElement).closest("button")?.blur();
  }}>
    <header className="dc-head">
      <Link className="dc-home" to="/studio" title="В Studio"><Logo compact/></Link>
      <div className="dc-title">
        <h1 title={deck.title}>{deck.title}</h1>
        <Link to={editPath} target="_blank" rel="noreferrer"><Pencil size={13}/>Открыть в Studio</Link>
      </div>
      <button className="dc-status" data-live={ready && live} title="Диагностика эфира" aria-haspopup="dialog"
        style={{background:"transparent",border:0,padding:0,minHeight:36,textDecoration:"underline dotted",textUnderlineOffset:4}}
        onClick={()=>setModal("diagnostics")}><i/>{!ready?"Нет связи":live?"В эфире":"Репетиция"}
        {ready && live && !!snapshot.broadcastStartedAt && <Clock start={snapshot.broadcastStartedAt}/>}
      </button>
      <DirectorPreflight key={deckId} deck={deck} index={index} ready={ready}/>
      <button className="dc-btn dc-invite" aria-label={"Пригласить зрителей. В зале " + snapshot.audienceCount} onClick={()=>{setCopy(""); setModal("invite");}}>
        <Users/>{snapshot.audienceCount}<span>Пригласить</span>{!urlLocal && <QrCode/>}
      </button>
      <Link className="dc-btn dc-report" aria-label="Результаты" title="Результаты" to={resultsPath} target="_blank" rel="noreferrer"><BarChart3/><span>Результаты</span></Link>
      <StageLauncher deckId={deckId} mode="console"/>
      <button className={"dc-btn dc-air "+(live?"dc-stop":"dc-primary")} disabled={!ready || busy}
        onClick={()=>{setFailure(""); if (live) setModal("stop"); else void broadcast("start");}}>
        {live?<Square/>:<Radio/>}{busy?"Подождите…":live?"Остановить вещание":"Начать вещание"}
      </button>
    </header>
    <div className="dc-toasts">
      {alert && <div className="dc-alert" role="alert">
        {!ready ? "Нет связи. Переключение слайдов приостановлено." : failure || notice?.message}
        {(!ready || failure) && <button className="dc-btn" onClick={()=>{setFailure(""); retry();}}>Подключиться снова</button>}
      </div>}
      {/* One message at a time: two would cover «Назад». */}
      {stopped && !live && !alert && <div role="status" className="dc-ended">
        Вещание завершено <Link to={resultsPath}>Посмотреть результаты</Link>
        <button className="dc-btn dc-icon dc-quiet" aria-label="Закрыть уведомление" title="Закрыть" onClick={()=>setStopped(false)}><X/></button>
      </div>}
    </div>
    <fieldset className="dc-work" disabled={!ready}>
      <section className="dc-main">
        <div className="dc-monitor">
          <div className="dc-row dc-caption">
            <strong>{blackout ? "Чёрный экран" : intro?"Заставка":interactive.qaScreenOpen?"Вопросы из зала":live?"На экране":"Предпросмотр"}</strong>
            {/* Occasional actions grow to the left; the tools at the right edge never move. */}
            {intro ? <button className="dc-btn" aria-label="Настроить заставку" title="Настроить заставку" onClick={()=>setTab("settings")}><Settings2/>Настроить</button>
              : interactive.featuredQaId && <button className="dc-btn" title="Убрать вопрос"
                onClick={()=>getSocket()?.emit("qa:feature",{questionId:null})}><X/>Убрать вопрос</button>}
            {slideHasVideo && !winterOpen && <div className="dc-stage-tools" role="toolbar" aria-label="Видео на слайде">
              <span aria-hidden="true">Видео</span>
              {([["play","Пуск видео",Play],["pause","Пауза видео",Pause],["restart","Видео с начала",RotateCcw]] as const).map(([action,label,Icon])=>
                <button key={action} className="dc-btn dc-icon" aria-label={label} title={label}
                  onClick={()=>getSocket()?.emit("stage:videoCommand",{slideId:current.id,action})}><Icon/></button>)}
            </div>}
            <div className="dc-stage-tools" role="toolbar" aria-label="Инструменты экрана">
              <button
                className="dc-btn"
                aria-pressed={laserMode}
                title={`Лазерная указка (${keys.laser})`}
                onClick={() => {
                  setLaserMode(v => {
                    if (v) getSocket()?.emit("stage:laser", { x: 0, y: 0, active: false });
                    return !v;
                  });
                }}
              >
                <MousePointer2/>Указка
              </button>
              {!urlLocal && (
                <button
                  className="dc-btn"
                  disabled={intro}
                  aria-pressed={qrOverlayOpen}
                  title={`Показать QR-код поверх слайда (${keys.qr})`}
                  onClick={() => getSocket()?.emit("stage:setQrOverlay", { open: !qrOverlayOpen })}
                >
                  <QrCode/>QR
                </button>
              )}
              <button
                className="dc-btn"
                aria-pressed={blackout}
                title={`Чёрный экран (${keys.pause})`}
                onClick={() => getSocket()?.emit("stage:setBlackout", { enabled: !blackout })}
              >
                <MonitorOff/>Чёрный экран
              </button>
              <button className="dc-btn" aria-pressed={intro} title="Заставка" onClick={toggleIntro}><Image/>Заставка</button>
            </div>
          </div>
          <div
            className="dc-screen"
            style={laserMode ? { cursor: "crosshair" } : undefined}
            onPointerMove={(e) => {
              if (!laserMode) return;
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width <= 0 || rect.height <= 0) return;
              const x = (e.clientX - rect.left) / rect.width;
              const y = (e.clientY - rect.top) / rect.height;
              const now = Date.now();
              const prev = Number(e.currentTarget.dataset.lastLaser || "0");
              if (now - prev < 35) return;
              e.currentTarget.dataset.lastLaser = String(now);
              getSocket()?.emit("stage:laser", { x, y, active: true });
            }}
            onPointerLeave={() => {
              if (laserMode) getSocket()?.emit("stage:laser", { x: 0, y: 0, active: false });
            }}
          >
            <ShowScreen deck={deck} snapshot={snapshot} safe={safe} videoAudio={false}/>
          </div>
          <div className="dc-controls">
            <button className="dc-btn" disabled={first} onClick={()=>getSocket()?.emit("step:prev")}><ChevronLeft/>Назад</button>
            <div aria-live="polite"><button className="dc-btn dc-quiet dc-number" title={"Перейти к слайду ("+keys.jump+")"} onClick={()=>setModal("jump")}>
              <strong>Слайд {index+1} из {deck.slides.length}</strong>{max>0 && <span>Шаг {step+1} из {max+1}</span>}
            </button></div>
            <button className="dc-btn dc-primary" disabled={!intro && last} onClick={()=>intro ? toggleIntro() : getSocket()?.emit("step:next")}>
              {intro?"Показать":questionsOpen?"К слайду":step<max?"Далее":last?"Конец":"Вперёд"}<ChevronRight/>
            </button>
          </div>
        </div>
        <Filmstrip deck={deck} snapshot={snapshot} jump={jump}/>
      </section>
      <aside className="dc-aside">
        <nav aria-label="Панель ведущего">
          <button aria-pressed={tab==="notes"} onClick={()=>setTab("notes")}><StickyNote/>Заметки</button>
          <button aria-pressed={tab==="qa"} onClick={()=>setTab("qa")}><MessageCircle/>Вопросы{waiting>0 && <b>{waiting}</b>}</button>
          <button aria-pressed={tab==="sounds"} onClick={()=>setTab("sounds")}><AudioLines/>Звуки</button>
          <button aria-label="Новый год" title="Новый год" aria-pressed={tab==="winter"} onClick={()=>setTab("winter")}><TreePine/></button>
          <button aria-label="Настройки" title="Настройки" aria-pressed={tab==="settings"} onClick={()=>setTab("settings")}><Settings2/></button>
        </nav>
        {tab==="winter" && <WinterPanel snapshot={snapshot}/>}
        <section key={current.id} className="dc-pane dc-notes" hidden={tab!=="notes"}>
          <div className="dc-row">
            <span>{product?.name}</span>
            <span className="dc-timer" data-low={slotRemaining < 60} data-late={slotRemaining < 0}>
              Таймер <b>{slotRemaining < 0 ? "−" : ""}
              {String(Math.floor(Math.abs(slotRemaining) / 60)).padStart(2, "0")}:
              {String(Math.abs(slotRemaining) % 60).padStart(2, "0")}</b>
            </span>
            <button className="dc-btn dc-icon dc-quiet" title={slotRunning ? "Пауза таймера" : "Запустить таймер"} onClick={() => setSlotRunning(v => !v)}>
              {slotRunning ? <Pause/> : <Play/>}
            </button>
            <button className="dc-btn dc-icon dc-quiet" title="Сбросить таймер" onClick={() => { setSlotRunning(false); setSlotRemaining(productDuration); }}>
              <RotateCcw/>
            </button>
            <button className="dc-btn dc-icon dc-quiet dc-text-size" title="Увеличить заметки" aria-pressed={large} onClick={()=>setLarge(!large)}><AArrowUp/></button>
          </div>
          <div key={current.id}>
            <h2>{slideTitle(current,deck)}</h2>
            {current.speakerNotes?.trim() ? <p data-large={large}>{current.speakerNotes}</p> :
              <div className="dc-placeholder">К этому слайду нет заметок.
                <Link to={editPath} target="_blank" rel="noreferrer">Добавить в Studio</Link>
              </div>}
          </div>
          <section className="dc-next-section">
            <span>{next?"Следующий слайд":"Последний слайд"}</span>
            {next && (
              <>
              {nextType && <div className="dc-ready" data-warning={!!nextProblem || nextPhase==="open"} role="status">
                {nextType==="poll"?"Опрос":nextType==="quiz"?"Квиз":"Итоги квиза"} · {nextProblem?.message ||
                  (nextPhase==="open"?"Приём ответов открыт": nextPhase==="revealed"?"Итоги показаны":nextPhase==="locked"?"Ответы собраны":
                  nextType==="quiz-results"?"Таблица лидеров":nextPhase==="idle"?"Готов к запуску":"Нет данных раунда")}
              </div>}
              <div className="dc-next-card">
                <div className="dc-next-mini" aria-hidden="true" inert>
                  {next.layout !== "sandbox" ? (
                    <StageCanvas thumbnail deck={deck} snapshot={snapshot} overrideSlide={next} overrideStepIndex={0} enableCurtain={false}>
                      <SlideRenderer deck={deck} snapshot={snapshot} overrideSlide={next} overrideStepIndex={0} animate={false} />
                    </StageCanvas>
                  ) : (
                    <Monitor size={20} />
                  )}
                </div>
                <div className="dc-next-meta">
                  <h3>{slideTitle(next,deck)}</h3>
                  {next.layout !== "sandbox" && <button className="dc-btn dc-quiet dc-enlarge" onClick={()=>setModal("next")}>Увеличить превью</button>}
                  {next.speakerNotes?.trim() && <p data-large={large}>{next.speakerNotes}</p>}
                </div>
              </div>
              </>
            )}
          </section>
          {urlLocal && <div className="dc-demo">
            <strong>Демо на этом компьютере</strong>
            {live ? <>
              <p>Откройте зал в отдельной вкладке, чтобы ответить на вопрос или отправить реакцию.</p>
              <a className="dc-btn" href={url} target="_blank" rel="noreferrer">Открыть как зритель<ExternalLink/></a>
            </> : <p>Начните вещание, чтобы открыть зал в отдельной вкладке и проверить голосование.</p>}
          </div>}
          <button type="button" className="dc-tips dc-tips-btn" onClick={() => setModal("shortcuts")}>
            Клавиши <kbd>?</kbd> · Указка <kbd>{keys.laser}</kbd> · QR <kbd>{keys.qr}</kbd> · Чёрный экран <kbd>{keys.pause}</kbd>
          </button>
        </section>
        <section className="dc-pane" hidden={tab!=="qa"}><QaDirectorControls questions={interactive.qa}
          screen={!!interactive.qaScreenOpen} ticker={interactive.qaTickerEnabled !== false} products={deck.products}/></section>
        <Soundboard key={deckId} deckId={deckId} active={tab==="sounds"} connected={ready} live={live}/>
        <section className="dc-pane" hidden={tab!=="settings"}>
          <div className="dc-prefs"><button className="dc-btn" onClick={()=>setModal("shortcuts")}>Горячие клавиши</button>{toggle}</div>
          <DirectorSettings deck={deck} snapshot={snapshot} headers={headers} safe={safe} toggleSafe={()=>setSafe(!safe)}/>
        </section>
        {(openElsewhere || round) && <div className="dc-rounds">
          {openElsewhere && <section className="dc-round" aria-label="Идёт голосование">
            <div><strong>Слайд {openSlide+1}</strong><button className="dc-btn" onClick={()=>jump(openSlide)}>Вернуться к голосованию</button></div>
          </section>}
          {round}
        </div>}
      </aside>
    </fieldset>
    {modal==="diagnostics" && <DirectorDialog title="Диагностика эфира" close={()=>setModal(null)}>
      <Diagnostics ready={ready} snapshot={snapshot} recovery={recovery} local={urlLocal} retry={retry}/>
    </DirectorDialog>}
    {modal==="invite" && <DirectorDialog title="Пригласить зрителей" close={()=>setModal(null)}>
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
    {modal==="jump" && <DirectorDialog title="Перейти к слайду" close={()=>setModal(null)}>
      <form className="dc-jump" onSubmit={event=>{
        event.preventDefault();
        const value = Number(new FormData(event.currentTarget).get("number"));
        if (Number.isInteger(value) && value>=1 && value<=deck.slides.length) {jump(value-1);setModal(null)}
      }}>
        <label>Номер от 1 до {deck.slides.length}
          <input required autoFocus name="number" type="number" min={1} max={deck.slides.length} defaultValue={index+1}
            onFocus={e=>e.target.select()}/>
        </label>
        <button className="dc-btn dc-primary">Перейти</button>
      </form>
    </DirectorDialog>}
    {modal==="next" && <DirectorDialog title="Следующий слайд" close={()=>setModal(null)}>
      {next && next.layout !== "sandbox" ? <div className="dc-expanded">
        <StageCanvas thumbnail deck={deck} snapshot={snapshot} overrideSlide={next} overrideStepIndex={0} enableCurtain={false}>
          <SlideRenderer deck={deck} snapshot={snapshot} overrideSlide={next} overrideStepIndex={0} animate={false}/>
        </StageCanvas>
      </div> : <p>Предпросмотр недоступен</p>}
    </DirectorDialog>}
    {modal==="shortcuts" && <DirectorDialog title="Горячие клавиши пульта" close={()=>setModal(null)}>
      {settings}
      <footer><button className="dc-btn dc-primary" onClick={()=>setModal(null)}>Понятно</button></footer>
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

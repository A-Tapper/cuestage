import { artworkUrl } from "../handoff/artwork";
import { getSocket } from "../app/socketClient";
import { WinterPhone } from "../winter/Winter";
import { useEffect, useState, type CSSProperties } from "react";
import { backgroundHex, inkOn, uploadedMedia } from "../design-system/stageAppearance";
import { Navigate, useParams } from "react-router-dom";
import { ArrowRight, BarChart3, MessageCircle, Monitor, Pencil, RefreshCw } from "lucide-react";
import { StageCanvas } from "../design-system/StageCanvas";
import { SlideRenderer } from "../slides/SlideRenderer";
import { useRoom } from "../interactive/useRoom";
import { QaAudienceWidget } from "../interactive/modules/qa/QaAudienceWidget";
import { ReactionsAudienceBar } from "../interactive/modules/reactions/ReactionsAudienceBar";
import { renderActiveAudienceInteractive } from "../interactive/registry";
import { usePresentationStore } from "../store/presentationStore";
import "../interactive/audience.css";

export function AudienceView() {
  const { deckId } = useParams<{ deckId?: string }>();
  const audienceName = usePresentationStore(s => s.audienceName).trim();
  const setAudienceName = usePresentationStore(s => s.setAudienceName);
  const mirrorSlide = usePresentationStore(s => s.mirrorSlide);
  const [question, setQuestion] = useState<{text:string; topic:string|null}>({text:"", topic:null});
  const [tab, setTab] = useState<"interactive" | "qa" | "slide">("interactive");
  const [joinedDeck, setJoinedDeck] = useState("");
  const [editingName, setEditingName] = useState(false);
  const [draft, setDraft] = useState(audienceName);
  const {phase:status, retry, deck, snapshot, notice:lastNotice, ready} = useRoom({role:"audience", deckId, name:audienceName});
  const failed = status === "waiting" || status === "offline";
  const joining = audienceName.length < 2;
  const clean = draft.replace(/\s+/g, " ").trim().slice(0, 40);

  useEffect(() => {
    setQuestion({text:"", topic:null});
    setTab("interactive");
    setEditingName(false);
  }, [deckId]);

  useEffect(() => {
    if (ready && !joining && deckId) setJoinedDeck(deckId);
  }, [ready, joining, deckId]);

  const interactive = snapshot?.interactive;
  const winter = snapshot?.curtainOpen && !snapshot.blackout && snapshot.winter?.scene !== "off" ? snapshot.winter : undefined;
  useEffect(()=>{
    if (winter?.scene) { setTab("interactive"); window.scrollTo(0,0); }
  }, [winter?.scene]);
  useEffect(() => {
    if (ready) getSocket()?.emit("qa:page", { page: tab === "qa" ? 0 : -1 });
  }, [ready, tab, deckId]);
  const activeId = interactive?.activeQuizId || interactive?.activePollId;
  const round = activeId && (interactive?.quizzes[activeId] ?? interactive?.polls[activeId]);
  const currentSlide = deck?.slides[snapshot?.currentSlideIndex ?? 0];
  const hasOpen = !!round && round.phase === "open";
  const results =
    (!!round && round.phase === "revealed" && currentSlide?.layout === "interactive") ||
    (currentSlide?.layout === "interactive" && currentSlide.data.interactiveType === "quiz-results");
  const ended = status === "waiting" && joinedDeck === deckId;
  function selectTab(next:typeof tab) {
    setTab(next);
    window.scrollTo(0,0);
  }
  useEffect(() => {
    if (hasOpen && tab === "interactive" && !editingName) window.scrollTo(0,0);
  }, [activeId, hasOpen, tab, editingName]);

  if (!deckId) return <Navigate to="/studio" replace />;

  const nameForm = <form className="aud-form" onSubmit={e => {
    e.preventDefault();
    if (clean.length >= 2) {
      setAudienceName(clean);
      setEditingName(false);
    }
  }}>
    <label htmlFor="aud-name">Ваше имя</label>
    <input id="aud-name" autoComplete="name" maxLength={40} value={draft} placeholder="Имя и фамилия"
      onChange={e => setDraft(e.target.value)} />
    <p>{draft && clean.length < 2 ? "Введите хотя бы два символа." : "Так вас увидят в вопросах и рейтинге квиза."}</p>
    <button className="aud-primary" disabled={clean.length < 2 || status !== "ready"}>
      {joining ? "Войти и участвовать" : "Сохранить имя"}{joining && <ArrowRight size={19} />}
    </button>
  </form>;

  const brand = deck?.id === deckId ? deck?.curtain : undefined;
  const picture = uploadedMedia(brand?.audienceBackgroundUrl);
  const color = backgroundHex(brand?.audienceBackgroundColor);
  const accent = backgroundHex(brand?.audienceColor);
  const brandStyle = {
    backgroundColor: color || undefined,
    backgroundImage: picture ? `url("${picture}")` : undefined,
    ...(accent && {
      "--aud-brand": accent,
      "--aud-ink": inkOn(accent),
      "--aud-purple": inkOn(accent) === "#ffffff" ? accent : "color-mix(in srgb,"+accent+" 45%,black)"
    })
  } as CSSProperties;
  if (joining || !ready || !deck || !snapshot) {
    return <main className="audience aud-gate" style={brandStyle}>
      <div className="aud-shell">
        <section className="aud-card">
          <div className="aud-art"><img alt="" src={artworkUrl("illus/rehearsal")} /></div>
          {failed ? <div role="status">
            <h1>{ended ? "Эфир завершён" : status === "waiting" ? "Сейчас нет эфира" : "Соединение прервалось"}</h1>
            <p>{ended ? "Спасибо за участие. Если ведущий продолжит показ, оставьте эту страницу открытой." : status === "waiting" ? "Проверьте ссылку или уточните время начала у ведущего." : "Проверьте подключение к интернету. Принятые ответы сохранены."} Подключимся автоматически.</p>
            <button className="aud-primary" onClick={retry}><RefreshCw size={17}/>Подключиться снова</button>
          </div> : joining ? <>
            <h1>{deck?.id === deckId ? deck.title : "Войти в зал"}</h1>
            {nameForm}
          </> : <h1 role="status">Подключаемся к эфиру…</h1>}
        </section>
      </div>
    </main>;
  }

  const current = deck.slides[snapshot.currentSlideIndex];
  const product = deck.products.find(p => p.id === current?.productId);
  const live = snapshot.interactive;
  const widget = renderActiveAudienceInteractive(deck, live, current);
  return <main className="audience" data-custom-bg={picture || color ? true : undefined} style={brandStyle}>
    <div className="aud-shell">
      <header>
        <div className="aud-flex">
          <span className="aud-live"><i />В эфире</span>
          <button type="button" aria-expanded={editingName} className="aud-profile" onClick={() => {
            setDraft(audienceName);
            setEditingName(v => !v);
          }}><span>{audienceName}</span><Pencil size={15} /></button>
        </div>
        {editingName && nameForm}
        <h1 title={deck.title}>{deck.title}</h1>
        <p>{product?.name && product.name + " · "}Слайд {snapshot.currentSlideIndex + 1} из {deck.slides.length}</p>
      </header>
      <nav aria-label="Участие в эфире">
        <button aria-pressed={tab === "interactive"} onClick={() => selectTab("interactive")}>
          <BarChart3 size={18} />{winter ? "Новый год" : hasOpen ? "Голосование" : results ? "Итоги" : "Участие"}{hasOpen && <i aria-label="Идёт голосование" />}
        </button>
        <button aria-pressed={tab === "qa"} onClick={() => selectTab("qa")}>
          <MessageCircle size={18} />Вопросы {live.qaTotal ?? live.qa.length}
        </button>
        {snapshot.phoneFollowEnabled && mirrorSlide?.slide && (
          <button aria-pressed={tab === "slide"} onClick={() => selectTab("slide")}>
            <Monitor size={18} />Слайд
          </button>
        )}
      </nav>
      {!winter && tab === "qa" && (hasOpen || results) && <button className="aud-now" onClick={() => selectTab("interactive")}>
        {hasOpen ? "К голосованию" : "Посмотреть итоги"} <ArrowRight size={17}/>
      </button>}
      {lastNotice && <div className="aud-error" role="alert">{lastNotice.message}</div>}
      {/* Keep selections and unfinished questions when switching tabs. */}
      <div hidden={tab !== "interactive"}>
        {winter ? <WinterPhone winter={winter}/> : widget ?? <section className="aud-card aud-standby">
          <img src={artworkUrl("illus/skill")} alt="" />
          <h2>Вы в зале</h2>
          <p className="aud-wait" role="status">Ждём следующий вопрос</p>
          <p>Варианты ответа появятся автоматически, когда ведущий откроет голосование.</p>
          <button className="aud-primary" onClick={() => selectTab("qa")}>Задать вопрос</button>
        </section>}
      </div>
      <div hidden={tab !== "qa"}>
        <QaAudienceWidget draft={question} onDraft={setQuestion} questions={live.qa} page={live.qaPage}
          total={live.qaTotal} products={deck.products} currentProductId={current?.productId ?? null} />
      </div>
      {snapshot.phoneFollowEnabled && mirrorSlide?.slide && (
        <div hidden={tab !== "slide"}>
          <section className="aud-card" style={{ padding: 10 }}>
            <div style={{ borderRadius: 12, overflow: "hidden" }}>
              <StageCanvas
                deck={deck}
                snapshot={snapshot}
                overrideSlide={mirrorSlide.slide}
                videoMode={!winter && tab === "slide" && snapshot.curtainOpen && !snapshot.blackout ? "monitor" : "still"}
                overrideStepIndex={mirrorSlide.stepIndex}
                enableCurtain={false}
              >
                <SlideRenderer
                  deck={deck}
                  snapshot={snapshot}
                  overrideSlide={mirrorSlide.slide}
                  overrideStepIndex={mirrorSlide.stepIndex}
                  animate={false}
                />
              </StageCanvas>
            </div>
          </section>
        </div>
      )}
    </div>
    <ReactionsAudienceBar enabled={live.reactionsEnabled} />
  </main>;
}

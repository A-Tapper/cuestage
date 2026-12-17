import { useEffect, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { ArrowRight, BarChart3, MessageCircle, Pencil, RefreshCw } from "lucide-react";
import { connectPresentationSocket, getSocket } from "../app/socketClient";
import { QaAudienceWidget } from "../interactive/modules/qa/QaAudienceWidget";
import { ReactionsAudienceBar } from "../interactive/modules/reactions/ReactionsAudienceBar";
import { renderActiveAudienceInteractive } from "../interactive/registry";
import { loadDeckConfig, usePresentationStore } from "../store/presentationStore";
import { Logo } from "../team/Logo";
import "../interactive/audience.css";

type Status = "connecting" | "offline" | "waiting" | "ready";

function useAudienceConnection(deckId: string | undefined, name: string) {
  const [status, setStatus] = useState<Status>("connecting");
  const [attempt, setAttempt] = useState(0);
  const retry = () => setAttempt(n => n + 1);
  useEffect(() => {
    if (!deckId) return;
    let active = true;
    let disconnect: (() => void) | undefined;
    setStatus("connecting");
    const timeout = window.setTimeout(() => setStatus("offline"), 10000);
    const update = (value: Status) => {
      if (!active) return;
      window.clearTimeout(timeout);
      setStatus(value);
    };
    // A public deck is only available to guests during the broadcast.
    loadDeckConfig(deckId).then(() => {
      if (!active) return;
      if (name.length < 2) return update("ready");
      disconnect = connectPresentationSocket({role:"audience", deckId, name});
      const socket = getSocket();
      socket?.on("session:snapshot", () => update("ready"));
      socket?.on("connect_error", error => update(/эфир|не найден/i.test(error.message) ? "waiting" : "offline"));
      socket?.on("disconnect", reason => update(reason === "io server disconnect" ? "waiting" : "offline"));
    }).catch(error => update(String(error).includes("404") ? "waiting" : "offline"));
    return () => {
      active = false;
      window.clearTimeout(timeout);
      disconnect?.();
    };
  }, [deckId, name, attempt]);

  useEffect(() => {
    if (status !== "waiting" && status !== "offline") return;
    const timer = window.setTimeout(retry, 10000);
    window.addEventListener("online", retry);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", retry);
    };
  }, [status]);
  return {status, retry};
}

export function AudienceView() {
  const { deckId } = useParams<{ deckId?: string }>();
  const deck = usePresentationStore(s => s.deck);
  const snapshot = usePresentationStore(s => s.snapshot);
  const audienceName = usePresentationStore(s => s.audienceName).trim();
  const setAudienceName = usePresentationStore(s => s.setAudienceName);
  const lastNotice = usePresentationStore(s => s.lastNotice);
  const [tab, setTab] = useState<"interactive" | "qa">("interactive");
  const [editingName, setEditingName] = useState(false);
  const [draft, setDraft] = useState(audienceName);
  const {status, retry} = useAudienceConnection(deckId, audienceName);
  const failed = status === "waiting" || status === "offline";
  const joining = audienceName.length < 2;
  const clean = draft.replace(/\s+/g, " ").trim().slice(0, 40);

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
    <p>Так вас увидят в вопросах и рейтинге квиза.</p>
    <button className="aud-primary" disabled={clean.length < 2 || status !== "ready"}>
      {joining ? "Войти и участвовать" : "Сохранить имя"}<ArrowRight size={19} />
    </button>
  </form>;

  if (joining || status !== "ready" || !deck || !snapshot) {
    return <main className="audience aud-gate">
      <div className="aud-shell">
        <Logo />
        <section className="aud-card">
          <div className="aud-art"><img alt="" src="/brand/illus/rehearsal.webp" /></div>
          {failed ? <div role="status">
            <h1>{status === "waiting" ? "Сейчас нет эфира" : "Соединение прервалось"}</h1>
            <p>{status === "waiting" ? "Проверьте ссылку или уточните время начала у ведущего." : "Проверьте подключение к интернету."} Повторим попытку через 10 секунд.</p>
            <button className="aud-primary" onClick={retry}><RefreshCw size={17}/>Подключиться снова</button>
          </div> : joining ? <>
            <div className="aud-kicker">Участие в эфире</div>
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
  const hasOpen = [...Object.values(live.polls), ...Object.values(live.quizzes)].some(p => p.phase === "open");
  const widget = renderActiveAudienceInteractive(deck, live);
  return <main className="audience">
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
        <h1>{deck.title}</h1>
        <p>{product?.name && product.name + " · "}Слайд {snapshot.currentSlideIndex + 1} из {deck.slides.length}</p>
      </header>
      <nav aria-label="Участие в эфире">
        <button aria-pressed={tab === "interactive"} onClick={() => setTab("interactive")}>
          <BarChart3 size={18} />Интерактив{hasOpen && <i aria-label="Идёт голосование" />}
        </button>
        <button aria-pressed={tab === "qa"} onClick={() => setTab("qa")}>
          <MessageCircle size={18} />Вопросы {live.qa.filter(q => !q.hidden).length}
        </button>
      </nav>
      {lastNotice && <div className="aud-error" role="alert">{lastNotice.message}</div>}
      {/* Keep selections and unfinished questions when switching tabs. */}
      <div hidden={tab !== "interactive"}>
        {widget ?? <section className="aud-card aud-standby">
          <img src="/brand/illus/skill.webp" alt="" />
          <h2>Вы в зале</h2>
          <p>Когда ведущий откроет голосование, здесь появятся варианты ответа.</p>
          <button className="aud-primary" onClick={() => setTab("qa")}>Задать вопрос</button>
        </section>}
      </div>
      <div hidden={tab !== "qa"}>
        <QaAudienceWidget questions={live.qa} products={deck.products} currentProductId={current?.productId ?? null} />
      </div>
    </div>
    <ReactionsAudienceBar enabled={live.reactionsEnabled} />
  </main>;
}

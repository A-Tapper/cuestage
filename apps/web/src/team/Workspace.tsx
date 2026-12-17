import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight, CirclePlay, Cloud, Laptop, Plus, Presentation, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import type { DeckSummary } from "@annual/shared";
import { TeamHeader } from "./Logo";
import { api, useTeam } from "./api";
import { demo } from "../local/project";
import { Preview } from "../local/Preview";
import { listDrafts, removeDraft, type Summary } from "../local/storage";
import "./workspace.css";

const designDescriptions = {
  juicy: "Объёмные иллюстрации",
  brand: "Фирменная графика",
  bets: "Контрастные акценты",
};
const date = new Intl.DateTimeFormat("ru", {day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit"});
const plural = new Intl.PluralRules("ru");
function slideCount(value:number) {
  const rule = plural.select(value);
  return value + (rule === "one" ? " слайд" : rule === "few" ? " слайда" : " слайдов");
}

export default function Workspace() {
  const {user,catalog} = useTeam();
  const [drafts, setDrafts] = useState<Summary[]>([]);
  const [decks, setDecks] = useState<DeckSummary[]>([]);
  const [localError, setLocalError] = useState(false);
  const [remoteError, setRemoteError] = useState(false);
  const [removeError, setRemoveError] = useState("");
  const [reload, setReload] = useState(0);
  const [ready, setReady] = useState(false);
  const [limit, setLimit] = useState(6);
  const login = user?.login || "";

  useEffect(() => {
    let active = true;
    document.title = "Мои презентации · CueStage";
    const draftsRequest = listDrafts(login).then(items => {
      if (active) { setDrafts(items); setLocalError(false); }
    }).catch(() => { if (active) setLocalError(true); });
    const decksRequest = api<{decks:DeckSummary[]}>("/api/studio/decks").then(({decks}) => {
      if (active) { setDecks(decks); setRemoteError(false); }
    }).catch(() => { if (active) setRemoteError(true); });
    void Promise.all([draftsRequest,decksRequest]).then(() => { if (active) setReady(true); });
    const focus = () => setReload(n => n+1);
    window.addEventListener("focus",focus);
    return () => { active = false; window.removeEventListener("focus",focus); };
  }, [login,reload]);

  async function discard(item:Summary) {
    if (!window.confirm("Удалить «" + (item.title || "Без названия") + "» из этого браузера? Восстановить черновик будет нельзя.")) return;
    setRemoveError("");
    try {
      await removeDraft(login,item.id);
      setDrafts(items => items.filter(d => d.id !== item.id));
    } catch { setRemoveError("Не получилось удалить черновик. Попробуйте ещё раз."); }
  }

  const items = [
    ...drafts.map(item => ({...item, local:true, href:"/local?id=" + encodeURIComponent(item.id)})),
    ...decks.map(item => ({...item, local:false, href:"/studio/" + encodeURIComponent(item.id)})),
  ].sort((a,b) => b.updatedAt - a.updatedAt);
  const packs = catalog.packs.filter(pack => catalog.enabledPackIds.includes(pack.id));
  return <div className="ws-home">
    <TeamHeader/>
    <main>
      <div className="ws-title">
        <h1>Презентации</h1>
        <div>
          <Link to="/demo"><CirclePlay size={20}/>Пройти демо</Link>
          <Link to="/local?new=1"><Plus size={21}/>Создать</Link>
        </div>
      </div>
      {packs.length > 0 && <section className="ws-design">
        <h2>Начать с примера</h2>
        <div>{packs.map(pack => {
          const index = pack.id === "bets" ? 1 : 0;
          return <Link to={"/local?design=" + pack.id} key={pack.id} aria-label={"Создать копию примера в стиле «" + pack.name + "»"}>
            <div className="ws-cover" aria-hidden="true">
              <Preview project={{...demo,design:pack.id}} index={index} small/>
            </div>
            <div><h3>{pack.name}</h3><span>{designDescriptions[pack.id]}</span><ArrowUpRight size={19}/></div>
          </Link>;
        })}</div>
      </section>}
      <section className="ws-projects">
        <div><h2>Недавние</h2><Link to="/studio">Открыть Studio<ArrowRight size={18}/></Link></div>
        {(localError || remoteError) && <p role="alert">Не удалось загрузить {localError && remoteError ? "проекты" :
          localError ? "локальные черновики" : "проекты Studio"}. <button onClick={() => setReload(n => n+1)}>Повторить</button></p>}
        {removeError && <p role="alert">{removeError}</p>}
        {!ready && !items.length && <p role="status">Загружаем проекты…</p>}
        {ready && !items.length && !localError && !remoteError && <div className="ws-empty">
          <img src="/brand/illus/prep.webp" alt=""/>
          <div><h3>Здесь появятся ваши проекты</h3><p>Черновики хранятся в этом браузере. Для работы с командой отправьте копию в Studio.</p></div>
        </div>}
        <ul>{items.slice(0,limit).map(item => {
          const title = item.title || "Без названия";
          return <li key={item.href}>
            <Link to={item.href}>
              <span className="ws-icon" data-local={item.local}><Presentation size={24}/></span>
              <strong>{title}</strong>
              <span>{item.local ? <><Laptop size={16}/>В браузере</> : <><Cloud size={17}/>Studio</>}</span>
              <span>{slideCount(item.slidesCount)}</span>
              <time dateTime={new Date(item.updatedAt).toISOString()}>{date.format(item.updatedAt)}</time>
            </Link>
            {item.local && <button aria-label={"Удалить черновик «" + title + "»"} onClick={() => void discard(item)}><Trash2 size={17}/></button>}
          </li>;
        })}</ul>
        {items.length > limit && <button onClick={() => setLimit(limit+12)}>Показать ещё</button>}
      </section>
    </main>
  </div>;
}

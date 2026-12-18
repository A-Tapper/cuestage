import { artworkUrl } from "../handoff/artwork";
import { useEffect, useState } from "react";
import { ArrowRight, ArrowUpRight, CirclePlay, Cloud, Laptop, Plus, Presentation, Search, Trash2, Upload, X } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import type { DeckSummary } from "@annual/shared";
import { TeamHeader } from "./Logo";
import { api, useTeam } from "./api";
import { demo, type Project } from "../local/project";
import { Preview } from "../local/Preview";
import { draft, listDrafts, removeDraft, type Summary } from "../local/storage";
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

const groups = [["all","Все"],["local","В браузере"],["studio","Studio"]] as const;

function RecentPreview({login,item}:{login:string;item:Summary}) {
  const [project,setProject] = useState<Project>();
  useEffect(() => {
    let mounted = true;
    void draft(undefined,login,item.id).then(data => {
      if (mounted) setProject(data);
    }).catch(() => { if (mounted) setProject(undefined); });
    return () => { mounted = false; };
  },[login,item.id,item.updatedAt]);
  return project?.slides.length ? <div className="ws-mini" aria-hidden="true">
    <Preview project={project} index={0} small/>
  </div> : <span className="ws-icon" data-local="true"><Presentation size={24}/></span>;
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
  const [group,setGroup] = useState<typeof groups[number][0]>("all");
  const [query,setQuery] = useState("");
  const [unavailable,setUnavailable] = useState(useLocation().state?.unavailable === true);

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
    ...drafts.map(item => ({...item, local:true, personal:true, href:"/local?id=" + encodeURIComponent(item.id)})),
    ...decks.map(item => ({...item, local:false, personal:item.role === "owner" || item.role === "editor", href:"/studio/" + encodeURIComponent(item.id)})),
  ].sort((a,b) => Number(b.personal) - Number(a.personal) || b.updatedAt - a.updatedAt);
  const packs = catalog.packs.filter(pack => catalog.enabledPackIds.includes(pack.id));
  const search = query.toLowerCase().trim();
  const filtered = items.filter(item =>
    (group === "all" || item.local === (group === "local")) &&
    (item.title || "Без названия").toLowerCase().includes(search));
  const empty = !!items.length && !filtered.length;
  const reset = () => { setGroup("all"); setQuery(""); setLimit(6); };
  const templates = packs.length > 0 && <section className="ws-design">
    <h2>Начать с примера</h2>
    <div>{packs.map(pack => (
      <Link to={"/local?design=" + pack.id} key={pack.id} aria-label={"Создать копию примера в стиле «" + pack.name + "»"}>
        <div className="ws-cover" aria-hidden="true">
          <Preview project={{...demo,design:pack.id}} index={pack.id === "bets" ? 1 : 0} small/>
        </div>
        <div><h3>{pack.name}</h3><span>{designDescriptions[pack.id]}</span><ArrowUpRight size={19}/></div>
      </Link>
    ))}</div>
  </section>;
  return <div className="ws-home">
    <TeamHeader/>
    <main>
      <div className="ws-title">
        <h1>Презентации</h1>
        <Link to="/demo"><CirclePlay size={19}/>Пройти демо</Link>
      </div>
      {unavailable && <div role="status" className="ws-unavailable">
        Выбранный стиль больше недоступен. Начните с другого примера или с пустого слайда.
        <button onClick={() => setUnavailable(false)} aria-label="Закрыть"><X size={19}/></button>
      </div>}
      <nav className="ws-start" aria-label="Новая презентация">
        <Link to="/agent"><span><strong>Начать с агентом</strong>Из заметок, таблиц и отчётов</span><img src={artworkUrl("illus/skill")} alt=""/></Link>
        <Link to="/studio?import=pptx"><span><strong>Импорт в Studio</strong>PowerPoint (.pptx) или PDF</span><Upload/></Link>
        <Link to="/local?new=1"><span><strong>Создать</strong>С пустого слайда</span><Plus/></Link>
        <Link to="/local?import=1"><span><strong>Открыть файл</strong>Проект .cue.json</span><Presentation/></Link>
      </nav>
      {ready && !items.length && templates}
      <section className="ws-projects">
        <div><h2>Недавние</h2><Link to="/studio">Открыть Studio<ArrowRight size={18}/></Link></div>
        {!!items.length && <div className="ws-filters">
          <div role="group" aria-label="Где хранится проект">
            {groups.map(([id,label]) => <button key={id} aria-pressed={id===group}
              onClick={() => { setGroup(id); setLimit(6); }}>{label}</button>)}
          </div>
          <label><Search size={18}/><input type="search" placeholder="Поиск по названию" aria-label="Поиск по названию"
            value={query} onChange={e => {setQuery(e.target.value);setLimit(6);}}/></label>
        </div>}
        {empty && <div className="ws-none" role="status">
          <p>{search ? "По этому запросу ничего не нашли." : group === "local" ?
            "В этом браузере пока нет черновиков." : "В Studio пока нет доступных проектов."}</p>
          <button onClick={reset}>Показать все</button>
        </div>}
        {(localError || remoteError) && <p role="alert">Не удалось загрузить {localError && remoteError ? "проекты" :
          localError ? "локальные черновики" : "проекты Studio"}. <button onClick={() => setReload(n => n+1)}>Повторить</button></p>}
        {removeError && <p role="alert">{removeError}</p>}
        {!ready && !items.length && <p role="status">Загружаем проекты…</p>}
        {ready && !items.length && !localError && !remoteError && <div className="ws-empty">
          <img src={artworkUrl("illus/prep")} alt=""/>
          <div><h3>Здесь появятся ваши проекты</h3><p>Черновики хранятся в этом браузере. Для работы с командой отправьте копию в Studio.</p></div>
        </div>}
        <ul>{filtered.slice(0,limit).map((item,index) => {
          const title = item.title || "Без названия";
          const recent = index === 0 && item.personal && !search;
          return <li key={item.href} className={recent && item.local ? "ws-recent" : undefined}>
            <Link to={item.href}>
              {recent && item.local ? <RecentPreview key={item.id} login={login} item={item}/> :
                <span className="ws-icon" data-local={item.local}><Presentation size={23}/></span>}
              <div className="ws-name">{recent && <small>Продолжить работу</small>}<strong>{title}</strong></div>
              <span>{item.local ? <><Laptop size={16}/>В браузере</> : <><Cloud size={17}/>Studio</>}</span>
              <span>{slideCount(item.slidesCount)}</span>
              <time dateTime={new Date(item.updatedAt).toISOString()}>{date.format(item.updatedAt)}</time>
            </Link>
            {item.local && <button aria-label={"Удалить черновик «" + title + "»"} onClick={() => void discard(item)}><Trash2 size={17}/></button>}
          </li>;
        })}</ul>
        {filtered.length > limit && <button onClick={() => setLimit(limit+12)}>Показать ещё</button>}
      </section>
      {!!items.length && !search && templates}
    </main>
  </div>;
}

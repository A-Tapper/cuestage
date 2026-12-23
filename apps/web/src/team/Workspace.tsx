import { artworkUrl } from "../handoff/artwork";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CirclePlay,
  Cloud,
  CloudUpload,
  Copy,
  Laptop,
  Plus,
  Presentation,
  Radio,
  Search,
  Trash2,
  Upload,
  X
} from "lucide-react";
import { designArt } from "../handoff/coverArt";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { toStudioDeck, type DeckSummary, type LocalProject } from "@annual/shared";
import { TeamHeader } from "./Logo";
import { DeckCover } from "./DeckCover";
import { api, importPackageFile, message, sendProject, useTeam } from "./api";
import { demo, projectSchema, type Project } from "../local/project";
import { Preview } from "../local/Preview";
import { draft, listDrafts, removeDraft, type Summary } from "../local/storage";
import "./workspace.css";

const designDescriptions = {
  juicy: "Объёмные иллюстрации",
  brand: "Фирменная графика",
  bets: "Контрастные акценты",
};
const date = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const plural = new Intl.PluralRules("ru");
function slideCount(value: number) {
  const rule = plural.select(value);
  return value + (rule === "one" ? " слайд" : rule === "few" ? " слайда" : " слайдов");
}

function RecentPreview({ login, item }: { login: string; item: Summary }) {
  const [project, setProject] = useState<Project>();
  useEffect(() => {
    let mounted = true;
    void draft(undefined, login, item.id).then(data => {
      if (mounted) setProject(data);
    }).catch(() => { if (mounted) setProject(undefined); });
    return () => { mounted = false; };
  }, [login, item.id, item.updatedAt]);
  return project?.slides.length ? <div className="ws-mini" aria-hidden="true">
    <Preview project={project} index={0} small />
  </div> : <span className="ws-icon" data-local="true"><Presentation size={24} /></span>;
}

export default function Workspace() {
  const navigate = useNavigate();
  const { user, catalog } = useTeam();
  const fileRef = useRef<HTMLInputElement>(null);
  const [drafts, setDrafts] = useState<Summary[]>([]);
  const [decks, setDecks] = useState<DeckSummary[]>([]);
  const [localError, setLocalError] = useState(false);
  const [remoteError, setRemoteError] = useState(false);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [ready, setReady] = useState(false);
  const [limit, setLimit] = useState(6);
  const login = user?.login || "";
  const [group, setGroup] = useState<"all" | "local" | "studio">("all");
  const [query, setQuery] = useState("");
  const [unavailable, setUnavailable] = useState(useLocation().state?.unavailable === true);

  useEffect(() => {
    let active = true;
    document.title = "Мои презентации · CueStage";
    const draftsRequest = listDrafts(login).then(items => {
      if (active) { setDrafts(items); setLocalError(false); }
    }).catch(() => { if (active) setLocalError(true); });
    const decksRequest = api<{ decks: DeckSummary[] }>("/api/studio/decks").then(({ decks }) => {
      if (active) { setDecks(decks); setRemoteError(false); }
    }).catch(() => { if (active) setRemoteError(true); });
    void Promise.all([draftsRequest, decksRequest]).then(() => { if (active) setReady(true); });
    const focus = () => setReload(n => n + 1);
    window.addEventListener("focus", focus);
    return () => { active = false; window.removeEventListener("focus", focus); };
  }, [login, reload]);

  async function createStudioDeck() {
    if (busy) return;
    setBusy(true);
    setActionError("");
    try {
      const res = await api<{ ok: boolean; deck: DeckSummary }>("/api/studio/decks", "POST", {
        title: "Новая презентация",
        isPublic: false
      });
      navigate("/studio/" + encodeURIComponent(res.deck.id));
    } catch (e) {
      setActionError(message(e));
      setBusy(false);
    }
  }

  async function createExampleDeck(packId: keyof typeof designDescriptions, packName: string) {
    if (busy) return;
    setBusy(true);
    setActionError("");
    try {
      const config = toStudioDeck({ ...demo, title: "Пример · " + packName, design: packId }, true);
      const res = await api<{ ok: boolean; deck: DeckSummary }>("/api/studio/decks/import-json", "POST", {
        config,
        isPublic: false
      });
      navigate("/studio/" + encodeURIComponent(res.deck.id));
    } catch (e) {
      setActionError(message(e));
      setBusy(false);
    }
  }

  async function importFile(file: File) {
    if (busy) return;
    setBusy(true);
    setActionError("");
    try {
      if (/\.zip$/i.test(file.name)) {
        const res = await importPackageFile(file);
        navigate("/studio/" + encodeURIComponent(res.deck.id));
        return;
      }
      const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
      const config =
        parsed.format === "cuestage-local-1"
          ? toStudioDeck(projectSchema.parse(parsed) as LocalProject, true)
          : parsed;
      const res = await api<{ ok: boolean; deck: DeckSummary }>("/api/studio/decks/import-json", "POST", {
        config,
        isPublic: false
      });
      navigate("/studio/" + encodeURIComponent(res.deck.id));
    } catch (e) {
      setActionError(message(e));
      setBusy(false);
    }
  }

  async function migrateDraftToStudio(item: Summary) {
    if (busy) return;
    setBusy(true);
    setActionError("");
    try {
      const data = await draft(undefined, login, item.id);
      if (!data) throw new Error("Не удалось прочитать черновик из браузера");
      const res = await sendProject(data, true);
      navigate("/studio/" + encodeURIComponent(res.deck.id));
    } catch (e) {
      setActionError(message(e));
      setBusy(false);
    }
  }

  async function discard(item: Summary) {
    if (!window.confirm("Удалить «" + (item.title || "Без названия") + "» из этого браузера? Восстановить черновик будет нельзя.")) return;
    setActionError("");
    try {
      await removeDraft(login, item.id);
      setDrafts(items => items.filter(d => d.id !== item.id));
    } catch { setActionError("Не получилось удалить черновик. Попробуйте ещё раз."); }
  }

  async function duplicateStudioDeck(item: DeckSummary) {
    if (busy) return;
    setBusy(true);
    setActionError("");
    try {
      const payload = await api<{ deck: Record<string, unknown> }>("/api/studio/decks/" + encodeURIComponent(item.id));
      const baseTitle = (item.title || "Без названия").slice(0, 90);
      await api("/api/studio/decks/import-json", "POST", {
        config: { ...payload.deck, title: baseTitle + " (копия)" },
        isPublic: false
      });
      setReload(n => n + 1);
    } catch (e) {
      setActionError(message(e));
    } finally {
      setBusy(false);
    }
  }

  async function deleteStudioDeck(item: DeckSummary) {
    if (busy) return;
    if (!window.confirm("Удалить презентацию «" + (item.title || "Без названия") + "» из Studio? Это действие нельзя отменить.")) return;
    setBusy(true);
    setActionError("");
    try {
      await api("/api/studio/decks/" + encodeURIComponent(item.id), "DELETE");
      setDecks(list => list.filter(d => d.id !== item.id));
    } catch (e) {
      setActionError(message(e));
    } finally {
      setBusy(false);
    }
  }

  const items = [
    ...decks.map(item => ({ ...item, local: false as const, personal: item.role === "owner" || item.role === "editor", href: "/studio/" + encodeURIComponent(item.id) })),
    ...drafts.map(item => ({ ...item, local: true as const, personal: true, href: "/local?id=" + encodeURIComponent(item.id) })),
  ].sort((a, b) => Number(a.local) - Number(b.local) || Number(b.personal) - Number(a.personal) || b.updatedAt - a.updatedAt);

  const packs = catalog.packs.filter(pack => catalog.enabledPackIds.includes(pack.id));
  const search = query.toLowerCase().trim();
  const filtered = items.filter(item =>
    (group === "all" || item.local === (group === "local")) &&
    (item.title || "Без названия").toLowerCase().includes(search));
  const empty = !!items.length && !filtered.length;
  const reset = () => { setGroup("all"); setQuery(""); setLimit(6); };
  const hasLocalDrafts = drafts.length > 0;

  const templates = packs.length > 0 && <section className="ws-design">
    <h2>Начать с примера в Studio</h2>
    <div>{packs.map(pack => (
      <button
        type="button"
        disabled={busy}
        key={pack.id}
        onClick={() => void createExampleDeck(pack.id, pack.name)}
        aria-label={"Создать копию примера в стиле «" + pack.name + "» в Studio"}
        style={{ textAlign: "left", cursor: busy ? "wait" : "pointer", padding: 0, background: "transparent", border: 0 }}
      >
        <div className="ws-cover" aria-hidden="true">
          <Preview project={{ ...demo, design: pack.id }} index={0} small />
        </div>
        <div><h3>{pack.name}</h3><span>{designDescriptions[pack.id]}</span><ArrowUpRight size={19} /></div>
      </button>
    ))}</div>
  </section>;

  return <div className="ws-home">
    <TeamHeader />
    <input
      ref={fileRef}
      type="file"
      accept=".zip,.cuestage.zip,.json,.cue.json,application/zip,application/json"
      hidden
      onChange={(e) => {
        const file = e.target.files?.[0];
        if (file) void importFile(file);
        e.target.value = "";
      }}
    />
    <main>
      <div className="ws-title">
        <h1>Презентации</h1>
        <Link to="/demo"><CirclePlay size={19} />Как всё работает (Гид)</Link>
      </div>
      {unavailable && <div role="status" className="ws-unavailable">
        Выбранный стиль больше недоступен. Начните с другого примера или с пустого слайда.
        <button onClick={() => setUnavailable(false)} aria-label="Закрыть"><X size={19} /></button>
      </div>}
      {actionError && <p role="alert" style={{ marginBottom: 12, color: "#b91c1c" }}>{actionError}</p>}
      <nav className="ws-start" aria-label="Новая презентация">
        <button
          type="button"
          disabled={busy}
          onClick={() => void createStudioDeck()}
          style={{ textAlign: "left", cursor: busy ? "wait" : "pointer" }}
        >
          <span><strong>Создать презентацию</strong>Все макеты, холсты, видео и эфир</span>
          <Plus />
        </button>
        <Link to="/studio?import=pptx"><span><strong>Импорт в Studio</strong>PowerPoint и PDF</span><Upload /></Link>
        <button
          type="button"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
          style={{ textAlign: "left", cursor: busy ? "wait" : "pointer" }}
        >
          <span><strong>Открыть пакет</strong>Файл .cuestage.zip или .cue.json</span>
          <Presentation />
        </button>
        <Link to="/agent"><span><strong>Локальный агент</strong>Приватные файлы и офлайн-работа</span><img src={artworkUrl("illus/skill")} alt="" /></Link>
      </nav>
      {ready && !items.length && templates}
      <section className="ws-projects">
        <div><h2>Недавние</h2><Link to="/studio">Открыть Studio<ArrowRight size={18} /></Link></div>
        {!!items.length && <div className="ws-filters">
          {hasLocalDrafts && (
            <div role="group" aria-label="Где хранится проект">
              {([["all", "Все"], ["studio", "Studio"], ["local", "В браузере (старые)"]] as const).map(([id, label]) => (
                <button key={id} aria-pressed={id === group} onClick={() => { setGroup(id); setLimit(6); }}>
                  {label}
                </button>
              ))}
            </div>
          )}
          <label><Search size={18} /><input type="search" placeholder="Поиск по названию" aria-label="Поиск по названию"
            value={query} onChange={e => { setQuery(e.target.value); setLimit(6); }} /></label>
        </div>}
        {empty && <div className="ws-none" role="status">
          <p>{search ? "По этому запросу ничего не нашли." : group === "local" ?
            "В этом браузере пока нет черновиков." : "В Studio пока нет доступных проектов."}</p>
          <button onClick={reset}>Показать все</button>
        </div>}
        {(localError || remoteError) && <p role="alert">Не удалось загрузить {localError && remoteError ? "проекты" :
          localError ? "локальные черновики" : "проекты Studio"}. <button onClick={() => setReload(n => n + 1)}>Повторить</button></p>}
        {!ready && !items.length && <div role="status" className="ws-skeleton">
          <span className="sr-only">Загружаем проекты…</span>
          {[0, 1, 2].map(i => <div key={i} aria-hidden="true"><i /><span /></div>)}
        </div>}
        {ready && !items.length && !localError && !remoteError && <div className="ws-empty">
          <img src={artworkUrl("illus/prep")} alt="" />
          <div><h3>Здесь появятся ваши проекты</h3>
            <button type="button" disabled={busy} onClick={() => void createStudioDeck()}>Создать презентацию</button></div>
        </div>}
        <ul>{filtered.slice(0, limit).map((item, index) => {
          const title = item.title || "Без названия";
          const recent = index === 0 && item.personal && !search && !item.local;
          const packDesign = !item.local ? item.firstSlideDesign : undefined;
          const isLive = !item.local && Boolean(item.broadcastLive);
          const audience = !item.local ? item.broadcastAudienceCount ?? 0 : 0;
          return <li key={item.href} className={recent ? "ws-recent" : undefined}>
            <Link to={item.href}>
              {item.local ? (
                <RecentPreview key={item.id} login={login} item={item} />
              ) : (
                <DeckCover slide={item.coverSlide} title={title} fallback={
                  <span className="ws-studio-cover" data-pack={packDesign || "classic"} aria-hidden="true">
                    {packDesign && designArt[packDesign] ? (
                      <img src={artworkUrl(designArt[packDesign])} alt="" />
                    ) : (
                      <Presentation size={22} />
                    )}
                  </span>
                } />
              )}
              <div className="ws-name">
                {recent && <small>Продолжить работу</small>}
                <div className="ws-name-row">
                  <strong>{title}</strong>
                  {isLive && (
                    <span className="ws-live-pill" title="Сейчас идёт вещание">
                      <i aria-hidden="true" />
                      В эфире{audience > 0 ? ` · ${audience}` : ""}
                    </span>
                  )}
                </div>
                <div className="ws-meta">
                  <span>{item.local ? <><Laptop size={15} />В браузере</> : <><Cloud size={15} />Studio</>}</span>
                  {!item.local && item.ownerLogin && item.ownerLogin !== login && <span>@{item.ownerLogin}</span>}
                  <span>{slideCount(item.slidesCount)}</span>
                </div>
              </div>
              <time dateTime={new Date(item.updatedAt).toISOString()}>{date.format(item.updatedAt)}</time>
            </Link>
            {item.local ? (
              <div className="ws-row-actions">
                <button
                  disabled={busy}
                  aria-label={"Перенести «" + title + "» в Studio"}
                  title="Перенести в Studio"
                  onClick={() => void migrateDraftToStudio(item)}
                >
                  <CloudUpload size={17} />
                </button>
                <button data-danger aria-label={"Удалить черновик «" + title + "»"} title="Удалить черновик" onClick={() => void discard(item)}>
                  <Trash2 size={17} />
                </button>
              </div>
            ) : (
              <div className="ws-row-actions">
                <a
                  href={"/director/" + encodeURIComponent(item.id)}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={"Открыть пульт ведущего для «" + title + "»"}
                  title="Пульт ведущего"
                >
                  <Radio size={16} />
                </a>
                <button
                  disabled={busy}
                  aria-label={"Дублировать «" + title + "»"}
                  title="Дублировать презентацию"
                  onClick={() => void duplicateStudioDeck(item)}
                >
                  <Copy size={16} />
                </button>
                {item.role === "owner" && (
                  <button
                    data-danger
                    disabled={busy}
                    aria-label={"Удалить «" + title + "»"}
                    title="Удалить презентацию"
                    onClick={() => void deleteStudioDeck(item)}
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
            )}
          </li>;
        })}</ul>
        {filtered.length > limit && <button onClick={() => setLimit(limit + 12)}>Показать ещё</button>}
      </section>
      {!!items.length && !search && templates}
    </main>
  </div>;
}

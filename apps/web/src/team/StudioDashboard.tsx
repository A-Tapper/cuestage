import { artworkUrl } from "../handoff/artwork";
import { useEffect, useRef, useState } from "react";
import { PptxImportModal } from "../components/PptxImportModal";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ChartColumn,
  Copy,
  Download,
  FileUp,
  Globe,
  Lock,
  MoreHorizontal,
  Plus,
  Presentation,
  Radio,
  Search,
  Share2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { toStudioDeck, type DeckSummary, type DesignId } from "@annual/shared";
import { demo, toSlide } from "../local/project";
import { HandoffSlide } from "../handoff/HandoffSlide";
import { downloadFile, importPackageFile, message, useTeam } from "./api";
import { Logo, TeamHeader } from "./Logo";
import "./studio-dashboard.css";

type Filter = "all" | "mine" | "shared" | "public";
type Request =
  | { kind: "new"; design?: DesignId }
  | { kind: "json"; file: File }
  | { kind: "copy"; deck: DeckSummary };
interface Props {
  login: string;
  logout: () => void;
  headers: Record<string, string>;
  decks: DeckSummary[];
  loading: boolean;
  listError: string;
  filter: Filter;
  setFilter: (value: Filter) => void;
  query: string;
  setQuery: (s: string) => void;
  title: string;
  setTitle: (s: string) => void;
  isPublic: boolean;
  setPublic: (b: boolean) => void;
  reload: () => Promise<void>;
  openDeck: (id: string, replace?: boolean) => void;
  share: (deck: DeckSummary) => void;
  broadcast: (deck: DeckSummary) => void;
  fileRef: React.RefObject<HTMLInputElement | null>;
}

const date = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short", year: "numeric" });
const filters = [
  ["all", "Все"],
  ["mine", "Мои"],
  ["shared", "Доступны мне"],
  ["public", "Открытые"],
] as const;
const labels = {
  new: "Новая презентация",
  copy: "Копия презентации",
  json: "Импорт из JSON",
};

const starters = [
  { id: "cover", label: "Обложка" },
  { id: "poster", label: "Афиша" },
  { id: "example", label: "Пример" },
] as const;
type Starter = typeof starters[number]["id"];

function starter(title: string, design: DesignId, layout: Starter = "cover") {
  if (layout === "example") {
    return toStudioDeck({
      ...demo,
      title,
      design,
      slides: demo.slides.map((slide, index) => ({
        ...slide,
        title: index === 0 ? title : slide.title,
        notes: "",
        comment: "",
      })),
    }, false, true);
  }
  return toStudioDeck({
    format: "cuestage-local-1",
    title,
    design,
    theme: "royal-violet",
    slides: [
      {
        kind: "story",
        id: "cover",
        designLayout: layout,
        title,
        body: "",
        items: [],
        notes: "",
        comment: "",
      },
    ],
  });
}

export function StudioDashboard(props: Props) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { catalog, teamMode, user } = useTeam();
  const packs = catalog.packs.filter((pack) => catalog.enabledPackIds.includes(pack.id));
  const [request, setRequest] = useState<Request | null>(null);
  const [start, setStart] = useState<Starter>("cover");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [actions, setActions] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const { headers, login, filter, setFilter, query, setQuery, decks, title, setTitle, isPublic, setPublic } =
    props;
  const chosen = request?.kind === "new" ? request.design : undefined;
  const filtered = [...decks]
    .sort((a, b) => Number(a.role === "public") - Number(b.role === "public") || b.updatedAt - a.updatedAt)
    .filter((d) => {
      if (filter === "mine" && d.ownerLogin !== login) return false;
      if (filter === "shared" && (d.ownerLogin === login || !d.sharedWith.includes(login))) return false;
      if (filter === "public" && !d.isPublic) return false;
      return [d.title, d.subtitle, d.ownerLogin].some((s) =>
        s.toLowerCase().includes(query.trim().toLowerCase()),
      );
    });

  useEffect(() => {
    document.title = "Studio · CueStage";
    const close = (event: Event) => {
      if (!(event.target as Element)?.closest(".sd-actions")) setActions(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActions(null);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("focusin", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("focusin", close);
      document.removeEventListener("keydown", escape);
    };
  }, []);

  useEffect(() => {
    if (actions) document.querySelector(".sd-actions > div")?.scrollIntoView({block: "nearest"});
  }, [actions]);

  function begin(action: Request) {
    setError("");
    setActions(null);
    setStart("cover");
    setRequest(action);
    setPublic(false);
    setTitle(action.kind === "copy" ? action.deck.title + " (копия)" : "");
    dialog.current?.showModal();
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLInputElement>("input[type=text]")?.focus());
  }
  function close() {
    if (busy) return;
    dialog.current?.close();
    setRequest(null);
    setError("");
    setPublic(false);
    setTitle("");
  }

  async function create() {
    if (!request || busy) return;
    setBusy(true);
    setError("");
    try {
      const name = title.trim() || labels[request.kind];
      if (request.kind === "json" && /\.zip$/i.test(request.file.name)) {
        const res = await importPackageFile(request.file, { authHeaders: headers, isPublic, title: title.trim() || undefined });
        dialog.current?.close();
        setPublic(false);
        setTitle("");
        setRequest(null);
        setFilter("all");
        setQuery("");
        props.openDeck(res.deck.id, true);
        return;
      }
      if (request.kind === "json" && request.file.size > 65 * 1024 ** 2)
        throw new Error("Выберите файл до 65 МБ.");
      const rawConfig = chosen
        ? starter(name, chosen, start)
        : request.kind === "json"
          ? JSON.parse(await request.file.text())
          : undefined;
      const config =
        rawConfig?.format === "cuestage-local-1"
          ? toStudioDeck(rawConfig, true)
          : rawConfig;
      if (
        request.kind === "json" &&
        (!config ||
          !Array.isArray(config.slides) ||
          config.slides.some(
            (s: unknown) => typeof s !== "object" || !s || !("layout" in s) || !("data" in s),
          ))
      ) {
        throw new Error("Выберите презентацию Studio (.json / .cue.json) или пакет (.cuestage.zip).");
      }
      const response = await fetch("/api/studio/decks" + (config ? "/import-json" : ""), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(
          config
            ? { config, isPublic }
            : { title: name, cloneFromId: request.kind === "copy" ? request.deck.id : undefined, isPublic },
        ),
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok || !payload.deck?.id)
        throw new Error(payload.error || "Не удалось создать презентацию");
      dialog.current?.close();
      setPublic(false);
      setTitle("");
      setRequest(null);
      setFilter("all");
      setQuery("");
      props.openDeck(payload.deck.id);
    } catch (err) {
      setError(err instanceof SyntaxError ? "Проверьте формат JSON." : message(err));
    } finally {
      setBusy(false);
    }
  }
  async function deckAction(d: DeckSummary, action: "delete" | "download") {
    setActions(null);
    setError("");
    if (
      action === "delete" &&
      !window.confirm("Удалить «" + d.title + "» из Studio? Восстановить презентацию будет нельзя.")
    )
      return;
    try {
      const response = await fetch(
        "/api/studio/decks/" + encodeURIComponent(d.id) + (action === "download" ? "/export" : ""),
        {
          headers,
          method: action === "download" ? "GET" : "DELETE",
        },
      );
      if (!response.ok) throw new Error((await response.json()).error || "Не удалось выполнить действие");
      if (action === "download") downloadFile(await response.blob(), d.id + ".json");
      else await props.reload();
    } catch (err) {
      setError(message(err));
    }
  }

  return (
    <>
    {params.get("import") === "pptx" && (
      <PptxImportModal
        open
        createDeck
        products={[]}
        authHeaders={headers}
        onClose={() => setParams({}, { replace: true })}
        onImport={async ({ slides, title }) => {
          const config = {
            title, subtitle: "", year: new Date().getFullYear(), stageKey: "",
            curtain: { badge: "", title, subtitle: "", effect: "prism" },
            slides, products: [], speakers: [], polls: {}, quizzes: {},
          };
          const response = await fetch("/api/studio/decks/import-json", {
            method: "POST",
            headers: { "Content-Type": "application/json", ...headers },
            body: JSON.stringify({ config, isPublic: false }),
          });
          const result = await response.json();
          if (!response.ok || !result.deck?.id) throw new Error(result.error || "Не удалось сохранить презентацию");
          props.openDeck(result.deck.id, true);
        }}
      />
    )}
    <div className="studio-home">
      {teamMode ? (
        <TeamHeader />
      ) : (
        <header className="sd-simple">
          <Link to="/">
            <Logo />
          </Link>
          <span>@{login}</span>
          <button onClick={props.logout}>Сменить логин</button>
        </header>
      )}
      <main>
        <div className="sd-title">
          <h1>Studio</h1>
          <div>
            <input
              hidden
              ref={props.fileRef}
              type="file"
              accept=".zip,.cuestage.zip,.json,.cue.json,application/zip,application/json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) begin({ kind: "json", file });
                e.target.value = "";
              }}
            />
            <button onClick={() => props.fileRef.current?.click()}>
              <Upload size={18} />
              Импорт .zip / JSON
            </button>
            <button onClick={() => setParams({ import: "pptx" })}>
              <FileUp size={18} />
              PowerPoint и PDF
            </button>
          </div>
        </div>
        <section>
          <h2>Создать презентацию</h2>
          <div className="sd-start">
            <button onClick={() => begin({ kind: "new" })}>
              <span className="sd-thumb sd-blank">
                <Plus size={38} strokeWidth={1.6} />
              </span>
              Классическая
            </button>
            {packs.map((pack) => (
              <button key={pack.id} onClick={() => begin({ kind: "new", design: pack.id })}>
                <span className="sd-thumb" aria-hidden="true">
                  <HandoffSlide
                    design={pack.id}
                    slide={toSlide(demo.slides[0], demo.theme, "", pack.id)}
                    stepIndex={0}
                    staticFrame
                  />
                </span>
                {pack.name}
              </button>
            ))}
          </div>
        </section>
        <section>
          <div className="sd-title">
            <h2>
              Презентации <small>{filtered.length}</small>
            </h2>
            <label className="sd-search">
              <Search size={18} />
              <input
                type="search"
                placeholder="Название или владелец"
                aria-label="Поиск презентаций"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
          <div className="sd-filter">
            {filters.map(([key, text]) => (
              <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {text}
              </button>
            ))}
          </div>
          {error && !request && <p role="alert">{error}</p>}
          {props.listError && (
            <div role="alert">
              {props.listError} <button onClick={() => void props.reload()}>Повторить</button>
            </div>
          )}
          {props.loading && !decks.length ? (
            <p role="status">Загружаем презентации…</p>
          ) : props.listError && !decks.length ? null : !filtered.length ? (
            <div className="sd-empty">
              <img src={artworkUrl("illus/prep")} alt="" />
              {query || filter !== "all" ? (
                <div>
                  <h3>Ничего не нашлось</h3>
                  <button
                    onClick={() => {
                      setFilter("all");
                      setQuery("");
                    }}
                  >
                    Сбросить фильтры
                  </button>
                </div>
              ) : (
                <div>
                  <h3>Здесь появятся презентации Studio</h3>
                  <p>Выберите стиль выше или импортируйте файл.</p>
                </div>
              )}
            </div>
          ) : (
            <ul className="sd-list">
              {filtered.map((d, index) => {
                const owner = !d.ownerLogin || d.ownerLogin === login || user?.role === "admin";
                return (
                  <li key={d.id}>
                    <Link to={"/studio/" + encodeURIComponent(d.id)} title={"Открыть редактор · " + d.title}>
                      {d.firstSlideDesign ? (
                        <div className="sd-cover" aria-hidden="true">
                          <HandoffSlide
                            design={d.firstSlideDesign}
                            slide={{ ...starter(d.title, d.firstSlideDesign).slides[0], designLayout: d.firstSlideLayout }}
                            stepIndex={0}
                            staticFrame
                          />
                        </div>
                      ) : (
                        <i>
                          <Presentation size={23} />
                        </i>
                      )}
                      <div>
                        {index === 0 && !query && d.role !== "public" && <small className="sd-resume">Продолжить работу</small>}
                        <h3>{d.title}</h3>
                        <p>
                          {d.subtitle && d.subtitle + " · "}Слайдов · {d.slidesCount}
                          {d.productsCount ? " · Разделов " + d.productsCount : ""}
                        </p>
                      </div>
                      <div>
                        <p>
                          {d.ownerLogin ? "@" + d.ownerLogin : "Общая"}
                          {d.sharedWith.length > 0 ? " · +" + d.sharedWith.length : ""}
                        </p>
                        <p>
                          {d.isPublic ? <Globe size={14} /> : <Lock size={14} />}
                          {d.isPublic
                            ? "Открытая"
                            : d.sharedWith.length
                              ? "По приглашению"
                              : d.ownerLogin === login
                                ? "Только я"
                                : "Закрытая"}
                        </p>
                      </div>
                      <time dateTime={new Date(d.updatedAt).toISOString()}>{date.format(d.updatedAt)}</time>
                    </Link>
                    <div className="sd-tools">
                      <button onClick={() => props.share(d)} title="Доступ">
                        <Share2 size={17} />
                        <span>Доступ</span>
                      </button>
                      <button
                        onClick={() => props.broadcast(d)}
                        aria-label={d.broadcastLive ? "В эфире" : "Вещание"}
                        data-live={!!d.broadcastLive}
                      >
                        <Radio size={18} />
                        <span>
                          {d.broadcastLive ? "В эфире · " + (d.broadcastAudienceCount || 0) : "Вещание"}
                        </span>
                      </button>
                      <div className="sd-actions">
                        <button
                          aria-expanded={actions === d.id}
                          aria-label={"Ещё · " + d.title}
                          onClick={() => setActions(actions === d.id ? null : d.id)}
                        >
                          <MoreHorizontal size={21} />
                        </button>
                        {actions === d.id && (
                          <div>
                            {teamMode && (d.role === "owner" || d.role === "editor") && (
                              <button onClick={() => navigate("/results/" + encodeURIComponent(d.id))}>
                                <ChartColumn size={17} />
                                Результаты
                              </button>
                            )}
                            <button onClick={() => begin({ kind: "copy", deck: d })}>
                              <Copy size={17} />
                              Дублировать
                            </button>
                            <button onClick={() => void deckAction(d, "download")}>
                              <Download size={17} />
                              Скачать JSON
                            </button>
                            {owner && !d.broadcastLive && (
                              <button className="sd-delete" onClick={() => void deckAction(d, "delete")}>
                                <Trash2 size={17} />
                                Удалить
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
      <dialog
        ref={dialog}
        aria-labelledby="sd-heading"
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <div className="sd-title">
            <h2 id="sd-heading">{request && labels[request.kind]}</h2>
            <button disabled={busy} aria-label="Закрыть" type="button" onClick={close}>
              <X size={22} />
            </button>
          </div>
          {request?.kind === "json" ? (
            <p>{request.file.name}</p>
          ) : (
            <label>
              Название
              <input
                type="text"
                value={title}
                placeholder={(request && labels[request.kind]) || ""}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
          )}
          {chosen && (
            <fieldset className="sd-starters" disabled={busy}>
              <legend>С чего начать</legend>
              <div>
                {starters.map(({ id, label }) => (
                  <label key={id}>
                    <span className="sd-thumb" aria-hidden="true">
                      <HandoffSlide
                        design={chosen}
                        slide={id === "example"
                          ? toSlide(demo.slides[1], demo.theme, "", chosen)
                          : starter(title.trim() || labels.new, chosen, id).slides[0]}
                        stepIndex={0}
                        staticFrame
                      />
                    </span>
                    <span className="sd-choice">
                      <input
                        type="radio"
                        name="starter"
                        value={id}
                        aria-label={label}
                        checked={start === id}
                        onChange={() => setStart(id)}
                      />
                      {label}
                    </span>
                    <small>{id === "example" ? "6 слайдов с вопросом" : "1 слайд"}</small>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="sd-public">
            <input type="checkbox" checked={isPublic} onChange={(e) => setPublic(e.target.checked)} />
            Открыть доступ всем {teamMode ? "в команде" : "пользователям"}
          </label>
          {error && <p role="alert">{error}</p>}
          {error.includes(".cue.json") && <Link to="/local?import=1">Открыть локальный проект</Link>}
          <button className="sd-submit" disabled={busy}>
            {busy
              ? "Создаём…"
              : request?.kind === "json"
                ? "Импортировать"
                : "Создать презентацию"}
          </button>
        </form>
      </dialog>
    </div>
    </>
  );
}

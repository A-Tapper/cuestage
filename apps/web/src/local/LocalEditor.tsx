import { flushSync } from "react-dom";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import {
  CheckCheck,
  MessageSquareText,
  ListChecks,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FolderOpen,
  Monitor,
  Play,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  X,
  ArrowUp,
  ArrowDown,
  MessageSquare,
  FilePlus2,
  NotebookPen,
  Palette,
  RefreshCw,
} from "lucide-react";
import { ProjectImport, readLocalProject } from "./ProjectImport";
import { PresentationCheck } from "./PresentationCheck";
import { EditorDialog } from "./EditorDialog";
import {
  checkPresentation,
  type PresentationIssue,
  getSlideGuardrailWarnings,
  toStudioDeck,
  MOOD_THEME_LIST,
} from "@annual/shared";
import {
  blank,
  demo,
  movePage,
  names,
  projectSchema,
  steps,
  toSlide,
  type Page,
  type Project,
} from "./project";
import { Fields } from "./Fields";
import { Preview } from "./Preview";
import { checkProjectImages, checkImage, projectImageSize } from "./images";
import { draftSession, listDrafts } from "./storage";
import { message, useTeam } from "../team/api";
import { type DesignId } from "@annual/shared";
import { Logo } from "../team/Logo";
import { ReviewDialog } from "./ReviewDialog";
import { sectionOrdinal } from "../handoff/HandoffParts";
import { originalFor } from "./OriginalPicker";
import { StylePicker, supportsLayout, confirmSlotReset } from "./StylePicker";
import { ExportButton, SendButton } from "./FileActions";
import { Link, useLocation, useNavigate } from "react-router-dom";
import "./local.css";

type Revision = { project: Project; selected: string };
const start = (project: Project): Revision => ({ project, selected: project.slides[0].id });
function download(project: Project) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(project, null, 2)], { type: "application/json" }));
  link.download = (project.title || "Презентация") + ".cue.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
export default function LocalEditor() {
  const team = useTeam();
  const login = team.user?.login || "";
  const navigate = useNavigate();
  const locationState = useLocation();
  const entry = new URL(window.location.href);
  const [importing, setImporting] = useState(() => entry.searchParams.get("import") === "1");
  const [issues, setIssues] = useState<PresentationIssue[]>();
  const session = useRef<ReturnType<typeof draftSession> | undefined>(undefined);
  const draftId = useRef("");
  const sessionLogin = useRef(login);
  const mounted = useRef(false);
  const [incoming, setIncoming] = useState<Project>();
  const [reviewMode, setReviewMode] = useState(false);
  const bridgeKey =
    location.hostname === "127.0.0.1" && !team.teamMode
      ? new URLSearchParams(entry.hash.slice(1)).get("draft")
      : null;
  const readBridge = async () => {
    if (!bridgeKey || !/^[a-zA-Z0-9_-]{16,64}$/.test(bridgeKey))
      throw new Error("Отсутствует локальный файл");
    const response = await fetch("/draft/" + bridgeKey, { cache: "no-store" });
    if (!response.ok) throw new Error("Проверьте локальный путь к черновику");
    return checkProjectImages(projectSchema.parse(await response.json()));
  };
  const [rev, setRev] = useState(() => start(demo));
  const [status, setStatus] = useState("Открываем…");
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState("Слайд");
  const [playing, setPlaying] = useState(false);
  const [step, setStep] = useState(0);
  const [menu, setMenu] = useState("");
  const [notice, setNotice] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const editGroup = useRef<{ field: EventTarget; at: number } | undefined>(undefined);
  const undo = useRef<Revision[]>([]);
  const redo = useRef<Revision[]>([]);
  const saved = useRef<Project>(demo);
  const { project, selected } = rev;
  const { slides } = project;
  const index = slides.findIndex((s) => s.id === selected);
  const page = slides[index];

  useEffect(() => {
    let alive = true;
    document.title = "CueStage · Локальный редактор";
    const requestedId = entry.searchParams.get("id");
    if (session.current && sessionLogin.current === login && requestedId && requestedId === draftId.current) return;
    sessionLogin.current = login;
    session.current = undefined;
    draftId.current = "";
    setReady(false);
    setImporting(entry.searchParams.get("import") === "1");
    if (entry.searchParams.get("import") === "1") return;
    async function openDraft() {
      const q = entry.searchParams;
      const design = q.get("design") as DesignId;
      const fresh = q.get("new") === "1" || !!design || !!bridgeKey;
      const id = fresh ? crypto.randomUUID() : q.get("id") || (await listDrafts(login))[0]?.id || "current";
      const opened = draftSession(login, id);
      const prior = fresh ? undefined : await opened.read();
      if (!fresh && q.get("id") && !prior) {
        if (alive) {
          setNotice(
            "Такого черновика нет в этом браузере. Откройте сохранённый файл или вернитесь к своим проектам.",
          );
          setImporting(true);
        }
        return;
      }
      const approved = team.catalog.enabledPackIds;
      const picked = approved.includes(design) ? design : approved.includes("bets") ? "bets" : approved[0];
      const example: Project = { ...demo, design: q.get("design") === "classic" ? undefined : picked };
      const project = bridgeKey
        ? await readBridge()
        : prior ||
          (q.has("new")
            ? {
                ...example,
                title: "Новая презентация",
                slides: [{ ...blank("story"), designLayout: "cover" }],
              }
            : example);
      if (!alive) return;
      const target = prior ? id : await opened.save(project);
      if (!alive) return;
      saved.current = project;
      session.current = opened;
      draftId.current = target;
      undo.current = [];
      redo.current = [];
      setRev(start(project));
      setStatus("Сохранено локально");
      setReady(true);
      if (fresh || !q.has("id") || target !== id)
        navigate(entry.pathname + "?id=" + encodeURIComponent(target), { replace: true });
    }
    openDraft().catch(() => {
      if (!alive) return;
      setStatus("Нет автосохранения");
      setNotice("Не удалось открыть локальный черновик. Проверьте файл и скачайте правки перед выходом.");
      setImporting(true);
    });
    return () => {
      alive = false;
    };
  }, [locationState.search, locationState.hash, login]);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    const opened = session.current;
    if (!ready || !opened || saved.current === project) return;
    let alive = true;
    saved.current = project;
    setStatus("Сохранение…");
    opened.save(project)
      .then((id) => {
        if (mounted.current && session.current === opened && id !== draftId.current) {
          draftId.current = id;
          navigate(entry.pathname + "?id=" + encodeURIComponent(id), { replace: true });
          setNotice("Черновик изменили или удалили в другой вкладке. Ваши правки сохранены в отдельной копии.");
        }
        if (alive) setStatus("Сохранено локально");
      })
      .catch(() => {
        if (alive) setStatus("Ошибка сохранения. Скачайте проект.");
      });
    return () => {
      alive = false;
    };
  }, [project, ready]);
  useEffect(() => {
    function reveal() {
      const thumb = active.current;
      const list = thumb?.parentElement;
      if (!thumb || !list) return;
      const box = list.getBoundingClientRect();
      const item = thumb.getBoundingClientRect();
      const delta = (start: number, end: number) => Math.min(0, start) + Math.max(0, end);
      list.scrollBy(
        delta(item.left - box.left, item.right - box.right),
        delta(item.top - box.top, item.bottom - box.bottom),
      );
    }
    reveal();
    window.addEventListener("resize", reveal);
    return () => window.removeEventListener("resize", reveal);
  }, [selected, playing, ready]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest(".le-popup")) setMenu("");
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menu]);

  function commit(next: Project, id = selected) {
    const imageSize = projectImageSize(next);
    if (imageSize > 90 * 1024 ** 2) {
      setNotice("Слишком много изображений. Уменьшите размер файлов перед добавлением.");
      return;
    }
    if (next === project) return;
    // Group consecutive keystrokes in one field, keeping structural edits independent.
    const field = document.activeElement;
    const typing = field instanceof HTMLTextAreaElement ||
      (field instanceof HTMLInputElement && ["text", "number"].includes(field.type));
    const previous = editGroup.current;
    const at = performance.now();
    if (!typing || previous?.field !== field || at - previous.at > 900)
      undo.current = [...undo.current.slice(-39), rev];
    editGroup.current = typing ? { field, at } : undefined;
    redo.current = [];
    setRev({ project: next, selected: id });
    setMenu("");
  }
  function history(back: boolean) {
    editGroup.current = undefined;
    const val = (back ? undo : redo).current.pop();
    if (!val) return;
    (back ? redo : undo).current.push(rev);
    setRev(val);
    setMenu("");
  }
  function edit(next: Page) {
    if (next.kind === "story" && !originalFor(next.designLayout) && next.cards && next.items.filter((x) => x.trim()).length < 2) {
      next = { ...next, cards: false };
    }
    if (
      next.kind === "story" &&
      next.designLayout &&
      !supportsLayout(toSlide(next, project.theme, "", project.design), next.designLayout)
    ) {
      next = { ...next, designLayout: "auto" };
    }
    commit({ ...project, slides: slides.map((s) => (s.id === next.id ? next : s)) });
  }
  // Image reads can finish after typing, changing slides or opening a different file.
  const pendingImages = useRef(new Map<string, FileReader>());
  const applyImage = useRef<(source: Page, image?: string) => void>(() => {});
  useLayoutEffect(() => {
    applyImage.current = (source, image) => {
      const current = slides.find(s => s.id === source.id);
      if (!current || current.kind !== source.kind || (source.kind !== "story" && source.kind !== "image")) return;
      if ((current.kind === "story" || current.kind === "image") && current.image === source.image) {
        if (image) edit({ ...current, image });
        else setNotice("Слайд " + (slides.indexOf(current) + 1) + ". Не удалось прочитать изображение. Выберите другой файл.");
      }
    };
  });
  useEffect(() => () => {
    session.current = undefined;
    pendingImages.current.clear();
  }, []);
  function loadImage(file: File) {
    const opened = session.current;
    const reader = new FileReader();
    pendingImages.current.set(page.id, reader);
    const finish = (image?: string) => {
      if (pendingImages.current.get(page.id) !== reader) return;
      pendingImages.current.delete(page.id);
      if (session.current === opened) applyImage.current(page, image);
    };
    reader.onload = async () => {
      const image = String(reader.result);
      try {
        await checkImage(image);
      } catch {
        finish();
        return;
      }
      finish(image);
    };
    reader.onerror = () => finish();
    reader.readAsDataURL(file);
  }
  function select(i: number) {
    if (slides[i]) setRev({ project, selected: slides[i].id });
    setStep(0);
    setMenu("");
  }
  function insert(s: Page) {
    const list = [...slides];
    list.splice(index + 1, 0, s);
    commit({ ...project, slides: list }, s.id);
    setTab("Слайд");
  }
  function remove() {
    if (slides.length === 1) return;
    const list = slides.filter((s) => s.id !== selected);
    commit({ ...project, slides: list }, list[Math.min(index, list.length - 1)].id);
  }
  function check(explicit = false) {
    let result;
    try { result = checkPresentation(toStudioDeck(project, true, false)); }
    catch (error) { setNotice(error instanceof Error ? error.message : String(error)); return; }
    if (!explicit && !result.length) present();
    else setIssues(result);
  }
  function present(fromStart = false) {
    setIssues(undefined);
    if (fromStart) select(0);
    setMenu("");
    setStep(0);
    setPlaying(true);
    document.documentElement.requestFullscreen?.().catch(() => {});
  }
  function exit() {
    setPlaying(false);
    setStep(0);
    if (document.fullscreenElement) void document.exitFullscreen();
  }
  function advance(direction: number) {
    if (direction === 1 && step < steps(page)) {
      setStep(step + 1);
      return;
    }
    if (direction === -1 && step > 0) {
      setStep(step - 1);
      return;
    }
    if (slides[index + direction]) {
      select(index + direction);
      if (direction === -1) setStep(steps(slides[index - 1]));
    }
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        if (playing) exit();
        else if (incoming) setIncoming(undefined);
        else setMenu("");
        return;
      }
      if (e.key === "F5" && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        if (ready && !playing && !incoming && !e.repeat) check();
        return;
      }
      if (
        incoming ||
        (e.target as HTMLElement).closest("input,textarea,select,[contenteditable=true],[role=dialog]") ||
        !ready
      )
        return;
      if (!playing && e.key.toLowerCase() === "z" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        history(!e.shiftKey);
        return;
      }
      if (e.target instanceof HTMLButtonElement && e.key === " ") return;
      const dir = ["ArrowRight", "PageDown", " "].includes(e.key)
        ? 1
        : ["ArrowLeft", "PageUp"].includes(e.key)
          ? -1
          : 0;
      if (dir) {
        e.preventDefault();
        if (playing) advance(dir);
        else select(index + dir);
      }
    };
    const leave = () => {
      if (!document.fullscreenElement) {
        setPlaying(false);
        setStep(0);
      }
    };
    window.addEventListener("keydown", key);
    document.addEventListener("fullscreenchange", leave);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("fullscreenchange", leave);
    };
  });

  async function openCopy(p: Project) {
    const previousSession = session.current;
    const opened = draftSession(login, crypto.randomUUID());
    let id: string;
    try {
      id = await opened.save(p);
    } catch {
      throw new Error("Не удалось сохранить новый черновик. Проверьте доступное место в браузере.");
    }
    if (!mounted.current || previousSession !== session.current) return;
    saved.current = p;
    session.current = opened;
    draftId.current = id;
    setReady(true);
    setStatus("Сохранено локально");
    setImporting(false);
    navigate(entry.pathname + "?id=" + id, { replace: true });
    undo.current = [];
    redo.current = [];
    setRev(start(p));
    setTab("Слайд");
    setNotice("");
  }
  function replace(p: Project) {
    setMenu("");
    void openCopy(p).catch((e) => setNotice(message(e)));
  }
  if (importing) return <ProjectImport open={openCopy} notice={notice} />;
  if (!ready) return <main className="le-loading">{status}</main>;
  if (playing)
    return (
      <main className="le-show">
        <div className="le-show-frame" onClick={() => advance(1)}>
          <Preview project={project} index={index} step={step} />
        </div>
        <div className="le-controls">
          <span>{index + 1} / {slides.length}</span>
          <button aria-label="Назад" disabled={!index && !step} onClick={() => advance(-1)}>
            <ChevronLeft />
          </button>
          <button onClick={() => (index === slides.length - 1 && step === steps(page) ? exit() : advance(1))}>
            {index === slides.length - 1 && step === steps(page) ? "Завершить" : "Далее"}
            <ChevronRight size={16} />
          </button>
          <button onClick={exit} aria-label="Выйти из показа">
            <X />
          </button>
        </div>
      </main>
    );
  const slide = toSlide(page, project.theme, "check-", project.design);
  const warnings = getSlideGuardrailWarnings(slide);
  const styleName = project.design
    ? team.catalog.packs.find((p) => p.id === project.design)?.name
    : MOOD_THEME_LIST.find((t) => t.id === project.theme)?.name;
  const comments = slides.map((s, i) => ({ ...s, i })).filter((s) => s.comment.trim());
  const notes = (
    <label className="le-notes">
      <span>
        <NotebookPen size={16} />
        Заметки для выступления
      </span>
      <textarea
        value={page.notes}
        onChange={(e) => edit({ ...page, notes: e.target.value })}
        placeholder="Добавьте подсказку для себя…"
      />
    </label>
  );
  if (!page.title.trim()) warnings.push("Добавьте заголовок.");
  if (page.kind === "image" && !page.image) warnings.push("Выберите изображение перед показом.");
  if (page.kind === "question" && page.choices.some((c) => !c.trim()))
    warnings.push("Заполните пустые варианты.");
  return (
    <main className="le" onBlur={() => { editGroup.current = undefined; }}
      onPointerDownCapture={() => { editGroup.current = undefined; }}>
      <header className="le-head">
        {team.teamMode ? (
          <Link className="le-brand" to="/" title="На главную" aria-label="На главную">
            <Logo />
          </Link>
        ) : (
          <div className="le-brand">
            <Logo />
          </div>
        )}
        <div className="le-popup">
          <button
            className="le-button"
            aria-expanded={menu === "file"}
            onClick={() => setMenu(menu === "file" ? "" : "file")}
          >
            Файл <ChevronDown size={14} />
          </button>
          {menu === "file" && (
            <div className="le-menu">
              <button
                onClick={() =>
                  replace({
                    ...demo,
                    design: project.design,
                    theme: project.theme,
                    title: "Новая презентация",
                    slides: [{ ...blank("story"), designLayout: "cover" }],
                  })
                }
              >
                <FilePlus2 />
                Новая презентация
              </button>
              <button
                onClick={() => {
                  setMenu("");
                  setReviewMode(false);
                  file.current?.click();
                }}
              >
                <FolderOpen />
                Открыть .cue.json
              </button>
              <button
                onClick={() => {
                  download(project);
                  setMenu("");
                }}
              >
                <Download />
                Скачать проект
              </button>
              <button
                onClick={() =>
                  replace({
                    ...structuredClone(demo),
                    design: team.catalog.enabledPackIds.includes("bets")
                      ? "bets"
                      : team.catalog.enabledPackIds[0],
                  })
                }
              >
                <Monitor />
                Открыть демопример
              </button>
            </div>
          )}
          <input
            type="file"
            ref={file}
            accept=".json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              try {
                const parsed = await readLocalProject(f);
                if (reviewMode) setIncoming(parsed);
                else await openCopy(parsed);
              } catch (e) {
                setNotice(message(e));
              }
            }}
          />
        </div>
        <textarea rows={1}
          className="le-name"
          aria-label="Название презентации"
          value={project.title}
          onChange={(e) => commit({ ...project, title: e.target.value })}
        />
        <span
          className="le-status"
          role="status"
          data-error={status.startsWith("Ошибка") || status.startsWith("Нет")}
        >
          {status === "Сохранено локально" && <CheckCheck size={16} />}
          {status}
        </span>
        <div className="le-tools">
          <button
            className="le-icon"
            title="Отменить"
            disabled={!undo.current.length}
            onClick={() => history(true)}
          >
            <Undo2 />
          </button>
          <button
            className="le-icon"
            title="Повторить"
            disabled={!redo.current.length}
            onClick={() => history(false)}
          >
            <Redo2 />
          </button>
          <ExportButton getDeck={() => toStudioDeck(project, true, false)} />
          {team.teamMode && (
            <SendButton
              project={project}
              onLinkedDeck={(deckId, version) =>
                commit({ ...project, remoteDeckId: deckId, remoteVersion: version, remoteSyncedAt: Date.now() })
              }
            />
          )}
          <button className="le-button le-play" aria-keyshortcuts="F5" title={"Показ со слайда " + (index + 1) + " · F5"} onClick={() => check()}>
            <Play size={15} fill="currentColor" />
            Показ
          </button>
        </div>
      </header>
      <aside className="le-rail">
        <div className="le-rail-title">
          Слайды <span>{slides.length}</span>
        </div>
        <div className="le-thumbs">
          {slides.map((s, i) => (
            <button
              key={s.id}
              ref={i === index ? active : undefined}
              aria-label={"Слайд " + (i + 1) + ". " + s.title}
              aria-current={i === index}
              onClick={() => select(i)}
            >
              <span>{i + 1}</span>
              <div aria-hidden="true">
                <Preview project={project} index={i} small />
              </div>
              {s.comment && <MessageSquare size={13} />}
            </button>
          ))}
        </div>
        <div className="le-popup le-add">
          <button
            className="le-button"
            disabled={slides.length >= 80}
            aria-label="Добавить слайд"
            aria-expanded={menu === "add"}
            onClick={() => setMenu(menu === "add" ? "" : "add")}
          >
            <Plus />
            <span>Слайд</span>
            <ChevronDown />
          </button>
          {menu === "add" && (
            <div className="le-menu">
              {(Object.keys(names) as Page["kind"][]).map((k) => (
                <button key={k} onClick={() => insert(blank(k))}>
                  {names[k]}
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>
      <section className="le-work">
        <div className="le-board">
          <div className="le-sheet">
            <div className="le-bar">
              <span>
                {index + 1} / {slides.length}
              </span>
              <button
                className="le-style-link"
                title="Оформление презентации"
                onClick={() => {
                  setTab("Стиль");
                  requestAnimationFrame(() => panel.current?.scrollIntoView({ block: "nearest" }));
                }}
              >
                <Palette size={16} />
                <span>{styleName}</span>
              </button>
              <button
                className="le-icon le-verify"
                onClick={() => check(true)}
                title="Проверить презентацию"
                aria-label="Проверить презентацию"
              >
                <ListChecks />
                <span>Проверить</span>
              </button>
              <button
                className="le-icon"
                title="Переместить вверх"
                disabled={!index}
                onClick={() => commit(movePage(project, index, index - 1))}
              >
                <ArrowUp />
              </button>
              <button
                className="le-icon"
                title="Переместить вниз"
                disabled={index === slides.length - 1}
                onClick={() => commit(movePage(project, index, index + 1))}
              >
                <ArrowDown />
              </button>
              <button
                className="le-icon"
                title="Дублировать"
                disabled={slides.length >= 80}
                onClick={() => insert({ ...page, id: crypto.randomUUID(), comment: "" })}
              >
                <Copy />
              </button>
              <button
                className="le-icon"
                title="Удалить слайд"
                disabled={slides.length <= 1}
                onClick={remove}
              >
                <Trash2 />
              </button>
            </div>
            <div className="le-stage">
              <Preview project={project} index={index} small={Boolean(project.design)} />
              <button className="le-edit-slide" aria-label="Изменить текст слайда" title="Изменить текст слайда"
                onClick={() => {
                  flushSync(() => setTab("Слайд"));
                  const input = panel.current?.querySelector<HTMLTextAreaElement>(".le-field textarea");
                  input?.focus();
                  input?.select();
                }} />
            </div>
          </div>
        </div>
        {notes}
      </section>
      <aside className="le-side">
        <div className="le-tabs">
          {["Слайд", "Стиль", "Агент", "Заметки"].map((t) => (
            <button
              key={t}
              className={t === "Заметки" ? "le-mobile-tab" : undefined}
              aria-pressed={tab === t}
              onClick={() => setTab(t)}
            >
              {t === "Агент" && <MessageSquareText size={15} />}
              {t}
              {t === "Агент" && comments.length > 0 && <span>{comments.length}</span>}
            </button>
          ))}
        </div>
        <div ref={panel} className="le-panel" key={selected + tab}>
          {notice && (
            <button role="alert" onClick={() => setNotice("")}>
              {notice} <X size={15} />
            </button>
          )}
          {tab === "Слайд" && (
            <>
              <h2>{names[page.kind]}</h2>
              {warnings.map((w) => (
                <p key={w} role="alert">
                  {w}
                </p>
              ))}
              <Fields
                page={page}
                update={edit}
                loadImage={loadImage}
                design={project.design}
                quizGroups={Array.from(
                  new Set(
                    project.slides
                      .filter((s): s is Extract<Page, { kind: "question" }> => s.kind === "question" && s.correct !== null)
                      .map((s) => s.quizGroup?.trim() || "Квиз"),
                  ),
                )}
                onAddQuizResults={(groupName) =>
                  insert({
                    id: crypto.randomUUID(),
                    kind: "quiz-results",
                    title: groupName === "__all__" ? "Итоги квизов" : `Итоги · ${groupName}`,
                    quizGroup: groupName,
                    caption: "",
                    notes: "",
                    comment: "",
                  })
                }
              />
            </>
          )}
          {tab === "Заметки" && notes}
          {tab === "Стиль" && (
            <StylePicker
              slide={slide}
              ordinal={sectionOrdinal(slides, index)}
              scope="local"
              localStory={page.kind === "story" ? page.title : undefined}
              update={({ design, theme, layout }) => {
                if (design === project.design && (!theme || theme === project.theme) &&
                  (!layout || layout === (page.kind === "story" && page.designLayout || "auto"))) return;
                if (page.kind !== "story" && layout && layout !== "auto") return;
                const chosen = originalFor(layout);
                if (chosen && (chosen.packId !== design || page.kind !== "story")) return;
                let reset = false;
                const changed = slides.map((s): Page => {
                  const old = originalFor(s.designLayout);
                  const target = s.id === selected && layout ? layout :
                    old && old.packId !== design ? "auto" : s.designLayout;
                  if (target === s.designLayout) return s;
                  const next = { ...s, designLayout:target };
                  if (next.kind === "story" && next.templateValues) {
                    reset = true;
                    delete next.templateValues;
                  }
                  return next;
                });
                if (reset && !confirmSlotReset()) return;
                commit({ ...project, design, theme:theme ?? project.theme, slides:changed });
                if (chosen) setTab("Слайд");
              }}
            />
          )}
          {tab === "Агент" && (
            <>
              <h2>Задание агенту</h2>
              <label className="le-field">
                <span>Комментарий к слайду {index + 1}</span>
                <textarea
                  rows={4}
                  value={page.comment}
                  placeholder="Например, сравни с прошлым кварталом и сохрани заголовок"
                  onChange={(e) => edit({ ...page, comment: e.target.value })}
                />
              </label>
              {comments.length > 0 && (
                <div className="le-comments">
                  <strong>Все комментарии</strong>
                  {comments.map((s) => (
                    <button
                      type="button"
                      key={s.id}
                      onClick={() => select(s.i)}
                      aria-current={s.id === selected}
                    >
                      <span>{s.i + 1}</span>
                      <span>{s.comment}</span>
                      <ArrowRight size={14} />
                    </button>
                  ))}
                </div>
              )}
              <button className="le-button le-play" onClick={() => download(project)}>
                <Download /> Скачать .cue.json
              </button>
              <p>
                Передайте файл агенту в своём чате. Внутри будут слайды, заметки, изображения и комментарии.
              </p>
              <h2>Ответ агента</h2>
              <p>Выберите полученный файл и отметьте правки, которые хотите принять.</p>
              {bridgeKey && (
                <button
                  className="le-button"
                  onClick={async () => {
                    try {
                      setIncoming(await readBridge());
                    } catch (e) {
                      setNotice(message(e));
                    }
                  }}
                >
                  <RefreshCw />
                  Проверить правки агента
                </button>
              )}
              <button
                className="le-button"
                onClick={() => {
                  setReviewMode(true);
                  file.current?.click();
                }}
              >
                <FolderOpen />
                Сравнить с ответом агента
              </button>
            </>
          )}
        </div>
      </aside>
      {issues && (
        <EditorDialog
          title="Перед показом"
          close={() => setIssues(undefined)}
          footer={
            <>
              <button className="le-button" onClick={() => setIssues(undefined)}>
                К правкам
              </button>
              {!issues.some((i) => i.severity === "error") && (
                <>
                  {index > 0 && (
                    <button className="le-button" onClick={() => present(true)}>
                      С начала
                    </button>
                  )}
                  <button className="le-button le-play" onClick={() => present()}>
                    <Play />
                    {index > 0 ? "Со слайда " + (index + 1) : "Начать показ"}
                  </button>
                </>
              )}
            </>
          }
        >
          {issues.length > 0 ? (
            <PresentationCheck
              issues={issues}
              ids={slides.map((s) => s.id)}
              jump={(id) => {
                select(slides.findIndex((s) => s.id === id));
                setTab("Слайд");
                setIssues(undefined);
              }}
            />
          ) : (
            <p>Готово к показу. Проверено слайдов — {slides.length}.</p>
          )}
          <p className="le-hint">Стрелки переключают слайды и шаги. Esc завершает показ.</p>
        </EditorDialog>
      )}
      {incoming && (
        <ReviewDialog
          current={project}
          incoming={incoming}
          close={() => setIncoming(undefined)}
          accept={(next) => {
            const valid = next.slides.some((s) => s.id === selected)
              ? selected
              : next.slides[Math.min(index, next.slides.length - 1)].id;
            commit(next, valid);
            setIncoming(undefined);
            setNotice("");
            setTab("Слайд");
          }}
        />
      )}
    </main>
  );
}

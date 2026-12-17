import { useEffect, useRef, useState } from "react";
import {
  CheckCheck,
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
import { getSlideGuardrailWarnings, toStudioDeck, MOOD_THEME_LIST } from "@annual/shared";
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
import { draft, listDrafts } from "./storage";
import { message, useTeam } from "../team/api";
import { type DesignId } from "@annual/shared";
import { Logo } from "../team/Logo";
import { ReviewDialog } from "./ReviewDialog";
import { StylePicker, supportsLayout } from "./StylePicker";
import { ExportButton, SendButton } from "./FileActions";
import { Link, useNavigate } from "react-router-dom";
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
  const [entry] = useState(() => new URL(window.location.href));
  const [draftId, setDraftId] = useState("");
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
    return projectSchema.parse(await response.json());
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
    async function openDraft() {
      const q = entry.searchParams;
      const design = q.get("design") as DesignId;
      const fresh = q.get("new") === "1" || !!design || !!bridgeKey;
      const id = fresh ? crypto.randomUUID() : q.get("id") || (await listDrafts(login))[0]?.id || "current";
      const prior = fresh ? undefined : await draft(undefined, login, id);
      const approved = team.catalog.enabledPackIds;
      const picked = approved.includes(design) ? design : approved.includes("bets") ? "bets" : approved[0];
      const example: Project = { ...demo, design: picked };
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
      if (!prior) await draft(project, login, id);
      if (!alive) return;
      saved.current = project;
      setDraftId(id);
      setRev(start(project));
      setStatus("Сохранено локально");
      setReady(true);
      if (fresh || !q.has("id"))
        navigate(entry.pathname + "?id=" + encodeURIComponent(id), { replace: true });
    }
    openDraft().catch(() => {
      if (!alive) return;
      setStatus("Нет автосохранения");
      setNotice("Не удалось открыть локальный черновик. Проверьте файл и скачайте правки перед выходом.");
      setReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    if (!ready || !draftId || saved.current === project) return;
    let alive = true;
    saved.current = project;
    setStatus("Сохранение…");
    draft(project, login, draftId)
      .then(() => {
        if (alive) setStatus("Сохранено локально");
      })
      .catch(() => {
        if (alive) setStatus("Ошибка сохранения. Скачайте проект.");
      });
    return () => {
      alive = false;
    };
  }, [project, ready, draftId, login]);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selected, playing]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest(".le-popup")) setMenu("");
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menu]);

  function commit(next: Project, id = selected) {
    const imageSize = next.slides.reduce((sum, s) => sum + ("image" in s && s.image ? s.image.length : 0), 0);
    if (imageSize > 90 * 1024 ** 2) {
      setNotice("Слишком много изображений. Уменьшите размер файлов перед добавлением.");
      return;
    }
    if (next === project) return;
    undo.current = [...undo.current.slice(-39), rev];
    redo.current = [];
    setRev({ project: next, selected: id });
    setMenu("");
  }
  function history(back: boolean) {
    const val = (back ? undo : redo).current.pop();
    if (!val) return;
    (back ? redo : undo).current.push(rev);
    setRev(val);
    setMenu("");
  }
  function edit(next: Page) {
    if (next.kind === "story" && next.cards && next.items.filter((x) => x.trim()).length < 2) {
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
  function present() {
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
      if (e.key === "Escape") {
        if (playing) exit();
        else if (incoming) setIncoming(undefined);
        else setMenu("");
        return;
      }
      if (
        incoming ||
        (e.target as HTMLElement).closest("input,textarea,select,[contenteditable=true],[role=dialog]") ||
        document.querySelector("dialog[open]")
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

  function replace(p: Project) {
    if (!window.confirm("Открыть другой проект вместо текущего? Предыдущий можно вернуть кнопкой отмены."))
      return;
    const id = crypto.randomUUID();
    setDraftId(id);
    navigate(entry.pathname + "?id=" + id, { replace: true });
    commit(p, p.slides[0].id);
    setTab("Слайд");
    setNotice("");
  }
  if (!ready) return <main className="le-loading">{status}</main>;
  if (playing)
    return (
      <main className="le-show">
        <div className="le-show-frame" onClick={() => advance(1)}>
          <Preview project={project} index={index} step={step} />
        </div>
        <div className="le-controls">
          <button aria-label="Назад" onClick={() => advance(-1)}>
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
    <main className="le">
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
              <button onClick={() => replace(structuredClone(demo))}>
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
                if (f.size > 100 * 1024 * 1024) {
                  setTab("Слайд");
                  setNotice("Файл больше 100 МБ.");
                  return;
                }
                const parsed = projectSchema.safeParse(JSON.parse(await f.text()));
                if (!parsed.success) throw new Error();
                if (reviewMode) setIncoming(parsed.data);
                else replace(parsed.data);
              } catch {
                setTab("Слайд");
                setNotice("Проверьте формат файла. Поддерживаются проекты CueStage Local версии 1.");
              }
            }}
          />
        </div>
        <input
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
          {team.teamMode && <SendButton project={project} />}
          <button className="le-button le-play" onClick={present}>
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
                onClick={() => setTab("Стиль")}
              >
                <Palette size={16} />
                <span>{styleName}</span>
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
              {t}
              {t === "Агент" && page.comment && " •"}
            </button>
          ))}
        </div>
        <div className="le-panel" key={selected + tab}>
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
              <Fields page={page} update={edit} design={project.design} />
            </>
          )}
          {tab === "Заметки" && notes}
          {tab === "Стиль" && (
            <StylePicker
              slide={slide}
              scope="local"
              update={({ design, theme, layout }) => {
                commit({
                  ...project,
                  design,
                  theme: theme ?? project.theme,
                  slides: layout
                    ? slides.map((s) => (s.id === selected ? { ...s, designLayout: layout } : s))
                    : slides,
                });
              }}
            />
          )}
          {tab === "Агент" && (
            <>
              <h2>Задание агенту</h2>
              <label className="le-field">
                <span>Комментарий к слайду {index + 1}</span>
                <textarea
                  rows={6}
                  value={page.comment}
                  placeholder="Что поменять, а что оставить?"
                  onChange={(e) => edit({ ...page, comment: e.target.value })}
                />
              </label>
              <p>
                Скачайте проект и передайте файл своему агенту. Комментарии, заметки и изображения войдут в
                файл. Автоматической отправки нет.
              </p>
              <button className="le-button" onClick={() => download(project)}>
                <Download />
                Скачать .cue.json
              </button>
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

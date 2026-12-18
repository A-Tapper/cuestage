import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CloudUpload, Download, FileText, MonitorPlay, Presentation } from "lucide-react";
import {
  MOOD_THEME_LIST,
  blockingFigureIssue,
  toStudioDeck,
  type DeckSummary,
  type Product,
  type PublicPresentationConfig,
  type ThemeId
} from "@annual/shared";
import { message, sendProject, useTeam } from "../team/api";
import type { ExportFormat } from "../exports/exportPresentation";
import { EditorDialog } from "./EditorDialog";
import type { Project } from "./project";

const formats = [
  {
    id: "html",
    label: "HTML",
    text: "Показ в браузере со всеми шагами и ответами, без интернета.",
    icon: MonitorPlay,
  },
  { id: "pdf", label: "PDF", text: "Страницы для чтения и печати.", icon: FileText },
  { id: "pptx", label: "PowerPoint", text: "Презентация в формате PPTX.", icon: Presentation },
] as const;

export function ExportButton({
  getDeck,
  studio = false,
}: {
  getDeck: () => PublicPresentationConfig;
  studio?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ExportFormat>("html");
  const [editable, setEditable] = useState(true);
  const [steps, setSteps] = useState(false);
  const [progress, setProgress] = useState<number>();
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const busy = progress !== undefined;
  const close = () => {
    setOpen(false);
    setError("");
    setDone("");
  };
  async function save() {
    setError("");
    setProgress(0);
    setDone("");
    try {
      const deck = getDeck();
      const { exportPresentation } = await import("../exports/exportPresentation");
      await exportPresentation(format, deck, setProgress, steps, editable);
      setDone("Файл " + format.toUpperCase() + " готов. Проверьте загрузки браузера.");
    } catch (e) {
      setError(message(e));
    } finally {
      setProgress(undefined);
    }
  }
  return (
    <>
      <button
        className={studio ? "le-studio-button" : "le-button le-export"}
        aria-label="Экспорт"
        title="Экспорт"
        onClick={() => setOpen(true)}
      >
        <Download />
        <span>Экспорт</span>
      </button>
      {open && (
        <EditorDialog
          title="Экспорт презентации"
          close={close}
          busy={busy}
          footer={
            <>
              <button className="le-button" disabled={busy} onClick={close}>
                Закрыть
              </button>
              <button className="le-button le-play" disabled={busy} onClick={save}>
                <Download />
                {busy ? "Подготовка… " + Math.round(progress * 100) + "%" : "Скачать " + format.toUpperCase()}
              </button>
            </>
          }
        >
          <fieldset className="le-formats" disabled={busy}>
            <legend className="sr-only">Формат файла</legend>
            {formats.map(({ id, label, text, icon: Icon }) => (
              <label key={id}>
                <Icon />
                <span>
                  <strong>{label}</strong>
                  <small>{text}</small>
                </span>
                <input
                  type="radio"
                  name="export-format"
                  checked={format === id}
                  onChange={() => {
                    setFormat(id);
                    setError("");
                    setDone("");
                  }}
                />
              </label>
            ))}
          </fieldset>
          {format === "pptx" && (
            <label className="le-check">
              <input
                type="checkbox"
                checked={editable}
                disabled={busy}
                onChange={() => {
                  setEditable(!editable);
                  setDone("");
                }}
              />
              <span>
                Редактируемый текст
                <small>
                  Текст в Arial, графика в виде изображений. Снимите отметку, чтобы сохранить точные снимки
                  слайдов.
                </small>
              </span>
            </label>
          )}
          {format !== "html" && (
            <label className="le-check">
              <input
                type="checkbox"
                checked={steps}
                disabled={busy}
                onChange={() => {
                  setSteps(!steps);
                  setDone("");
                }}
              />
              <span>
                Включить все шаги и правильные ответы
                <small>По умолчанию сохраняется один кадр на слайд.</small>
              </span>
            </label>
          )}
          <p className="le-hint">Файл создаётся в этом браузере. Сбор голосов доступен только в Studio.</p>
          {busy && <progress value={progress} max={1} aria-label="Экспорт презентации" />}
          {done && <p role="status">{done}</p>}
          {error && <p role="alert">{error}</p>}
        </EditorDialog>
      )}
    </>
  );
}

export function SendButton({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="le-button le-send" onClick={() => setOpen(true)}>
        <CloudUpload />В Studio
      </button>
      {open && <SendDialog project={project} close={() => setOpen(false)} />}
    </>
  );
}

function SendDialog({ project, close }: { project: Project; close: () => void }) {
  const navigate = useNavigate();
  const { catalog, user } = useTeam();
  const [notes, setNotes] = useState(false);
  const [destination, setDestination] = useState<"new" | "section">("new");
  const [decks, setDecks] = useState<DeckSummary[]>([]);
  const [decksLoaded, setDecksLoaded] = useState(false);
  const [targetDeckId, setTargetDeckId] = useState("");
  const [targetProducts, setTargetProducts] = useState<Product[]>([]);
  const [targetSection, setTargetSection] = useState<string>("__new__");
  const [newSectionName, setNewSectionName] = useState(() => (project.title || "Новый раздел").slice(0, 60));
  const [newSectionTheme, setNewSectionTheme] = useState<ThemeId>("aurora-gold");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (destination !== "section" || decksLoaded) return;
    let alive = true;
    fetch("/api/studio/decks", { cache: "no-store" })
      .then((r) => r.json())
      .then((data: { decks?: DeckSummary[] }) => {
        if (!alive) return;
        const list = Array.isArray(data.decks) ? data.decks : [];
        setDecks(list);
        setDecksLoaded(true);
        if (list[0] && !targetDeckId) setTargetDeckId(list[0].id);
      })
      .catch(() => {
        if (alive) setDecksLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, [destination, decksLoaded, targetDeckId]);

  useEffect(() => {
    if (destination !== "section" || !targetDeckId) {
      setTargetProducts([]);
      return;
    }
    let alive = true;
    fetch(`/api/studio/decks/${encodeURIComponent(targetDeckId)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((data: { deck?: PublicPresentationConfig }) => {
        if (!alive) return;
        setTargetProducts(Array.isArray(data.deck?.products) ? data.deck!.products : []);
      })
      .catch(() => {
        if (alive) setTargetProducts([]);
      });
    return () => {
      alive = false;
    };
  }, [destination, targetDeckId]);

  const disabled = project.design && !catalog.enabledPackIds.includes(project.design);
  const validation = useMemo(() => {
    try {
      const config = toStudioDeck(project, notes);
      const issue = blockingFigureIssue(config);
      if (issue) return { bytes: 0, error: issue };
      // sendProject uses "local-" plus a 36-character UUID.
      return { bytes: new Blob([JSON.stringify({ config, isPublic: false, requestId: "local-" + "0".repeat(36) })]).size, error: "" };
    } catch (error) { return { bytes: 0, error: message(error) }; }
  }, [project, notes]);
  const { bytes } = validation;
  const large = bytes > 65 * 1024 ** 2;
  async function send() {
    setBusy(true);
    setError("");
    try {
      if (destination === "section") {
        if (!targetDeckId) throw new Error("Выберите целевую презентацию в Studio");
        const config = toStudioDeck(project, notes);
        const productId =
          targetSection === "__new__" || targetSection === "__general__" ? null : targetSection;
        const newProduct =
          targetSection === "__new__"
            ? {
                name: (newSectionName.trim() || project.title || "Новый раздел").slice(0, 60),
                tagline: "Импортированный раздел",
                themeId: newSectionTheme,
                slotDurationSec: 480,
              }
            : undefined;
        const res = await fetch(`/api/studio/decks/${encodeURIComponent(targetDeckId)}/import-section`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            productId,
            newProduct,
            slides: config.slides,
            polls: config.polls,
            quizzes: config.quizzes,
          }),
        });
        const json = (await res.json()) as { ok?: boolean; error?: string };
        if (!res.ok || !json.ok) {
          throw new Error(json.error || "Не удалось импортировать презентацию в раздел");
        }
        navigate("/studio/" + encodeURIComponent(targetDeckId));
        return;
      }
      const { deck } = await sendProject(project, notes);
      navigate("/studio/" + encodeURIComponent(deck.id));
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  return (
    <EditorDialog
      title="Отправить в Studio?"
      close={close}
      busy={busy}
      footer={
        <>
          <button className="le-button" disabled={busy} onClick={close}>
            Отмена
          </button>
          <button
            className="le-button le-play"
            disabled={busy || large || disabled || Boolean(validation.error) || (destination === "section" && !targetDeckId)}
            onClick={send}
          >
            <CloudUpload />
            {busy
              ? "Отправляем…"
              : destination === "section"
                ? "Импортировать в раздел"
                : "Отправить в Studio"}
          </button>
        </>
      }
    >
      <div className="le-project-card">
        <strong>{project.title || "Без названия"}</strong>
        <small>
          Слайдов — {project.slides.length} ·{" "}
          {bytes < 1024 ** 2 ? Math.ceil(bytes / 1024) + " КБ" : (bytes / 1024 ** 2).toFixed(1) + " МБ"}
        </small>
      </div>
      <div className="le-switch" role="group" aria-label="Куда отправить">
        <button type="button" aria-pressed={destination === "new"} onClick={() => setDestination("new")}>
          Новая презентация
        </button>
        <button type="button" aria-pressed={destination === "section"} onClick={() => setDestination("section")}>
          В раздел существующей
        </button>
      </div>
      {destination === "new" ? (
        <p>
          В Studio у @{user?.login} появится закрытая копия со слайдами, оформлением, изображениями и вопросами
          с ответами.
        </p>
      ) : (
        <div className="le-list" style={{ marginTop: "8px" }}>
          <label className="le-field">
            <span>Презентация в Studio</span>
            <select value={targetDeckId} onChange={(e) => setTargetDeckId(e.target.value)} disabled={!decksLoaded || decks.length === 0}>
              {!decksLoaded && <option value="">Загружаем список…</option>}
              {decksLoaded && decks.length === 0 && <option value="">Нет доступных презентаций</option>}
              {decks.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title} (@{d.ownerLogin || "команда"})
                </option>
              ))}
            </select>
          </label>
          <label className="le-field">
            <span>Куда добавить слайды</span>
            <select value={targetSection} onChange={(e) => setTargetSection(e.target.value)}>
              <option value="__new__">+ Новый раздел</option>
              <option value="__general__">Общие слайды</option>
              {targetProducts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} · {p.name}
                </option>
              ))}
            </select>
          </label>
          {targetSection === "__new__" && (
            <>
              <label className="le-field">
                <span>Название нового раздела</span>
                <input
                  value={newSectionName}
                  onChange={(e) => setNewSectionName(e.target.value)}
                  maxLength={60}
                />
              </label>
              <label className="le-field">
                <span>Тема раздела</span>
                <select value={newSectionTheme} onChange={(e) => setNewSectionTheme(e.target.value as ThemeId)}>
                  {MOOD_THEME_LIST.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>
      )}
      <label className="le-check">
        <input type="checkbox" checked={notes} disabled={busy} onChange={() => setNotes(!notes)} />
        Добавить заметки для выступления
      </label>
      <p className="le-hint">
        Комментарии агенту и история изменений останутся на устройстве. Локальный проект сохранится отдельно.
      </p>
      {validation.error && <p role="alert">{validation.error}</p>}
      {large && <p role="alert">Размер превышает 65 МБ. Уменьшите изображения перед отправкой.</p>}
      {disabled && <p role="alert">Этот стиль отключён. Выберите доступный на вкладке «Стиль».</p>}
      {error && <p role="alert">{error}</p>}
    </EditorDialog>
  );
}

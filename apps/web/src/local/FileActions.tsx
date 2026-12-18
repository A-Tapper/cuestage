import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CloudUpload, Download, FileText, MonitorPlay, Presentation } from "lucide-react";
import { blockingFigureIssue, toStudioDeck, type PublicPresentationConfig } from "@annual/shared";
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
    try {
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
          <button className="le-button le-play" disabled={busy || large || disabled || Boolean(validation.error)} onClick={send}>
            <CloudUpload />
            {busy ? "Отправляем…" : "Отправить в Studio"}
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
      <p>
        В Studio у @{user?.login} появится закрытая копия со слайдами, оформлением, изображениями и вопросами
        с ответами.
      </p>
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

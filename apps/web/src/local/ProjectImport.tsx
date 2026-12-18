import { useRef, useState } from "react";
import { FileUp, FolderOpen } from "lucide-react";
import { Link } from "react-router-dom";
import { Logo } from "../team/Logo";
import { message, useTeam } from "../team/api";
import { projectSchema, type Project } from "./project";

export async function readLocalProject(file: File) {
  if (file.size > 100 * 1024 * 1024)
    throw new Error("Файл больше 100 МБ. Уменьшите изображения и повторите.");
  let data: unknown;
  try {
    data = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("Файл не удалось прочитать. Проверьте, что это проект .cue.json.");
  }
  const parsed = projectSchema.safeParse(data);
  if (!parsed.success)
    throw new Error(
      "Нужен проект CueStage Local в формате .cue.json. Для JSON из Studio используйте импорт в Studio.",
    );
  const size = parsed.data.slides.reduce((sum, s) => sum + ("image" in s && s.image ? s.image.length : 0), 0);
  if (size > 90 * 1024 ** 2)
    throw new Error("В проекте слишком много изображений. Уменьшите размер перед импортом.");
  return parsed.data;
}

export function ProjectImport({
  open,
  notice,
}: {
  notice?: string;
  open: (project: Project) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const { teamMode } = useTeam();
  async function accept(file?: File) {
    if (reading || !file) return;
    setReading(true);
    setError("");
    try {
      await open(await readLocalProject(file));
    } catch (e) {
      setError(message(e));
      setReading(false);
    }
  }
  return (
    <main className="le-import" onDragOver={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()}>
      <section>
        <Link
          to={teamMode ? "/" : location.pathname}
          reloadDocument={!teamMode}
          aria-label={teamMode ? "На главную" : "В редактор"}
        >
          <Logo />
        </Link>
        <h1>Открыть проект</h1>
        {notice && <p role="alert">{notice}</p>}
        <p>
          Создадим отдельный черновик в этом браузере. Файл и ваши прежние проекты останутся без изменений.
        </p>
        <div
          className="le-drop"
          data-drag={drag}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            void accept(e.dataTransfer.files[0]);
          }}
        >
          <FileUp size={42} strokeWidth={1.6} />
          <strong>Перетащите сюда .cue.json</strong>
          <small>Файл CueStage Local до 100 МБ</small>
          <input
            type="file"
            accept=".json,application/json"
            ref={input}
            hidden
            onChange={(e) => {
              void accept(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <button className="le-button le-play" disabled={reading} onClick={() => input.current?.click()}>
            <FolderOpen />
            {reading ? "Открываем…" : "Выбрать файл"}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        {teamMode && <Link to="/studio?import=pptx">Импортировать PPTX или PDF в Studio</Link>}
        <Link to={teamMode ? "/" : location.pathname} reloadDocument={!teamMode}>
          {teamMode ? "На главную" : "Вернуться в редактор"}
        </Link>
      </section>
    </main>
  );
}

import { useMemo, useState, type ReactNode } from "react";
import { getOriginalLayout, DESIGN_PACKS, MOOD_THEME_LIST } from "@annual/shared";
import { EditorDialog } from "./EditorDialog";
import { names, projectSchema, type Page, type Project } from "./project";
import { compareProjects, applyReview } from "./review";

const titles: Record<string, string> = {
  title: "Заголовок",
  theme: "Тема",
  design: "Стиль",
  order: "Порядок слайдов",
  add: "Новый слайд",
  remove: "Удалить слайд",
  replace: "Тип слайда",
  notes: "Заметки",
  designLayout: "Макет",
  templateValues: "Содержимое макета",
  body: "Описание",
  caption: "Подпись",
  value: "Показатель",
  items: "Тезисы",
  cards: "Показать карточками",
  image: "Изображение",
  crop: "Заполнить кадр",
  unit: "Единица измерения",
  format: "Вид графика",
  points: "Данные",
  answers: "Варианты и ответ",
  quizGroup: "Квиз",
};

function valueFor(field: string, value: unknown, project: Project): ReactNode {
  if (value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Да" : "Нет";
  switch (field) {
    case "image":
      return <img alt="Иллюстрация слайда" src={String(value)} />;
    case "items":
      return (value as string[]).join("\n") || "—";
    case "points":
      return (value as { label: string; value: number }[]).map((p) => p.label + " · " + p.value).join("\n");
    case "order":
      return (value as string[]).map((id) => project.slides.find((s) => s.id === id)?.title).join(" → ");
    case "format":
      return value === "line" ? "Линия" : "Столбцы";
    case "design":
      return DESIGN_PACKS.find((p) => p.id === value)?.name;
    case "theme":
      return MOOD_THEME_LIST.find((p) => p.id === value)?.name;
    case "templateValues":
      return Object.entries((value || {}) as Record<string, string>).map(([key, field]) =>
        key + " · " + (field.startsWith("data:image/") ? "Иллюстрация" : field)).join("\n") || "—";
    case "designLayout":
      return getOriginalLayout(String(value))?.name ?? DESIGN_PACKS[0].layouts.find((p) => p.id === value)?.name;
    case "add":
    case "remove":
    case "replace": {
      const s = value as Page;
      return (
        <>
          <strong>{names[s.kind]}</strong>
          {Object.entries(s).map(([key, v]) =>
            titles[key] && v !== "" ? (
              <div key={key}>
                {titles[key]} · {valueFor(key, v, project)}
              </div>
            ) : null,
          )}
          {s.kind === "question" && valueFor("answers", s, project)}
        </>
      );
    }
    case "answers": {
      const { choices, correct } = value as Extract<Page, { kind: "question" }>;
      return choices.map((c, i) => (correct === i ? "✓ " : "") + c).join("\n");
    }
    default:
      return String(value);
  }
}

export function ReviewDialog({
  current,
  incoming,
  close,
  accept,
}: {
  current: Project;
  incoming: Project;
  close: () => void;
  accept: (project: Project) => void;
}) {
  const normalized = useMemo(() => projectSchema.parse(current), [current]);
  const changes = useMemo(() => compareProjects(normalized, incoming), [normalized, incoming]);
  const [selected, setSelected] = useState(new Set<string>());
  const [error, setError] = useState("");
  const all = changes.length === selected.size;
  function apply() {
    try {
      const next = applyReview(normalized, incoming, selected);
      const bytes = next.slides.reduce((sum, s) => sum + ("image" in s && s.image ? s.image.length : 0), 0);
      if (bytes > 90 * 1024 ** 2) {
        setError("Слишком много изображений. Снимите часть отметок.");
        return;
      }
      accept(next);
    } catch {
      setError("Проверьте выбор. В презентации должно остаться от 1 до 80 слайдов.");
    }
  }
  return (
    <EditorDialog
      wide
      title="Правки агента"
      close={close}
      footer={
        <>
          {error && <p role="alert">{error}</p>}
          <button className="le-button" onClick={close}>
            Закрыть
          </button>
          {changes.length > 0 && (
            <button className="le-button le-play" disabled={!selected.size} onClick={apply}>
              Принять выбранные ({selected.size})
            </button>
          )}
        </>
      }
    >
      {!changes.length ? (
        <p>Изменений нет. Комментарии к прежним слайдам остаются у вас.</p>
      ) : (
        <>
          <p className="le-hint">
            Отметьте изменения, которые хотите перенести в проект. Их можно отменить одним действием.
          </p>
          <label className="le-check">
            <input
              type="checkbox"
              checked={all}
              onChange={() => {
                setSelected(new Set(all ? [] : changes.map((c) => c.key)));
                setError("");
              }}
            />
            Выбрать все ({changes.length})
          </label>
          <div className="le-changes">
            {changes.map((c) => {
              const idx = (c.field === "add" ? incoming : current).slides.findIndex(
                (s) => s.id === c.slideId,
              );
              return (
                <label key={c.key}>
                  <span>
                    <input
                      type="checkbox"
                      checked={selected.has(c.key)}
                      onChange={() => {
                        const next = new Set(selected);
                        if (next.has(c.key)) next.delete(c.key);
                        else next.add(c.key);
                        setSelected(next);
                        setError("");
                      }}
                    />
                    {idx < 0 ? "Презентация" : "Слайд " + (idx + 1)} · {titles[c.field] || c.field}
                  </span>
                  <div className="le-compare">
                    <div>
                      <small>Сейчас</small>
                      {valueFor(c.field, c.before, current)}
                    </div>
                    <div>
                      <small>Предложение</small>
                      {valueFor(c.field, c.after, incoming)}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        </>
      )}
    </EditorDialog>
  );
}

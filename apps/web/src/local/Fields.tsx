import { OriginalFields, originalFor, originalValues } from "./OriginalPicker";
import { ChartPaste } from "./ChartPaste";
import { useState } from "react";
import { BarChart3, LineChart, ImagePlus, Plus, X } from "lucide-react";
import { ALL_QUIZ_GROUPS_ID } from "@annual/shared";
import { type Page, type Project } from "./project";

export function Fields({
  page: s,
  update,
  loadImage,
  design,
  quizGroups = [],
  onAddQuizResults,
}: {
  page: Page;
  design?: Project["design"];
  update: (s: Page) => void;
  loadImage: (file: File) => void;
  quizGroups?: string[];
  onAddQuizResults?: (groupName: string) => void;
}) {
  const count = s.kind === "story" ? s.items.filter((x) => x.trim()).length : 0;
  const showCards =
    s.kind === "story" &&
    (!design || !s.designLayout || s.designLayout === "auto" ? s.cards : s.designLayout === "tiles");
  const [error, setError] = useState("");
  const item = originalFor(s.designLayout);
  if (s.kind === "story" && item && item.packId === design) {
    return <OriginalFields key={s.id + ":" + item.id} item={item} title={s.title} values={s.templateValues}
      change={(key, value) => update(key === "title" ? { ...s, title:value ?? "" } :
        { ...s, templateValues:originalValues(s.templateValues, key, value) })} />;
  }
  function field(label: string, value: string, change: (value: string) => void, rows = 1) {
    return (
      <label className="le-field">
        <span>{label}</span>
        {rows > 1 ? (
          <textarea rows={rows} value={value} onChange={(e) => change(e.target.value)} />
        ) : (
          <input value={value} onChange={(e) => change(e.target.value)} />
        )}
      </label>
    );
  }
  function remove(disabled: boolean, onClick: () => void) {
    return (
      <button className="le-icon" aria-label="Удалить строку" disabled={disabled} onClick={onClick}>
        <X size={15} />
      </button>
    );
  }
  return (
    <>
      {s.kind === "metric" && field("Показатель", s.value, (v) => update({ ...s, value: v }))}
      {field(s.kind === "question" ? "Вопрос" : "Заголовок", s.title, (v) => update({ ...s, title: v }), 2)}
      {"caption" in s && field("Подпись", s.caption || "", (v) => update({ ...s, caption: v }), 3)}
      {s.kind === "chart" && (
        <>
          <div className="le-switch">
            {(["line", "bar"] as const).map((f) => (
              <button key={f} aria-pressed={s.format === f} onClick={() => update({ ...s, format: f })}>
                {f === "line" ? (
                  <>
                    <LineChart size={15} />
                    Линия
                  </>
                ) : (
                  <>
                    <BarChart3 size={15} />
                    Столбцы
                  </>
                )}
              </button>
            ))}
          </div>
          {field("Единица измерения", s.unit, (v) => update({ ...s, unit: v }))}
          <div className="le-list">
            <span>Данные графика</span>
            <ChartPaste apply={(points, unit) => update({ ...s, points, unit: unit || s.unit })} />
            {s.points.map((p, i) => (
              <div key={i}>
                <input
                  aria-label={"Подпись " + (i + 1)}
                  value={p.label}
                  onChange={(e) =>
                    update({
                      ...s,
                      points: s.points.map((x, j) => (j === i ? { ...p, label: e.target.value } : x)),
                    })
                  }
                />
                <input
                  aria-label={"Значение " + (i + 1)}
                  type="number"
                  min="0"
                  step="any"
                  value={p.value}
                  onChange={(e) =>
                    update({
                      ...s,
                      points: s.points.map((x, j) =>
                        j === i ? { ...p, value: Math.max(0, Number(e.target.value)) } : x,
                      ),
                    })
                  }
                />
                {remove(s.points.length <= 2, () =>
                  update({ ...s, points: s.points.filter((_, j) => i !== j) }),
                )}
              </div>
            ))}
            {s.points.length < 8 && (
              <button onClick={() => update({ ...s, points: [...s.points, { label: "Период", value: 0 }] })}>
                <Plus size={14} />
                Строка
              </button>
            )}
          </div>
        </>
      )}
      {s.kind === "story" && (
        <>
          {!s.image && count > 0 && (
            <div className="le-switch">
              <button
                aria-pressed={!showCards}
                onClick={() => update({ ...s, cards: false, designLayout: "list" })}
              >
                Список
              </button>
              <button
                disabled={count < 2}
                title={count < 2 ? "Добавьте второй тезис" : undefined}
                aria-pressed={!!showCards}
                onClick={() => update({ ...s, cards: true, designLayout: "tiles" })}
              >
                Карточки
              </button>
            </div>
          )}
          {count === 1 && !s.image && <p>Для карточек добавьте второй тезис.</p>}
          {field("Описание", s.body, (v) => update({ ...s, body: v }), 3)}
          <div className="le-list">
            <span>Тезисы</span>
            {s.items.map((v, i) => (
              <div key={i}>
                <textarea
                  rows={2}
                  aria-label={"Тезис " + (i + 1)}
                  value={v}
                  onChange={(e) =>
                    update({ ...s, items: s.items.map((x, j) => (j === i ? e.target.value : x)) })
                  }
                />
                {remove(false, () => update({ ...s, items: s.items.filter((_, j) => i !== j) }))}
              </div>
            ))}
            {s.items.length < 5 && (
              <button onClick={() => update({ ...s, items: [...s.items, ""] })}>
                <Plus size={14} />
                Добавить тезис
              </button>
            )}
          </div>
        </>
      )}
      {(s.kind === "story" || s.kind === "image") && (
        <>
          <label className="le-upload">
            <ImagePlus size={16} />
            {s.image ? "Заменить изображение" : "Добавить изображение"}
            <input
              type="file"
              className="sr-only"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (!/^image\/(png|jpeg|webp)$/.test(f.type) || f.size > 5 * 1024 ** 2) {
                  setError("Выберите PNG, JPEG или WebP до 5 МБ.");
                  return;
                }
                setError("");
                loadImage(f);
              }}
            />
          </label>
          {s.image && <button onClick={() => update({ ...s, image: undefined })}>Убрать изображение</button>}
          {error && <p role="alert">{error}</p>}
          {s.kind === "image" && s.image && (
            <label>
              <input type="checkbox" checked={s.crop} onChange={() => update({ ...s, crop: !s.crop })} />{" "}
              Заполнить кадр
            </label>
          )}
        </>
      )}
      {s.kind === "question" && (
        <>
          <div className="le-switch">
            <button aria-pressed={s.correct === null} onClick={() => update({ ...s, correct: null })}>
              Обсуждение
            </button>
            <button
              aria-pressed={s.correct !== null}
              onClick={() => update({ ...s, correct: s.correct ?? 0 })}
            >
              Квиз
            </button>
          </div>
          <div className="le-list">
            <span>{s.correct === null ? "Варианты" : "Отметьте правильный ответ"}</span>
            {s.choices.map((v, i) => (
              <div key={i}>
                {s.correct !== null && (
                  <input
                    aria-label={"Правильный ответ " + (i + 1)}
                    type="radio"
                    name="correct"
                    checked={s.correct === i}
                    onChange={() => update({ ...s, correct: i })}
                  />
                )}
                <input
                  aria-label={"Вариант " + (i + 1)}
                  value={v}
                  onChange={(e) =>
                    update({ ...s, choices: s.choices.map((x, j) => (i === j ? e.target.value : x)) })
                  }
                />
                {remove(s.choices.length <= 2 || s.correct === i, () =>
                  update({
                    ...s,
                    choices: s.choices.filter((_, j) => i !== j),
                    correct: s.correct !== null && s.correct > i ? s.correct - 1 : s.correct,
                  }),
                )}
              </div>
            ))}
            {s.choices.length < 4 && (
              <button onClick={() => update({ ...s, choices: [...s.choices, ""] })}>
                <Plus size={14} />
                Вариант
              </button>
            )}
          </div>
          {s.correct !== null && (
            <div className="le-list">
              <span>Квиз (серия вопросов)</span>
              <input
                aria-label="Название квиза"
                placeholder="Например: Большой квиз"
                value={s.quizGroup ?? "Квиз"}
                onChange={(e) => update({ ...s, quizGroup: e.target.value })}
              />
              {quizGroups.length > 0 && (
                <div className="le-layouts">
                  {quizGroups.map((g) => (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={(s.quizGroup?.trim() || "Квиз") === g}
                      onClick={() => update({ ...s, quizGroup: g })}
                    >
                      {g}
                    </button>
                  ))}
                </div>
              )}
              {onAddQuizResults && (
                <button
                  type="button"
                  onClick={() => onAddQuizResults(s.quizGroup?.trim() || "Квиз")}
                >
                  <Plus size={14} />
                  Слайд с итогами «{s.quizGroup?.trim() || "Квиз"}»
                </button>
              )}
            </div>
          )}
          <p>
            Локальный показ без сбора голосов.{" "}
            {s.correct !== null ? "Следующее нажатие раскроет ответ." : "Ответы можно обсудить устно."}
          </p>
        </>
      )}
      {s.kind === "quiz-results" && (
        <div className="le-list">
          <span>Чьи итоги показать</span>
          <label className="le-field">
            <span>Квиз</span>
            <select
              value={s.quizGroup || "Квиз"}
              onChange={(e) => update({ ...s, quizGroup: e.target.value })}
            >
              <option value={ALL_QUIZ_GROUPS_ID}>Все квизы презентации (общий рейтинг)</option>
              {Array.from(new Set([...(quizGroups.length ? quizGroups : ["Квиз"]), ...(s.quizGroup && s.quizGroup !== ALL_QUIZ_GROUPS_ID ? [s.quizGroup] : [])])).map(
                (g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ),
              )}
            </select>
          </label>
          <p>Итоговый рейтинг и баллы участников по выбранному квизу появятся в эфире Studio.</p>
        </div>
      )}
    </>
  );
}

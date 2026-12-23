import { plainText } from "../slides/layouts/CanvasText";
import { useState } from "react";
import type { CanvasElement, CanvasElementStyle } from "@annual/shared";
import { Plus } from "lucide-react";

type Props = { element: CanvasElement; update: (patch: Partial<CanvasElement>) => void };
const field = "ep-input";

export function applyCanvasStyle(el: CanvasElement, style: CanvasElementStyle): Partial<CanvasElement> {
  const box = el.textBox;
  if (!box) return { style };
  const changes = Object.fromEntries(
    Object.entries(style).filter(
      ([key, value]) =>
        ["fontFamily", "fontSize", "fontWeight", "fontStyle", "color", "decoration"].includes(key) &&
        el.style?.[key as keyof CanvasElementStyle] !== value
    )
  );
  return {
    style,
    textBox: {
      ...box,
      paragraphs: box.paragraphs.map((p) => ({
        ...p,
        align: style.align !== el.style?.align ? style.align : p.align,
        runs: p.runs.map((r) => ({ ...r, style: { ...r.style, ...changes } }))
      }))
    }
  };
}

export function CanvasProperties({ element: el, update }: Props) {
  const [selected, setSelected] = useState(0);
  const box = el.textBox;
  const fragments = box?.paragraphs.flatMap((p, i) => p.runs.map((r, j) => ({ i, j, ...r }))) ?? [];
  const fragment = fragments[selected] ?? fragments[0];
  const st = fragment?.style;
  const paragraph = box?.paragraphs[fragment?.i];
  const changeFragment = (patch: CanvasElementStyle) => {
    if (!box || !fragment) return;
    update({
      textBox: {
        ...box,
        paragraphs: box.paragraphs.map((p, i) =>
          i !== fragment.i
            ? p
            : {
                ...p,
                runs: p.runs.map((r, j) => (j !== fragment.j ? r : { ...r, style: { ...r.style, ...patch } }))
              }
        )
      },
      ...(fragment === fragments[0] && { style: { ...el.style, ...patch } })
    });
  };
  const crop = el.crop ?? { left: 0, top: 0, right: 0, bottom: 0 };
  return (
    <div className="ep-stack">
      <details className="ep-more">
        <summary>Имя, поворот, отражение</summary>
        <div className="ep-pair pt-2">
          <label className="ep-label">
            Имя элемента
            <textarea rows={1}
              className={field}
              value={el.name ?? ""}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <label className="ep-label">
            Поворот, °
            <input
              className={field}
              type="number"
              value={el.rotation ?? 0}
              onChange={(e) => update({ rotation: Number(e.target.value) })}
            />
          </label>
          {(["flipH", "flipV"] as const).map((key, i) => (
            <label key={key} className="ep-check">
              <input
                type="checkbox"
                checked={!!el[key]}
                onChange={(e) => update({ [key]: e.target.checked })}
              />
              {i ? "Перевернуть" : "Отразить"}
            </label>
          ))}
        </div>
      </details>
      {(el.type === "image" || el.type === "video") && (
        <details className="ep-more">
          <summary>Обрезка, %</summary>
          <div className="ep-pair pt-2">
            {(["left", "top", "right", "bottom"] as const).map((key, i) => (
              <label key={key} className="ep-label">
                {["Слева", "Сверху", "Справа", "Снизу"][i]}
                <input
                  className={field}
                  type="number"
                  step="any"
                  value={Number((crop[key] * 100).toFixed(3))}
                  onChange={(e) => {
                    const next = { ...crop, [key]: Number(e.target.value) / 100 };
                    if (next.left + next.right < 1 && next.top + next.bottom < 1) update({ crop: next });
                  }}
                />
              </label>
            ))}
          </div>
          {el.crop && (
            <button type="button" className="ep-link ep-quiet" onClick={() => update({ crop: undefined })}>
              Сбросить
            </button>
          )}
        </details>
      )}
      {box && st && paragraph && (
        <details className="ep-more">
          <summary>Формат части текста</summary>
          <div className="ep-stack">
            <label className="ep-label">
              Фрагмент текста
              <select
                className={field}
                value={fragment === fragments[0] ? 0 : selected}
                onChange={(e) => setSelected(Number(e.target.value))}
              >
                {fragments.map((r, i) => (
                  <option key={i} value={i}>
                    {i + 1}. {r.text.trim().slice(0, 50) || "Перенос"}
                  </option>
                ))}
              </select>
            </label>
            <label className="ep-label">
              Текст фрагмента
              <textarea
                className={field}
                value={fragment.text}
                onChange={(e) => {
                  const textBox = {
                    ...box,
                    paragraphs: box.paragraphs.map((p, i) =>
                      i !== fragment.i
                        ? p
                        : {
                            ...p,
                            runs: p.runs.map((r, j) => (j !== fragment.j ? r : { ...r, text: e.target.value }))
                          }
                    )
                  };
                  update({ textBox, content: plainText(textBox) });
                }}
              />
            </label>
            <div className="ep-pair">
              <label className="ep-label">
                Шрифт
                <input
                  className={field}
                  value={st.fontFamily ?? ""}
                  onChange={(e) => changeFragment({ fontFamily: e.target.value })}
                />
              </label>
              <label className="ep-label">
                Размер
                <input
                  className={field}
                  type="number"
                  min={1}
                  value={st.fontSize ?? 16}
                  onChange={(e) => changeFragment({ fontSize: Number(e.target.value) })}
                />
              </label>
              <label className="ep-label">
                Высота строки
                <input
                  className={field}
                  type="number"
                  min={0.1}
                  step={0.05}
                  value={paragraph.lineHeight ?? 1.2}
                  onChange={(e) =>
                    update({
                      textBox: {
                        ...box,
                        paragraphs: box.paragraphs.map((p) =>
                          p === paragraph
                            ? { ...p, lineHeight: Number(e.target.value), fixedHeight: undefined }
                            : p
                        )
                      }
                    })
                  }
                />
              </label>
              <label className="ep-label">
                Положение текста
                <select
                  className={field}
                  value={box.vertical}
                  onChange={(e) =>
                    update({ textBox: { ...box, vertical: e.target.value as typeof box.vertical } })
                  }
                >
                  <option value="top">Сверху</option>
                  <option value="middle">Посередине</option>
                  <option value="bottom">Снизу</option>
                </select>
              </label>
            </div>
            <div className="ep-tint">
              <label className="ep-label">Цвет
                <input
                  className="ep-color"
                  type="color"
                  value={st.color?.slice(0, 7) || "#000000"}
                  onChange={(e) => changeFragment({ color: e.target.value })}
                />
              </label>
            </div>
            <div className="ep-pair ep-checks">
              <label className="ep-check">
                <input
                  type="checkbox"
                  checked={st.fontWeight === "bold"}
                  onChange={(e) => changeFragment({ fontWeight: e.target.checked ? "bold" : "normal" })}
                />
                Жирный
              </label>
              <label className="ep-check">
                <input
                  type="checkbox"
                  checked={st.fontStyle === "italic"}
                  onChange={(e) => changeFragment({ fontStyle: e.target.checked ? "italic" : "normal" })}
                />
                Курсив
              </label>
              {["underline", "line-through"].map((key, i) => (
                <label key={key} className="ep-check">
                  <input
                    type="checkbox"
                    checked={!!st.decoration?.includes(key)}
                    onChange={(e) => {
                      const values = new Set(st.decoration?.split(" ").filter(Boolean));
                      if (e.target.checked) values.add(key);
                      else values.delete(key);
                      changeFragment({ decoration: [...values].join(" ") });
                    }}
                  />
                  {i ? "Зачёркнутый" : "Подчёркнутый"}
                </label>
              ))}
              <label className="ep-check">
                <input
                  type="checkbox"
                  checked={!box.nowrap}
                  onChange={(e) => update({ textBox: { ...box, nowrap: !e.target.checked } })}
                />
                Перенос строк
              </label>
            </div>
          </div>
        </details>
      )}
    </div>
  );
}

// Imported cells may contain line breaks and literal pipes. Keep them separate
// while editing so that one keystroke cannot split neighbouring rows.
export function CanvasCells({ element, update }: Props) {
  const rows = element.rows ?? [];
  const [selected, setSelected] = useState(0);
  const index = Math.max(0, Math.min(selected, rows.length - 1));
  const columns = rows.reduce((n, r) => Math.max(n, r.length), 1);
  return (
    <div className="ep-stack">
      <label className="ep-label">
        Вид
        <select
          className={field}
          value={element.chartKind ?? ""}
          onChange={(e) => update({ chartKind: (e.target.value || undefined) as CanvasElement["chartKind"] })}
        >
          <option value="">Таблица</option>
          <option value="bar">Столбцы</option>
          <option value="line">График</option>
          <option value="pie">Круговая</option>
          <option value="donut">Кольцевая</option>
        </select>
      </label>
      <label className="ep-label">
        {element.chartKind ? "Строка данных" : "Строка таблицы"}
        <select value={index} className={field} onChange={(e) => setSelected(Number(e.target.value))}>
          {rows.map((r, i) => (
            <option key={i} value={i}>
              {element.chartKind && !i
                ? "Заголовок и названия рядов"
                : i + 1 + ". " + (r[0] ?? "").slice(0, 40)}
            </option>
          ))}
        </select>
      </label>
      <div className="ep-stack">
        {rows[index]?.map((cell, j) => (
          <label className="ep-label" key={j}>
            Столбец {j + 1}
            <textarea
              rows={2}
              className={field}
              value={cell}
              onChange={(e) =>
                update({
                  rows: rows.map((row, i) =>
                    i === index ? row.map((v, k) => (k === j ? e.target.value : v)) : row
                  )
                })
              }
            />
          </label>
        ))}
      </div>
      <div className="ep-wrap">
        <button
          type="button" className="ep-btn ep-add"
          onClick={() => {
            update({ rows: [...rows, Array(columns).fill("")] });
            setSelected(rows.length);
          }}
        >
          <Plus size={14} aria-hidden /> Добавить строку
        </button>
        <button
          type="button" className="ep-btn ep-add"
          onClick={() =>
            update({
              rows: rows.map((r) => [...r, ""]),
              columnWidths: element.columnWidths && [
                ...element.columnWidths,
                element.columnWidths.at(-1) || 100
              ]
            })
          }
        >
          <Plus size={14} aria-hidden /> Добавить столбец
        </button>
        {columns > 1 && !element.chartKind && <button type="button" className="ep-btn ep-chip" onClick={() => update({
          rows: rows.map(row => row.slice(0, columns - 1)),
          columnWidths: element.columnWidths?.slice(0, columns - 1),
          cellStyles: element.cellStyles?.map(row => row.slice(0, columns - 1))
        })}>Удалить последний столбец</button>}
        {rows.length > 1 && (
          <button
            type="button" className="ep-btn ep-chip"
            onClick={() => {
              update({
                rows: rows.filter((_, i) => i !== index),
                cellStyles: element.cellStyles?.filter((_, i) => i !== index),
                rowHeights: element.rowHeights?.filter((_, i) => i !== index)
              });
              setSelected(Math.max(0, index - 1));
            }}
          >
            Удалить строку
          </button>
        )}
      </div>
    </div>
  );
}

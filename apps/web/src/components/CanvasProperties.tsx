import { plainText } from "../slides/layouts/CanvasText";
import { useState } from "react";
import type { CanvasElement, CanvasElementStyle } from "@annual/shared";

type Props = { element: CanvasElement; update: (patch: Partial<CanvasElement>) => void };
const field = "w-full min-w-0 rounded bg-slate-800 border border-white/15 px-1.5 py-1 text-xs text-white";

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
  const border = (patch: CanvasElementStyle) => update({ style: { ...el.style, ...patch } });
  const crop = el.crop ?? { left: 0, top: 0, right: 0, bottom: 0 };
  return (
    <div className="space-y-2 text-[11px] text-slate-300">
      <details>
        <summary className="cursor-pointer">Слой и поворот</summary>
        <div className="grid grid-cols-2 gap-2 mt-2">
          <label>
            Имя слоя
            <textarea rows={1}
              className={field}
              value={el.name ?? ""}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <label>
            Поворот, °
            <input
              className={field}
              type="number"
              value={el.rotation ?? 0}
              onChange={(e) => update({ rotation: Number(e.target.value) })}
            />
          </label>
          <button type="button" onClick={() => border({ backgroundColor: undefined })}>
            Убрать заливку
          </button>
          {(["flipH", "flipV"] as const).map((key, i) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={!!el[key]}
                onChange={(e) => update({ [key]: e.target.checked })}
              />{" "}
              Отразить по {i ? "Y" : "X"}
            </label>
          ))}
        </div>
      </details>
      {(el.type === "image" || el.type === "video") && (
        <details>
          <summary className="cursor-pointer">Кадрирование, %</summary>
          <div className="grid grid-cols-2 gap-2 mt-2">
            {(["left", "top", "right", "bottom"] as const).map((key, i) => (
              <label key={key}>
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
            <button type="button" onClick={() => update({ crop: undefined })}>
              Сбросить
            </button>
          </div>
        </details>
      )}
      {box && st && paragraph && (
        <details>
          <summary className="cursor-pointer">Формат фрагмента и абзаца</summary>
          <select
            aria-label="Фрагмент текста"
            className={field + " mt-2"}
            value={fragment === fragments[0] ? 0 : selected}
            onChange={(e) => setSelected(Number(e.target.value))}
          >
            {fragments.map((r, i) => (
              <option key={i} value={i}>
                {i + 1}. {r.text.trim().slice(0, 50) || "Перенос"}
              </option>
            ))}
          </select>
          <textarea
            className={field + " mt-2"}
            aria-label="Текст фрагмента"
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
          <div className="grid grid-cols-2 gap-2 mt-2">
            <label>
              Гарнитура
              <input
                className={field}
                value={st.fontFamily ?? ""}
                onChange={(e) => changeFragment({ fontFamily: e.target.value })}
              />
            </label>
            <label>
              Размер, px
              <input
                className={field}
                type="number"
                min={1}
                value={st.fontSize ?? 16}
                onChange={(e) => changeFragment({ fontSize: Number(e.target.value) })}
              />
            </label>
            <label>
              Цвет
              <input
                className={field}
                type="color"
                value={st.color?.slice(0, 7) || "#000000"}
                onChange={(e) => changeFragment({ color: e.target.value })}
              />
            </label>
            <label>
              Интервал строк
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
            <label>
              <input
                type="checkbox"
                checked={st.fontWeight === "bold"}
                onChange={(e) => changeFragment({ fontWeight: e.target.checked ? "bold" : "normal" })}
              />{" "}
              Жирный
            </label>
            <label>
              <input
                type="checkbox"
                checked={st.fontStyle === "italic"}
                onChange={(e) => changeFragment({ fontStyle: e.target.checked ? "italic" : "normal" })}
              />{" "}
              Курсив
            </label>
            {["underline", "line-through"].map((key, i) => (
              <label key={key}>
                <input
                  type="checkbox"
                  checked={!!st.decoration?.includes(key)}
                  onChange={(e) => {
                    const values = new Set(st.decoration?.split(" ").filter(Boolean));
                    if (e.target.checked) values.add(key);
                    else values.delete(key);
                    changeFragment({ decoration: [...values].join(" ") });
                  }}
                />{" "}
                {i ? "Зачёркнутый" : "Подчёркнутый"}
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                checked={!box.nowrap}
                onChange={(e) => update({ textBox: { ...box, nowrap: !e.target.checked } })}
              />{" "}
              Перенос строк
            </label>
            <select
              className={field}
              aria-label="Положение текста"
              value={box.vertical}
              onChange={(e) =>
                update({ textBox: { ...box, vertical: e.target.value as typeof box.vertical } })
              }
            >
              <option value="top">Сверху</option>
              <option value="middle">Посередине</option>
              <option value="bottom">Снизу</option>
            </select>
          </div>
        </details>
      )}
      {el.type === "table" && (
        <select
          className={field}
          aria-label="Тип диаграммы"
          value={el.chartKind ?? ""}
          onChange={(e) => update({ chartKind: (e.target.value || undefined) as CanvasElement["chartKind"] })}
        >
          <option value="">Таблица</option>
          <option value="bar">Столбцы</option>
          <option value="line">График</option>
          <option value="pie">Круговая</option>
          <option value="donut">Кольцевая</option>
        </select>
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
    <div className="space-y-2 text-xs text-slate-300">
      <label>
        {element.chartKind ? "Данные диаграммы" : "Ячейки таблицы"}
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
      <div className="grid gap-1 max-h-56 overflow-y-auto">
        {rows[index]?.map((cell, j) => (
          <label className="flex items-center gap-2" key={j}>
            {j + 1}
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
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => {
            update({ rows: [...rows, Array(columns).fill("")] });
            setSelected(rows.length);
          }}
        >
          + Строка
        </button>
        <button
          type="button"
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
          + Столбец
        </button>
        {columns > 1 && !element.chartKind && <button type="button" onClick={() => update({
          rows: rows.map(row => row.slice(0, columns - 1)),
          columnWidths: element.columnWidths?.slice(0, columns - 1),
          cellStyles: element.cellStyles?.map(row => row.slice(0, columns - 1))
        })}>Удалить последний столбец</button>}
        {rows.length > 1 && (
          <button
            type="button"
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

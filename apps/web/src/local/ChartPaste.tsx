import { useState } from "react";
import { ClipboardPaste } from "lucide-react";
import { EditorDialog } from "./EditorDialog";

type Point = { label: string; value: number };

function parse(text: string, max: number) {
  const rows = text.trim().split(/\r?\n/);
  const points: Point[] = [];
  let unit = "";
  if (!text.trim()) return { points, unit, error: "" };
  if (rows.length < 2 || rows.length > max)
    return { points, unit, error: "Вставьте от 2 до " + max + " строк без заголовка." };
  for (const [index, row] of rows.entries()) {
    const cells = row.trim().split(row.includes("\t") ? "\t" : ";");
    const label = cells[0].trim();
    const raw = cells[1]?.trim() || "";
    const percent = raw.endsWith("%");
    if (index === 0 && percent) unit = "%";
    const value = raw
      .replace(/%$/, "")
      .replace(/[ \u00a0\u202f]/g, "")
      .replace(",", ".");
    if (cells.length !== 2 || !label || !/^\d+(\.\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
      return {
        points: [],
        unit,
        error: "Строка " + (index + 1) + ". Укажите подпись и неотрицательное число в двух столбцах.",
      };
    }
    if (percent !== Boolean(unit))
      return { points: [], unit, error: "Укажите знак процента во всех строках или уберите его." };
    points.push({ label, value: Number(value) });
  }
  return { points, unit, error: "" };
}

export function ChartPaste({
  apply,
  max = 8,
  hasExtraData,
}: {
  hasExtraData?: boolean;
  apply: (points: Point[], unit: string) => void;
  max?: number;
}) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const { points, unit, error } = parse(text, max);
  const close = () => {
    setOpen(false);
    setText("");
  };
  return (
    <>
      <button type="button" className="le-paste" onClick={() => setOpen(true)}>
        <ClipboardPaste size={15} />
        Вставить из таблицы
      </button>
      {open && (
        <EditorDialog
          title="Данные графика"
          close={close}
          footer={
            <>
              <button className="le-button" onClick={close}>
                Отмена
              </button>
              <button
                className="le-button le-play"
                disabled={!points.length || !!error}
                onClick={() => {
                  apply(points, unit);
                  close();
                }}
              >
                Заменить данные
              </button>
            </>
          }
        >
          <p>
            Скопируйте два столбца без заголовков из Excel или Google Таблиц. Первый столбец задаёт подписи,
            второй — значения. Можно ввести данные через точку с запятой.
          </p>
          {hasExtraData && (
            <p className="le-hint">
              При замене останется один ряд данных. Второй ряд и метки точек будут удалены.
            </p>
          )}
          <textarea
            className="le-data"
            aria-label="Подписи и значения"
            placeholder={"Январь; 21,5%\nФевраль; 24%"}
            value={text}
            rows={5}
            onChange={(e) => setText(e.target.value)}
          />
          {error && <p role="alert">{error}</p>}
          {points.length > 0 && (
            <div className="le-data-check">
              {points.map((p, i) => (
                <div key={i}>
                  <span>{p.label}</span>
                  <strong>
                    {p.value.toLocaleString("ru-RU", { maximumSignificantDigits: 17 })}
                    {unit}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </EditorDialog>
      )}
    </>
  );
}

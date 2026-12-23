import { useState } from "react";
import type { CardTextStyles, SlideTextStyle } from "@annual/shared";
import { Bold, Italic, Underline } from "lucide-react";
import { slideFonts } from "../design-system/slideText";

type Props = {
  label: string;
  fields: Partial<Record<keyof CardTextStyles, string>>;
  styles?: CardTextStyles;
  change: (styles?: CardTextStyles) => void;
};

export function TextFormatEditor({label, fields, styles, change}: Props) {
  const [field, select] = useState<keyof CardTextStyles>("title");
  const current = styles?.[field] ?? {};
  function apply(patch?: SlideTextStyle) {
    const next = { ...styles };
    const updated = patch && { ...current, ...patch };
    if (updated && Object.values(updated).some(v => v !== undefined)) next[field] = updated;
    else delete next[field];
    change(Object.keys(next).length ? next : undefined);
  }
  return <details className="ep-more">
    <summary>{label}{styles ? " · настроен" : ""}</summary>
    <div className="ep-stack" role="group" aria-label={label}>
      {Object.keys(fields).length > 1 && <label className="ep-label">Часть блока
        <select className="ep-input" value={field} onChange={e => select(e.target.value as keyof CardTextStyles)}>
          {Object.entries(fields).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
      <div className="ep-row">
        <label className="ep-label flex-1">Шрифт
          <select className="ep-input" value={current.family ?? ""} onChange={e => apply({family: e.target.value as SlideTextStyle["family"] || undefined})}>
            <option value="">Из темы</option>
            {slideFonts.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label className="ep-label ep-short">Размер, px
          <input className="ep-input" type="number" placeholder="Авто" value={current.size ?? ""} min={8} max={160}
            onChange={e => apply({size:e.target.value ? e.target.valueAsNumber : undefined})}
            onBlur={e => {
              if (e.target.value && !e.target.validity.valid) apply({size:Math.min(160, Math.max(8, Math.round(e.target.valueAsNumber)))});
            }}/>
        </label>
      </div>
      <div className="ep-wrap">
        {([["bold","Жирный",Bold],["italic","Курсив",Italic],["underline","Подчёркнутый",Underline]] as const)
          .map(([key, name, Icon]) => <button key={key} type="button" className="ep-btn ep-chip ep-square"
            aria-pressed={current[key] ?? (key === "bold" && field !== "detail")}
            title={name} aria-label={name} onClick={() => apply({[key]:!(current[key] ?? (key === "bold" && field !== "detail"))})}>
            <Icon size={16}/>
          </button>)}
        <input type="color" className="ep-color" aria-label="Цвет текста" title="Цвет текста"
          value={current.color ?? "#211d31"} onChange={e => apply({color:e.target.value})}/>
        {styles?.[field] && <button type="button" className="ep-link ep-quiet" onClick={() => apply()}>Сбросить</button>}
      </div>
    </div>
  </details>;
}

import { Eye, EyeOff, Lock, LockOpen } from "lucide-react";
import type { CanvasElement } from "@annual/shared";
import { useCanvasComposition } from "./CanvasComposition";
import { align, stack, type Layer } from "./composition";

export function CanvasLayers({ label }: { label: (el: CanvasElement) => string }) {
  const c = useCanvasComposition();
  if (!c?.all.length) return null;
  const { all, selected, members, ids, commit, stage } = c;
  const remaining = all.filter(l => !selected.includes(l));
  const move = (index: number) => {
    const ordered = [...remaining];
    ordered.splice(Math.max(0, index), 0, ...selected);
    commit(stack(ordered));
  };
  const toggle = (layer: Layer, key: "locked" | "hidden") => {
    const affected = new Set(layer.items.map(i => i.id));
    commit(items => items.map(el => affected.has(el.id) ? { ...el, [key]: !layer[key] } : el));
    c.choose([...ids].filter(id => !affected.has(id)));
  };
  return <>
    <h3 className="ep-title">Слои <span className="ep-count">{all.length}</span></h3>
    <div className="ep-elements" role="group" aria-label="Элементы на холсте">
      {[...all].reverse().map((layer, index) => {
        const { items, locked, hidden } = layer;
        const el = items[0];
        const active = ids.has(el.id);
        const name = items.length > 1 ? `Группа (${items.length}) · ${label(el)}` : label(el);
        const lock = locked ? "Разблокировать" : "Заблокировать";
        const hide = hidden ? "Показать" : "Скрыть";
        return <div key={el.id} className="ep-element w-full items-center" data-selected={active} data-hidden={hidden}
          draggable={!locked && !hidden}
          onDragStart={e => {
            e.dataTransfer.setData("application/x-studio-layer", el.id);
            if (!active) c.pick(layer);
          }}
          onDragOver={e => { if (e.dataTransfer.types.includes("application/x-studio-layer")) e.preventDefault(); }}
          onDrop={e => {
            if (!ids.has(e.dataTransfer.getData("application/x-studio-layer"))) return;
            e.preventDefault();
            if (active) return;
            const rect = e.currentTarget.getBoundingClientRect();
            move(remaining.indexOf(layer) + Number(e.clientY < rect.top + rect.height / 2));
          }}>
          <input type="checkbox" className="ml-2" aria-label={`Выделить: ${name}`} disabled={hidden || locked}
            checked={active} onChange={() => c.pick(layer, true)} />
          <button type="button" className="flex-1 min-w-0 truncate" disabled={locked || hidden} title={name}
            aria-pressed={active} onClick={e => c.pick(layer, e.shiftKey || e.ctrlKey || e.metaKey)}>
            {all.length - index}. {name}
          </button>
          <button type="button" title={lock} aria-label={`${lock}: ${name}`} onClick={() => toggle(layer, "locked")}>
            {locked ? <Lock size={14} /> : <LockOpen size={14} />}
          </button>
          <button type="button" data-el-visibility={el.id} title={hide + " элемент"} aria-label={`${hide}: ${name}`}
            onClick={() => toggle(layer, "hidden")}>
            {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
        </div>;
      })}
    </div>
    <p className="ep-hint">Shift + щелчок — выбрать несколько. Перетащите слой в списке, чтобы изменить порядок.</p>
    <label className="ep-check"><input type="checkbox" checked={c.magnet} onChange={e => c.setMagnet(e.target.checked)} />
      Привязка к направляющим · Alt отключает</label>
    {selected.length > 0 && <>
      <div className="ep-wrap" role="group" aria-label="Порядок слоёв">
        <button type="button" className="ep-btn ep-chip" onClick={() => move(all.indexOf(selected.at(-1)!) - selected.length + 2)}>Выше</button>
        <button type="button" className="ep-btn ep-chip" onClick={() => move(all.indexOf(selected[0]) - 1)}>Ниже</button>
        <button type="button" className="ep-btn ep-chip" onClick={() => move(remaining.length)}>На передний план</button>
        <button type="button" className="ep-btn ep-chip" onClick={() => move(0)}>На задний план</button>
      </div>
      {members.length > 1 && <div className="ep-wrap">
        {selected.length > 1 && <button type="button" className="ep-btn ep-chip" onClick={() => c.group(true)}>Сгруппировать</button>}
        {selected.some(l => l.items.length > 1) && <button type="button" className="ep-btn ep-chip" onClick={() => c.group(false)}>Разгруппировать</button>}
        <button type="button" className="ep-btn ep-chip" onClick={c.duplicate}>Дублировать ({members.length})</button>
        <button type="button" className="ep-btn ep-chip" onClick={c.remove}>Удалить ({members.length})</button>
      </div>}
      <p className="ep-hint">{selected.length > 1 ? "Выровнять по выделению" : "Выровнять по холсту"}</p>
      <div className="ep-wrap" role="group" aria-label="Выравнивание">
        {(["x", "y"] as const).map(axis => ([0, 0.5, 1, "gap"] as const).map((anchor, i) =>
          anchor === "gap" && selected.length < 3 ? null :
          <button type="button" key={axis + i} className="ep-btn ep-chip" onClick={() => commit(align(selected, axis, anchor, stage))}>
            {(axis === "x" ? ["Слева", "По центру", "Справа", "Равные интервалы по горизонтали"]
              : ["Сверху", "Посередине", "Снизу", "Равные интервалы по вертикали"])[i]}
          </button>))}
      </div>
    </>}
  </>;
}

import { createContext, useContext, useState, type ReactNode } from "react";
import type { Slide } from "@annual/shared";
import { layers, stack, type Layer, type Transform } from "./composition";

type Props = {
  slide?: Slide | null;
  selectedId: string | null;
  select: (id: string | null) => void;
  change: (operation: string, transform: Transform) => void;
  children: ReactNode;
};

const unique = () => Math.random().toString(36).slice(2);

function useController({ slide, selectedId, select, change }: Props) {
  const [selection, setSelection] = useState<{ slideId?: string; ids: string[] }>({ ids: [] });
  const [stage, setStage] = useState({ x: 0, y: 0, w: 1280, h: 720 });
  const [magnet, setMagnet] = useState(true);
  const all = layers(slide?.layout === "canvas" ? slide.data.elements : []);
  const requested = new Set(selection.slideId === slide?.id && selection.ids[0] === selectedId
    ? selection.ids : selectedId ? [selectedId] : []);
  const selected = all.filter(l => !l.locked && !l.hidden && l.items.some(i => requested.has(i.id)));
  const members = selected.flatMap(l => l.items);
  const ids = new Set(members.map(i => i.id));
  const locked = new Set(all.filter(l => l.locked).flatMap(l => l.items.map(i => i.id)));
  const choose = (next: string[]) => {
    setSelection({ slideId: slide?.id, ids: next });
    select(next[0] ?? null);
  };
  const pick = (layer: Layer, additive = false) => {
    if (layer.locked || layer.hidden) return;
    const group = layer.items.map(i => i.id);
    if (!additive) choose(group);
    else if (ids.has(group[0])) choose([...ids].filter(id => !group.includes(id)));
    else choose([...group, ...ids]);
  };
  const commit = (transform: Transform) => change(unique(), transform);
  const remove = () => {
    commit(items => items.filter(el => !ids.has(el.id) || el.locked));
    choose([]);
  };
  const duplicate = () => {
    let z = Math.max(0, ...all.flatMap(l => l.items.map(i => i.zIndex ?? 1)));
    const copies = selected.flatMap(layer => {
      const groupId = layer.items.length > 1 ? `group-${unique()}` : undefined;
      return layer.items.map(el => ({ ...structuredClone(el), id: `el-${unique()}`, groupId,
        x: el.x + 24, y: el.y + 24, zIndex: ++z }));
    });
    commit(items => [...items, ...copies]);
    choose(copies.map(el => el.id));
  };
  const group = (join: boolean) => {
    const groupId = join ? `group-${unique()}` : undefined;
    // Pack the group at the topmost selected layer without changing relative paint order.
    const last = all.indexOf(selected[selected.length - 1]);
    const reorder = join ? stack([...all.slice(0, last).filter(l => !selected.includes(l)),
      ...selected, ...all.slice(last + 1)]) : (items => items) as Transform;
    commit(items => reorder(items).map(el => ids.has(el.id) ? { ...el, groupId } : el));
    choose([...ids]);
  };
  return { slideId: slide?.id, all, selected, members, ids, locked, choose, pick, change, commit, remove,
    duplicate, group, stage, setStage, magnet, setMagnet };
}

const Context = createContext<ReturnType<typeof useController> | null>(null);
export const useCanvasComposition = () => useContext(Context);

export function CanvasCompositionProvider(props: Props) {
  const value = useController(props);
  return <Context.Provider value={value}>{props.children}</Context.Provider>;
}

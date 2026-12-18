import { getOriginalSlots } from "../handoff/originals";
import { DESIGN_IDS, DESIGN_LAYOUTS } from "@annual/shared";
import { z } from "zod";
import { useState } from "react";
import { Preview } from "../local/Preview";
import { demo } from "../local/project";
import type { Catalog } from "./api";

const definition = z.object({
  name:z.string().trim().min(1).max(80),
  packId:z.enum(DESIGN_IDS),
  layout:z.enum(DESIGN_LAYOUTS),
  description:z.string().trim().max(256).optional(),
}).strict();
export type Definition = z.infer<typeof definition>;

export async function readPresets(file:File,catalog:Catalog) {
  if (file.size > 65536) throw new Error("Максимальный размер файла 64 КБ.");
  const raw = await file.text();
  let data:unknown;
  try { data = JSON.parse(raw); }
  catch { throw new Error("Не удалось прочитать JSON. Скачайте пример и проверьте файл."); }
  const parsed = z.object({
    format:z.literal("cuestage-presets-1"),
    presets:z.array(z.unknown()).min(1).max(50),
  }).strict().safeParse(data);
  if (!parsed.success) throw new Error("Нужен файл формата cuestage-presets-1 с 1–50 макетами. Скачайте пример.");
  const shared = catalog.presets.filter(item => item.shared);
  const names = new Set(shared.map(item => item.name.toLowerCase()));
  if (shared.length + parsed.data.presets.length > 50) {
    throw new Error("В каталоге может быть до 50 макетов. Свободно мест — " + (50 - shared.length) + ".");
  }
  return parsed.data.presets.map((item,i) => {
    const result = definition.safeParse(item);
    const prefix = "Макет №" + (i+1) + ". ";
    if (!result.success) {
      const field = result.error.issues[0]?.path[0];
      const hint = field === "name" ? "Название должно содержать от 1 до 80 символов." :
        field === "layout" ? "Неизвестная композиция." : field === "packId" ? "Неизвестный стиль." :
        field === "description" ? "Описание должно быть короче 257 символов." : "Проверьте поля по примеру.";
      throw new Error(prefix + hint);
    }
    const {name,packId,layout} = result.data;
    const pack = catalog.packs.find(p => p.id === packId);
    if (!pack || !catalog.enabledPackIds.includes(pack.id)) throw new Error(prefix + "Включите стиль «" + (pack?.name || packId) + "».");
    if (!pack.layouts.some(l => l.id === layout)) throw new Error(prefix + "Эта композиция недоступна в выбранном стиле.");
    if (names.has(name.toLowerCase())) throw new Error(prefix + "Название «" + name + "» уже занято.");
    names.add(name.toLowerCase());
    return result.data;
  });
}

export function PresetPreview({preset}:{preset:Pick<Definition,"packId"|"layout">}) {
  const {layout,packId} = preset;
  const useItems = layout === "tiles" || layout === "list" || layout === "auto";
  const sample = demo.slides.find(s => s.kind === "story" && (
    useItems ? s.items.length > 1 : s.designLayout === (layout === "statement" ? "statement" : "cover")
  ));
  if (!sample) return null;
  const title = getOriginalSlots(layout).find(field => field.key === "title")?.value ?? sample.title;
  const project = {...demo,design:packId,slides:[{...sample,title,designLayout:layout}]};
  return <div className="ts-preview" aria-hidden="true" key={layout + packId}>
    <Preview project={project} index={0} small/>
  </div>;
}

export function CheckPresets({items,catalog}:{items:Definition[];catalog:Catalog}) {
  const [selected,setSelected] = useState(0);
  const preset = items[selected];
  const pack = catalog.packs.find(p => p.id === preset.packId);
  return <>
    <p>Все макеты прошли проверку. После импорта они будут доступны команде.</p>
    {items.length > 1 ? <label>Предпросмотр
      <select value={selected} onChange={e => setSelected(Number(e.target.value))}>
        {items.map((item,index) => <option key={item.name} value={index}>{item.name}</option>)}
      </select>
    </label> : <p><strong>{preset.name}</strong></p>}
    <p>{pack?.name} · {pack?.layouts.find(l => l.id === preset.layout)?.name}</p>
    {preset.description && <p>{preset.description}</p>}
    <PresetPreview preset={preset}/>
  </>;
}

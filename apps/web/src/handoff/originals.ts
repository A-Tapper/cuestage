import { getOriginalLayout, ORIGINAL_BINDINGS } from "@annual/shared";
import { neutralValue } from "./neutral";
import { artworkUrl } from "./artwork";

import type { OriginalCatalog, OriginalSlot as Slot } from "@annual/shared";
export type { OriginalNode } from "@annual/shared";

declare const __CUE_HAS_MASTERS__: boolean;
export let masters: OriginalCatalog = {};
let owner: string | undefined;
let stageIcons: Record<string, string> = {};

export function iconUrl(key: string) {
  return stageIcons[key] ?? "/brand/originals/" + key + ".png";
}
const cache = new Map<string, Slot[]>();

export function replaceOriginals(catalog: OriginalCatalog, login?: string, icons: Record<string, string> = {}) {
  stageIcons = icons;
  cache.clear();
  masters = catalog;
  owner = login;
}

// Only the local kit or an authenticated editor loads the full reference library.
// The public projector gets its small, deck-specific subset over the live connection.
export async function readOriginals(login: string): Promise<OriginalCatalog> {
  if (owner === login) return masters;
  if (typeof __CUE_HAS_MASTERS__ === "undefined" || !__CUE_HAS_MASTERS__) return {};
  const response = await fetch("/brand/originals/catalog.json", { mode: "same-origin", cache: "no-store" });
  if (!response.ok) throw new Error("Не удалось загрузить оригиналы макетов. Проверьте доступ и повторите.");
  return response.json();
}

export function getOriginalSlots(id: string): Slot[] {
  const layout = getOriginalLayout(id);
  if (!layout) return [];
  const cached = cache.get(id);
  if (cached) return cached;
  const binding = ORIGINAL_BINDINGS[id];
  const fields = new Map(masters[id]?.slots.map(slot => [slot.key, slot]));
  const slots = binding.keys.map((key, i): Slot => {
    const field = fields.get(key);
    if (field) return field;
    const label = binding.labels[i];
    const type = key.startsWith("img") ? "image" : key.startsWith("n") ? "number" : "text";
    const value = masters[id] ? "" : type === "image" ? artworkUrl("illus/skill") : neutralValue(id, key, label, i, layout.name);
    return { key, type, label, value };
  });
  cache.set(id, slots);
  return slots;
}

import { getOriginalLayout, ORIGINAL_BINDINGS } from "@annual/shared";
import { neutralValue } from "./neutral";
import { artworkUrl } from "./artwork";

export type OriginalNode = string | {
  tag: string;
  attrs?: Record<string, string>;
  children?: OriginalNode[];
  slot?: string;
};
type Slot = { key: string; type: "text" | "image" | "number"; label: string; value: string; max?: number };
type Master = { nodes: OriginalNode[]; slots: Slot[]; steps: number };

declare const __CUE_MASTERS__: Record<string, Master>;
export const masters: Record<string, Master> = typeof __CUE_MASTERS__ === "undefined" ? {} : __CUE_MASTERS__;

const cache = new Map<string, Slot[]>();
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

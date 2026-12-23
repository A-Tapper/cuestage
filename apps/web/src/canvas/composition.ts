import type { CanvasElement as Item } from "@annual/shared";

export type Axis = "x" | "y";
export type Box = Pick<Item, "x" | "y" | "w" | "h">;
export type Layer = { items: Item[]; box: Box; locked: boolean; hidden: boolean };
export type Transform = (items: Item[]) => Item[];

export function bounds(items: Box[]): Box {
  const x = Math.min(...items.map(i => i.x));
  const y = Math.min(...items.map(i => i.y));
  return { x, y, w: Math.max(...items.map(i => i.x + i.w)) - x, h: Math.max(...items.map(i => i.y + i.h)) - y };
}

// Back to front; the topmost member determines a group's position in the list.
export function layers(elements: Item[]): Layer[] {
  const groups = new Map<string, Item[]>();
  for (const el of [...elements].sort((a, b) => (a.zIndex ?? 1) - (b.zIndex ?? 1))) {
    const key = typeof el.groupId === "string" && el.groupId ? `g:${el.groupId}` : `e:${el.id}`;
    const items = groups.get(key) ?? [];
    items.push(el);
    groups.delete(key);
    groups.set(key, items);
  }
  return Array.from(groups.values(), items => ({
    items, box: bounds(items), locked: items.some(i => !!i.locked), hidden: items.some(i => !!i.hidden)
  }));
}

export function stack(ordered: Layer[]): Transform {
  const ranks = new Map(ordered.flatMap(l => l.items).map((el, i) => [el.id, i + 1]));
  return items => items.map(el => ranks.has(el.id) ? { ...el, zIndex: ranks.get(el.id) } : el);
}

export function translate(items: Item[], dx: number, dy: number): Transform {
  const positions = new Map(items.map(i => [i.id, { x: i.x + dx, y: i.y + dy }]));
  return current => current.map(el => !el.locked && !el.hidden && positions.has(el.id)
    ? { ...el, ...positions.get(el.id) } : el);
}

/** Preserve relative positions and keep some of the selection reachable. */
export function clampDelta(box: Box, stage: Box, axis: Axis, delta: number) {
  const size = axis === "x" ? "w" : "h";
  const margin = Math.min(40, box[size]);
  const min = Math.min(0, margin - box[axis] - box[size]);
  const max = Math.max(0, stage[size] - margin - box[axis]);
  return Math.max(min, Math.min(max, delta));
}

export function align(selected: Layer[], axis: Axis, anchor: 0 | 0.5 | 1 | "gap", stage: Box): Transform {
  const size = axis === "x" ? "w" : "h";
  const ordered = [...selected].sort((a, b) => a.box[axis] - b.box[axis]);
  const frame = ordered.length === 1 ? stage : bounds(ordered.map(l => l.box));
  const last = ordered[ordered.length - 1].box;
  let cursor = ordered[0].box[axis];
  const gap = (last[axis] + last[size] - cursor - ordered.reduce((sum, l) => sum + l.box[size], 0)) /
    Math.max(1, ordered.length - 1);
  const positions = new Map<string, number>();
  for (const { items, box } of ordered) {
    const target = anchor === "gap" ? cursor : frame[axis] + (frame[size] - box[size]) * anchor;
    for (const el of items) positions.set(el.id, target - box[axis] + el[axis]);
    cursor += box[size] + gap;
  }
  return current => current.map(el => !el.locked && !el.hidden && positions.has(el.id)
    ? { ...el, [axis]: positions.get(el.id)! } : el);
}

export function anchors(box: Box, axis: Axis) {
  const size = axis === "x" ? box.w : box.h;
  return [box[axis], box[axis] + size / 2, box[axis] + size];
}

export function snap(box: Box, axis: Axis, delta: number, targets: number[]) {
  let offset = 0, pos: number | undefined;
  for (const edge of anchors(box, axis)) {
    for (const target of targets) {
      const diff = target - edge - delta;
      if (Math.abs(diff) <= 8 && (pos === undefined || Math.abs(diff) < Math.abs(offset))) {
        pos = target;
        offset = diff;
      }
    }
  }
  return { delta: delta + offset, pos };
}

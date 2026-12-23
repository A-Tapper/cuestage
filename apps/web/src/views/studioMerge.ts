import { inStudioOrder, type PublicPresentationConfig as Deck, type StudioDeckPayload,
  type StudioCollection, type StudioPath, type StudioMutation } from "@annual/shared";

export function expandUpdate(payload: StudioDeckPayload & { deltaFrom?: number }, base: Deck, version: number) {
  if (payload.deltaFrom === undefined) return payload.deck;
  if (payload.deltaFrom !== version || payload.version !== version + 1) throw new Error("Сменилась версия презентации");
  function replace<T extends { id: string }>(list: T[], edits: T[]) {
    if (!edits.length) return list;
    const changed = new Map(edits.map(item => [item.id, item]));
    return list.map(item => changed.get(item.id) ?? item);
  }
  const { deck } = payload;
  return { ...deck, slides: replace(base.slides, deck.slides), products: replace(base.products, deck.products) };
}

type Fields = Record<string, unknown>;
type Item = Fields & { id: string };
const object = (v: unknown): v is Fields => !!v && typeof v === "object" && !Array.isArray(v);
const identified = (v: unknown): v is Item => object(v) && typeof v.id === "string";

export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (!object(a) || !object(b)) return false;
  // Undefined optional fields disappear on the wire.
  return Object.keys(a).every(k => same(a[k], b[k])) && Object.keys(b).every(k => k in a || b[k] === undefined);
}

function change(before: string, after: string) {
  let start = 0, end = before.length, tail = after.length;
  while (start < end && start < tail && before[start] === after[start]) start++;
  while (end > start && tail > start && before[end - 1] === after[tail - 1]) { end--; tail--; }
  return { start, end, text: after.slice(start, tail) };
}

export function mapSelection(before: string, after: string, offset: number) {
  const { start, end, text } = change(before, after);
  if (offset <= start) return offset;
  return offset >= end ? offset + after.length - before.length : start + Math.min(offset - start, text.length);
}

export function mergeText(base: string, local: string, remote: string) {
  const left = change(base, remote), right = change(base, local);
  // Concurrent insertions at the same offset follow server order.
  if (left.end <= right.start) return remote.slice(0, left.start + left.text.length) +
    base.slice(left.end, right.start) + right.text + base.slice(right.end);
  if (right.end <= left.start) return local.slice(0, right.start + right.text.length) +
    base.slice(right.end, left.start) + left.text + base.slice(left.end);
  return undefined;
}

const textFields = new Set([
  "title", "subtitle", "name", "tagline", "headline", "subhead", "subtext", "eyebrow", "badge", "lead",
  "text", "caption", "label", "description", "speakerNotes", "question", "answer", "explanation", "prompt",
  "body", "footer", "quote", "author", "highlights", "options", "lines", "items", "bullets", "milestone",
  "bigValue", "value", "detail", "message", "summary", "note", "unit", "kicker", "heading", "chapterTitle",
  "tag", "statusLabel", "delta", "quarter", "summaryText", "features", "impact", "mockupTitle", "mockupVersion",
  "metric", "before", "after", "beforeTitle", "afterTitle", "closingNote", "role", "company", "conversion",
  "primaryLabel", "secondaryLabel", "callout"
]);

export function mergeStudio(base: Deck, local: Deck, remote: Deck, preferRemote = false) {
  let conflict = false;
  let preview: { mine: string; theirs: string } | undefined;
  function choose(l: unknown, r: unknown) {
    conflict = true;
    if (typeof l === "string" && typeof r === "string" && !preview) {
      preview = { mine: l.slice(0, 100), theirs: r.slice(0, 100) };
    }
    return preferRemote ? r : l;
  }

  function merge(b: unknown, l: unknown, r: unknown, key: string): unknown {
    if (same(l, b) || same(l, r)) return r;
    if (same(b, r)) return l;
    if ((typeof b === "string" || b === undefined) && typeof l === "string" && typeof r === "string" && textFields.has(key)) {
      return mergeText(b ?? "", l, r) ?? choose(l, r);
    }
    if ((object(b) || b === undefined) && object(l) && object(r)) {
      if (b && "layout" in b && (l.layout !== b.layout || r.layout !== b.layout) && l.layout !== r.layout) {
        return choose(l, r);
      }
      const fields = new Set([...Object.keys(l), ...Object.keys(r)]);
      return Object.fromEntries([...fields].map(k => [k, merge(b?.[k], l[k], r[k], k)]).filter(([,v]) => v !== undefined));
    }
    if (Array.isArray(b) && Array.isArray(l) && Array.isArray(r)) {
      if (b.every(identified) && l.every(identified) && r.every(identified)) return mergeList(b, l, r);
      if (b.length === l.length && b.length === r.length) return b.map((v, i) => merge(v, l[i], r[i], key));
      if (b.length <= Math.min(l.length, r.length) && same(b, l.slice(0, b.length)) && same(b, r.slice(0, b.length))) {
        return [...r, ...l.slice(b.length)];
      }
    }
    return choose(l, r);
  }

  function mergeList(b: Item[], l: Item[], r: Item[]) {
    const index = (items: Item[]) => new Map(items.map(item => [item.id, item]));
    const bm = index(b), lm = index(l), rm = index(r);
    const common = (list: Item[]) => list.map(i => i.id).filter(id => bm.has(id) && lm.has(id) && rm.has(id));
    const before = common(b), mine = common(l), theirs = common(r);
    const primary = same(mine, before) || same(mine, theirs) ? r : same(theirs, before) ? l : choose(l, r) as Item[];
    const order = primary.map(i => i.id);
    // Keep new items next to the slide/section they were inserted after.
    let anchor = -1;
    for (const { id } of primary === l ? r : l) {
      const pos = order.indexOf(id);
      if (pos >= 0) anchor = pos;
      else order.splice(++anchor, 0, id);
    }
    // For an existing item, deletion wins over an edit or a move. An editor
    // undoing their own deletion after it was saved has no item in the base.
    return order.filter(id => !bm.has(id) || (lm.has(id) && rm.has(id)))
      .map(id => merge(bm.get(id), lm.get(id), rm.get(id), id)).filter(Boolean);
  }

  const deck = inStudioOrder(merge(base, local, remote, "") as Deck);
  // Never send an empty presentation, even if both users deleted different remaining slides.
  if (!deck.slides.length) return { deck: { ...deck, slides: remote.slides }, conflict, preview };
  return { deck, conflict, preview };
}

// Top-level lists are addressed by stable ID. A change to a field or the
// position of an existing item must never be interpreted as an insertion.
export function studioChanges(base: Deck, next: Deck): StudioMutation[] {
  const patch: StudioMutation[] = [];
  function fields(path: StudioPath, before: unknown, after: unknown) {
    if (before === after) return;
    if (object(before) && object(after)) {
      for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) {
        fields([...path, k], before[k], after[k]);
      }
    } else if (Array.isArray(before) && Array.isArray(after)) {
      if (before.length === after.length) {
        after.forEach((v, i) => fields([...path, i], before[i], v));
      } else {
        let start = 0, end = before.length, tail = after.length;
        while (start < end && start < tail && same(before[start], after[start])) start++;
        while (end > start && tail > start && same(before[end - 1], after[tail - 1])) { end--; tail--; }
        patch.push({ op: "splice", path, index: start, count: end - start, values: after.slice(start, tail) });
      }
    } else if (after === undefined) {
      patch.push({ op: "unset", path });
    } else {
      patch.push({ op: "set", path, value: after });
    }
  }

  function list(key: StudioCollection) {
    const before = base[key], after = next[key];
    if (before === after) return;
    const ids = new Set(after.map(item => item.id));
    const old = new Map(before.map(item => [item.id, item] as const));
    const order: string[] = [];
    for (const item of before) {
      if (!ids.has(item.id)) patch.push({ op: "remove", list: key, id: item.id });
      else order.push(item.id);
    }
    const grouped = key === "slides" && next.products !== base.products &&
      inStudioOrder({ products: next.products, slides: base.slides }).slides;
    const implicit = grouped && grouped.length === after.length && grouped.every((s, i) => s.id === after[i].id);
    after.forEach((item, i) => {
      const id = item.id, anchor = i ? after[i - 1].id : null;
      const previous = old.get(id);
      if (!previous) {
        patch.push(key === "slides"
          ? { op: "add", list: key, item: next.slides[i], after: anchor }
          : { op: "add", list: key, item: next.products[i], after: anchor });
        order.splice(i, 0, id);
      } else {
        fields([key, id], previous, item);
        if (!implicit && order[i] !== id) {
          patch.push({ op: "move", list: key, id, after: anchor });
          order.splice(order.indexOf(id), 1);
          order.splice(i, 0, id);
        }
      }
    });
  }
  list("products");
  list("slides");
  for (const k of ["title", "subtitle", "year", "bgStyle", "zoomCleanMode", "transitionMs",
    "curtain", "polls", "quizzes"] as const) fields([k], base[k], next[k]);
  return patch;
}

import { inStudioOrder, type PublicPresentationConfig as Deck, type StudioDeckPayload } from "@annual/shared";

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

function same(a: unknown, b: unknown): boolean {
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

function mergeText(base: string, local: string, remote: string) {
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
    return order.map(id => merge(bm.get(id), lm.get(id), rm.get(id), id)).filter(Boolean);
  }

  const deck = inStudioOrder(merge(base, local, remote, "") as Deck);
  // Never send an empty presentation, even if both users deleted different remaining slides.
  if (!deck.slides.length) return { deck: preferRemote ? remote : local, conflict: true, preview };
  return { deck, conflict, preview };
}

export function studioChanges(base: Deck, next: Deck) {
  function diff(before: {id: string}[], after: {id: string}[]) {
    const old = new Map(before.map(item => [item.id, item]));
    const ids = new Set(after.map(item => item.id));
    return {
      dirty: after.filter(item => !same(old.get(item.id), item)).map(item => item.id),
      deleted: before.filter(item => !ids.has(item.id)).map(item => item.id),
      reordered: before.length !== after.length || before.some((item, i) => item.id !== after[i].id)
    };
  }
  const slides = diff(base.slides, next.slides), products = diff(base.products, next.products);
  const meta = ({ title, subtitle, year, bgStyle, zoomCleanMode, transitionMs, curtain }: Deck) =>
    ({ title, subtitle, year, bgStyle, zoomCleanMode, transitionMs, curtain });
  return {
    dirtySlideIds: slides.dirty, deletedSlideIds: slides.deleted,
    dirtyProductIds: products.dirty, deletedProductIds: products.deleted,
    structureDirty: slides.reordered || products.reordered,
    interactiveDirty: !same(base.polls, next.polls) || !same(base.quizzes, next.quizzes),
    metaDirty: !same(meta(base), meta(next))
  };
}

export function hasChanges(changes: ReturnType<typeof studioChanges>) {
  return Boolean(changes.dirtyProductIds.length || changes.dirtySlideIds.length ||
    changes.structureDirty || changes.metaDirty || changes.interactiveDirty);
}

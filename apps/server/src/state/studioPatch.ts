import { z } from "zod";
import { currentSlide, transitionTime, type PresentationConfig, type SlideLayout, type StudioPatchPayload } from "@annual/shared";

const key = z.string().min(1).refine(k => !["__proto__", "prototype", "constructor"].includes(k));
const index = z.number().int().nonnegative();
const path = z.array(z.union([key, index])).min(1).max(64);
const list = z.enum(["slides", "products"]);
const item = z.object({ id: key }).passthrough();
const operations = z.array(z.discriminatedUnion("op", [
  z.object({ op: z.literal("set"), path, value: z.unknown().refine(v => v !== undefined) }),
  z.object({ op: z.literal("unset"), path }),
  z.object({ op: z.literal("splice"), path, index, count: index, values: z.array(z.unknown()) }),
  z.object({ op: z.literal("add"), list, item, after: key.nullable() }),
  z.object({ op: z.literal("remove"), list, id: key }),
  z.object({ op: z.literal("move"), list, id: key, after: key.nullable() })
])).nonempty();

const metadata = new Set(["title", "subtitle", "year", "bgStyle", "zoomCleanMode", "transitionMs", "curtain"]);
const optional = new Set(["bgStyle", "zoomCleanMode", "transitionMs"]);
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Недопустимая операция редактирования");
}

// Paths below a slide/section are relative to its ID. Never follow inherited
// properties or create a missing parent as a side effect of editing a field.
function field(target: unknown, key: string | number, allowNew = false): Record<string | number, unknown> {
  if (Array.isArray(target)) check(typeof key === "number" && key < target.length);
  else check(record(target) && typeof key === "string" && (allowNew || Object.hasOwn(target, key)));
  return target as Record<string | number, unknown>;
}

const FIX = "Исправьте файл и импортируйте снова.";

/** Studio refuses every edit of a deck that fails this check, so imports must pass it too. */
export function deckContentError(deck: PresentationConfig): string | undefined {
  if (!Array.isArray(deck.slides) || !deck.slides.length) return "Добавьте хотя бы один слайд.";
  for (const [i, slide] of deck.slides.entries()) {
    if (!record(slide) || typeof slide.layout !== "string") return `Слайд ${i + 1}: не указан макет. ${FIX}`;
    if (!record(slide.data)) return `Слайд ${i + 1}: нет данных. ${FIX}`;
  }
  const section = deck.products.findIndex(p => !record(p) || typeof p.name !== "string");
  if (section >= 0) return `Раздел ${section + 1}: нет названия. ${FIX}`;
  if (!record(deck.curtain)) return `Неверные настройки заставки. ${FIX}`;
  if (typeof deck.title !== "string" || !deck.title.trim()) return `Нет названия презентации. ${FIX}`;
  if (typeof deck.subtitle !== "string") return `Подзаголовок презентации должен быть текстом. ${FIX}`;
  if (typeof deck.year !== "number") return `Год презентации должен быть числом. ${FIX}`;
  for (const [name, activities] of [["Опрос", deck.polls], ["Викторина", deck.quizzes]] as const) {
    if (!record(activities)) return `${name}: неверный список. ${FIX}`;
    for (const [id, a] of Object.entries(activities)) {
      if (!record(a)) return `${name} «${id}»: нет данных. ${FIX}`;
      if (a.id !== id) return `${name} «${id}»: поле id должно быть «${id}». ${FIX}`;
      if (!Array.isArray(a.options)) return `${name} «${id}»: нет списка вариантов. ${FIX}`;
    }
  }
}

// Slide renderers and the director's step counter read these lists without a check.
export const slideLists: Partial<Record<SlideLayout, string>> = {
  bento: "items", hero: "highlights", kpi: "metrics", timeline: "items", showcase: "features", comparison: "rows",
  summary: "goals", gallery: "items", funnel: "stages", chart: "points", columns: "columns", canvas: "elements"
};

export function slideListError(slide: PresentationConfig["slides"][number], number: number): string | undefined {
  const list = Object.hasOwn(slideLists, slide.layout) ? slideLists[slide.layout] : undefined;
  if (!list) return;
  const data = slide.data as unknown as Record<string, unknown>;
  data[list] ??= [];
  if (!Array.isArray(data[list])) return `Слайд ${number}: поле ${list} должно быть списком. ${FIX}`;
}

/** Checks a deck from a file. A missing list becomes empty; anything else broken is reported. */
export function importedDeckError(deck: PresentationConfig): string | undefined {
  const error = deckContentError(deck);
  if (error) return error;
  const ids = new Map<string, number>();
  for (const [i, slide] of deck.slides.entries()) {
    if (typeof slide.id !== "string" || !slide.id) return `Слайд ${i + 1}: нет идентификатора. ${FIX}`;
    const same = ids.get(slide.id);
    if (same) return `Слайды ${same} и ${i + 1}: одинаковый идентификатор «${slide.id}». ${FIX}`;
    ids.set(slide.id, i + 1);
    const listError = slideListError(slide, i + 1);
    if (listError) return listError;
  }
}

export function applyStudioPatch(source: PresentationConfig, request: StudioPatchPayload) {
  const ops = operations.parse(request.patch);
  const next = structuredClone(source);
  const changed = { slides: new Set<string>(), products: new Set<string>() };
  let structure = false;
  for (const op of ops) {
    if ("list" in op) {
      structure = true;
      const items: { id: string }[] = next[op.list];
      const id = op.op === "add" ? op.item.id : op.id;
      const i = items.findIndex(it => it.id === id);
      check(op.op === "add" ? i === -1 : i >= 0);
      const entry = op.op === "add" ? op.item : items.splice(i, 1)[0];
      if (op.op === "remove") continue;
      const pos = op.after === null ? 0 : items.findIndex(it => it.id === op.after) + 1;
      check(op.after === null || pos > 0);
      items.splice(pos, 0, entry);
      continue;
    }

    const [root, id, ...rest] = op.path;
    check(typeof root === "string");
    let target: unknown = next;
    let parts = op.path;
    if (root === "slides" || root === "products") {
      check(typeof id === "string" && rest.length && rest[0] !== "id");
      const entity = next[root].find(it => it.id === id);
      check(entity);
      if (root === "slides" && !changed.slides.has(id) && "layout" in entity) {
        Object.assign(entity, currentSlide(entity));
      }
      changed[root].add(id);
      target = entity;
      parts = rest;
    } else if (root === "polls" || root === "quizzes") {
      check(typeof id === "string" && rest[0] !== "id");
    } else {
      check(metadata.has(root) && (root === "curtain" || parts.length === 1));
      if (op.op === "unset" && parts.length === 1) check(optional.has(root));
    }
    for (const part of parts.slice(0, -1)) target = field(target, part)[part];
    const end = parts[parts.length - 1];
    const parent = field(target, end, op.op === "set");
    if (op.op === "unset") {
      check(!Array.isArray(parent));
      delete parent[end];
    } else if (op.op === "set") {
      parent[end] = op.value;
    } else {
      const values = parent[end];
      check(Array.isArray(values) && op.index + op.count <= values.length);
      parent[end] = [...values.slice(0, op.index), ...op.values, ...values.slice(op.index + op.count)];
    }
  }

  check(!deckContentError(next));
  if (next.title !== source.title) next.title = next.title.slice(0, 120);
  if (next.subtitle !== source.subtitle) next.subtitle = next.subtitle.slice(0, 200);
  if (next.transitionMs !== undefined) next.transitionMs = transitionTime(next.transitionMs);
  for (const k of ["badge", "title", "subtitle"] as const) {
    if (next.curtain[k] !== source.curtain[k]) next.curtain[k] = next.curtain[k].slice(0, k === "badge" ? 80 : k === "title" ? 120 : 200);
  }
  return { next, changed, structure };
}

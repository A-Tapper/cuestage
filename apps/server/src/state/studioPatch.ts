import { z } from "zod";
import { currentSlide, transitionTime, type PresentationConfig, type StudioPatchPayload } from "@annual/shared";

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

  check(next.slides.length && next.slides.every(s => typeof s.layout === "string" && record(s.data)));
  check(next.products.every(p => typeof p.name === "string"));
  check(record(next.curtain) && typeof next.title === "string" && next.title.trim() && typeof next.subtitle === "string");
  check(typeof next.year === "number");
  for (const activities of [next.polls, next.quizzes]) {
    check(record(activities) && Object.entries(activities).every(([id, a]) => record(a) && a.id === id && Array.isArray(a.options)));
  }
  if (next.title !== source.title) next.title = next.title.slice(0, 120);
  if (next.subtitle !== source.subtitle) next.subtitle = next.subtitle.slice(0, 200);
  if (next.transitionMs !== undefined) next.transitionMs = transitionTime(next.transitionMs);
  for (const k of ["badge", "title", "subtitle"] as const) {
    if (next.curtain[k] !== source.curtain[k]) next.curtain[k] = next.curtain[k].slice(0, k === "badge" ? 80 : k === "title" ? 120 : 200);
  }
  return { next, changed, structure };
}

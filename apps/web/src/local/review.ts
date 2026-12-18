import { localDraftProjectSchema, type LocalProject as Project, type LocalPage as Page } from "@annual/shared";

export type Change = {
  key: string;
  slideId?: string;
  field: string;
  before?: unknown;
  after?: unknown;
};
// Object property order is not an edit. Ordering of chart points and slides is.
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a))
    return Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (Array.isArray(b)) return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  return (
    Object.keys(left).length === Object.keys(right).length &&
    Object.keys(left).every((k) => Object.prototype.hasOwnProperty.call(right, k) && same(left[k], right[k]))
  );
}

export function compareProjects(current: Project, incoming: Project): Change[] {
  const changes: Change[] = [];
  for (const field of ["title", "theme", "design"] as const) {
    if (!same(current[field], incoming[field]))
      changes.push({ field, key: "@project:" + field, before: current[field], after: incoming[field] });
  }
  const left = new Map(current.slides.map((s) => [s.id, s]));
  const right = new Map(incoming.slides.map((s) => [s.id, s]));
  const shared = (s: Page) => left.has(s.id) && right.has(s.id);
  const order = (p: Project) => p.slides.filter(shared).map((s) => s.id);
  if (!same(order(current), order(incoming))) {
    changes.push({ field: "order", key: "@project:order", before: order(current), after: order(incoming) });
  }
  for (const slideId of new Set([...left.keys(), ...right.keys()])) {
    const before = left.get(slideId),
      after = right.get(slideId);
    const add = (field: string, oldVal: unknown, newVal: unknown) => {
      if (!same(oldVal, newVal))
        changes.push({ slideId, key: slideId + ":" + field, field, before: oldVal, after: newVal });
    };
    if (!before || !after || before.kind !== after.kind) {
      add(!before ? "add" : !after ? "remove" : "replace", before, after);
      continue;
    }
    const a = before as Record<string, unknown>,
      b = after as Record<string, unknown>;
    for (const field of new Set([...Object.keys(a), ...Object.keys(b)])) {
      // Keep author-to-agent comments local. Quiz index and options must change atomically.
      if (["comment", "correct", "choices"].includes(field)) continue;
      add(field, a[field], b[field]);
    }
    if (before.kind === "question" && after.kind === "question") {
      add(
        "answers",
        { choices: before.choices, correct: before.correct },
        { choices: after.choices, correct: after.correct },
      );
    }
  }
  return changes;
}

export function applyReview(current: Project, incoming: Project, selected: Set<string>): Project {
  const draft = { ...current, slides: current.slides.slice() };
  const changes = compareProjects(current, incoming);
  const ids = incoming.slides.map((s) => s.id);
  for (const change of changes) {
    if (!selected.has(change.key)) continue;
    const { field, slideId, after } = change;
    if (!slideId) {
      if (field !== "order") Object.assign(draft, { [field]: after });
      continue;
    }
    const idx = draft.slides.findIndex((s) => s.id === slideId);
    if (field === "remove") draft.slides.splice(idx, 1);
    else if (field === "add") {
      const next = draft.slides.findIndex((s) => ids.indexOf(s.id) > ids.indexOf(slideId));
      draft.slides.splice(next < 0 ? draft.slides.length : next, 0, after as Page);
    } else if (field === "replace") {
      draft.slides[idx] = { ...(after as Page), comment: draft.slides[idx].comment };
    } else {
      const update = field === "answers" ? (after as object) : { [field]: after };
      draft.slides[idx] = { ...draft.slides[idx], ...update } as Page;
    }
  }
  if (selected.has("@project:order")) {
    const sorted = draft.slides
      .filter((s) => ids.includes(s.id))
      .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    draft.slides = draft.slides.map((s) => (ids.includes(s.id) ? sorted.shift()! : s));
  }
  return localDraftProjectSchema.parse(draft);
}

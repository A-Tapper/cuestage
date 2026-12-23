import { getOriginalLayout, ORIGINAL_BINDINGS, type Slide } from "@annual/shared";
import { patchCanvasText, plainText } from "../slides/layouts/CanvasText";

const fields = new Map(Object.entries({
  headline: "Заголовок", lead: "Основной текст", eyebrow: "Надзаголовок", bigValue: "Показатель",
  subtext: "Пояснение", tag: "Метка", title: "Название", value: "Значение", detail: "Описание",
  subtitle: "Подзаголовок", milestone: "Этап", statusLabel: "Статус", badge: "Бейдж", label: "Подпись",
  summaryText: "Итоги", caption: "Подпись", impact: "Эффект", mockupTitle: "Название макета",
  metric: "Метрика", before: "До", after: "После", beforeTitle: "Заголовок до", afterTitle: "Заголовок после",
  closingNote: "Заключение", quote: "Цитата", author: "Автор", role: "Должность", company: "Компания",
  note: "Примечание", primaryLabel: "Основная серия", secondaryLabel: "Вторая серия", callout: "Вывод",
  accentTag: "Акцент"
}));
const lists = new Map(Object.entries({
  items: "Элемент", highlights: "Тезис", metrics: "Метрика", focusPoints: "Акцент", features: "Функция",
  mockupStats: "Статистика", rows: "Строка", goals: "Цель", stages: "Этап", points: "Пункт", columns: "Колонка"
}));
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

interface Change {
  label: string;
  before: string;
  after: string;
  selected: boolean;
  write: (copy: Slide) => void;
}
export interface Proposal { source: Slide; changes: Change[] }

// Derive writes solely from existing, editable fields. Never spread a model's
// object into a slide or interpret an arbitrary response key as a write path.
export function propose(source: Slide, response: unknown): Proposal {
  if (!record(response) || response.id !== source.id || response.layout !== source.layout ||
      response.productId !== source.productId || !record(response.data)) {
    throw new Error("ИИ вернул данные другого слайда или неверный формат.");
  }
  const changes: Change[] = [];
  function offer(label: string, before: unknown, value: unknown, write: (copy: Slide, text: string) => void, limit = 4000) {
    if (typeof before !== "string" || typeof value !== "string" || before === value || !value.trim() ||
        value.length > limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) return;
    changes.push({ label, before, after: value, selected: true, write: copy => write(copy, value) });
  }
  const data = response.data;
  const original = getOriginalLayout(source.designLayout);
  function visit(prev: unknown, next: unknown, path: (string | number)[], label: string) {
    if (typeof prev === "string") {
      offer(label, prev, next, (copy, text) => {
        let parent: any = copy.data;
        for (const key of path.slice(0, -1)) parent = parent[key];
        parent[path[path.length - 1]] = text;
      });
    } else if (Array.isArray(prev) && Array.isArray(next) && next.length === prev.length) {
      prev.forEach((item, i) => visit(item, next[i], [...path, i], `${label} ${i + 1}`));
    } else if (record(prev) && record(next)) {
      for (const [key, value] of Object.entries(prev)) {
        const name = typeof value === "string" ? fields.get(key) : Array.isArray(value) ? lists.get(key) : null;
        if (name) visit(value, next[key], [...path, key], label ? `${label} · ${name}` : name);
      }
    }
  }
  visit(source.data, data, [], "");
  if (original && source.layout === "hero" && record(data.templateValues)) {
    for (const key of ORIGINAL_BINDINGS[original.id]?.keys ?? []) {
      if (/^(img|series|title$)/.test(key)) continue;
      const next = data.templateValues[key];
      if (typeof next === "string" && !next.startsWith("data:")) {
        visit(source.data.templateValues?.[key], next, ["templateValues", key], `Макет · ${key}`);
      }
    }
  }
  if (source.layout === "canvas" && Array.isArray(data.elements)) {
    const byId = new Map(data.elements.filter(record).map(el => [el.id, el]));
    source.data.elements.forEach((element, index) => {
      const el = byId.get(element.id);
      if (element.type !== "text" || ("locked" in element && element.locked) || el?.type !== "text") return;
      const current = element.textBox?.paragraphs?.length ? plainText(element.textBox) : element.content;
      offer(`Текстовый блок ${index + 1}`, current, el.content, (copy, text) => {
        if (copy.layout !== "canvas") return;
        const target = copy.data.elements[index];
        Object.assign(target, patchCanvasText(target, text));
      });
    });
  }
  offer("Заметки ведущего", source.speakerNotes ?? "", response.speakerNotes, (copy, text) => {
    copy.speakerNotes = text;
  }, 16000);
  return { source, changes };
}

export function isStale({ source }: Proposal, slides: Slide[]) {
  const matches = slides.filter(slide => slide.id === source.id);
  return matches.length !== 1 || JSON.stringify(matches[0]) !== JSON.stringify(source);
}

export function applySelected(proposals: Proposal[], slides: Slide[]) {
  const updates: Slide[] = [];
  for (const proposal of proposals) {
    const chosen = proposal.changes.filter(change => change.selected);
    if (!chosen.length) continue;
    if (isStale(proposal, slides)) throw new Error("Слайд изменился. Получите предложения заново.");
    const copy = structuredClone(proposal.source);
    chosen.forEach(change => change.write(copy));
    updates.push(copy);
  }
  return updates;
}

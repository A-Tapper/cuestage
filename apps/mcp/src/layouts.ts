import { ORIGINAL_BINDINGS, getOriginalLayout, originalShareKeys, type DESIGN_PACKS, type OriginalLayout } from "@annual/shared";

type Catalog = { packs: typeof DESIGN_PACKS; enabledPackIds: string[]; presets: unknown[] };
type Filter = {
  packId?: string; layoutId?: string; query?: string; kind?: string; count?: number;
  offset?: number; limit?: number;
};

// Intersect server capabilities with this client's field contracts. Never offer a
// disabled pack, including to an administrator working in the authoring role.
function available(catalog: Catalog) {
  return catalog.packs.filter(p => catalog.enabledPackIds.includes(p.id));
}

export function summarizePacks(catalog: Catalog) {
  return {
    ...catalog,
    packs: available(catalog).map(({ originals, layouts, ...pack }) => ({
      ...pack, layouts: layouts.filter(l => !getOriginalLayout(l.id)), originalCount: originals?.length ?? 0,
    })),
    lookup: "cuestage_find_layouts",
  };
}

const normal = (text: string) => text.toLocaleLowerCase("ru").replaceAll("ё", "е");
function relevance(layout: OriginalLayout, words: string[]) {
  const name = normal([layout.id, layout.name, layout.group].join(" "));
  const details = normal([layout.description, layout.visual, ...layout.fields].join(" "));
  return words.reduce((score, word) => score + (name.includes(word) ? 3 : details.includes(word) ? 1 : 0), 0);
}

export function findLayouts(catalog: Catalog, filter: Filter) {
  const { packId, kind, query, count, layoutId, limit = 10, offset = 0 } = filter;
  const layouts = available(catalog).filter(pack => !packId || pack.id === packId)
    .flatMap(pack => (pack.originals ?? []).flatMap(item => {
      const local = getOriginalLayout(item.id);
      return local?.packId === pack.id ? [local] : [];
    }));
  if (layoutId) {
    const layout = layouts.find(item => normal(item.id) === normal(layoutId));
    if (!layout) throw new Error("Такого макета нет в доступных стилях. Проверьте ID и версию комплекта.");
    const { keys, labels, steps } = ORIGINAL_BINDINGS[layout.id];
    const shares = originalShareKeys(layout.id);
    const slots = keys.map((key, i) => ({
      key, label: labels[i],
      type: key.startsWith("img") ? "image" : key.startsWith("n") ? "number" :
        key.startsWith("series") ? "series" : "text",
      path: key === "title" ? "title" : "templateValues." + key,
    }));
    return {
      ...layout, steps, slots,
      instructions: [
        "В проекте укажите design по packId. Смысловой kind используется при поиске. Для оригинала в файле нужен story.",
        "Заполните поля своими данными. Все значения передавайте строками. Пропущенные поля сохраняют примеры.",
        "Пустая строка скрывает содержимое. Изображения передавайте как data URI с PNG, JPEG или WebP.",
        ...(shares ? ["Укажите все доли (" + shares.join(", ") + ") от 0 до 100% с суммой 100%."] : []),
        ...(layout.id === "donut" ? ["Центр n4 повторяет n7. Можно опустить n4."] : []),
        ...(keys.some(k => k.startsWith("series")) ? [
          "Задайте все ряды вместе. В каждом ряду " + layout.maxItems + " чисел через пробел, дробная часть через точку.",
        ] : []),
        ...(layout.kind === "question" ? ["Это статичный макет. Для сбора ответов нужен kind question."] : []),
      ],
      example: { id: "slide-1", kind: "story", designLayout: layout.id, title: layout.name,
        body: "", items: [], templateValues: {}, notes: "", comment: "" },
    };
  }
  const terms = normal(query ?? "").match(/[\p{L}\p{N}]+/gu)?.filter(word => word.length > 1) ?? [];
  const matches = layouts.filter(item => (!kind || item.kind === kind) &&
    (count === undefined || (count >= item.minItems && count <= item.maxItems)))
    .map(item => ({ item, score: relevance(item, terms) }))
    .filter(row => !terms.length || row.score > 0)
    .sort((a, b) => b.score - a.score);
  return {
    total: matches.length, offset, nextOffset: offset + limit < matches.length ? offset + limit : null,
    layouts: matches.slice(offset, offset + limit).map(row => row.item),
  };
}

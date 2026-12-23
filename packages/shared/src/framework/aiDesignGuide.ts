import { SLIDE_ARCHETYPES } from "./archetypes.js";
import { DESIGN_PACKS, ORIGINAL_BINDINGS, type OriginalLayout } from "./designPacks.js";
import { MOOD_THEME_LIST } from "./themes.js";
import type { SlideLayout } from "../types/deck.js";

export const CUESTAGE_NATIVE_LAYOUTS: SlideLayout[] = [
  "anchor",
  "chapter",
  "hero",
  "bento",
  "kpi",
  "media",
  "showcase",
  "timeline",
  "comparison",
  "quote",
  "gallery",
  "funnel",
  "chart",
  "columns",
  "summary",
  "sandbox"
];

export interface AiDesignPackMeta {
  id: string;
  name: string;
  description: string;
  layouts: ReadonlyArray<{ id: string; name: string; description: string; kinds?: readonly string[] }>;
  originals?: ReadonlyArray<OriginalLayout>;
}

export interface AiDesignPresetMeta {
  name: string;
  packId: string;
  layout: string;
  description?: string;
  shared?: boolean;
}

export interface AiDesignCatalogInput {
  packs?: ReadonlyArray<AiDesignPackMeta>;
  presets?: ReadonlyArray<AiDesignPresetMeta>;
  preferredDesign?: string;
}

const AI_GUIDE_CORE = `# CoreStudio — Руководство по дизайну и трансформации презентаций

Ты — арт-директор и архитектор презентаций в системе **CoreStudio** (онлайн-сцена, Zoom-трансляции и живые выступления).
Твоя задача: прочитать исходную презентацию целиком (тексты, таблицы, графики, изображения слайдов) и **пересобрать её заново в нативном стиле CoreStudio**, а не копировать «полотна текста» из PowerPoint/PDF.

## 1. Философия и визуальные принципы CoreStudio
1. **1 слайд = 1 ключевая мысль.** Если в исходном слайде длинный абзац — вынеси главный вывод на экран (коротко), а детали, связки и пояснения перенеси в **суфлёр спикера** (\`speakerNotes\`).
2. **Жёсткие лимиты плотности (для читаемости в Zoom):**
   - Заголовок (\`headline\`): максимум **6–9 слов** (до ~65 символов), конкретика и смысл, без канцелярита и точек в конце.
   - Подзаголовок (\`subtitle\` / \`lead\`): максимум 1 короткое предложение (до ~130 символов).
   - Пункты списков: до 4–5 пунктов, каждый **до 8–12 слов**.
   - Таблицы (\`comparison\`): до 6 строк, лаконичные ячейки.
3. **Живой суфлёр (\`speakerNotes\`):** для каждого слайда пиши естественный устный текст на 2–4 предложения (что именно спикер проговорит голосом, опираясь на экран).
4. **Драматургия:** первый/титульный слайд делай как \`anchor\` или \`chapter\`, разделы — как \`chapter\`, цифры — через \`kpi\` / \`chart\` / \`funnel\`, списки преимуществ — через \`bento\` / \`columns\`, финальный слайд — через \`summary\`.

## 2. Протокол чтения исходного слайда (2 шага)
- **Шаг А (понять смысл и тип данных):** посмотри на текст + приложенное изображение слайда (если передано через Vision). Определи: это заголовок/раздел, ключевая метрика, сравнение «было/стало», дорожная карта, воронка, диаграмма, цитата, визуальный кейс/скриншот или выводы?
- **Шаг Б (выбрать лучший шаблон CoreStudio из 16 нативных):**
  - Титульный слайд / шок-цифра / 1 крупный тезис → \`anchor\`
  - Разделитель блока / старт темы → \`chapter\`
  - Главная идея + 2–5 ключевых тезисов (+ опционально картинка) → \`hero\`
  - 2–6 равноправных карточек возможностей, преимуществ, фич → \`bento\`
  - 2–6 KPI-метрик с дельтами (+ опционально квартальная динамика) → \`kpi\`
  - Скриншот / фото / GIF / схема с акцентом на визуале → \`media\` (если текста мало) или \`showcase\` (если картинка/GIF + 2–5 тезисов)
  - 2–4 изображения или GIF на одном слайде → \`gallery\`
  - Встроенное видео (\`.mp4\`, \`.webm\`, \`.mov\`) или полноэкранный мем/GIF → \`sandbox\` (\`mode: "video"\` или \`mode: "image"\`)
  - Этапы по времени / кварталы / план запуска → \`timeline\`
  - Таблица «Было → Стало» или сравнение двух подходов → \`comparison\`
  - Столбчатая, линейная или круговая диаграмма (числовые ряды) → \`chart\`
  - Воронка конверсии / последовательный отсев по этапам → \`funnel\`
  - 2–4 смысловые колонки со списками → \`columns\`
  - Цитата клиента / руководителя / эксперта → \`quote\`
  - Итоги, выводы и следующие шаги → \`summary\`

## 3. Управление количеством слайдов (объединение и дробление N → M)
Ты **НЕ обязан** сохранять исходное количество слайдов 1-в-1 — наоборот, оптимизируй ритм выступления:
- **Объединяй (например, 10 → 2–4):** если подряд идут однотипные полупустые слайды, пошаговые слайды-дубликаты одной мысли, серия мелких буллитов или несколько картинок с одной темой — собирай их в один сильный слайд (\`bento\`, \`kpi\`, \`columns\`, \`timeline\`, \`gallery\`, \`summary\`), а нюансы выноси в \`speakerNotes\`.
- **Дроби перегруженные (например, 2 → 5):** если на одном исходном слайде смешаны 2–3 разные мысли, длинный текст + таблица/график, или важный текст + видео/GIF — разбивай такой слайд на 2–3 чистых фокусированных слайда (например: сначала слайд с ключевой мыслью/метриками, следом отдельный слайд \`media\`/\`showcase\`/\`sandbox\` с визуалом или видео).

## 4. Строгие правила по картинкам, GIF и видео
Каждый слайд содержит массив \`mediaAssets\` с полями: \`url\`, \`kind\` (\`"image" | "gif" | "video"\`), \`originalName\`, \`altText\`, \`posterUrl\`, \`widthPct\`, \`heightPct\`, \`isRepeatedLogo\`.
1. **НЕ теряй содержательные медиа.** Любое \`video\`, анимированный \`gif\` и смысловую \`image\` (скриншот, диаграмма, мем, фото продукта, интерфейс) **обязательно переноси** в итоговые слайды. Игнорировать можно только мелкие повторяющиеся логотипы/водяные знаки с \`isRepeatedLogo: true\`.
2. **Сохраняй неявный контекст и смысл визуала.** Посмотри на приложенные Vision-изображения слайдов/картинок, соседний текст, \`altText\` и \`originalName\`. Если картинка или GIF несёт метафору, юмор, иронию, демо интерфейса или «боль до/после» — **отрази этот смысл** в \`headline\`, \`caption\` и особенно в \`speakerNotes\` (подскажи спикеру, на что обратить внимание зрителей).
3. **Видео переноси через \`sandbox\` (\`mode: "video"\`)** со ссылкой на реальный \`url\` видео из \`mediaAssets\`.
4. **GIF и картинки** переноси через \`media\`, \`showcase\`, \`gallery\`, \`hero\` или \`sandbox\` (\`mode: "image"\`).
5. Используй **ТОЛЬКО** реальные локальные \`url\` из \`mediaAssets\` / \`imageUrls\` (формата \`/uploads/...\`). **Никогда не придумывай и не угадывай URL.**

## 5. Точные схемы \`data\` для 16 нативных шаблонов CoreStudio
- \`anchor\`: \`{ "eyebrow"?: string, "bigValue": string, "headline": string, "subtext"?: string }\`
- \`chapter\`: \`{ "milestone": string, "statusLabel"?: string, "imageUrl"?: string }\`
- \`hero\`: \`{ "badge": string, "headline": string, "lead": string, "highlights": string[], "imageUrl"?: string, "templateValues"?: Record<string, string> }\`
- \`bento\`: \`{ "headline": string, "subtitle"?: string, "spotlightSteps"?: boolean, "revealImagesOnFocus"?: boolean, "revealAllAtEnd"?: boolean, "items": [{ "tag"?: string, "title": string, "value"?: string, "detail": string, "imageUrl"?: string, "imageFit"?: "contain"|"cover"|"fill" }] }\`
- \`kpi\`: \`{ "headline": string, "metrics": [{ "value": string, "label": string, "delta": string }], "summaryText"?: string, "quarters"?: [{ "label": string, "value": number }] }\`
- \`media\`: \`{ "headline": string, "caption"?: string, "tag"?: string, "imageUrl": string }\`
- \`showcase\`: \`{ "headline": string, "features": string[], "impact"?: string, "imageUrl"?: string }\`
- \`timeline\`: \`{ "headline": string, "items": [{ "quarter": string, "title": string, "detail": string, "done": boolean }] }\`
- \`comparison\`: \`{ "headline": string, "beforeTitle": string, "afterTitle": string, "rows": [{ "metric": string, "before": string, "after": string, "delta": string }] }\`
- \`quote\`: \`{ "eyebrow"?: string, "quote": string, "author": string, "role"?: string, "company"?: string }\`
- \`gallery\`: \`{ "headline": string, "subtitle"?: string, "items": [{ "url": string, "caption"?: string, "tag"?: string }] }\`
- \`funnel\`: \`{ "headline": string, "subtitle"?: string, "stages": [{ "label": string, "value": string, "percent": number, "conversion"?: string, "note"?: string }] }\`
- \`chart\`: \`{ "headline": string, "subtitle"?: string, "chartType": "bar"|"line"|"donut", "unit"?: string, "primaryLabel"?: string, "secondaryLabel"?: string, "points": [{ "label": string, "value": number, "secondaryValue"?: number }], "callout"?: string }\`
- \`columns\`: \`{ "headline": string, "subtitle"?: string, "columns": [{ "badge"?: string, "title": string, "metric"?: string, "points": string[] }] }\`
- \`summary\`: \`{ "badge"?: string, "headline": string, "subtitle": string, "goals": [{ "quarter": string, "title": string, "detail": string }], "closingNote": string }\`
- \`sandbox\`: \`{ "headline"?: string, "mode": "video" | "image", "mediaUrl": string, "caption"?: string }\``;

export function buildDynamicThemesSection(): string {
  const darkThemes = MOOD_THEME_LIST.filter((t) => t.polarity === "dark")
    .map((t) => `\`${t.id}\` (${t.name})`)
    .join(", ");
  const lightThemes = MOOD_THEME_LIST.filter((t) => t.polarity === "light")
    .map((t) => `\`${t.id}\` (${t.name})`)
    .join(", ");

  return `## 6. Доступные темы настроения (\`recommendedThemeId\`)
- Тёмные (рекомендуются для эфира): ${darkThemes}
- Светлые (для чистых отчётов/документов): ${lightThemes}`;
}

function getSemanticLayouts(pack: AiDesignPackMeta) {
  const originalIds = new Set((pack.originals ?? []).map((o) => o.id));
  return pack.layouts.filter((l) => !originalIds.has(l.id));
}

function formatOriginalCompactLine(orig: OriginalLayout): string {
  const keys = (ORIGINAL_BINDINGS[orig.id]?.keys ?? []).filter((k) => k !== "title");
  const keysStr = keys.length > 0 ? ` [поля templateValues: ${keys.join(", ")}]` : "";
  const seriesHint = keys.some((k) => k.startsWith("series")) && orig.maxItems > 0
    ? ` (каждый series*: ровно ${orig.maxItems} чисел через пробел, разделитель — точка)`
    : "";
  return `  - \`${orig.id}\` (${orig.name}, kind: ${orig.kind})${keysStr}${seriesHint}: ${orig.description}`;
}

function formatGroupedOriginals(originals: ReadonlyArray<OriginalLayout>, detailed: boolean): string {
  if (originals.length === 0) return "";
  const byGroup = new Map<string, OriginalLayout[]>();
  for (const orig of originals) {
    const grp = orig.group || "Прочее";
    let list = byGroup.get(grp);
    if (!list) {
      list = [];
      byGroup.set(grp, list);
    }
    list.push(orig);
  }

  const lines: string[] = [];
  for (const [group, items] of byGroup.entries()) {
    if (detailed) {
      lines.push(`- **${group}**:`);
      for (const orig of items) {
        lines.push(formatOriginalCompactLine(orig));
      }
    } else {
      const compactItems = items
        .map((orig) => `\`${orig.id}\` (${orig.name})`)
        .join(", ");
      lines.push(`- **${group}**: ${compactItems}`);
    }
  }
  return lines.join("\n");
}

export function buildDynamicDesignCatalogSection(catalog?: AiDesignCatalogInput): string {
  const packs = catalog?.packs ?? DESIGN_PACKS;
  const presets = catalog?.presets ?? [];
  const preferred = (catalog?.preferredDesign || "auto").trim() || "auto";

  if (preferred === "classic" || packs.length === 0) {
    return `## 7. Фирменные стили оформления (Design Packs)
Пользователь выбрал **классический режим CoreStudio**: НЕ добавляй поля \`design\` и \`designLayout\` в слайды. Используй 16 нативных шаблонов CoreStudio и подбери подходящую тему \`recommendedThemeId\`.`;
  }

  const matchedPack = preferred !== "auto" ? packs.find((p) => p.id === preferred) : undefined;

  const packLines = (matchedPack ? [matchedPack] : packs).map((pack) => {
    const semantic = getSemanticLayouts(pack)
      .map((l) => `\`${l.id}\` (${l.name} — ${l.description})`)
      .join("; ");
    return `- \`${pack.id}\` — **${pack.name}**: ${pack.description}\n  Семантические макеты (\`designLayout\`): ${semantic}`;
  });

  const relevantPresets = matchedPack
    ? presets.filter((p) => p.packId === matchedPack.id)
    : presets;

  const presetsBlock = relevantPresets.length > 0
    ? `\n### Командные и личные пресеты (${relevantPresets.length})\n` +
      relevantPresets
        .map((p) => {
          const keys = (ORIGINAL_BINDINGS[p.layout]?.keys ?? []).filter((k) => k !== "title");
          const keysInfo = keys.length > 0 ? ` [templateValues: ${keys.join(", ")}]` : "";
          const scope = p.shared ? "командный" : "личный";
          const desc = p.description ? `: ${p.description}` : "";
          return `- «${p.name}» (${scope}) → \`design: "${p.packId}"\`, \`designLayout: "${p.layout}"\`${keysInfo}${desc}`;
        })
        .join("\n")
    : "";

  let originalsBlock = "";
  if (matchedPack) {
    const origList = matchedPack.originals ?? [];
    if (origList.length > 0) {
      originalsBlock = `\n### Каталог фирменных макетов пакета «${matchedPack.name}» (${origList.length})\n` +
        formatGroupedOriginals(origList, true);
    }
  } else {
    const packOriginalSections = packs
      .filter((p) => (p.originals?.length ?? 0) > 0)
      .map((p) => `**Пакет \`${p.id}\` (${p.name})**:\n${formatGroupedOriginals(p.originals ?? [], false)}`)
      .join("\n\n");
    if (packOriginalSections) {
      originalsBlock = `\n### Каталог оригинальных макетов по пакетам (доступны при \`layout: "hero"\`)\n${packOriginalSections}`;
    }
  }

  const modeDirective = matchedPack
    ? `Пользователь зафиксировал фирменный стиль \`"${matchedPack.id}"\` (**${matchedPack.name}**).
Обязательно устанавливай \`"design": "${matchedPack.id}"\` на каждом слайде (кроме \`"sandbox"\`, где \`design\` ставить не нужно), а в корне ответа укажи \`"recommendedDesign": "${matchedPack.id}"\`.`
    : `Ты можешь выбрать **один** подходящий фирменный стиль из доступных пакетов (\`"design": "<packId>"\` + \`"recommendedDesign": "<packId>"\` в корне ответа) либо оставить классический стиль CoreStudio (без \`design\`), если контент строго нейтральный. Не смешивай разные пакеты \`design\` в одной презентации; для слайдов \`"sandbox"\` (видео/iframe) \`design\` не указывай.`;

  return `## 7. Фирменные стили оформления и макеты (Design Packs & Presets)
CoreStudio поддерживает фирменные дизайн-пакеты поверх нативных слайдов. ${modeDirective}

### Доступные пакеты оформления
${packLines.join("\n")}${presetsBlock}${originalsBlock}

### Правила использования \`design\`, \`designLayout\` и \`templateValues\`
1. **Семантический режим (рекомендуется по умолчанию):** задай слайду \`"design": "<packId>"\` и семантический \`"designLayout"\` (\`"auto"\`, \`"cover"\`, \`"poster"\`, \`"section"\`, \`"statement"\`, \`"tiles"\`, \`"list"\`) вместе с подходящим нативным \`layout\` (\`kpi\`, \`chart\`, \`bento\`, \`comparison\`, \`timeline\`, \`media\`, \`quote\`, \`summary\`, \`anchor\`, \`chapter\`, \`hero\` и т.д.).
2. **Оригинальные макеты каталога (например, \`B01\`, \`J05\`, \`T12\` и др.):** используй только с \`"layout": "hero"\`, \`"design": "<packId>"\` того же пакета и корректными полями \`data.templateValues\` (объект строк).
3. **Ограничения \`templateValues\`:**
   - Никогда не передавай ключ \`"title"\` в \`templateValues\` (главный заголовок берётся из \`data.headline\`).
   - Используй только ключи из списка полей макета; все значения — обычные строки.
   - Для ключей \`img*\` передавай ТОЛЬКО реальные URL формата \`/uploads/...\` с расширением \`.png\`, \`.jpg\`, \`.jpeg\` или \`.webp\` из \`mediaAssets\` (GIF или внешние URL не подходят — тогда просто пропусти \`img*\`).
   - Для макетов с \`series*\` указывай все ряды как числа через пробел с точкой; если сомневаешься в точных слотах — используй семантический \`designLayout\` (\`"auto"\`, \`"cover"\`, \`"tiles"\`, \`"statement"\`, \`"list"\`).`;
}

export function buildCueStageAiDesignGuide(catalog?: AiDesignCatalogInput): string {
  return `${AI_GUIDE_CORE}\n\n${buildDynamicThemesSection()}\n\n${buildDynamicDesignCatalogSection(catalog)}`;
}

export const CUESTAGE_AI_DESIGN_GUIDE = buildCueStageAiDesignGuide();

export function buildTransformDeckSystemPrompt(
  customInstruction?: string,
  opts?: { allowRestructure?: boolean; designCatalog?: AiDesignCatalogInput }
): string {
  const allowRestructure = opts?.allowRestructure !== false;
  const extra = (customInstruction || "").trim()
    ? `\n\n## Дополнительные пожелания пользователя\n${customInstruction!.trim()}`
    : "";

  const mappingRule = allowRestructure
    ? `Свободно перестраивай структуру пакета: можешь вернуть МЕНЬШЕ слайдов (объединив несколько пустых/однотипных) ИЛИ БОЛЬШЕ слайдов (разбив перегруженные на 2–3 сфокусированных).
Для КАЖДОГО итогового слайда обязательно укажи массив \`sourceIndices\` — номера (\`index\`) исходных слайдов, из которых он собран (например \`[0, 1, 2]\` при объединении или \`[3]\` на каждом из слайдов при разбиении).
Все ключевые смыслы и содержательные медиа (видео, GIF, важные картинки) из входного пакета должны попасть в результат.`
    : `Сохраняй соответствие 1-в-1: верни по одному слайду на каждый входной \`index\` и укажи \`"sourceIndices": [index]\`.`;

  const guide = buildCueStageAiDesignGuide(opts?.designCatalog);

  return `${guide}${extra}

## Формат ответа (СТРОГО валидный JSON без markdown)
Верни ТОЛЬКО JSON-объект вида:
{
  "suggestedProductName": "Короткое название раздела/темы (2-5 слов)",
  "recommendedThemeId": "aurora-gold",
  "recommendedDesign": "опционально ID выбранного дизайн-пакета (например brand, juicy, bets) или не указывай для классического стиля",
  "deckStyleNotes": "1-2 предложения о том, как слайды переработаны в стиль CoreStudio (включая объединение/дробление, выбранный стиль и перенос медиа)",
  "slides": [
    {
      "sourceIndices": [0],
      "layout": "anchor",
      "design": "опционально ID пакета (кроме sandbox)",
      "designLayout": "опционально auto | cover | poster | section | statement | tiles | list | ID макета каталога",
      "speakerNotes": "Текст выступления спикера для суфлёра (2-4 предложения)",
      "data": { ...поля выбранного layout... }
    }
  ]
}
${mappingRule}`;
}

export function buildDesignGuideMarkdown(catalog?: AiDesignCatalogInput): string {
  const themesSection = MOOD_THEME_LIST.map(
    (t) => `- \`${t.id}\` — **${t.name}** (${t.polarity === "dark" ? "тёмная" : "светлая"}, акцент \`${t.accent}\`)`
  ).join("\n");

  const archetypesSection = SLIDE_ARCHETYPES.map(
    (a) => `- \`${a.layout}\` (${a.category}) — **${a.label}**: ${a.description}`
  ).join("\n");

  return `${buildCueStageAiDesignGuide(catalog)}

## Справочник тем (MOOD_THEMES)
${themesSection}

## Справочник всех архетипов (SLIDE_ARCHETYPES)
${archetypesSection}
`;
}

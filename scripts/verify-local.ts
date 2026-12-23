import assert from "node:assert/strict";
import { sectionOrdinal } from "../apps/web/src/handoff/HandoffParts.tsx";
import { previewSlide } from "../apps/web/src/handoff/previewSlide.ts";
import { ORIGINAL_LAYOUTS, ORIGINAL_BINDINGS, DESIGN_PACKS, checkPresentation, toStudioDeck } from "@annual/shared";
import {
  blank,
  demo,
  movePage,
  names,
  projectSchema,
  steps,
  toSlide,
  type Page,
} from "../apps/web/src/local/project.ts";

const p = projectSchema.parse(JSON.parse(JSON.stringify(demo)));
for (const kind of Object.keys(names) as Page["kind"][]) {
  const page = blank(kind);
  assert.equal(projectSchema.safeParse({ ...p, slides: [page] }).success, true);
  assert.equal(toSlide(page, p.theme, "").themeOverride, p.theme);
}
p.slides[0].comment = "Исправить данные";
const moved = movePage(p, 0, 3);
assert.equal(moved.slides[3].comment, "Исправить данные");
assert.equal(p.slides[0].id, moved.slides[3].id);
assert.equal(movePage(p, 0, -1), p);
const story = p.slides.find(
  (s): s is Extract<Page, { kind: "story" }> => s.kind === "story" && !!s.items.length,
)!;
assert.equal(toSlide({ ...story, cards: true }, p.theme, "").layout, "bento");
assert.equal(toSlide({ ...story, cards: false }, p.theme, "").layout, "hero");
const question = p.slides.find((s) => s.kind === "question")!;
assert.equal(steps({ ...question, correct: null }), 0);
assert.equal(steps({ ...question, correct: 1 }), 1);
for (const slides of [
  [],
  [question, question],
  [{ ...question, correct: 9 }],
  [{ ...story, image: "https://example.org/test.jpg" }],
]) {
  assert.equal(projectSchema.safeParse({ ...p, slides }).success, false);
}
assert.equal(projectSchema.safeParse({ ...p, theme: "unknown" }).success, false);

import { DESIGN_IDS, getSlideMaxStep, SLIDE_ARCHETYPES, toStudioDeck, type Slide } from "@annual/shared";
import { applyReview, compareProjects } from "../apps/web/src/local/review.ts";
for (const design of DESIGN_IDS) {
  const deck = toStudioDeck({ ...p, design });
  assert.equal(deck.slides.length, p.slides.length);
  assert(deck.slides.every((s) => s.design === design && !s.speakerNotes));
  assert(!JSON.stringify(deck).includes("Исправить данные"));
  assert.equal(deck.slides.find((s) => s.id === question.id)?.layout, "interactive");
  assert.equal(Object.keys(deck.quizzes).length, 1);
  const local = toStudioDeck({ ...p, design }, true, false);
  assert.equal(local.slides[0].speakerNotes, p.slides[0].notes);
  assert.equal(getSlideMaxStep(local.slides.find((s) => s.id === question.id)), 1);
}
// A stored deck with a missing list must not blank the console or stop the live session.
const lists = { bento: "items", hero: "highlights", showcase: "features", timeline: "items", gallery: "items", funnel: "stages", columns: "columns" };
for (const { layout } of SLIDE_ARCHETYPES) {
  for (const list of [undefined, null]) {
    const data = { headline: "План", progressiveSteps: true, spotlightSteps: true, revealImagesOnFocus: true,
      focusPoints: list, ...(layout in lists && { [lists[layout as keyof typeof lists]]: list }) };
    assert.equal(getSlideMaxStep({ id: "x", productId: null, speakerNotes: "", layout, data } as unknown as Slide), 0, layout);
  }
}
const reordered = structuredClone(p);
for (const s of reordered.slides)
  if (s.kind === "chart") {
    s.points = s.points.map((point) => Object.fromEntries(Object.entries(point).reverse()) as typeof point);
  }
assert.deepEqual(compareProjects(p, reordered), []);
const other = structuredClone(p);
other.slides[0].comment = "";
other.slides[0].title = "Правка из файла";
other.slides[0].notes = "Новая речь";
other.slides.reverse();
other.slides.push(blank("image"));
const delta = compareProjects(p, other);
assert.equal(delta.length, 4);
const single = applyReview(p, other, new Set([p.slides[0].id + ":notes"]));
assert.equal(single.slides[0].title, p.slides[0].title);
assert.equal(single.slides[0].notes, "Новая речь");
assert.equal(single.slides[0].comment, p.slides[0].comment);
const all = applyReview(p, other, new Set(delta.map((d) => d.key)));
assert.deepEqual(
  all.slides.map((s) => s.id),
  other.slides.map((s) => s.id),
);
assert.equal(all.slides.at(-2)?.comment, p.slides[0].comment);
assert(!projectSchema.safeParse({ ...p, design: "external" }).success);
assert(!projectSchema.safeParse({ ...p, slides: [{ ...story, designLayout: "<script>" }] }).success);
for (const {id, layouts} of DESIGN_PACKS) {
  const pages = (["poster", "section", "statement", "section"] as const).map((designLayout, i) => ({
    ...story, id: "chapter-" + i, items: [], designLayout,
  }));
  const deck = toStudioDeck({...p, design: id, slides: [...pages, question]});
  assert.deepEqual(deck.slides.slice(0, 4).map(s => s.designLayout), pages.map(s => s.designLayout));
  assert.equal(sectionOrdinal(deck.slides, 1), 1);
  assert.equal(sectionOrdinal(deck.slides, 3), 2);
  assert.equal(sectionOrdinal(deck.slides.slice(2), 1), 1);
  assert.equal(layouts.filter(l => l.id === "poster" || l.id === "section").length, 2);
  const quiz = previewSlide(deck, deck.slides[4]);
  assert.equal(deck.slides[4].layout, "interactive");
  assert(quiz.layout === "hero" && quiz.data.highlights.length === question.choices.length);
}
assert.equal(new Set(ORIGINAL_LAYOUTS.map(l => l.id)).size, 138);
assert.deepEqual(DESIGN_PACKS.map(p => p.originals.length), [35, 52, 51]);
assert.deepEqual(Object.keys(ORIGINAL_BINDINGS).sort(), ORIGINAL_LAYOUTS.map(l=>l.id).sort());
for (const layout of ORIGINAL_LAYOUTS) {
  const binding = ORIGINAL_BINDINGS[layout.id];
  assert(layout.description && layout.avoid && layout.visual && layout.fields.length);
  assert.equal(binding.labels.length, binding.keys.length);
  assert.equal(binding.keys.length, new Set(binding.keys).size);
  const source = {
    ...story, items: [], body: "", designLayout: layout.id,
    templateValues: Object.fromEntries(binding.keys.filter(k => k !== "title").map(k => [
      k, k.startsWith("img") ? "" : k.startsWith("series") ? "1 ".repeat(layout.maxItems).trim() : "25",
    ])),
  };
  const project = projectSchema.parse({...p, design:layout.packId, slides:[source]});
  const slide = toStudioDeck(project).slides[0];
  assert.equal(slide.designLayout, layout.id);
  assert(slide.layout === "hero");
  assert.deepEqual(slide.data.templateValues, source.templateValues);
  assert.equal(getSlideMaxStep(slide), binding.steps);
  assert.equal(steps(source), binding.steps);
  assert(!projectSchema.safeParse({...project, design: layout.packId === "bets" ? "juicy" : "bets"}).success);
  assert(!projectSchema.safeParse({...project, slides:[{ ...source,templateValues:{bad:"x"} }]}).success);
}
for (const [designLayout, templateValues] of [
  ["B52", {img1:"https://example.org/test.png"}],
  ["B01", {title:"Неверный ключ"}], ["cover", {t1:"Текст"}],
]) {
  assert(!projectSchema.safeParse({...p, design:"brand", slides:[{...story,designLayout,templateValues}]}).success);
}
const preflightDeck = toStudioDeck(structuredClone(demo), true, false);
assert.deepEqual(checkPresentation(preflightDeck).filter(i => i.severity === "error"), []);
const chart = preflightDeck.slides.find(s => s.layout === "chart");
assert(chart && chart.layout === "chart");
chart.data.chartType = "donut";
chart.data.unit = "%";
chart.data.points = [{ label: " ", value: -1 }, { label: "Б", value: 93 }];
const chartIssues = checkPresentation(preflightDeck).filter(i => i.slideId === chart.id);
assert(chartIssues.some(i => i.code === "labels" && i.severity === "error"));
assert(chartIssues.some(i => i.code === "fractions" && i.severity === "error"));
assert(chartIssues.some(i => i.code === "total" && i.severity === "error"));
chart.data.points = [{ label: "Москва", value: 40 }, { label: " москва ", value: 60 }];
assert(checkPresentation(preflightDeck).some(i => i.code === "duplicates"));
preflightDeck.slides.push(structuredClone(chart));
assert(checkPresentation(preflightDeck).some(i => i.code === "id"));
console.log("LOCAL_PROJECT_OK");

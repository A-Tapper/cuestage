import assert from "node:assert/strict";
import { createDatabase } from "../apps/server/src/db/database.ts";
import { DeckStore } from "../apps/server/src/state/deckStore.ts";
import { localDraftProjectSchema, localProjectSchema, toStudioDeck, type StudioSavePayload } from "@annual/shared";
import { checkProjectImages, projectImageSize } from "../apps/web/src/local/images.ts";

const partial = {
  format: "cuestage-local-1", title: "Draft", theme: "royal-violet", design: "brand",
  slides: [{ id: "chart", kind: "story", title: "Chart", notes: "", comment: "", body: "", items: [],
    designLayout: "B43", templateValues: { series1: "1 2 3 4 5 6 7" } }],
};
const draft = localDraftProjectSchema.parse(partial);
assert.equal(localProjectSchema.safeParse(draft).success, false);
assert.throws(() => toStudioDeck(draft), /Слайд 1.*ряды графика/);
assert.throws(() => toStudioDeck(draft, true, false), /Слайд 1.*ряды графика/);
const imageProject = localDraftProjectSchema.parse({
  ...partial, slides: [{ ...partial.slides[0], designLayout: "B52", templateValues: { img1: "data:image/png;base64,AAAA" } }],
});
assert.equal(projectImageSize(imageProject), "data:image/png;base64,AAAA".length);
const largeSource = "data:image/png;base64," + "A".repeat(11 * 1024 ** 2);
const oversized = { ...imageProject, slides: Array.from({ length: 9 }, (_, index) => ({
  ...imageProject.slides[0], id: "image-" + index, kind: "story" as const,
  body: "", items: [], templateValues: { img1: largeSource },
})) };
assert(projectImageSize(oversized) > 90 * 1024 ** 2);
await assert.rejects(() => checkProjectImages(oversized), /слишком много изображений/i);
const previousImage = globalThis.Image;
globalThis.Image = class { src = ""; async decode() { throw new Error("bad image"); } } as unknown as typeof Image;
await assert.rejects(() => checkProjectImages(imageProject), /Слайд 1.*изображение/);
globalThis.Image = previousImage;

const quizDraft = localDraftProjectSchema.parse({
  ...partial,
  slides: [
    { id: "q1", kind: "question", title: "Первый вопрос", choices: ["A", "B"], correct: 0, quizGroup: "Серия 1", notes: "", comment: "" },
    { id: "result", kind: "quiz-results", title: "Итоги", quizGroup: "Серия 2", notes: "", comment: "" },
  ],
});
assert(!localProjectSchema.safeParse(quizDraft).success);
assert.throws(() => toStudioDeck(quizDraft), /Слайд 2.*итогов/);
const resultPage = quizDraft.slides[1];
assert(resultPage.kind === "quiz-results");
resultPage.quizGroup = "Серия 1";
const quizDeck = toStudioDeck(quizDraft);
const round = quizDeck.quizzes["activity-q1"];
const resultSlide = quizDeck.slides[1];
assert.equal(resultSlide.layout, "interactive");
assert(resultSlide.layout === "interactive" && resultSlide.data.interactiveType === "quiz-results");
assert.equal(resultSlide.data.interactiveId, round.quizGroupId);

const db = createDatabase(":memory:");
try {
  const store = new DeckStore(db);
  const initial = store.getDeckForStudio("deck-annual-2026", "alice");
  assert(initial.ok);
  const { deck, version } = initial.payload;
  const first = deck.slides[0].id, second = deck.slides[1].id;
  const payload = (id: string, notes: string): StudioSavePayload => ({
    baseVersion: version, deck: { ...deck, slides: deck.slides.map(s => s.id === id ? { ...s, speakerNotes: notes } : s) },
    dirtySlideIds: [id], deletedSlideIds: [], dirtyProductIds: [], deletedProductIds: [],
    metaDirty: false, structureDirty: false, interactiveDirty: false,
  });
  const save = (body: StudioSavePayload) => store.saveStudioMerge("deck-annual-2026", "alice", false, body);
  assert(save(payload(first, "alice")).ok);
  const conflict = save(payload(first, "bob"));
  assert(!conflict.ok);
  assert.equal(conflict.status, 409);
  const merged = save(payload(second, "bob"));
  assert(merged.ok);
  assert.equal(merged.payload.deck.slides[0].speakerNotes, "alice");
  assert.equal(merged.payload.deck.slides[1].speakerNotes, "bob");
  const latest = merged.payload;
  const deletePayload = { ...payload(first, ""), baseVersion: latest.version,
    deck: { ...latest.deck, slides: latest.deck.slides.filter(s => s.id !== first) },
    dirtySlideIds: [], deletedSlideIds: [first], structureDirty: true };
  assert(save(deletePayload).ok);
  const stale = save({ ...payload(first, "resurrect"), baseVersion: latest.version });
  assert(!stale.ok);
  assert.equal(stale.status, 409);
  assert(!store.getConfig().slides.some(s => s.id === first));
  const fresh = store.getDeckForStudio("deck-annual-2026", "alice");
  assert(fresh.ok);
  const base = fresh.payload;
  const reorder: StudioSavePayload = {
    ...payload(second, ""), baseVersion: base.version, deck: { ...base.deck, slides: [...base.deck.slides].reverse() },
    dirtySlideIds: [], structureDirty: true,
  };
  assert(save(reorder).ok);
  const orderConflict = save(reorder);
  assert(!orderConflict.ok);
  assert.equal(orderConflict.status, 409);
  const activityBase = store.getDeckForStudio("deck-annual-2026", "alice");
  assert(activityBase.ok);
  const { deck: activityDeck, version: activityVersion } = activityBase.payload;
  const activity = (question: string): StudioSavePayload => ({
    ...payload(second, ""), baseVersion: activityVersion, dirtySlideIds: [], interactiveDirty: true,
    deck: { ...activityDeck, polls: { ...activityDeck.polls, testPoll: {
      id: "testPoll", productId: null, question, options: ["A", "B"],
    } } },
  });
  assert(save(activity("first question")).ok);
  const activityConflict = save(activity("second question"));
  assert(!activityConflict.ok);
  assert.equal(activityConflict.status, 409);
  assert.equal(store.getConfig().polls.testPoll.question, "first question");
  const quizBase = store.getDeckForStudio("deck-annual-2026", "alice");
  assert(quizBase.ok);
  const withQuiz: StudioSavePayload = {
    ...payload(second, ""), baseVersion: quizBase.payload.version, dirtySlideIds: [], interactiveDirty: true,
    deck: { ...quizBase.payload.deck, quizzes: { ...quizBase.payload.deck.quizzes, [round.id]: round } },
  };
  const quizSaved = save(withQuiz);
  assert(quizSaved.ok);
  const movedRound = { ...round, quizGroupId: "other", quizGroupTitle: "Серия 2" };
  assert(store.patchInteractive("deck-annual-2026", "quiz", round.id, movedRound).ok);
  db.db.prepare("INSERT INTO quiz_answers (quiz_id, audience_id, name, option_index, is_correct, points, answered_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run("deck-annual-2026::" + round.id, "audience", "Participant", 0, 1, 100, Date.now());
  const answeredBase = store.getDeckForStudio("deck-annual-2026", "alice");
  assert(answeredBase.ok);
  const moveAnswered = save({
    ...withQuiz, baseVersion: answeredBase.payload.version,
    deck: { ...answeredBase.payload.deck, quizzes: { ...answeredBase.payload.deck.quizzes, [round.id]: round } },
  });
  assert(!moveAnswered.ok);
  assert.equal(moveAnswered.status, 409);
  assert(!store.patchInteractive("deck-annual-2026", "quiz", round.id, { ...movedRound, quizGroupTitle: "Новое название" }).ok);
  assert.equal(store.getConfig().quizzes[round.id].quizGroupId, "other");
} finally { db.close(); }
console.log("Editing regressions passed");

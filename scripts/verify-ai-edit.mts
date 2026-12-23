import assert from "node:assert/strict";
import { applySelected, isStale, propose } from "../apps/web/src/aiEditor/proposal.ts";
import { assistSlidesWithAi } from "../apps/server/src/ai/aiClient.ts";
import type { Slide } from "@annual/shared";

const source = { id: "one", productId: null, layout: "hero", speakerNotes: "Заметки",
  data: { headline: "Было", imageUrl: "/uploads/logo.png", lead: "Текст", badge: "", highlights: ["Первый", "Второй"] }
} satisfies Slide;
const other = { ...source, id: "other" };
const slides = [source, other];
const original = structuredClone(slides);
const proposal = propose(source, { ...source, speakerNotes: "Новые", transitionMs: 99,
  data: { headline: "Стало", lead: 9, badge: " ", highlights: ["Новый", "Второй"], htmlCode: "!!", imageUrl: "https://bad.invalid" }
});
assert.deepEqual(proposal.changes.map(c => c.after), ["Стало", "Новый", "Новые"]);
proposal.changes[0].selected = false;
const second = propose(other, { ...other, data: { headline: "Обновлено" } });
assert.deepEqual(applySelected([proposal, second], slides), [
  { ...source, speakerNotes: "Новые", data: { ...source.data, highlights: ["Новый", "Второй"] } },
  { ...other, data: { ...other.data, headline: "Обновлено" } }
]);
assert.deepEqual(slides, original);
assert.throws(() => propose(source, other));
assert.throws(() => propose(source, { ...source, layout: "canvas" }));
assert.throws(() => propose(source, { ...source, data: [] }));
assert.equal(propose(source, { ...source, data: { headline: "x".repeat(4001), highlights: ["shorter"] } }).changes.length, 0);
assert.ok(isStale(proposal, [other]));
assert.ok(isStale(proposal, [source, source]));
assert.ok(!isStale(proposal, [other, structuredClone(source)]));
assert.throws(() => applySelected([second, proposal], [other, { ...source, speakerNotes: "Правка коллеги" }]));
assert.deepEqual(slides, original);
proposal.changes.forEach(c => c.selected = false);
assert.deepEqual(applySelected([proposal], []), []);

const el = { id: "x", type: "text" as const, content: "Old", x: 2, y: 1, w: 40, h: 10,
  textBox: { paragraphs: [{ runs: [{ text: "Old", style: { color: "red" } }] }], vertical: "top" as const, padding: [1,2,3,4] as [number,number,number,number] } };
const canvas = { ...source, layout: "canvas", data: { elements: [el, { ...el, locked: true, id: "y" }] } } as Slide;
const edits = propose(canvas, { ...canvas, data: { elements: [
  { id: "y", type: "text", content: "Locked" }, { id: "x", type: "text", content: "New", x: 999 }
] } });
const [next] = applySelected([edits], [canvas]);
assert.equal(edits.changes.length, 1);
assert.ok(next.layout === "canvas");
assert.deepEqual(next.data.elements[0].textBox?.paragraphs[0].runs, [{ text: "New", style: { color: "red" } }]);
assert.equal(next.data.elements[0].x, 2);
assert.equal(next.data.elements[1].content, "Old");

// Stub the provider boundary, not the merge/validation logic. Never send requests.
const fetchOriginal = globalThis.fetch;
let content = "{}";
let calls = 0;
globalThis.fetch = async () => {
  calls++;
  return Response.json({ choices: [{ message: { content } }] });
};
try {
  const ask = (prompt: string) => assistSlidesWithAi({ provider: "openai", model: "stub", apiKey: "fake-key",
    action: "improve-slide", currentSlide: source, prompt });
  await assert.rejects(ask(" "), { status: 400 });
  await assert.rejects(ask("x".repeat(4001)), { status: 400 });
  assert.equal(calls, 0);
  for (const bad of ["null", "{}", '{"data":[]}', '{"speakerNotes":false}']) {
    content = bad;
    await assert.rejects(ask("Правки"), { status: 502 });
  }
  content = JSON.stringify({ data: { headline: "Правка" }, speakerNotes: "Новые" });
  const result = await ask("Измени заголовок и заметки");
  assert.deepEqual(propose(source, result.slide).changes.map(c => c.after), ["Правка", "Новые"]);
  assert.equal(calls, 5);
} finally { globalThis.fetch = fetchOriginal; }
console.log("PASS: AI validation, selective batch edits, stale conflicts, canvas formatting and mocked provider");

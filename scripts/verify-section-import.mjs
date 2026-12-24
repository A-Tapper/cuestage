import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { toStudioDeck } from "@annual/shared";
import { startPresentationServer } from "../apps/server/dist/index.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-section-import-"));
const dbPath = path.join(tmpDir, "test.sqlite");
const uploadsDir = path.join(tmpDir, "uploads");
const bootstrapToken = randomBytes(32).toString("base64url");

let srv;
try {
  srv = await startPresentationServer({
    port: 0,
    host: "127.0.0.1",
    dbPath,
    uploadsDir,
    teamMode: true,
    bootstrapToken
  });
  const addr = srv.app.server.address();
  const base = `http://127.0.0.1:${addr.port}`;

  async function req(p, { method = "GET", cookie = "", body } = {}) {
    const res = await fetch(base + p, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const nextCookie = res.headers.get("set-cookie")?.split(";")[0] || cookie;
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-json
    }
    return { status: res.status, cookie: nextCookie, json };
  }

  async function createOnboardedMember(adminCookie, login, displayName) {
    const inv = await req("/api/admin/users", {
      method: "POST",
      cookie: adminCookie,
      body: { login, displayName, role: "member" }
    });
    assert.equal(inv.status, 200);
    const acc = await req("/api/auth/accept", {
      method: "POST",
      body: { token: inv.json.token, password: `${login}Password!2026` }
    });
    assert.equal(acc.status, 200);
    for (const step of [1, 2, 3]) {
      assert.equal(
        (await req("/api/onboarding/progress", { method: "POST", cookie: acc.cookie, body: { step } })).status,
        200
      );
    }
    return acc.cookie;
  }

  // Bootstrap admin + create Alice, Bob, Charlie
  const boot = await req("/api/auth/bootstrap", {
    method: "POST",
    body: { token: bootstrapToken, login: "admin", displayName: "Admin", password: "AdminPassword!2026" }
  });
  assert.equal(boot.status, 200);
  const adminCookie = boot.cookie;
  for (const step of [1, 2, 3]) {
    assert.equal((await req("/api/onboarding/progress", { method: "POST", cookie: adminCookie, body: { step } })).status, 200);
  }

  const aliceCookie = await createOnboardedMember(adminCookie, "alice", "Алиса");
  const bobCookie = await createOnboardedMember(adminCookie, "bob", "Боб");
  const charlieCookie = await createOnboardedMember(adminCookie, "charlie", "Чарли");

  // 1. Alice creates a main presentation and shares it with Bob
  const created = await req("/api/studio/decks", {
    method: "POST",
    cookie: aliceCookie,
    body: { title: "Годовой отчёт команды" }
  });
  assert.equal(created.status, 200);
  const mainDeckId = created.json.deck.id;

  const shareRes = await req(`/api/studio/decks/${mainDeckId}/share`, {
    method: "PUT",
    cookie: aliceCookie,
    body: { sharedWith: ["bob"], isPublic: false }
  });
  assert.equal(shareRes.status, 200);

  // Alice loads v1 and begins editing Slide 1 locally (not saved yet)
  const aliceLoaded = await req(`/api/studio/decks/${mainDeckId}`, { cookie: aliceCookie });
  assert.equal(aliceLoaded.status, 200);
  const aliceBaseVersion = aliceLoaded.json.version;
  const aliceDeck = aliceLoaded.json.deck;
  const aliceSlide0 = aliceDeck.slides[0];
  const aliceEditedSlide = {
    ...aliceSlide0,
    speakerNotes: "Правка Алисы, пока Боб загружал новый раздел"
  };

  // 2. Bob converts a local .cue.json project (with a slide, poll, and quiz) and imports it into a NEW section
  const localDeck = toStudioDeck({
    format: "cuestage-local-1",
    title: "Продукт Боба",
    theme: "ocean-teal",
    slides: [
      { id: "bob-s1", kind: "story", title: "Запуск сервиса", body: "Ключевые результаты", items: ["x2 скорость"], notes: "Слайд Боба", comment: "" },
      { id: "bob-poll", kind: "question", title: "Оценка релиза?", choices: ["Отлично", "Хорошо"], correct: null, notes: "", comment: "" },
      { id: "bob-quiz", kind: "question", title: "Главный SLA?", choices: ["99%", "99.99%"], correct: 1, quizGroup: "Блиц Боба", notes: "", comment: "" }
    ]
  }, true, true);

  const bobImp = await req(`/api/studio/decks/${mainDeckId}/import-section`, {
    method: "POST",
    cookie: bobCookie,
    body: {
      productId: null,
      newProduct: { name: "Продукт Боба", themeId: "ocean-teal" },
      slides: localDeck.slides,
      polls: localDeck.polls,
      quizzes: localDeck.quizzes
    }
  });
  assert.equal(bobImp.status, 200);
  assert.equal(bobImp.json.importedCount, 3);
  assert.ok(bobImp.json.productId);
  assert.equal(bobImp.json.newProduct.name, "Продукт Боба");
  assert.equal(bobImp.json.deck.products.length, 2);
  assert.equal(Object.keys(bobImp.json.deck.polls).length, 1);
  assert.equal(Object.keys(bobImp.json.deck.quizzes).length, 1);
  const bobProductId = bobImp.json.productId;

  // 3. Bob also creates another private deck and clones its slides into the SAME section (testing ID remapping)
  const bobSideDeckRes = await req("/api/studio/decks", {
    method: "POST",
    cookie: bobCookie,
    body: { title: "Дополнительные слайды Боба" }
  });
  assert.equal(bobSideDeckRes.status, 200);
  const sideDeckId = bobSideDeckRes.json.deck.id;

  const cloneImp = await req(`/api/studio/decks/${mainDeckId}/import-section`, {
    method: "POST",
    cookie: bobCookie,
    body: {
      productId: bobProductId,
      sourceDeckId: sideDeckId
    }
  });
  assert.equal(cloneImp.status, 200);
  assert.ok(cloneImp.json.importedCount >= 2);
  // Every slide ID must stay unique even when cloning decks with default IDs
  const slideIds = cloneImp.json.deck.slides.map((s) => s.id);
  assert.equal(new Set(slideIds).size, slideIds.length);
  const slidesInBobSection = cloneImp.json.deck.slides.filter((s) => s.productId === bobProductId);
  assert.equal(slidesInBobSection.length, 3 + cloneImp.json.importedCount);

  // 4. Alice saves her local edit from baseVersion=1 -> automatic collaborative merge preserves BOTH Alice's slide & Bob's section!
  const aliceSave = await req(`/api/studio/decks/${mainDeckId}/save`, {
    method: "POST",
    cookie: aliceCookie,
    body: {
      baseVersion: aliceBaseVersion,
      deck: {
        ...aliceDeck,
        slides: aliceDeck.slides.map((s) => (s.id === aliceSlide0.id ? aliceEditedSlide : s))
      },
      dirtySlideIds: [aliceSlide0.id],
      deletedSlideIds: [],
      dirtyProductIds: [],
      deletedProductIds: [],
      metaDirty: false,
      structureDirty: false
    }
  });
  assert.equal(aliceSave.status, 200);
  assert.equal(aliceSave.json.mergedWithRemote, true);
  assert.equal(
    aliceSave.json.deck.slides.find((s) => s.id === aliceSlide0.id)?.speakerNotes,
    "Правка Алисы, пока Боб загружал новый раздел"
  );
  assert.equal(aliceSave.json.deck.products.length, 2);
  assert.equal(aliceSave.json.deck.slides.filter((s) => s.productId === bobProductId).length, 3 + cloneImp.json.importedCount);
  assert.equal(Object.keys(aliceSave.json.deck.polls).length, 1);
  assert.equal(Object.keys(aliceSave.json.deck.quizzes).length, 1);

  // A word cloud, a guess and a wheel have no options by design.
  const games = { cloud: { pollMode: "wordcloud" }, number: { pollMode: "guess", targetNumber: 7 }, lots: { pollMode: "wheel" } };
  const gameImp = await req(`/api/studio/decks/${sideDeckId}/import-section`, { method: "POST", cookie: bobCookie, body: {
    productId: null,
    slides: Object.keys(games).map(id => ({ id: "s-" + id, productId: null, layout: "interactive", speakerNotes: "",
      data: { interactiveType: "poll", interactiveId: id, headline: "", subtitle: "" } })),
    polls: Object.fromEntries(Object.entries(games).map(([id, mode]) =>
      [id, { id, productId: null, question: "Вопрос?", options: [], ...mode }]))
  } });
  assert.equal(gameImp.status, 200);
  assert.deepEqual(Object.keys(gameImp.json.deck.polls).sort(), Object.keys(games).sort());
  const broken = await req(`/api/studio/decks/${sideDeckId}/import-section`, { method: "POST", cookie: bobCookie,
    body: { productId: null, slides: [{ id: "x", layout: "interactive" }] } });
  assert.equal(broken.status, 400);
  assert.match(broken.json.error, /Слайд 1: нет данных/);
  const listless = await req(`/api/studio/decks/${sideDeckId}/import-section`, { method: "POST", cookie: bobCookie,
    body: { productId: null, slides: [{ id: "tl", layout: "timeline", data: { headline: "План" } }] } });
  assert.equal(listless.status, 200);
  assert.deepEqual(listless.json.deck.slides.find(s => s.data.headline === "План")?.data.items, []);

  // 5. Security: Charlie cannot import into Alice's deck; Bob cannot import from Charlie's private deck
  const charlieDeckRes = await req("/api/studio/decks", {
    method: "POST",
    cookie: charlieCookie,
    body: { title: "Секретная дека Чарли" }
  });
  assert.equal(charlieDeckRes.status, 200);

  const charlieAttack = await req(`/api/studio/decks/${mainDeckId}/import-section`, {
    method: "POST",
    cookie: charlieCookie,
    body: { productId: null, slides: localDeck.slides }
  });
  assert.equal(charlieAttack.status, 403);

  const bobSteal = await req(`/api/studio/decks/${mainDeckId}/import-section`, {
    method: "POST",
    cookie: bobCookie,
    body: { productId: bobProductId, sourceDeckId: charlieDeckRes.json.deck.id }
  });
  assert.equal(bobSteal.status, 403);

  console.log("PASS: collaborative section import (.cue.json + Studio clone + zero-conflict merge + ACL)");
} finally {
  await srv?.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

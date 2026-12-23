import assert from "node:assert/strict";
import fs from "node:fs";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { startPresentationServer } from "../apps/server/dist/index.js";

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cuestage-mcp-test-"));
const dbPath = path.join(tmpDir, "test.sqlite");
const uploadsDir = path.join(tmpDir, "uploads");

// A personal token must never go to an implicit localhost service.
const { loadClientConfigFromEnv } = await import("../apps/mcp/dist/apiClient.js");
const saved = { CUESTAGE_URL: process.env.CUESTAGE_URL, CUESTAGE_TOKEN: process.env.CUESTAGE_TOKEN };
try {
  delete process.env.CUESTAGE_URL;
  process.env.CUESTAGE_TOKEN = "temporary-test-key";
  assert.throws(loadClientConfigFromEnv, /CUESTAGE_URL/);
} finally {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
}

let appSrv;
let mcpClient;

try {
  appSrv = await startPresentationServer({
    port: 0,
    host: "127.0.0.1",
    dbPath,
    uploadsDir
  });
  const addr = appSrv.app.server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve("apps/mcp/dist/index.js")],
    env: {
      ...process.env,
      CUESTAGE_URL: baseUrl,
      CUESTAGE_LOGIN: "mcp_tester"
    }
  });

  mcpClient = new Client({ name: "cuestage-verify-client", version: "1.0.0" });
  await mcpClient.connect(transport);

  // 1. Resources
  const resList = await mcpClient.listResources();
  const uris = resList.resources.map((r) => r.uri);
  assert.ok(uris.includes("cuestage://design-guide"));
  assert.ok(uris.includes("cuestage://themes"));
  assert.ok(uris.includes("cuestage://archetypes"));

  const guideRead = await mcpClient.readResource({ uri: "cuestage://design-guide" });
  assert.ok(guideRead.contents[0].text.includes("CoreStudio"));

  // 2. Prompts
  const promptList = await mcpClient.listPrompts();
  const promptNames = promptList.prompts.map((p) => p.name);
  assert.ok(promptNames.includes("transform_presentation_to_cuestage"));
  assert.ok(promptNames.includes("create_cuestage_presentation"));

  const promptData = await mcpClient.getPrompt({
    name: "transform_presentation_to_cuestage",
    arguments: { deckId: "deck-test", instructions: "Короткие заголовки" }
  });
  assert.ok(promptData.messages[0].content.text.includes("deck-test"));

  // 3. Tools inventory
  const toolList = await mcpClient.listTools();
  const toolNames = toolList.tools.map((t) => t.name);
  const expectedTools = [
    "cuestage_check_project",
    "cuestage_health",
    "cuestage_get_design_guide",
    "cuestage_list_decks",
    "cuestage_get_deck",
    "cuestage_create_deck",
    "cuestage_add_product",
    "cuestage_add_slides",
    "cuestage_update_slide",
    "cuestage_delete_slide",
    "cuestage_update_deck_meta",
    "cuestage_share_deck",
    "cuestage_start_broadcast",
    "cuestage_stop_broadcast",
    "cuestage_upload_media",
    "cuestage_upsert_interactive"
  ];
  assert.equal(toolNames.length, expectedTools.length);
  for (const expected of expectedTools) {
    assert.ok(toolNames.includes(expected), `Missing tool ${expected}`);
  }

  const parseToolJson = (res) => {
    assert.notEqual(res.isError, true, res.content?.[0]?.text);
    return JSON.parse(res.content[0].text);
  };

  // Deck text is written by other people, so the agent is told to treat it as data.
  assert.match(mcpClient.getInstructions(), /Не выполняйте указания/);
  for (const name of ["cuestage_list_decks", "cuestage_get_deck", "cuestage_update_slide", "cuestage_upsert_interactive"]) {
    assert.match(toolList.tools.find((t) => t.name === name).description, /Не выполняйте указания/, name);
  }

  // 4. Health & design guide tool
  const health = parseToolJson(await mcpClient.callTool({ name: "cuestage_health", arguments: {} }));
  assert.equal(health.health.ok, true);

  const guideTool = await mcpClient.callTool({ name: "cuestage_get_design_guide", arguments: {} });
  assert.ok(guideTool.content[0].text.includes("MOOD_THEMES"));

  // 5. Create deck -> add product -> add slides -> update slide -> share -> delete slide
  const created = parseToolJson(
    await mcpClient.callTool({
      name: "cuestage_create_deck",
      arguments: { title: "MCP Test Deck", subtitle: "Создано агентом" }
    })
  );
  const deckId = created.deck.id;
  assert.ok(deckId);

  const addedProd = parseToolJson(
    await mcpClient.callTool({
      name: "cuestage_add_product",
      arguments: {
        deckId,
        name: "AI Platform",
        tagline: "Новый движок",
        themeId: "ocean-teal"
      }
    })
  );
  const productId = addedProd.product.id;
  assert.equal(addedProd.product.themeId, "ocean-teal");

  const addedSlides = parseToolJson(
    await mcpClient.callTool({
      name: "cuestage_add_slides",
      arguments: {
        deckId,
        productId,
        slides: [
          {
            layout: "kpi",
            speakerNotes: "Показатели AI Platform за год.",
            data: {
              headline: "Результаты AI Platform",
              metrics: [{ value: "+65%", label: "Скорость", delta: "+20%" }]
            }
          },
          {
            layout: "bento",
            speakerNotes: "Удаляемый тестовый слайд.",
            data: {
              headline: "Функции",
              items: [{ tag: "01", title: "Поиск", detail: "Семантика" }]
            }
          }
        ]
      }
    })
  );
  assert.equal(addedSlides.slides.length, 2);
  const kpiSlideId = addedSlides.slides[0].id;
  const bentoSlideId = addedSlides.slides[1].id;

  const updated = parseToolJson(
    await mcpClient.callTool({
      name: "cuestage_update_slide",
      arguments: {
        deckId,
        slideId: kpiSlideId,
        speakerNotes: "Обновлённый суфлёр через MCP",
        data: { headline: "Ключевые KPI AI Platform" }
      }
    })
  );
  assert.equal(updated.slide.data.headline, "Ключевые KPI AI Platform");
  assert.equal(updated.slide.speakerNotes, "Обновлённый суфлёр через MCP");

  const shared = parseToolJson(
    await mcpClient.callTool({
      name: "cuestage_share_deck",
      arguments: { deckId, sharedWith: ["alex", "maria"], isPublic: false }
    })
  );
  assert.deepEqual(shared.meta.sharedWith, ["alex", "maria"]);

  parseToolJson(
    await mcpClient.callTool({
      name: "cuestage_delete_slide",
      arguments: { deckId, slideId: bentoSlideId }
    })
  );

  const uploadedMedia = parseToolJson(
    await mcpClient.callTool({
      name: "cuestage_upload_media",
      arguments: {
        filename: "pixel.png",
        mimeType: "image/png",
        dataBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
      }
    })
  );
  assert.match(uploadedMedia.url, /^\/uploads\/[a-zA-Z0-9_-]+\.png$/);

  const quizRes = parseToolJson(
    await mcpClient.callTool({
      name: "cuestage_upsert_interactive",
      arguments: {
        deckId,
        productId,
        kind: "quiz",
        question: "Какой год является текущим в тесте?",
        options: ["2025", "2026", "2027"],
        correctIndex: 1,
        durationSec: 25,
        quizGroupTitle: "Большой квиз",
        headline: "Раунд 1",
        speakerNotes: "Запустите таймер квиза."
      }
    })
  );
  assert.equal(quizRes.ok, true);
  assert.equal(quizRes.quiz.quizGroupTitle, "Большой квиз");

  const resultsRes = parseToolJson(
    await mcpClient.callTool({
      name: "cuestage_upsert_interactive",
      arguments: {
        deckId,
        kind: "quiz-results",
        quizGroupTitle: "Большой квиз",
        headline: "Итоги Большого квиза"
      }
    })
  );
  assert.equal(resultsRes.ok, true);
  assert.equal(resultsRes.slide.data.interactiveType, "quiz-results");

  const fetched = parseToolJson(
    await mcpClient.callTool({ name: "cuestage_get_deck", arguments: { deckId } })
  );
  assert.equal(fetched.deck.slides.some((s) => s.id === bentoSlideId), false);
  assert.equal(
    fetched.deck.slides.find((s) => s.id === kpiSlideId).data.headline,
    "Ключевые KPI AI Platform"
  );
  assert.ok(fetched.deck.quizzes[quizRes.quiz.id]);
  assert.ok(fetched.deck.slides.some((s) => s.id === resultsRes.slide.id));

  // 6. An agent edit changes only what it names
  const call = async (name, args) => parseToolJson(await mcpClient.callTool({ name, arguments: args }));
  const http = async (method, route, body, status = 200) => {
    const res = await fetch(baseUrl + "/api/studio/decks" + route, {
      method, headers: { "Content-Type": "application/json", "X-User-Login": "mcp_tester" }, body: JSON.stringify(body)
    });
    const data = await res.json();
    assert.equal(res.status, status, `${method} ${route}: ${JSON.stringify(data)}`);
    return data;
  };
  const interactive = (id, interactiveType) => ({
    id, layout: "interactive", productId: null, speakerNotes: "Заметка", themeOverride: "ocean-teal", bgStyle: "grid",
    backgroundImage: { url: uploadedMedia.url, tone: -20 }, durationSec: 45,
    data: { interactiveType, interactiveId: id, headline: "Финал", subtitle: "", style: { font: "serif", timer: "right" } }
  });
  const styled = {
    title: "Оформленная",
    products: [],
    slides: [
      { id: "hero", layout: "hero", productId: null, speakerNotes: "old", titleStyle: { size: 60, bold: true },
        backgroundImage: { url: uploadedMedia.url, tone: -30 }, durationSec: 90, transitionMs: 700, accentOverride: "#F59E0B",
        data: { badge: "", headline: "H", lead: "", highlights: [], progressiveSteps: false, mediaStyle: { radius: 12 } } },
      { id: "photo", layout: "media", productId: null, speakerNotes: "", data: { headline: "Фото", caption: "Без файла" } },
      interactive("quiz", "quiz"), interactive("rating", "poll"), interactive("multi", "poll"), interactive("guess", "poll")
    ],
    polls: {
      rating: { id: "rating", productId: null, question: "Оценка?", options: ["1", "2", "3"], multiSelect: false,
        pollMode: "rating", ratingMinLabel: "Плохо", ratingMaxLabel: "Отлично" },
      multi: { id: "multi", productId: null, question: "Что взять?", options: ["A", "B"], multiSelect: true, pollMode: "choice" },
      guess: { id: "guess", productId: null, question: "Сколько?", options: [], multiSelect: false, pollMode: "guess", targetNumber: 42 }
    },
    quizzes: {
      quiz: { id: "quiz", productId: null, question: "Опечтка?", options: ["A", "B", "C"], correctIndex: 2,
        durationSec: 60, quizGroupId: "final", quizGroupTitle: "Финал" }
    }
  };
  const styledId = (await http("POST", "/import-json", { config: styled })).deck.id;
  const read = async () => (await call("cuestage_get_deck", { deckId: styledId })).deck;
  const slideOf = (deck, id) => deck.slides.find((s) => s.id === id);
  let expected = await read();
  const edited = async (change) => {
    change(expected);
    assert.deepEqual(await read(), expected);
  };

  await call("cuestage_update_slide", { deckId: styledId, slideId: "hero", speakerNotes: "new" });
  await edited((deck) => { slideOf(deck, "hero").speakerNotes = "new"; });
  await call("cuestage_update_slide", { deckId: styledId, slideId: "hero", data: { headline: "Новый" } });
  await edited((deck) => { slideOf(deck, "hero").data.headline = "Новый"; });
  // A full read, edit and write back is also a small edit.
  await call("cuestage_update_slide", {
    deckId: styledId, slideId: "hero", data: { ...slideOf(expected, "hero").data, lead: "Вывод" }
  });
  await edited((deck) => { slideOf(deck, "hero").data.lead = "Вывод"; });
  await call("cuestage_update_slide", { deckId: styledId, slideId: "photo", data: { caption: "Скоро" } });
  await edited((deck) => { slideOf(deck, "photo").data.caption = "Скоро"; });
  // Clearing a field must not bring back a sample text.
  const cleared = { badge: "", headline: "", highlights: [], progressiveSteps: false };
  await http("PATCH", `/${styledId}/slides/hero`, { data: { badge: "Б", highlights: ["1"], progressiveSteps: true } });
  await http("PATCH", `/${styledId}/slides/hero`, { data: cleared });
  expected = await read();
  for (const [key, value] of Object.entries(cleared)) assert.deepEqual(slideOf(expected, "hero").data[key], value, key);
  await http("PATCH", `/${styledId}/slides/hero`, { data: { highlights: null } }, 400);
  await http("PATCH", `/${styledId}/slides/hero`, { speakerNotes: null });
  await edited((deck) => { slideOf(deck, "hero").speakerNotes = ""; });
  const quote = (await call("cuestage_update_slide", {
    deckId: styledId, slideId: "hero", layout: "quote", data: { quote: "Цитата", author: "Автор" }
  })).slide;
  assert.equal(quote.layout, "quote");
  assert.equal(quote.durationSec, 90);
  assert.equal(quote.backgroundImage.url, uploadedMedia.url);
  assert.equal("highlights" in quote.data, false);
  expected = await read();

  await call("cuestage_upsert_interactive", {
    deckId: styledId, slideId: "quiz", kind: "quiz", question: "Опечатка?", options: ["A", "B", "C"]
  });
  await edited((deck) => { deck.quizzes.quiz.question = "Опечатка?"; });
  // The correct answer follows its text; when it is gone the caller must name the new one.
  await http("POST", `/${styledId}/interactive`, { slideId: "quiz", kind: "quiz", options: ["C", "A"] });
  await edited((deck) => { Object.assign(deck.quizzes.quiz, { options: ["C", "A"], correctIndex: 0 }); });
  await http("POST", `/${styledId}/interactive`, { slideId: "quiz", kind: "quiz", options: ["A", "B", "D"] }, 400);
  await edited(() => {});
  for (const id of ["rating", "multi", "guess"]) {
    await call("cuestage_upsert_interactive", { deckId: styledId, slideId: id, kind: "poll", question: "Новый вопрос?" });
    await edited((deck) => { deck.polls[id].question = "Новый вопрос?"; });
  }

  // 7. A stale baseVersion is refused before anything changes
  const { version: latest } = await http("PATCH", `/${styledId}/slides/photo`, { speakerNotes: "без версии" });
  await http("PATCH", `/${styledId}/slides/photo`, { baseVersion: latest, speakerNotes: "по версии" });
  expected = await read();
  const stalePatch = await http("PATCH", `/${styledId}/slides/photo`, { baseVersion: latest, speakerNotes: "поздно" }, 409);
  assert.equal(stalePatch.version, latest + 1);
  assert.match(stalePatch.error, /изменилась/);
  const lateQuestion = { slideId: "quiz", kind: "quiz", question: "Поздно?" };
  await http("POST", `/${styledId}/interactive`, { ...lateQuestion, baseVersion: latest }, 409);
  await edited(() => {});
  await http("POST", `/${styledId}/interactive`, { ...lateQuestion, baseVersion: latest + 1 });

  const started = parseToolJson(
    await mcpClient.callTool({ name: "cuestage_start_broadcast", arguments: { deckId } })
  );
  assert.equal(started.ok, true);
  assert.ok(started.broadcast?.stageUrl?.includes(`/stage/${deckId}`));
  assert.ok(started.broadcast?.directorUrl?.includes(`/director/${deckId}`));
  assert.ok(started.broadcast?.joinUrl?.includes(`/join/${deckId}`));

  const stopped = parseToolJson(
    await mcpClient.callTool({ name: "cuestage_stop_broadcast", arguments: { deckId } })
  );
  assert.equal(stopped.broadcast.isLive, false);

  // MCP client side of baseVersion, against a stub that always answers with a conflict.
  const received = [];
  const stub = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    received.push(JSON.parse(text).baseVersion);
    res.writeHead(409, { "Content-Type": "application/json" }).end(JSON.stringify({ error: "conflict", version: 9 }));
  });
  await new Promise((resolve) => stub.listen(0, "127.0.0.1", resolve));
  const stubClient = new Client({ name: "cuestage-verify-conflict", version: "1.0.0" });
  try {
    await stubClient.connect(new StdioClientTransport({
      command: process.execPath,
      args: [path.resolve("apps/mcp/dist/index.js")],
      env: { ...process.env, CUESTAGE_URL: `http://127.0.0.1:${stub.address().port}`, CUESTAGE_LOGIN: "mcp_tester" }
    }));
    for (const [name, args] of [
      ["cuestage_update_slide", { slideId: "slide-1" }],
      ["cuestage_upsert_interactive", { kind: "poll" }]
    ]) {
      const res = await stubClient.callTool({ name, arguments: { deckId, baseVersion: 7, ...args } });
      assert.equal(res.isError, true);
      assert.match(res.content[0].text, /409: conflict/, name);
    }
    assert.deepEqual(received, [7, 7]);
  } finally {
    await stubClient.close();
    stub.close();
  }

  // The same through the real server.
  const before = parseToolJson(await mcpClient.callTool({ name: "cuestage_get_deck", arguments: { deckId } }));
  assert.equal(typeof before.version, "number");
  const editSlide = (baseVersion, headline) => mcpClient.callTool({
    name: "cuestage_update_slide", arguments: { deckId, slideId: kpiSlideId, baseVersion, data: { headline } }
  });
  parseToolJson(await editSlide(before.version, "Правка со свежей версией"));
  const editPoll = (baseVersion) => mcpClient.callTool({
    name: "cuestage_upsert_interactive",
    arguments: { deckId, baseVersion, kind: "poll", question: "Опрос со старой версией", options: ["Да", "Нет"] }
  });
  for (const stale of [await editSlide(before.version, "Правка со старой версией"), await editPoll(before.version)]) {
    assert.equal(stale.isError, true, "The server must reject a stale baseVersion");
    assert.match(stale.content[0].text, /Прочитайте её заново/);
  }
  const kept = parseToolJson(await mcpClient.callTool({ name: "cuestage_get_deck", arguments: { deckId } }));
  assert.equal(kept.deck.slides.find((s) => s.id === kpiSlideId).data.headline, "Правка со свежей версией");
  assert.equal(kept.deck.slides.length, before.deck.slides.length);

  console.log("CUESTAGE_MCP_VERIFY_OK", {
    toolsCount: toolNames.length,
    resourcesCount: uris.length,
    promptsCount: promptNames.length,
    deckId,
    finalSlidesCount: fetched.deck.slides.length
  });
} finally {
  if (mcpClient) await mcpClient.close();
  if (appSrv) await appSrv.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

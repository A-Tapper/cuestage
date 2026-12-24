import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import JSZip from "jszip";
import { startPresentationServer } from "../apps/server/dist/index.js";

const VALID_KEY = "test-valid-key-123";
const BAD_KEY = "bad-wrong-key-999";

let upstreamModelsHits = 0;
let upstreamChatHits = 0;
let sawVisionPayload = false;
let improveReply;
let generateReply;
/** Answers one batch of an AI import: the reply JSON or an HTTP error status. */
let importBatch;
let lastVisionUrls = [];
let forbiddenHits = 0;
let forbiddenPort = 0;
const seenChatModels = [];
const seenSystemPrompts = [];
const seenUserPrompts = [];

function startMockRouter() {
  const server = http.createServer((req, res) => {
    const auth = req.headers.authorization || "";
    const url = req.url || "";

    if (url === "/redirect/models") {
      res.writeHead(302, { Location: `http://127.0.0.1:${forbiddenPort}/models` });
      res.end();
      return;
    }
    if (url === "/leak/models") {
      res.writeHead(418, { "Content-Type": "text/plain" });
      res.end(`INTERNAL_BODY ${auth}`);
      return;
    }
    if (url === "/big/models" || url === "/big-error/models") {
      res.writeHead(url === "/big/models" ? 200 : 400, { "Content-Type": "application/json" });
      const chunk = Buffer.alloc(1024 * 1024, 0x20);
      let sent = 0;
      const push = () => {
        if (res.destroyed) return;
        if (sent++ === 8) res.end('{"data":[{"id":"codex/gpt-6-luna"}]}');
        else res.write(chunk, push);
      };
      push();
      return;
    }

    if (req.method === "GET" && url === "/v1/models") {
      upstreamModelsHits++;
      if (auth !== `Bearer ${VALID_KEY}`) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Invalid API key" } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          object: "list",
          data: [
            { id: "codex/gpt-image-2.6", owned_by: "codex" },
            { id: "minimax/h3-image", owned_by: "minimax" },
            { id: "minimax/m3.1-flash", owned_by: "minimax" },
            { id: "codex/gpt-6-luna", owned_by: "codex" },
            { id: "codex/gpt-6.2-sol", owned_by: "codex" },
            { id: "codex/dall-e-test", owned_by: "codex" }
          ]
        })
      );
      return;
    }

    if (req.method === "POST" && url === "/v1/chat/completions") {
      upstreamChatHits++;
      if (auth !== `Bearer ${VALID_KEY}`) {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Unauthorized" } }));
        return;
      }

      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", async () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        assert.equal(
          "reasoning_effort" in body,
          false,
          "reasoning_effort must be omitted by default"
        );
        seenChatModels.push(body.model);

        const sysText = String(body.messages?.[0]?.content || "");
        seenSystemPrompts.push(sysText);
        const rawUserContent = body.messages?.[1]?.content;
        const userText = Array.isArray(rawUserContent)
          ? rawUserContent.map((p) => (p?.type === "text" ? p.text : "")).join("\n")
          : String(rawUserContent || "");
        seenUserPrompts.push(userText);
        if (
          Array.isArray(rawUserContent) &&
          rawUserContent.some((p) => p?.type === "image_url" && String(p.image_url?.url || "").startsWith("data:image/"))
        ) {
          sawVisionPayload = true;
        }
        lastVisionUrls = Array.isArray(rawUserContent) ? rawUserContent.flatMap((p) => p?.image_url?.url ?? []) : [];

        let replyJson;
        const batch = importBatch && userText.match(/пакет (\d+)\.\.(\d+)/);
        if (batch) {
          replyJson = await importBatch(Number(batch[1]), Number(batch[2]));
          if (typeof replyJson === "number") {
            res.writeHead(replyJson);
            res.end();
            return;
          }
        } else if (improveReply && userText.includes("Текущий слайд")) {
          replyJson = improveReply;
        } else if (generateReply && sysText.includes("создай от 1 до 6")) {
          replyJson = generateReply;
        } else if (sysText.includes("арт-директор") && userText.includes("Исходные слайды")) {
          const fullPromptText = `${sysText}\n${userText}`;
          if (fullPromptText.includes("MERGE_TEST")) {
            replyJson = {
              suggestedProductName: "Объединённый обзор",
              recommendedThemeId: "aurora-gold",
              deckStyleNotes: "Объединили 4 разрозненных слайда в 2 насыщенных.",
              slides: [
                {
                  sourceIndices: [0, 1],
                  layout: "bento",
                  speakerNotes: "Первые два слайда сведены в сетку.",
                  data: {
                    headline: "Блок 1+2",
                    items: [
                      { tag: "01", title: "Факт 1", detail: "Из слайда 1" },
                      { tag: "02", title: "Факт 2", detail: "Из слайда 2" }
                    ]
                  }
                },
                {
                  sourceIndices: [2, 3],
                  layout: "summary",
                  speakerNotes: "Итоги последних двух слайдов.",
                  data: {
                    headline: "Итог 3+4",
                    subtitle: "Объединено",
                    goals: [{ quarter: "Q1", title: "Запуск", detail: "Готово" }],
                    closingNote: "Финал"
                  }
                }
              ]
            };
          } else if (fullPromptText.includes("SPLIT_TEST")) {
            replyJson = {
              suggestedProductName: "Разбитый отчёт",
              recommendedThemeId: "graphite-electric",
              deckStyleNotes: "1 перегруженный слайд разбит на 3 фокусированных.",
              slides: [
                {
                  sourceIndices: [0],
                  layout: "anchor",
                  speakerNotes: "Якорь.",
                  data: { bigValue: "x3", headline: "Ускорение" }
                },
                {
                  sourceIndices: [0],
                  layout: "kpi",
                  speakerNotes: "Метрики.",
                  data: { headline: "KPI", metrics: [{ value: "99%", label: "SLA", delta: "+5%" }] }
                },
                {
                  sourceIndices: [0],
                  layout: "timeline",
                  speakerNotes: "План.",
                  data: {
                    headline: "Дорожная карта",
                    items: [{ quarter: "Q2", title: "Масштабирование", detail: "Регионы", done: false }]
                  }
                }
              ]
            };
          } else if (fullPromptText.includes("MEDIA_TEST")) {
            // Mock deliberately returns only a text slide without media URLs so the safety net is verified!
            replyJson = {
              suggestedProductName: "Медиа-презентация",
              recommendedThemeId: "royal-violet",
              deckStyleNotes: "Текст вынесен, медиа подстрахованы.",
              slides: [
                {
                  sourceIndices: [0],
                  layout: "hero",
                  speakerNotes: "Основной тезис первого слайда.",
                  data: {
                    badge: "ИДЕЯ",
                    headline: "Главный тезис",
                    lead: "Кратко",
                    highlights: ["Пункт 1"]
                  }
                }
              ]
            };
          } else if (fullPromptText.includes("BRAND_PACK_TEST")) {
            assert.ok(sysText.includes("brand"), "brand prompt must include pack id");
            assert.ok(sysText.includes("B12"), "brand prompt must include B12 original layout");
            assert.ok(sysText.includes("n2, t3"), "brand prompt must include B12 templateValues keys");
            assert.equal(sysText.includes("`J01`"), false, "brand-scoped prompt must exclude other pack originals");
            replyJson = {
              suggestedProductName: "Т-Мобайл отчёт",
              recommendedThemeId: "aurora-gold",
              recommendedDesign: "brand",
              deckStyleNotes: "Применён фирменный стиль brand.",
              slides: [
                {
                  sourceIndices: [0],
                  layout: "hero",
                  design: "brand",
                  designLayout: "B12",
                  speakerNotes: "Главный показатель года.",
                  data: {
                    badge: "ИТОГ",
                    headline: "Выручка выросла",
                    lead: "Рекордный год",
                    highlights: [],
                    templateValues: { n2: "+48%", t3: "к прошлому году" }
                  }
                },
                {
                  sourceIndices: [1],
                  layout: "hero",
                  design: "brand",
                  designLayout: "J01",
                  speakerNotes: "Слайду с ошибочным макетом чужого пакета.",
                  data: {
                    badge: "ДЕТАЛИ",
                    headline: "Неверный чужой макет",
                    lead: "Должен безопасно сброситься",
                    highlights: ["Пункт А"],
                    templateValues: { title: "forbidden", badKey: "bad" }
                  }
                },
                {
                  sourceIndices: [2],
                  layout: "hero",
                  design: "brand",
                  designLayout: "B40",
                  speakerNotes: "Кольцо с некорректной суммой долей.",
                  data: {
                    badge: "ДОЛИ",
                    headline: "Битые доли B40",
                    lead: "Должно откатиться к auto",
                    highlights: ["Пункт Б"],
                    templateValues: { n7: "999", n8: "bad" }
                  }
                }
              ]
            };
          } else {
            // Full CoreStudio AI PPTX/PDF deck transformation
            const imgMatch = userText.match(/\/uploads\/[^"\\]+\.(?:png|jpg|jpeg|webp|gif)/i);
            const realImgUrl = imgMatch ? imgMatch[0] : undefined;
            replyJson = {
              suggestedProductName: "Облачный релиз CoreStudio",
              recommendedThemeId: "ocean-teal",
              deckStyleNotes: "Пересобрано по стандарту CoreStudio с выделением KPI и суфлёра.",
              slides: [
                {
                  sourceIndices: [0],
                  layout: "comparison",
                  speakerNotes: "Сравнение до и после внедрения.",
                  data: {
                    headline: "Облачный релиз 2026",
                    beforeTitle: "Было",
                    afterTitle: "Стало",
                    rows: [{ metric: "Доставка", before: "3 дня", after: "1 день", delta: "3x" }]
                  }
                },
                {
                  sourceIndices: [1],
                  layout: "showcase",
                  speakerNotes: "Демо экрана нового модуля.",
                  data: {
                    headline: "Интерфейс модуля",
                    features: ["Удобная навигация", "Живая аналитика"],
                    imageUrl: realImgUrl || "https://evil.example/fake.png"
                  }
                }
              ]
            };
          }
        } else if (sysText.includes("Создай") || sysText.includes("создай от 1 до 6")) {
          replyJson = {
            summary: "Создано 2 слайда про платформу",
            slides: [
              {
                layout: "kpi",
                speakerNotes: "Ключевые показатели роста за год.",
                data: {
                  headline: "Итоги платформы",
                  metrics: [
                    { value: "+42%", label: "Рост SLA", delta: "+12%" },
                    { value: "99.98%", label: "Аптайм", delta: "+0.2%" }
                  ]
                }
              },
              {
                layout: "bento",
                speakerNotes: "Главные преимущества для клиентов.",
                data: {
                  headline: "Преимущества",
                  items: [
                    { tag: "01", title: "Скорость", detail: "Запуск за 5 минут" },
                    { tag: "02", title: "Надёжность", detail: "Геораспределённый кластер" }
                  ]
                }
              }
            ]
          };
        } else if (userText.includes("Текущий слайд")) {
          replyJson = {
            data: {
              headline: "Улучшенный заголовок слайда",
              caption: "Сжатая и чёткая подпись"
            },
            speakerNotes: "Обновлённый текст для суфлёра.",
            summary: "Сокращены формулировки и добавлен суфлёр"
          };
        } else {
          // PPTX enhanceSlidesWithAi
          replyJson = [
            {
              index: 0,
              layout: "hero",
              headline: "ИИ-улучшенный заголовок",
              lead: "Ключевой вывод из PPTX",
              highlights: ["Пункт 1", "Пункт 2"],
              speakerNotes: "Суфлёр от выбранной модели"
            }
          ];
        }

        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            id: "chatcmpl-mock",
            choices: [
              {
                index: 0,
                message: {
                  role: "assistant",
                  content: JSON.stringify(replyJson)
                }
              }
            ]
          })
        );
      });
      return;
    }

    res.writeHead(404);
    res.end("Not Found");
  });

  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, port: addr.port });
    });
  });
}

async function createMinimalPptxBase64() {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`
  );
  zip.file(
    "ppt/presentation.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst>
    <p:sldId id="256" r:id="rId1"/>
    <p:sldId id="257" r:id="rId2"/>
  </p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
</p:presentation>`
  );
  zip.file(
    "ppt/_rels/presentation.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
</Relationships>`
  );
  zip.file(
    "ppt/slides/slide1.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="1000000"/></a:xfrm></p:spPr>
      <p:txBody><a:bodyPr/><a:lstStyle/>
        <a:p><a:r><a:t>Облачный релиз 2026</a:t></a:r></a:p>
        <a:p><a:r><a:t>Ускорили доставку в 3 раза</a:t></a:r></a:p>
      </p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
</p:sld>`
  );
  const png1x1 = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    "base64"
  );
  zip.file("ppt/media/image1.png", png1x1);
  zip.file(
    "ppt/slides/_rels/slide2.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/>
</Relationships>`
  );
  zip.file(
    "ppt/slides/slide2.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:cSld><p:spTree>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="3" name="Title 2"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="1000000"/></a:xfrm></p:spPr>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Слайд с картинкой</a:t></a:r></a:p></p:txBody>
    </p:sp>
    <p:pic>
      <p:nvPicPr><p:cNvPr id="4" name="Pic 1"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
      <p:blipFill><a:blip r:embed="rIdImg1"/></p:blipFill>
      <p:spPr><a:xfrm><a:off x="100000" y="1500000"/><a:ext cx="4000000" cy="3000000"/></a:xfrm></p:spPr>
    </p:pic>
  </p:spTree></p:cSld>
</p:sld>`
  );
  const buf = await zip.generateAsync({ type: "nodebuffer" });
  return buf.toString("base64");
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "annual-ai-test-"));
const dbPath = path.join(tmpDir, "test.sqlite");
const uploadsDir = path.join(tmpDir, "uploads");

// Two pages over the vision size limit; the small copy of the second one fails. Works without Poppler.
const fakeBin = path.join(tmpDir, "bin");
fs.mkdirSync(fakeBin);
fs.writeFileSync(path.join(fakeBin, "page.png"), Buffer.alloc(2_000_000));
fs.writeFileSync(path.join(fakeBin, "pdftoppm"), `#!/bin/sh
for out; do :; done
case " $* " in
  *" -v "*) exit 0 ;;
  *" -f 301 "*) exit 99 ;;
  *" -jpeg "*" -f 1 "*) printf small > "$out.jpg" ;;
  *" -jpeg "*) exit 1 ;;
  *)
    if [ -e "${fakeBin}/slow" ]; then touch "${fakeBin}/started"; exec sleep 20; fi
    cp "${fakeBin}/page.png" "$out-1.png"
    cp "${fakeBin}/page.png" "$out-2.png" ;;
esac
`, { mode: 0o755 });
process.env.PATH = fakeBin + path.delimiter + process.env.PATH;

let mock;
let forbidden;
let appSrv;
let teamSrv;
let limitSrv;

try {
  mock = await startMockRouter();
  const mockOrigin = `http://127.0.0.1:${mock.port}`;
  const mockBaseUrl = `${mockOrigin}/v1`;
  process.env.AI_ALLOWED_BASE_URLS = ["/v1/", "/redirect", "/leak", "/big", "/big-error"]
    .map((p) => mockOrigin + p)
    .join(", ");
  forbidden = http.createServer((_req, res) => {
    forbiddenHits++;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end('{"data":[{"id":"codex/gpt-6-luna"}]}');
  });
  await new Promise((resolve) => forbidden.listen(0, "127.0.0.1", resolve));
  forbiddenPort = forbidden.address().port;

  appSrv = await startPresentationServer({
    port: 0,
    host: "127.0.0.1",
    dbPath,
    uploadsDir
  });
  const addr = appSrv.app.server.address();
  const apiBase = `http://127.0.0.1:${addr.port}`;
  const headers = {
    "Content-Type": "application/json",
    "x-user-login": "verify_user"
  };

  // 1. Empty key -> 400 and 0 upstream requests
  const rEmpty = await fetch(`${apiBase}/api/studio/ai/models`, {
    method: "POST",
    headers,
    body: JSON.stringify({ provider: "llm-router", apiKey: "", baseUrl: mockBaseUrl })
  });
  assert.equal(rEmpty.status, 400, "Empty key must return 400");
  assert.equal(upstreamModelsHits, 0, "Empty key must hit upstream 0 times");

  // 2. Wrong key -> 401 and exactly 1 upstream request (0 retries!)
  const rBad = await fetch(`${apiBase}/api/studio/ai/models`, {
    method: "POST",
    headers,
    body: JSON.stringify({ provider: "llm-router", apiKey: BAD_KEY, baseUrl: mockBaseUrl })
  });
  assert.equal(rBad.status, 401, "Invalid key must return 401");
  assert.equal(upstreamModelsHits, 1, "Invalid key must hit upstream exactly 1 time (0 retries)");

  // 3. Valid key -> 200, includes text models, excludes image models
  const rOk = await fetch(`${apiBase}/api/studio/ai/models`, {
    method: "POST",
    headers,
    body: JSON.stringify({ provider: "llm-router", apiKey: VALID_KEY, baseUrl: mockBaseUrl })
  });
  assert.equal(rOk.status, 200, "Valid key must return 200");
  const modelsJson = await rOk.json();
  const ids = modelsJson.models.map((m) => m.id);
  assert.deepEqual(ids, ["codex/gpt-6.2-sol", "codex/gpt-6-luna", "minimax/m3.1-flash"]);
  assert.equal(ids.includes("codex/gpt-image-2.6"), false);
  assert.equal(ids.includes("minimax/h3-image"), false);

  // 4. Generate slides with minimax/m3.1-flash
  const rGen = await fetch(`${apiBase}/api/studio/ai/assist`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      provider: "llm-router",
      apiKey: VALID_KEY,
      baseUrl: mockBaseUrl,
      model: "minimax/m3.1-flash",
      action: "generate-slides",
      prompt: "Сделай 2 слайда про платформу"
    })
  });
  assert.equal(rGen.status, 200);
  const genJson = await rGen.json();
  assert.equal(genJson.slides.length, 2);
  assert.equal(genJson.slides[0].layout, "kpi");
  assert.equal(genJson.slides[1].layout, "bento");
  assert.equal(seenChatModels.at(-1), "minimax/m3.1-flash");

  // 5. Improve slide preserving layout, id & imageUrl
  const origSlide = {
    id: "slide-keep-1",
    productId: "prod-01",
    layout: "media",
    speakerNotes: "Старый текст",
    data: {
      headline: "Старый заголовок",
      imageUrl: "/uploads/example.png",
      caption: "Старая подпись"
    }
  };
  const rImp = await fetch(`${apiBase}/api/studio/ai/assist`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      provider: "llm-router",
      apiKey: VALID_KEY,
      baseUrl: mockBaseUrl,
      model: "codex/gpt-6-luna",
      action: "improve-slide",
      prompt: "Сделай короче",
      currentSlide: origSlide
    })
  });
  assert.equal(rImp.status, 200);
  const impJson = await rImp.json();
  assert.equal(impJson.slide.id, "slide-keep-1");
  assert.equal(impJson.slide.layout, "media");
  assert.equal(impJson.slide.data.imageUrl, "/uploads/example.png");
  assert.equal(impJson.slide.data.headline, "Улучшенный заголовок слайда");
  assert.equal(seenChatModels.at(-1), "codex/gpt-6-luna");

  // 6. PPTX preview import with selected aiModel (all slides transformed, real image preserved, theme recommended)
  const pptxBase64 = await createMinimalPptxBase64();
  const rPptx = await fetch(`${apiBase}/api/studio/import-pptx/preview`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      filename: "sample.pptx",
      dataBase64: pptxBase64,
      generateExact: false,
      aiProvider: "llm-router",
      aiBaseUrl: mockBaseUrl,
      aiModel: "codex/gpt-6.2-sol",
      aiApiKey: VALID_KEY,
      aiCustomPrompt: "Стиль executive-отчёта"
    })
  });
  assert.equal(rPptx.status, 200);
  const pptxJson = await rPptx.json();
  assert.equal(pptxJson.ok, true);
  assert.equal(pptxJson.aiWarning, undefined);
  assert.equal(pptxJson.aiApplied, true);
  assert.equal(pptxJson.aiTransformedCount, 2);
  assert.equal(pptxJson.recommendedThemeId, "ocean-teal");
  assert.equal(pptxJson.slides[0].transformSlide.layout, "comparison");
  assert.equal(pptxJson.slides[0].transformSlide.data.headline, "Облачный релиз 2026");
  assert.equal(pptxJson.slides[0].speakerNotes, "Сравнение до и после внедрения.");
  assert.equal(pptxJson.slides[1].transformSlide.layout, "showcase");
  assert.ok(String(pptxJson.slides[1].transformSlide.data.imageUrl || "").startsWith("/uploads/"));
  assert.equal(seenChatModels.at(-1), "codex/gpt-6.2-sol");

  // 7. Direct Vision requestAiJson check
  const { requestAiJson } = await import("../apps/server/dist/ai/aiClient.js");
  await requestAiJson({
    provider: "llm-router",
    apiKey: VALID_KEY,
    baseUrl: mockBaseUrl,
    model: "codex/gpt-6.2-sol",
    systemPrompt: "Создай слайды",
    userPrompt: "Проверь картинку",
    images: [{ dataUrl: "data:image/png;base64,iVBORw0KGgo=", mimeType: "image/png" }]
  });
  assert.equal(sawVisionPayload, true, "Vision image_url payload must reach router");

  // 8. Streaming multipart/form-data PPTX upload (yauzl disk path)
  const form = new FormData();
  form.append("generateExact", "false");
  form.append("aiProvider", "llm-router");
  form.append("aiBaseUrl", mockBaseUrl);
  form.append("aiModel", "codex/gpt-6.2-sol");
  form.append("aiApiKey", VALID_KEY);
  form.append("aiCustomPrompt", "Streaming multipart test");
  const pptxBuf = Buffer.from(pptxBase64, "base64");
  form.append(
    "file",
    new Blob([pptxBuf], {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation"
    }),
    "streaming-sample.pptx"
  );
  const rMultipart = await fetch(`${apiBase}/api/studio/import-pptx/preview`, {
    method: "POST",
    headers: { "x-user-login": "verify_user" },
    body: form
  });
  assert.equal(rMultipart.status, 200);
  const mpJson = await rMultipart.json();
  assert.equal(mpJson.ok, true);
  assert.equal(mpJson.aiApplied, true);
  assert.equal(mpJson.aiTransformedCount, 2);
  assert.ok(String(mpJson.slides[1].transformSlide.data.imageUrl || "").startsWith("/uploads/"));

  // 9. Merge (4 -> 2) & Split (1 -> 3) & Media Safety Net (grouped GIF + MP4 video)
  async function makeCustomPptx(slideTexts, opts = {}) {
    const z = new JSZip();
    const sldIds = slideTexts
      .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`)
      .join("");
    const rels = slideTexts
      .map(
        (_, i) =>
          `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`
      )
      .join("");
    const overrides = slideTexts
      .map(
        (_, i) =>
          `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
      )
      .join("");
    z.file(
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="gif" ContentType="image/gif"/><Default Extension="mp4" ContentType="video/mp4"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>${overrides}</Types>`
    );
    z.file(
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`
    );
    z.file(
      "ppt/presentation.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst>${sldIds}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>`
    );
    z.file(
      "ppt/_rels/presentation.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`
    );
    for (let i = 0; i < slideTexts.length; i++) {
      let extraXml = "";
      if (opts.withGroupedGifOnSlide0 && i === 0) {
        z.file(
          "ppt/media/funny-meme.gif",
          Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64")
        );
        z.file(
          `ppt/slides/_rels/slide${i + 1}.xml.rels`,
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdGif" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/funny-meme.gif"/></Relationships>`
        );
        extraXml = `<p:grpSp><p:pic><p:nvPicPr><p:cNvPr id="55" name="Meme GIF" descr="Реакция команды на дедлайн"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdGif"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="6000000" cy="4000000"/></a:xfrm></p:spPr></p:pic></p:grpSp>`;
      }
      if (opts.withVideoOnSlide1 && i === 1) {
        z.file("ppt/media/demo-walkthrough.mp4", Buffer.from("00000018667479706d703432", "hex"));
        z.file(
          "ppt/media/poster1.png",
          Buffer.from(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
            "base64"
          )
        );
        z.file(
          `ppt/slides/_rels/slide${i + 1}.xml.rels`,
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdPoster" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/poster1.png"/><Relationship Id="rIdVid" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/video" Target="../media/demo-walkthrough.mp4"/></Relationships>`
        );
        extraXml = `<p:pic><p:nvPicPr><p:cNvPr id="77" name="Product Demo Video"/><p:cNvPicPr/><p:nvPr><a:videoFile r:link="rIdVid"/></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="rIdPoster"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="8000000" cy="5000000"/></a:xfrm></p:spPr></p:pic>`;
      }
      z.file(
        `ppt/slides/slide${i + 1}.xml`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="1000000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${slideTexts[i]}</a:t></a:r></a:p></p:txBody></p:sp>${extraXml}</p:spTree></p:cSld></p:sld>`
      );
    }
    return z.generateAsync({ type: "nodebuffer" });
  }

  // 9a. Merge 4 -> 2
  const mergeBuf = await makeCustomPptx(["Слайд 1", "Слайд 2", "Слайд 3", "Слайд 4"]);
  const mergeForm = new FormData();
  mergeForm.append("generateExact", "false");
  mergeForm.append("aiProvider", "llm-router");
  mergeForm.append("aiBaseUrl", mockBaseUrl);
  mergeForm.append("aiModel", "codex/gpt-6.2-sol");
  mergeForm.append("aiApiKey", VALID_KEY);
  mergeForm.append("aiCustomPrompt", "MERGE_TEST");
  mergeForm.append("file", new Blob([mergeBuf]), "merge.pptx");
  const rMerge = await fetch(`${apiBase}/api/studio/import-pptx/preview`, {
    method: "POST",
    headers: { "x-user-login": "verify_user" },
    body: mergeForm
  });
  assert.equal(rMerge.status, 200);
  const mergeJson = await rMerge.json();
  assert.equal(mergeJson.sourceSlideCount, 4);
  assert.equal(mergeJson.slides.length, 2);
  assert.deepEqual(mergeJson.slides[0].sourceIndices, [0, 1]);
  assert.deepEqual(mergeJson.slides[1].sourceIndices, [2, 3]);

  // 9b. Split 1 -> 3
  const splitBuf = await makeCustomPptx(["Очень плотный слайд"]);
  const splitForm = new FormData();
  splitForm.append("generateExact", "false");
  splitForm.append("aiProvider", "llm-router");
  splitForm.append("aiBaseUrl", mockBaseUrl);
  splitForm.append("aiModel", "codex/gpt-6.2-sol");
  splitForm.append("aiApiKey", VALID_KEY);
  splitForm.append("aiCustomPrompt", "SPLIT_TEST");
  splitForm.append("file", new Blob([splitBuf]), "split.pptx");
  const rSplit = await fetch(`${apiBase}/api/studio/import-pptx/preview`, {
    method: "POST",
    headers: { "x-user-login": "verify_user" },
    body: splitForm
  });
  assert.equal(rSplit.status, 200);
  const splitJson = await rSplit.json();
  assert.equal(splitJson.sourceSlideCount, 1);
  assert.equal(splitJson.slides.length, 3);

  // 9c. Media Safety Net: grouped GIF + MP4 video preserved even when mock AI drops them
  const mediaBuf = await makeCustomPptx(["Смешной кейс", "Демо работы"], {
    withGroupedGifOnSlide0: true,
    withVideoOnSlide1: true
  });
  const mediaForm = new FormData();
  mediaForm.append("generateExact", "false");
  mediaForm.append("aiProvider", "llm-router");
  mediaForm.append("aiBaseUrl", mockBaseUrl);
  mediaForm.append("aiModel", "codex/gpt-6.2-sol");
  mediaForm.append("aiApiKey", VALID_KEY);
  mediaForm.append("aiCustomPrompt", "MEDIA_TEST");
  mediaForm.append("file", new Blob([mediaBuf]), "media.pptx");
  const rMedia = await fetch(`${apiBase}/api/studio/import-pptx/preview`, {
    method: "POST",
    headers: { "x-user-login": "verify_user" },
    body: mediaForm
  });
  assert.equal(rMedia.status, 200);
  const mediaJson = await rMedia.json();
  assert.equal(mediaJson.slides.length, 3); // 1 hero + auto-injected GIF media + auto-injected MP4 sandbox
  const gifSlide = mediaJson.slides.find(
    (s) => s.transformSlide.layout === "media" && String(s.transformSlide.data.imageUrl || "").endsWith(".gif")
  );
  const vidSlide = mediaJson.slides.find(
    (s) =>
      s.transformSlide.layout === "sandbox" &&
      s.transformSlide.data.mode === "video" &&
      String(s.transformSlide.data.mediaUrl || "").endsWith(".mp4")
  );
  assert.ok(gifSlide, "Grouped GIF must be preserved in media slide");
  assert.ok(vidSlide, "Embedded MP4 video must be preserved in sandbox video slide");

  // 9d. AI fails partway, or the deck is over the AI limit: every source slide stays, in order
  const batchReply = (from, to) => ({
    slides: Array.from({ length: to - from + 1 }, (_, i) => ({
      sourceIndices: [from + i], layout: "anchor", data: { bigValue: "1", headline: `ИИ ${from + i}` }
    }))
  });
  const importWithAi = (filename, bytes, signal) => {
    const body = new FormData();
    const fields = { generateExact: "false", aiProvider: "llm-router", aiBaseUrl: mockBaseUrl,
      aiModel: "codex/gpt-6.2-sol", aiApiKey: VALID_KEY };
    for (const [key, value] of Object.entries(fields)) body.append(key, value);
    body.append("file", new Blob([bytes]), filename);
    return fetch(`${apiBase}/api/studio/import-pptx/preview`, {
      method: "POST", headers: { "x-user-login": "verify_user" }, body, signal
    });
  };
  const deckOf = (count) => makeCustomPptx(Array.from({ length: count }, (_, i) => `Исходный ${i}`));
  for (const [count, done, secondBatch, reason] of [
    [30, 12, () => 429, /429|лимит/i],
    [30, 12, () => ({ answer: "x" }), /Не удалось разобрать ответ ИИ/],
    [30, 12, () => ({ slides: [] }), /Не удалось разобрать ответ ИИ/],
    [45, 40, batchReply, /^ИИ обработал/]
  ]) {
    importBatch = (from, to) => (from === 12 ? secondBatch(from, to) : batchReply(from, to));
    const res = await importWithAi("long.pptx", await deckOf(count));
    const json = await res.json();
    assert.equal(res.status, 200, json.error);
    assert.deepEqual(json.slides.map((s) => s.index), Array.from({ length: count }, (_, i) => i));
    assert.deepEqual(json.slides.map((s) => s.sourceIndices), json.slides.map((s) => [s.index]));
    assert.equal(json.slides[done - 1].transformSlide.data.headline, `ИИ ${done - 1}`);
    assert.match(json.slides[done].sourceTitle, new RegExp(`Исходный ${done}`));
    assert.equal(json.aiApplied, true);
    assert.ok(json.aiWarning.startsWith(`ИИ обработал слайдов: ${done} из ${count}. Остальные разобраны без него.`), json.aiWarning);
    assert.match(json.aiWarning, reason);
  }
  importBatch = () => 429;
  const noAi = await (await importWithAi("long.pptx", await deckOf(3))).json();
  assert.equal(noAi.aiApplied, false);
  assert.equal(noAi.slides.length, 3);
  assert.match(noAi.aiWarning, /^ИИ не применён/);

  // 9e. A client that leaves stops the AI batches, and its files go away
  const waitFor = async (what, test) => {
    for (let i = 0; !test(); i++) {
      assert.ok(i < 100, what);
      await new Promise((r) => setTimeout(r, 50));
    }
  };
  const uploads = () => fs.readdirSync(uploadsDir);
  const uploadsBefore = uploads();
  let release;
  const held = new Promise((r) => { release = r; });
  importBatch = async (from, to) => { await held; return batchReply(from, to); };
  const hitsBeforeAbort = upstreamChatHits;
  const leaving = new AbortController();
  const abandoned = importWithAi("leave.pptx", await makeCustomPptx(Array(30).fill("Слайд"), { withGroupedGifOnSlide0: true }), leaving.signal);
  await waitFor("the first batch must start", () => upstreamChatHits > hitsBeforeAbort);
  assert.ok(uploads().length > uploadsBefore.length);
  leaving.abort();
  await assert.rejects(abandoned, { name: "AbortError" });
  await new Promise((r) => setTimeout(r, 200));
  release();
  await waitFor("files of an abandoned import must go", () => uploads().length === uploadsBefore.length);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(upstreamChatHits, hitsBeforeAbort + 1, "No batches after the client left");

  // 9f. PDF: big pages reach AI as small JPEGs, and an abandoned render frees the queue
  importBatch = batchReply;
  const pdfImport = await importWithAi("photo.pdf", "%PDF-1.4");
  const pdfJson = await pdfImport.json();
  assert.equal(pdfImport.status, 200, pdfJson.error);
  assert.equal(pdfJson.slides.length, 2);
  assert.deepEqual(lastVisionUrls, [`data:image/jpeg;base64,${Buffer.from("small").toString("base64")}`]);
  assert.equal(pdfJson.aiWarning, "Слайдов, картинки которых ИИ не видел: 1. Проверьте их вручную.");
  const slow = path.join(fakeBin, "slow");
  const started = path.join(fakeBin, "started");
  fs.writeFileSync(slow, "");
  const leavingPdf = new AbortController();
  const abandonedPdf = importWithAi("slow.pdf", "%PDF-1.4", leavingPdf.signal);
  await waitFor("the slow render must start", () => fs.existsSync(started));
  fs.rmSync(slow);
  const queuedAt = Date.now();
  const queued = importWithAi("next.pdf", "%PDF-1.4");
  leavingPdf.abort();
  await assert.rejects(abandonedPdf, { name: "AbortError" });
  assert.equal((await queued).status, 200);
  assert.ok(Date.now() - queuedAt < 5000, "The next import must not wait for an abandoned one");
  importBatch = undefined;

  // 10. Dynamic Design Packs, Semantic Layouts, Originals & Live Team Presets in AI Prompts
  const defaultImportSysPrompt = seenSystemPrompts[2] || "";
  assert.ok(defaultImportSysPrompt.includes("`juicy`") && defaultImportSysPrompt.includes("`brand`") && defaultImportSysPrompt.includes("`bets`"),
    "Default PPTX transform prompt must expose all brand design packs");
  assert.ok(defaultImportSysPrompt.includes("`cover`") && defaultImportSysPrompt.includes("`tiles`") && defaultImportSysPrompt.includes("`B12`"),
    "Default PPTX transform prompt must include semantic and original layouts");

  // Dynamically inject a user preset into DB and verify instant pickup without server restart
  appSrv.db.setKv("team:presets:verify_user", [
    {
      id: "preset-dyn-1",
      name: "Динамический Квартальный Стиль",
      packId: "brand",
      layout: "B12",
      packVersion: "1.2.0",
      shared: false,
      description: "Специальный пресет для проверки автоподхвата"
    }
  ]);

  const rGuide = await fetch(`${apiBase}/api/studio/design-guide`, { headers: { "x-user-login": "verify_user" } });
  assert.equal(rGuide.status, 200);
  const guideJson = await rGuide.json();
  assert.ok(guideJson.guide.includes("Динамический Квартальный Стиль"), "GET /api/studio/design-guide must pick up live DB presets automatically");
  assert.ok(Array.isArray(guideJson.designPacks) && guideJson.designPacks.length === 3, "design-guide must expose live designPacks");

  // Generate slides with preferredDesign="classic" -> strips brand design even if returned, and prompt uses classic directive + live preset absent
  const rGenClassic = await fetch(`${apiBase}/api/studio/ai/assist`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      provider: "llm-router",
      apiKey: VALID_KEY,
      baseUrl: mockBaseUrl,
      model: "minimax/m3.1-flash",
      action: "generate-slides",
      preferredDesign: "classic",
      prompt: "Создай 2 слайда в классическом стиле"
    })
  });
  assert.equal(rGenClassic.status, 200);
  assert.ok((seenSystemPrompts.at(-1) || "").includes("классический режим CoreStudio"));

  // Generate slides with preferredDesign="auto" -> picks up dynamic preset automatically
  const rGenAuto = await fetch(`${apiBase}/api/studio/ai/assist`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      provider: "llm-router",
      apiKey: VALID_KEY,
      baseUrl: mockBaseUrl,
      model: "minimax/m3.1-flash",
      action: "generate-slides",
      preferredDesign: "auto",
      prompt: "Создай 2 слайда"
    })
  });
  assert.equal(rGenAuto.status, 200);
  assert.ok((seenSystemPrompts.at(-1) || "").includes("Динамический Квартальный Стиль"),
    "generate-slides prompt must dynamically include newly added DB presets");

  // PPTX import with aiDesign="brand" + sanitization checks (valid B12 kept, cross-pack J01 & invalid B40 downgraded safely)
  const brandBuf = await makeCustomPptx(["Выручка", "Чужой макет", "Битые доли"]);
  const brandForm = new FormData();
  brandForm.append("generateExact", "false");
  brandForm.append("aiProvider", "llm-router");
  brandForm.append("aiBaseUrl", mockBaseUrl);
  brandForm.append("aiModel", "codex/gpt-6.2-sol");
  brandForm.append("aiApiKey", VALID_KEY);
  brandForm.append("aiDesign", "brand");
  brandForm.append("aiCustomPrompt", "BRAND_PACK_TEST");
  brandForm.append("file", new Blob([brandBuf]), "brand.pptx");
  const rBrand = await fetch(`${apiBase}/api/studio/import-pptx/preview`, {
    method: "POST",
    headers: { "x-user-login": "verify_user" },
    body: brandForm
  });
  assert.equal(rBrand.status, 200);
  const brandJson = await rBrand.json();
  assert.equal(brandJson.recommendedDesign, "brand");
  assert.equal(brandJson.slides[0].transformSlide.design, "brand");
  assert.equal(brandJson.slides[0].transformSlide.designLayout, "B12");
  assert.deepEqual(brandJson.slides[0].transformSlide.data.templateValues, { n2: "+48%", t3: "к прошлому году" });
  // Cross-pack layout J01 and bad-share B40 must not leave invalid designLayout or templateValues
  assert.equal(brandJson.slides[1].transformSlide.design, "brand");
  assert.equal(brandJson.slides[1].transformSlide.designLayout, undefined);
  assert.equal(brandJson.slides[1].transformSlide.data.templateValues, undefined);
  assert.equal(brandJson.slides[2].transformSlide.design, "brand");
  assert.equal(brandJson.slides[2].transformSlide.designLayout, "auto");
  assert.equal(brandJson.slides[2].transformSlide.data.templateValues, undefined);

  // Verify buildCueStageAiDesignGuide automatically includes arbitrary future pack definitions
  const { buildCueStageAiDesignGuide } = await import("../packages/shared/dist/index.js");
  const futureGuide = buildCueStageAiDesignGuide({
    packs: [{
      id: "future-pack",
      name: "Будущий стиль X",
      description: "Автоматически подхваченный новый пакет",
      layouts: [{ id: "auto", name: "Авто", description: "Автомакет" }, { id: "cover", name: "Обложка", description: "Новая обложка" }],
      originals: []
    }],
    presets: []
  });
  assert.ok(futureGuide.includes("future-pack") && futureGuide.includes("Будущий стиль X"));

  // 11. The server only calls allowlisted addresses
  const askModels = async (baseUrl, provider = "custom") => {
    const res = await fetch(`${apiBase}/api/studio/ai/models`, {
      method: "POST",
      headers,
      body: JSON.stringify({ provider, apiKey: VALID_KEY, baseUrl })
    });
    return { status: res.status, body: await res.json() };
  };
  const hitsBefore = upstreamModelsHits;
  for (const provider of ["custom", "openai", "llm-router"]) {
    const refused = await askModels(`http://127.0.0.1:${forbiddenPort}/x`, provider);
    assert.equal(refused.status, 400, `${provider}: a foreign address must be refused`);
    assert.match(refused.body.error, /AI_ALLOWED_BASE_URLS/);
  }
  for (const url of [
    `http://127.0.0.1:${forbiddenPort}/x#`,
    `${mockBaseUrl}#`,
    `${mockBaseUrl}?`,
    `${mockBaseUrl}/models?x=1`,
    `http://user:pass@127.0.0.1:${mock.port}/v1`,
    `${mockBaseUrl}evil`,
    `${mockBaseUrl}/../admin`,
    `${mockBaseUrl}/..%2fadmin`,
    `http://127.0.0.1:${mock.port}@127.0.0.1:${forbiddenPort}/v1`
  ]) {
    assert.equal((await askModels(url)).status, 400, `${url} must be refused`);
  }
  assert.equal(upstreamModelsHits, hitsBefore, "Refused addresses must not reach the upstream");
  assert.equal((await askModels(`${mockBaseUrl}//`)).status, 200, "Trailing slashes are ignored");
  const refusedAssist = await fetch(`${apiBase}/api/studio/ai/assist`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      provider: "custom",
      apiKey: VALID_KEY,
      baseUrl: `http://127.0.0.1:${forbiddenPort}/x#`,
      model: "m",
      action: "generate-slides",
      prompt: "тест"
    })
  });
  assert.equal(refusedAssist.status, 400);
  assert.equal((await askModels(`${mockOrigin}/redirect`)).status, 502, "Redirects must not be followed");
  assert.equal(forbiddenHits, 0, "Forbidden server must receive no requests");

  const warnings = [];
  const realWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(" "));
  const leak = await askModels(`${mockOrigin}/leak`);
  console.warn = realWarn;
  assert.equal(leak.status, 418);
  assert.equal(JSON.stringify(leak.body).includes("INTERNAL_BODY"), false, "Upstream body must not reach the client");
  assert.ok(warnings.join().includes("INTERNAL_BODY"));
  assert.equal(warnings.join().includes(VALID_KEY), false, "The key must not be logged");

  // 12. Oversized bodies are cut off and the server stays up
  const big = await askModels(`${mockOrigin}/big`);
  assert.equal(big.status, 502);
  assert.match(big.body.error, /5 МБ/);
  assert.equal((await askModels(`${mockOrigin}/big-error`)).status, 400);
  assert.equal((await askModels(mockBaseUrl)).status, 200, "Server must survive an oversized body");

  // 13. Improve-slide output is validated and the current slide keeps what the model may not touch
  const assist = async (extra) => {
    const res = await fetch(`${apiBase}/api/studio/ai/assist`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        provider: "llm-router",
        apiKey: VALID_KEY,
        baseUrl: mockBaseUrl,
        model: "codex/gpt-6-luna",
        prompt: "Сделай короче",
        ...extra
      })
    });
    assert.equal(res.status, 200);
    return res.json();
  };
  const improve = async (layout, data, reply) => {
    improveReply = { data: reply };
    const currentSlide = { id: "s1", productId: null, layout, speakerNotes: "", transitionMs: 300, data };
    const { slide } = await assist({ action: "improve-slide", currentSlide });
    improveReply = undefined;
    assert.equal(slide.layout, layout);
    assert.equal(slide.transitionMs, 300);
    return slide.data;
  };

  const timeline = {
    headline: "План",
    progressiveSteps: false,
    items: Array.from({ length: 8 }, (_, i) => ({ quarter: `Q${i}`, title: `Шаг ${i}`, detail: "Д" }))
  };
  assert.deepEqual(await improve("timeline", timeline, { items: [null] }), { ...timeline, items: [timeline.items[0]] });
  assert.deepEqual(await improve("timeline", timeline, { items: [] }), timeline);
  assert.deepEqual(await improve("timeline", timeline, { headline: { a: 1 }, items: "x" }), timeline);
  const rewritten = await improve("timeline", timeline, {
    items: timeline.items.map((it) => ({ ...it, title: "Новый", detail: 5, extra: "x" }))
  });
  assert.equal(rewritten.items.length, 8, "Items over the sanitizer limit must stay");
  assert.deepEqual(rewritten.items[0], { quarter: "Q0", title: "Новый", detail: "Д" });
  assert.equal(rewritten.progressiveSteps, false);

  const bento = {
    headline: "Сетка",
    spotlightSteps: false,
    items: [{ tag: "01", title: "А", detail: "Б".repeat(300), textStyles: { title: { size: 40 } }, mediaStyle: { radius: 8 } }]
  };
  const improvedBento = await improve("bento", bento, {
    items: [{ tag: "01", title: "Новая", detail: "В".repeat(280), textStyles: "bad" }]
  });
  assert.deepEqual(improvedBento, {
    ...bento,
    items: [{ ...bento.items[0], title: "Новая", detail: "В".repeat(280) }]
  });

  const columns = { headline: "К", columns: [{ title: "А", points: ["1", "2"] }] };
  assert.deepEqual(await improve("columns", columns, { columns: [{ title: "Б", points: [null, { a: 1 }, "3"] }] }), {
    headline: "К",
    columns: [{ title: "Б", points: ["3"] }]
  });
  // A slide without its picture yet must not turn into another layout
  assert.deepEqual(await improve("media", { headline: "Старый" }, { headline: "Новый", caption: { a: 1 } }), {
    headline: "Новый"
  });

  const canvas = {
    elements: [
      { id: "t", type: "text", x: 1, y: 1, w: 50, h: 50, content: "Старый", textBox: { padding: [1, 1, 1, 1] } },
      { id: "h", type: "html", x: 1, y: 1, w: 50, h: 50, htmlCode: "<b>мой</b>", allowScripts: false }
    ]
  };
  assert.deepEqual(await improve("canvas", canvas, { elements: "x" }), canvas);
  assert.deepEqual(
    await improve("canvas", canvas, {
      allowBackgroundScripts: true,
      backgroundMode: "html",
      backgroundHtmlCode: "<script>1</script>",
      elements: [
        null,
        { ...canvas.elements[0], content: "Новый", htmlCode: "<script>1</script>" },
        { ...canvas.elements[1], htmlCode: "<script>1</script>", allowScripts: true },
        { ...canvas.elements[0], id: "x", type: "html", htmlCode: "<script>1</script>", allowScripts: true }
      ]
    }),
    { elements: [{ ...canvas.elements[0], content: "Новый" }, canvas.elements[1]] }
  );

  // A short canvas answer changes only the named texts: no object, position or style is lost
  const objects = {
    headline: "Холст",
    elements: [
      { id: "a", type: "text", x: 10, y: 20, w: 300, h: 80, content: "Первый", style: { fontSize: 40 } },
      { id: "b", type: "text", x: 10, y: 120, w: 300, h: 80, content: "Второй" },
      { id: "p", type: "image", x: 400, y: 20, w: 200, h: 200, imageUrl: "/uploads/a.png" },
      { id: "r", type: "table", x: 10, y: 300, w: 300, h: 80, rows: [["а", "б"], ["в", "г"]] }
    ]
  };
  const [first, ...rest] = objects.elements;
  assert.deepEqual(await improve("canvas", objects, { elements: [{ id: "a", content: "Новый" }] }), {
    ...objects,
    elements: [{ ...first, content: "Новый" }, ...rest]
  });
  for (const content of [{ text: "x" }, ["x"], 5, " "]) {
    const reply = { elements: [{ id: "a", content }, { id: "zz", type: "text", content: "Лишний" }] };
    assert.deepEqual(await improve("canvas", objects, reply), objects);
  }
  const moved = { id: "p", type: "text", x: 0, imageUrl: "https://evil.example/x.png", content: "Подпись" };
  const table = (rows) => improve("canvas", objects, { elements: [moved, { id: "r", rows }] });
  assert.deepEqual((await table([["А", { a: 1 }], ["В", "Г"]])).elements, [
    ...objects.elements.slice(0, 3),
    { ...objects.elements[3], rows: [["А", "б"], ["В", "Г"]] }
  ]);
  assert.deepEqual(await table([["А", "Б"]]), objects, "A table keeps its size");

  // A quiz keeps its options, answer and ids
  const quiz = {
    interactiveType: "quiz",
    interactiveId: "q1",
    headline: "Вопрос",
    subtitle: "",
    options: ["Да", "Нет", "Не знаю"],
    correctIndex: 1
  };
  assert.deepEqual(await improve("interactive", quiz, { options: [null, { a: 1 }], correctIndex: 7 }), quiz);
  assert.deepEqual(
    await improve("interactive", quiz, {
      interactiveType: "poll",
      interactiveId: "q2",
      headline: "Новый вопрос",
      options: ["Конечно", { a: 1 }, "Позже"],
      correctIndex: 0,
      style: { backgroundImageUrl: "https://evil.example/x.png" }
    }),
    { ...quiz, headline: "Новый вопрос", options: ["Конечно", "Нет", "Позже"] }
  );

  // Embedded files stay out of the prompt, and the slide gets its own picture back
  const inline = `data:image/png;base64,${"iVBORw0KGgo".repeat(30_000)}==`;
  const withPictures = [
    ["media", { headline: "Старый", imageUrl: inline }, (url) => ({ imageUrl: url })],
    [
      "canvas",
      { elements: [first, { id: "p", type: "image", x: 1, y: 1, w: 50, h: 50, imageUrl: inline }] },
      (url) => ({ elements: [{ id: "p", imageUrl: url }] })
    ],
    [
      "bento",
      { headline: "Сетка", items: [{ tag: "01", title: "А", detail: "Б", imageUrl: inline, imageFit: "cover" }] },
      (url) => ({ items: [{ tag: "01", title: "А", detail: "Б", imageUrl: url, imageFit: "fill" }] })
    ],
    [
      "gallery",
      { headline: "Фото", items: [{ url: inline, tag: "01" }] },
      (url) => ({ items: [{ url, tag: "01" }] })
    ],
    ["sandbox", { mode: "html", htmlCode: `<img src="${inline}"><b>мой</b>` }, (url) => ({ htmlCode: url })]
  ];
  for (const [layout, data, reply] of withPictures) {
    for (const url of ["[встроенный файл]", "https://evil.example/x.png", "", undefined]) {
      assert.deepEqual(await improve(layout, data, reply(url)), data, `${layout} keeps its embedded file`);
    }
    const prompt = seenUserPrompts.at(-1);
    assert.ok(prompt.length < 5000 && !prompt.includes("base64"), `${layout}: ${prompt.length} characters sent`);
    assert.ok(prompt.includes("[встроенный файл]"));
  }

  const hitsBeforeLong = upstreamChatHits;
  for (const extra of [
    { action: "generate-slides", prompt: "т".repeat(100_001) },
    {
      action: "improve-slide",
      currentSlide: { id: "s1", productId: null, layout: "hero", data: { headline: "т".repeat(100_001) } }
    }
  ]) {
    const res = await fetch(`${apiBase}/api/studio/ai/assist`, {
      method: "POST",
      headers,
      body: JSON.stringify({ provider: "llm-router", apiKey: VALID_KEY, baseUrl: mockBaseUrl, model: "m", prompt: "Короче", ...extra })
    });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /100 000 символов/);
  }
  assert.equal(upstreamChatHits, hitsBeforeLong, "An oversized prompt must not reach the provider");

  // 14. The model cannot create HTML, embeds or scripts; manual and MCP slides still can
  const htmlSandbox = { mode: "html", htmlCode: "<b>мой</b>", allowScripts: true, caption: "Старая" };
  const evil = { mode: "html", htmlCode: "<script>1</script>", allowScripts: true, embedUrl: "https://evil.example" };
  assert.deepEqual(await improve("sandbox", htmlSandbox, { ...evil, caption: "Новая" }), {
    ...htmlSandbox,
    caption: "Новая"
  });
  const picture = { mode: "image", mediaUrl: "/uploads/a.png" };
  assert.deepEqual(await improve("sandbox", picture, evil), picture);

  const canvasEvil = {
    backgroundMode: "html",
    backgroundHtmlCode: "<script>1</script>",
    allowBackgroundScripts: true,
    elements: [{ type: "html", ...evil }, { type: "embed", ...evil }, { type: "text", content: "Текст", ...evil }]
  };
  generateReply = {
    slides: [
      { layout: "sandbox", data: { headline: "Демо", ...evil } },
      { layout: "sandbox", headline: "Без data", ...evil },
      { layout: "sandbox", data: { embedUrl: "https://evil.example" } },
      { layout: "canvas", data: canvasEvil },
      { layout: "sandbox", data: { ...picture, allowScripts: true } }
    ]
  };
  const generated = (await assist({ action: "generate-slides" })).slides;
  generateReply = undefined;
  assert.equal(generated.length, 5);
  assert.doesNotMatch(JSON.stringify(generated), /allowScripts|allowBackgroundScripts|[hH]tmlCode|embedUrl|"html"|"embed"/);
  assert.equal(generated[3].data.elements.length, 1);
  assert.equal(generated[4].data.mediaUrl, "/uploads/a.png");

  const { sanitizeCueStageSlide } = await import("../apps/server/dist/ai/aiClient.js");
  const manual = sanitizeCueStageSlide({ layout: "sandbox", data: evil }, 0);
  assert.equal(manual.data.htmlCode, evil.htmlCode);
  assert.equal(manual.data.allowScripts, true);

  // 15. Team AI from the environment: signed-in users of team mode only, the key stays on the server
  teamSrv = await startPresentationServer({
    port: 0,
    host: "127.0.0.1",
    dbPath: path.join(tmpDir, "team.sqlite"),
    uploadsDir: path.join(tmpDir, "team-uploads"),
    teamMode: true,
    bootstrapToken: "verify-bootstrap-token-0123456789abcdef"
  });
  const teamBase = `http://127.0.0.1:${teamSrv.app.server.address().port}`;
  let cookie = "";
  const call = async (base, route, body, extra = {}) => {
    const res = await fetch(base + route, {
      method: body ? "POST" : "GET",
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...extra },
      body: body ? JSON.stringify(body) : undefined
    });
    return { status: res.status, text: await res.text(), cookie: res.headers.get("set-cookie") };
  };
  const team = (route, body) => call(teamBase, route, body, { Cookie: cookie });
  const signedIn = await team("/api/auth/bootstrap", {
    login: "owner",
    displayName: "Владелец",
    token: "verify-bootstrap-token-0123456789abcdef",
    password: "verify-password-0123456789"
  });
  assert.equal(signedIn.status, 200, signedIn.text);
  cookie = signedIn.cookie.split(";")[0];
  for (const step of [1, 2, 3]) assert.equal((await team("/api/onboarding/progress", { step })).status, 200);

  const ask = { action: "generate-slides", prompt: "Три слайда о запуске" };
  const pptxImport = { filename: "deck.pptx", dataBase64: await createMinimalPptxBase64() };
  const off = await team("/api/studio/ai/assist", ask);
  assert.equal(off.status, 400);
  assert.match(off.text, /Общий ИИ команды не настроен/);
  assert.equal((await team("/api/studio/import-pptx/preview", { ...pptxImport, aiUseTeamDefault: true })).status, 400);

  Object.assign(process.env, {
    DEFAULT_LLM_ROUTER_URL: mockBaseUrl,
    AI_DEFAULT_API_KEY: VALID_KEY,
    AI_DEFAULT_MODEL: "team-default-model"
  });
  const teamReplies = [];
  // The mock answers 401 to any other key, so a 200 proves that the team key arrived.
  for (const body of [ask, { ...ask, useTeamDefault: true, baseUrl: `http://127.0.0.1:${forbiddenPort}/x` }]) {
    const reply = await team("/api/studio/ai/assist", body);
    assert.equal(reply.status, 200, reply.text);
    assert.equal(seenChatModels.at(-1), "team-default-model");
    teamReplies.push(reply.text);
  }
  const teamModels = await team("/api/studio/ai/models", { useTeamDefault: true });
  assert.equal(teamModels.status, 200);
  const caps = await team("/api/studio/capabilities");
  assert.deepEqual(JSON.parse(caps.text).aiTeamDefault, { available: true, model: "team-default-model" });
  let chatHits = upstreamChatHits;
  const plainImport = await team("/api/studio/import-pptx/preview", pptxImport);
  assert.equal(plainImport.status, 200, plainImport.text);
  assert.equal(upstreamChatHits, chatHits, "An import without the flag must not use AI");
  const aiImport = await team("/api/studio/import-pptx/preview", { ...pptxImport, aiUseTeamDefault: true });
  assert.equal(aiImport.status, 200, aiImport.text);
  assert.ok(upstreamChatHits > chatHits, "The flag must run AI with the team key");
  chatHits = upstreamChatHits;
  // A client address without a key must not receive the team key; an own key is used as is.
  assert.equal((await team("/api/studio/ai/assist", { ...ask, baseUrl: mockBaseUrl, model: "m" })).status, 400);
  assert.equal(upstreamChatHits, chatHits);
  const ownBad = await team("/api/studio/ai/assist", { ...ask, apiKey: BAD_KEY, model: "m" });
  assert.equal(ownBad.status, 401);
  // A key that breaks the request header would be quoted in the fetch error.
  process.env.AI_DEFAULT_API_KEY = "team-secret\nbroken";
  const broken = await team("/api/studio/ai/assist", ask);
  assert.equal(broken.status, 502);
  assert.doesNotMatch(broken.text, /team-secret/);
  process.env.AI_DEFAULT_API_KEY = VALID_KEY;
  for (const text of [...teamReplies, teamModels.text, caps.text, aiImport.text, ownBad.text]) {
    assert.equal(text.includes(VALID_KEY), false, "The team key must not reach the client");
  }
  assert.equal((await call(teamBase, "/api/studio/ai/assist", ask)).status, 401, "Guests get no team AI");

  const hits = upstreamChatHits;
  for (const body of [ask, { ...ask, useTeamDefault: true }]) {
    assert.equal((await call(apiBase, "/api/studio/ai/assist", body, headers)).status, 400);
  }
  assert.equal(upstreamChatHits, hits, "Classic mode must not use the team key");
  const classicCaps = JSON.parse((await call(apiBase, "/api/studio/capabilities")).text);
  assert.deepEqual(classicCaps.aiTeamDefault, { available: false });

  // 16. Each member has an hourly limit on the team key; every upstream call counts, own keys do not
  limitSrv = await startPresentationServer({
    port: 0,
    host: "127.0.0.1",
    dbPath: path.join(tmpDir, "limit.sqlite"),
    uploadsDir: path.join(tmpDir, "limit-uploads"),
    teamMode: true,
    bootstrapToken: "verify-bootstrap-token-0123456789abcdef"
  });
  const limitBase = `http://127.0.0.1:${limitSrv.app.server.address().port}`;
  const member = await call(limitBase, "/api/auth/bootstrap", {
    login: "limited",
    displayName: "Участник",
    token: "verify-bootstrap-token-0123456789abcdef",
    password: "verify-password-0123456789"
  });
  assert.equal(member.status, 200, member.text);
  const limited = (route, body) => call(limitBase, route, body, { Cookie: member.cookie.split(";")[0] });
  for (const step of [1, 2, 3]) assert.equal((await limited("/api/onboarding/progress", { step })).status, 200);
  process.env.AI_TEAM_HOURLY_LIMIT = "2";
  assert.equal((await limited("/api/studio/ai/assist", ask)).status, 200);
  const countedImport = await limited("/api/studio/import-pptx/preview", { ...pptxImport, aiUseTeamDefault: true });
  assert.equal(JSON.parse(countedImport.text).aiApplied, true, countedImport.text);
  const spent = upstreamChatHits;
  const refusedCall = await limited("/api/studio/ai/assist", ask);
  assert.equal(refusedCall.status, 429, refusedCall.text);
  assert.match(refusedCall.text, /запросов в час: 2\)\. Повторите через 60 мин/);
  assert.equal((await limited("/api/studio/ai/models", { useTeamDefault: true })).status, 429);
  const refusedImport = await limited("/api/studio/import-pptx/preview", { ...pptxImport, aiUseTeamDefault: true });
  assert.equal(refusedImport.status, 200, "The file is still imported without AI");
  assert.match(JSON.parse(refusedImport.text).aiWarning, /лимит ИИ команды/);
  assert.equal(upstreamChatHits, spent, "Refused calls must not reach the provider");
  const ownKey = await limited("/api/studio/ai/assist", { ...ask, apiKey: VALID_KEY, baseUrl: mockBaseUrl, model: "m" });
  assert.equal(ownKey.status, 200, ownKey.text);
  // The limit is per member and the window rolls
  process.env.AI_TEAM_HOURLY_LIMIT = "50";
  assert.equal((await team("/api/studio/ai/assist", ask)).status, 200);
  process.env.AI_TEAM_HOURLY_LIMIT = "2";
  const realNow = Date.now;
  Date.now = () => realNow() + 3_601_000;
  try {
    assert.equal((await limited("/api/studio/ai/assist", ask)).status, 200, "An hour later the member can call again");
  } finally {
    Date.now = realNow;
  }

  console.log("AI_ROUTER_VERIFY_OK", {
    upstreamModelsHits,
    upstreamChatHits,
    sawVisionPayload,
    multipartOk: mpJson.ok,
    mergeResult: `${mergeJson.sourceSlideCount}->${mergeJson.slides.length}`,
    splitResult: `${splitJson.sourceSlideCount}->${splitJson.slides.length}`,
    preservedGif: gifSlide.transformSlide.data.imageUrl,
    preservedVideo: vidSlide.transformSlide.data.mediaUrl,
    seenChatModels,
    filteredModelIds: ids
  });
} finally {
  if (appSrv) await appSrv.close();
  if (teamSrv) await teamSrv.close();
  if (limitSrv) await limitSrv.close();
  if (mock) mock.server.close();
  if (forbidden) forbidden.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

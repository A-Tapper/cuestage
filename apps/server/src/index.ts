import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { Server } from "socket.io";
import {
  MOOD_THEMES,
  MOOD_THEME_LIST,
  PRESENTATION_CONFIG,
  SLIDE_ARCHETYPES,
  buildDesignGuideMarkdown,
  type AiProviderType,
  type BgStyle,
  type ClientToServerEvents,
  type CurtainConfig,
  type PresentationConfig,
  type Product,
  type ProductUpdatePayload,
  type PublicPresentationConfig,
  type ServerToClientEvents,
  type Slide,
  type StudioSavePayload,
  type ThemeId
} from "@annual/shared";
import {
  AiRequestError,
  assistSlidesWithAi,
  getDefaultLlmRouterUrl,
  listAvailableModels,
  sanitizeCueStageSlide
} from "./ai/aiClient.js";
import { createDatabase } from "./db/database.js";
import { detectExactCapabilities, parseUploadedPresentation } from "./import/pptxImporter.js";
import { InteractiveEngine } from "./interactive/engine.js";
import { attachSocketGateway } from "./realtime/socketGateway.js";
import { BroadcastManager } from "./state/broadcastManager.js";
import { DeckStore, normalizeLogin } from "./state/deckStore.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_PATH = path.resolve(__dirname, "../../../data/presentation.sqlite");
const DEFAULT_UPLOADS_DIR = path.resolve(__dirname, "../../../data/uploads");
const WEB_DIST_DIR = path.resolve(__dirname, "../../web/dist");

const ALLOWED_MEDIA_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm"
};

const EXT_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".m4v": "video/mp4"
};

export interface ServerOptions {
  port?: number;
  host?: string;
  dbPath?: string;
  uploadsDir?: string;
  directorPin?: string;
}

function escapeCsvCell(value: string | number | boolean | null): string {
  const s = value === null || value === undefined ? "" : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

export async function startPresentationServer(options: ServerOptions = {}) {
  const port = options.port ?? Number(process.env.PORT ?? 3001);
  const host = options.host ?? process.env.HOST ?? "0.0.0.0";
  const dbPath = options.dbPath ?? process.env.DB_PATH ?? DEFAULT_DB_PATH;
  const uploadsDir = options.uploadsDir ?? process.env.UPLOADS_DIR ?? DEFAULT_UPLOADS_DIR;
  const directorPin = options.directorPin ?? process.env.DIRECTOR_PIN ?? PRESENTATION_CONFIG.directorPin;

  fs.mkdirSync(uploadsDir, { recursive: true });

  const db = createDatabase(dbPath);
  const deckStore = new DeckStore(db);
  const broadcastManager = new BroadcastManager(db, deckStore);
  const getLegacyRoom = () => broadcastManager.getOrCreateRoom(deckStore.getActiveDeckId())!;

  const app = Fastify({ logger: false, bodyLimit: 65 * 1024 * 1024 });
  await app.register(cors, { origin: true });
  await app.register(multipart, {
    limits: {
      fileSize: 200 * 1024 * 1024,
      files: 1,
      fields: 20,
      fieldSize: 256 * 1024
    }
  });

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(app.server, {
    cors: { origin: true, credentials: true },
    pingInterval: 25000,
    pingTimeout: 20000,
    perMessageDeflate: false
  });

  const { dispose: disposeGateway, broadcastDeckAndSnapshot } = attachSocketGateway(
    io,
    deckStore,
    directorPin,
    broadcastManager
  );

  const getRequestBaseUrl = (req: { headers: Record<string, unknown>; protocol?: string }): string => {
    if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, "");
    const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
    return host ? `${proto}://${host}` : `http://localhost:${port}`;
  };

  const buildInteractiveCsv = (engine: InteractiveEngine): string => {
    const bundle = engine.getExportBundle();
    const lines: string[] = [];
    lines.push("Тип,Раздел,Автор/Вариант,Текст/Вопрос,Голоса/Очки,Статус");
    for (const poll of bundle.polls) {
      for (const opt of poll.options) {
        lines.push(
          [
            escapeCsvCell("Опрос"),
            escapeCsvCell(poll.id),
            escapeCsvCell(opt.label),
            escapeCsvCell(poll.question),
            escapeCsvCell(opt.votes),
            escapeCsvCell(poll.phase)
          ].join(",")
        );
      }
    }
    for (const q of bundle.qa) {
      lines.push(
        [
          escapeCsvCell("Q&A"),
          escapeCsvCell(q.productId ?? "Общее"),
          escapeCsvCell(q.author),
          escapeCsvCell(q.text),
          escapeCsvCell(q.upvotes),
          escapeCsvCell(q.answered ? "Отвечен" : q.hidden ? "Скрыт" : "Активен")
        ].join(",")
      );
    }
    for (const entry of bundle.quiz.leaderboard) {
      lines.push(
        [
          escapeCsvCell("Квиз-рейтинг"),
          escapeCsvCell("Топ-10"),
          escapeCsvCell(entry.name),
          escapeCsvCell(`Правильных ответов: ${entry.correctCount}`),
          escapeCsvCell(entry.score),
          escapeCsvCell("Участник")
        ].join(",")
      );
    }
    return "\uFEFF" + lines.join("\r\n");
  };

  const isDirectorHeader = (pinHeader: string | string[] | undefined): boolean =>
    typeof pinHeader === "string" && pinHeader === directorPin;

  const getStudioLogin = (headerVal: string | string[] | undefined): string => {
    const raw = typeof headerVal === "string" ? headerVal : "";
    return normalizeLogin(raw);
  };

  app.get("/api/health", async () => {
    const cfg = deckStore.getConfig();
    return {
      ok: true,
      activeDeckId: deckStore.getActiveDeckId(),
      year: cfg.year,
      productsCount: cfg.products.length,
      speakersCount: cfg.speakers.length,
      slidesCount: cfg.slides.length
    };
  });

  app.get("/api/deck", async (): Promise<PublicPresentationConfig> => {
    return deckStore.getPublicConfig(process.env.PUBLIC_URL);
  });

  // Upload image or short MP4/WebM video (studio login, speaker token, or director PIN)
  app.post("/api/uploads", async (req, reply) => {
    const speakerToken = req.headers["x-speaker-token"];
    const pinHeader = req.headers["x-director-pin"];
    const userLogin = getStudioLogin(req.headers["x-user-login"]);
    const cfg = deckStore.getConfig();

    const validDirector = isDirectorHeader(pinHeader);
    const validSpeaker =
      typeof speakerToken === "string" && cfg.speakers.some((s) => s.token === speakerToken);
    const validUser = userLogin.length >= 2;

    if (!validDirector && !validSpeaker && !validUser) {
      return reply.code(401).send({ error: "Требуется логин или авторизация спикера/режиссёра" });
    }

    const body = (req.body ?? {}) as { filename?: string; mimeType?: string; dataBase64?: string };
    const mime = (body.mimeType || "").toLowerCase().trim();
    const ext = ALLOWED_MEDIA_MIME[mime];
    if (!ext) {
      return reply.code(400).send({ error: "Поддерживаются PNG, JPEG, WebP, GIF, MP4 и WebM" });
    }

    const rawBase64 = (body.dataBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!rawBase64) {
      return reply.code(400).send({ error: "Пустые данные файла" });
    }

    const buffer = Buffer.from(rawBase64, "base64");
    if (buffer.length === 0 || buffer.length > 20 * 1024 * 1024) {
      return reply.code(400).send({ error: "Размер файла должен быть до 20 МБ" });
    }

    const storedName = `${crypto.randomUUID()}.${ext}`;
    const targetPath = path.join(uploadsDir, storedName);
    await fs.promises.writeFile(targetPath, buffer);

    return {
      url: `/uploads/${storedName}`,
      size: buffer.length,
      mimeType: mime
    };
  });

  // Serve uploaded images & videos safely (supports Range for MP4/WebM playback)
  app.get<{ Params: { filename: string } }>("/uploads/:filename", async (req, reply) => {
    const safeName = path.basename(req.params.filename || "");
    if (!safeName || safeName !== req.params.filename) {
      return reply.code(400).send({ error: "Invalid filename" });
    }
    const filePath = path.join(uploadsDir, safeName);
    if (!fs.existsSync(filePath)) {
      return reply.code(404).send({ error: "Not found" });
    }

    const ext = path.extname(safeName).toLowerCase();
    const mime = EXT_TO_MIME[ext] || "application/octet-stream";
    const stat = fs.statSync(filePath);
    const range = req.headers.range;

    reply.header("Cache-Control", "public, max-age=31536000, immutable");
    reply.header("Accept-Ranges", "bytes");

    if (range) {
      const match = /^bytes=(\d+)-(\d*)$/.exec(range);
      if (match) {
        const start = Number(match[1]);
        const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
        if (start <= end && start < stat.size) {
          reply.code(206);
          reply.header("Content-Range", `bytes ${start}-${end}/${stat.size}`);
          reply.header("Content-Length", end - start + 1);
          reply.header("Content-Type", mime);
          return fs.createReadStream(filePath, { start, end });
        }
      }
    }

    reply.header("Content-Length", stat.size);
    reply.header("Content-Type", mime);
    return fs.createReadStream(filePath);
  });

  // Speaker Studio API: load own products & slides
  app.get<{ Params: { token: string } }>("/api/speaker/:token/studio", async (req, reply) => {
    const cfg = deckStore.getConfig();
    const speaker = cfg.speakers.find((s) => s.token === req.params.token);
    if (!speaker) {
      return reply.code(401).send({ error: "Недействительная ссылка спикера" });
    }

    const ownProducts = cfg.products.filter((p) => speaker.productIds.includes(p.id));
    const slidesByProduct: Record<string, typeof cfg.slides> = {};
    for (const p of ownProducts) {
      slidesByProduct[p.id] = cfg.slides.filter((s) => s.productId === p.id);
    }

    return {
      speaker,
      products: ownProducts,
      slidesByProduct,
      polls: cfg.polls,
      quizzes: cfg.quizzes
    };
  });

  // Speaker Studio API: save product slides & theme
  app.put<{ Params: { token: string; productId: string } }>(
    "/api/speaker/:token/product/:productId",
    async (req, reply) => {
      const cfg = deckStore.getConfig();
      const speaker = cfg.speakers.find((s) => s.token === req.params.token);
      if (!speaker) {
        return reply.code(401).send({ error: "Недействительная ссылка спикера" });
      }
      if (!speaker.productIds.includes(req.params.productId)) {
        return reply.code(403).send({ error: "Нет прав на редактирование чужого продукта" });
      }

      const payload = req.body as ProductUpdatePayload;
      const res = deckStore.updateProductDeck(req.params.productId, payload);
      if (!res.ok) {
        return reply.code(400).send({ error: res.message });
      }

      const legacyId = deckStore.getActiveDeckId();
      broadcastManager.syncDeckIfLoaded(legacyId);
      const publicDeck = broadcastDeckAndSnapshot(legacyId);
      return { ok: true, deck: publicDeck };
    }
  );

  // Collaborative Login-Based Studio APIs (no password required)
  app.get("/api/studio/capabilities", async () => {
    const caps = await detectExactCapabilities();
    const defaultAiRouterUrl = getDefaultLlmRouterUrl() || undefined;
    return { ...caps, defaultAiRouterUrl };
  });

  app.get("/api/studio/design-guide", async () => {
    return {
      ok: true,
      guide: buildDesignGuideMarkdown(),
      themes: MOOD_THEME_LIST.map((t) => ({
        id: t.id,
        name: t.name,
        polarity: t.polarity,
        accent: t.accent
      })),
      archetypes: SLIDE_ARCHETYPES
    };
  });

  app.get<{ Params: { deckId: string } }>("/api/decks/:deckId/public", async (req, reply) => {
    const pub = deckStore.getPublicConfigById(req.params.deckId, process.env.PUBLIC_URL);
    if (!pub) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    return pub;
  });

  app.get("/api/studio/decks", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин (минимум 2 символа)" });
    }
    const statuses = broadcastManager.listLiveStatuses();
    const decks = deckStore.listDecksForUser(login, isDirector).map((d) => {
      const st = statuses.get(d.id);
      return {
        ...d,
        broadcastLive: st?.isLive ?? false,
        broadcastAudienceCount: st?.audienceCount ?? 0
      };
    });
    return {
      login,
      activeDeckId: deckStore.getActiveDeckId(),
      decks
    };
  });

  app.get<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/version", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const info = deckStore.getDeckVersionInfo(req.params.deckId);
    if (!info) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    return { ok: true, ...info };
  });

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/save", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    const body = (req.body ?? {}) as StudioSavePayload;
    const saved = deckStore.saveStudioMerge(req.params.deckId, login, isDirector, body, process.env.PUBLIC_URL);
    if (!saved.ok) {
      return reply.code(saved.status).send({ error: saved.message });
    }
    syncActiveDeckIfMatched(req.params.deckId);
    return {
      ok: true,
      ...saved.payload,
      mergedWithRemote: saved.mergedWithRemote
    };
  });

  app.get<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/broadcast", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const info = broadcastManager.getBroadcastInfo(req.params.deckId, getRequestBaseUrl(req));
    if (!info) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    return { ok: true, broadcast: info };
  });

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/broadcast/start", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const room = broadcastManager.startBroadcast(req.params.deckId);
    if (!room) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    broadcastDeckAndSnapshot(req.params.deckId);
    const info = broadcastManager.getBroadcastInfo(req.params.deckId, getRequestBaseUrl(req));
    return { ok: true, broadcast: info };
  });

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/broadcast/stop", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const room = broadcastManager.stopBroadcast(req.params.deckId);
    if (!room) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    broadcastDeckAndSnapshot(req.params.deckId);
    const info = broadcastManager.getBroadcastInfo(req.params.deckId, getRequestBaseUrl(req));
    return { ok: true, broadcast: info };
  });

  app.get<{ Params: { deckId: string } }>("/api/studio/decks/:deckId", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин (минимум 2 символа)" });
    }
    const res = deckStore.getDeckForStudio(req.params.deckId, login, isDirector, process.env.PUBLIC_URL);
    if (!res.ok) {
      return reply.code(res.status).send({ error: res.message });
    }
    return res.payload;
  });

  app.post("/api/studio/decks", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    if (login.length < 2) {
      return reply.code(401).send({ error: "Введите логин (минимум 2 символа)" });
    }
    const body = (req.body ?? {}) as {
      title?: string;
      subtitle?: string;
      cloneFromId?: string;
      isPublic?: boolean;
    };
    if (body.cloneFromId && !deckStore.canAccessDeck(body.cloneFromId, login, isDirectorHeader(req.headers["x-director-pin"]))) {
      return reply.code(403).send({ error: "Нет доступа к исходной презентации" });
    }
    const created = deckStore.createDeckForUser({
      title: body.title || "Новая презентация",
      subtitle: body.subtitle,
      cloneFromId: body.cloneFromId,
      ownerLogin: login,
      isPublic: Boolean(body.isPublic)
    });
    return { ok: true, deck: created };
  });

  app.put<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/share", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    const body = (req.body ?? {}) as { sharedWith?: string[]; isPublic?: boolean };
    const res = deckStore.updateDeckSharing(req.params.deckId, login, body, isDirector);
    if (!res.ok) {
      return reply.code(res.status).send({ error: res.message });
    }
    return { ok: true, meta: res.meta };
  });

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/activate", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const alreadyActive = deckStore.getActiveDeckId() === req.params.deckId;
    const res = deckStore.activateDeck(req.params.deckId);
    if (!res.ok) {
      return reply.code(404).send({ error: res.message });
    }
    const room = broadcastManager.getOrCreateRoom(req.params.deckId);
    if (room) {
      room.interactive.syncConfig(deckStore.getConfig());
      if (!alreadyActive) {
        room.store.resetForDeckSwitch();
      } else {
        room.store.clampCurrentSlide();
      }
    }
    const publicDeck = broadcastDeckAndSnapshot(req.params.deckId);
    return { ok: true, deck: publicDeck };
  });

  app.delete<{ Params: { deckId: string } }>("/api/studio/decks/:deckId", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    const res = deckStore.deleteDeckForUser(req.params.deckId, login, isDirector);
    if (!res.ok) {
      return reply.code(res.status).send({ error: res.message });
    }
    return { ok: true };
  });

  app.post("/api/studio/decks/import-json", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    if (login.length < 2) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    const body = (req.body ?? {}) as { config?: Partial<PresentationConfig>; title?: string; isPublic?: boolean };
    if (!body.config || typeof body.config !== "object") {
      return reply.code(400).send({ error: "Некорректный JSON-файл презентации" });
    }
    const summary = deckStore.importDeckForUser(body.config, login, body.title, Boolean(body.isPublic));
    return { ok: true, deck: summary };
  });

  app.get<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/export", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const exported = deckStore.exportDeck(req.params.deckId);
    if (!exported) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    reply.header("Content-Type", "application/json; charset=utf-8");
    reply.header("Content-Disposition", `attachment; filename="${req.params.deckId}.json"`);
    return exported;
  });

  function buildStudioProduct(opts: {
    name: string;
    tagline?: string;
    themeId?: ThemeId;
    slotDurationSec?: number;
    indexNum: number;
  }): Product {
    const tid: ThemeId = opts.themeId && opts.themeId in MOOD_THEMES ? opts.themeId : "aurora-gold";
    const t = MOOD_THEMES[tid];
    return {
      id: `prod-${crypto.randomUUID().slice(0, 6)}`,
      index: opts.indexNum,
      code: String(opts.indexNum).padStart(2, "0"),
      name: (opts.name || "Новый раздел").trim().slice(0, 60),
      tagline: (opts.tagline || "Раздел презентации").trim().slice(0, 120),
      themeId: tid,
      slotDurationSec: Math.max(60, Math.min(3600, Number(opts.slotDurationSec) || 480)),
      theme: {
        accent: t.accent,
        accentText: t.accentText,
        accentSoft: t.accentSoft,
        accentBorder: t.accentBorder,
        accentGlow: t.accentGlow,
        accentGlowStrong: t.accentGlowStrong
      },
      speakerIds: ["spk-01"]
    };
  }

  function syncActiveDeckIfMatched(deckId: string) {
    if (broadcastManager.syncDeckIfLoaded(deckId)) {
      broadcastDeckAndSnapshot(deckId);
    }
  }

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/products", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const existing = deckStore.getDeckForStudio(req.params.deckId, login, isDirector, process.env.PUBLIC_URL);
    if (!existing.ok) {
      return reply.code(existing.status).send({ error: existing.message });
    }
    const body = (req.body ?? {}) as {
      name?: string;
      tagline?: string;
      themeId?: ThemeId;
      slotDurationSec?: number;
      initialSlide?: Record<string, unknown>;
    };
    const product = buildStudioProduct({
      name: body.name || "Новый раздел",
      tagline: body.tagline,
      themeId: body.themeId,
      slotDurationSec: body.slotDurationSec,
      indexNum: existing.payload.deck.products.length + 1
    });
    const initialSlide: Slide = body.initialSlide
      ? sanitizeCueStageSlide(body.initialSlide, 0, {
          id: `slide-ch-${crypto.randomUUID().slice(0, 6)}`,
          productId: product.id
        })
      : {
          id: `slide-ch-${crypto.randomUUID().slice(0, 6)}`,
          productId: product.id,
          layout: "chapter",
          speakerNotes: `Вводный слайд раздела «${product.name}».`,
          data: {
            milestone: product.name,
            statusLabel: `Раздел ${product.code}`
          }
        };

    const res = deckStore.applyStructureOp(req.params.deckId, {
      type: "addProduct",
      product,
      initialSlide
    });
    if (!res.ok) {
      return reply.code(400).send({ error: res.message });
    }
    syncActiveDeckIfMatched(req.params.deckId);
    const savedProd = res.deck.products.find((p) => p.id === product.id) || product;
    return { ok: true, product: savedProd, version: res.version, deck: res.deck };
  });

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/slides", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const existing = deckStore.getDeckForStudio(req.params.deckId, login, isDirector, process.env.PUBLIC_URL);
    if (!existing.ok) {
      return reply.code(existing.status).send({ error: existing.message });
    }
    const body = (req.body ?? {}) as {
      productId?: string | null;
      slides?: Record<string, unknown>[];
      newProduct?: { name: string; tagline?: string; themeId?: ThemeId; slotDurationSec?: number };
    };
    if (!Array.isArray(body.slides) || body.slides.length === 0) {
      return reply.code(400).send({ error: "Передайте непустой массив slides" });
    }
    const newProduct = body.newProduct
      ? buildStudioProduct({
          name: body.newProduct.name,
          tagline: body.newProduct.tagline,
          themeId: body.newProduct.themeId,
          slotDurationSec: body.newProduct.slotDurationSec,
          indexNum: existing.payload.deck.products.length + 1
        })
      : undefined;
    const targetProductId = newProduct ? newProduct.id : (body.productId ?? null);
    const sanitizedSlides = body.slides.slice(0, 40).map((raw, idx) =>
      sanitizeCueStageSlide(raw, idx, {
        id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : `slide-mcp-${crypto.randomUUID().slice(0, 8)}`,
        productId: targetProductId
      })
    );

    const res = deckStore.applyStructureOp(req.params.deckId, {
      type: "importSlides",
      productId: targetProductId,
      newProduct,
      slides: sanitizedSlides
    });
    if (!res.ok) {
      return reply.code(400).send({ error: res.message });
    }
    syncActiveDeckIfMatched(req.params.deckId);
    return { ok: true, slides: sanitizedSlides, newProduct, version: res.version, deck: res.deck };
  });

  app.patch<{ Params: { deckId: string; slideId: string } }>(
    "/api/studio/decks/:deckId/slides/:slideId",
    async (req, reply) => {
      const login = getStudioLogin(req.headers["x-user-login"]);
      const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
      if (login.length < 2 && !isDirector) {
        return reply.code(401).send({ error: "Введите логин" });
      }
      if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
        return reply.code(403).send({ error: "Нет доступа к презентации" });
      }
      const existing = deckStore.getDeckForStudio(req.params.deckId, login, isDirector, process.env.PUBLIC_URL);
      if (!existing.ok) {
        return reply.code(existing.status).send({ error: existing.message });
      }
      const current = existing.payload.deck.slides.find((s) => s.id === req.params.slideId);
      if (!current) {
        return reply.code(404).send({ error: "Слайд не найден" });
      }
      const body = (req.body ?? {}) as {
        layout?: Slide["layout"];
        data?: Record<string, unknown>;
        speakerNotes?: string;
        themeOverride?: ThemeId;
        accentOverride?: string;
        bgStyle?: BgStyle;
        productId?: string | null;
      };

      const targetLayout = body.layout || current.layout;
      const mergedData =
        body.data && typeof body.data === "object"
          ? { ...(current.data as unknown as Record<string, unknown>), ...body.data }
          : (current.data as unknown as Record<string, unknown>);

      const keepSpecialLayout =
        (targetLayout === "canvas" || targetLayout === "sandbox" || targetLayout === "interactive") &&
        targetLayout === current.layout;

      const candidate: Slide = keepSpecialLayout
        ? ({
            ...current,
            productId: body.productId !== undefined ? body.productId : current.productId,
            speakerNotes:
              body.speakerNotes !== undefined ? String(body.speakerNotes) : current.speakerNotes,
            data: mergedData
          } as unknown as Slide)
        : sanitizeCueStageSlide(
            {
              layout: targetLayout,
              speakerNotes: body.speakerNotes !== undefined ? body.speakerNotes : current.speakerNotes,
              data: mergedData
            },
            0,
            {
              id: current.id,
              productId: body.productId !== undefined ? body.productId : current.productId
            }
          );

      if (body.themeOverride !== undefined) candidate.themeOverride = body.themeOverride;
      else if (current.themeOverride) candidate.themeOverride = current.themeOverride;
      if (body.accentOverride !== undefined) candidate.accentOverride = body.accentOverride;
      else if (current.accentOverride) candidate.accentOverride = current.accentOverride;
      if (body.bgStyle !== undefined) candidate.bgStyle = body.bgStyle;
      else if (current.bgStyle) candidate.bgStyle = current.bgStyle;

      const res = deckStore.patchSlide(req.params.deckId, req.params.slideId, candidate);
      if (!res.ok) {
        return reply.code(400).send({ error: res.message });
      }
      syncActiveDeckIfMatched(req.params.deckId);
      return { ok: true, slide: res.slide, version: res.version };
    }
  );

  app.delete<{ Params: { deckId: string; slideId: string } }>(
    "/api/studio/decks/:deckId/slides/:slideId",
    async (req, reply) => {
      const login = getStudioLogin(req.headers["x-user-login"]);
      const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
      if (login.length < 2 && !isDirector) {
        return reply.code(401).send({ error: "Введите логин" });
      }
      if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
        return reply.code(403).send({ error: "Нет доступа к презентации" });
      }
      const res = deckStore.applyStructureOp(req.params.deckId, {
        type: "deleteSlide",
        slideId: req.params.slideId
      });
      if (!res.ok) {
        return reply.code(400).send({ error: res.message });
      }
      syncActiveDeckIfMatched(req.params.deckId);
      return { ok: true, version: res.version, deck: res.deck };
    }
  );

  app.patch<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/meta", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const patch = (req.body ?? {}) as Partial<
      Pick<PublicPresentationConfig, "title" | "subtitle" | "year" | "bgStyle" | "zoomCleanMode" | "curtain">
    >;
    const res = deckStore.patchMeta(req.params.deckId, patch);
    if (!res.ok) {
      return reply.code(404).send({ error: res.message });
    }
    syncActiveDeckIfMatched(req.params.deckId);
    return { ok: true, version: res.version };
  });

  app.post("/api/studio/ai/models", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин для работы с ИИ" });
    }
    const body = (req.body ?? {}) as {
      provider?: AiProviderType;
      apiKey?: string;
      baseUrl?: string;
    };
    try {
      const result = await listAvailableModels({
        provider: body.provider || "llm-router",
        apiKey: body.apiKey || "",
        baseUrl: body.baseUrl
      });
      return { ok: true, ...result };
    } catch (err) {
      if (err instanceof AiRequestError) {
        return reply.code(err.status).send({ error: err.message });
      }
      return reply.code(500).send({
        error: err instanceof Error ? err.message : "Не удалось получить список моделей"
      });
    }
  });

  app.post("/api/studio/ai/assist", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин для работы с ИИ" });
    }
    const body = (req.body ?? {}) as {
      provider?: AiProviderType;
      apiKey?: string;
      baseUrl?: string;
      model?: string;
      action?: "improve-slide" | "generate-slides";
      prompt?: string;
      currentSlide?: Slide;
      deckTitle?: string;
      productName?: string;
    };
    if (body.action !== "improve-slide" && body.action !== "generate-slides") {
      return reply.code(400).send({ error: "Неизвестное действие ИИ" });
    }
    try {
      const result = await assistSlidesWithAi({
        provider: body.provider || "llm-router",
        apiKey: body.apiKey || "",
        baseUrl: body.baseUrl,
        model: body.model || "",
        action: body.action,
        prompt: body.prompt || "",
        currentSlide: body.currentSlide,
        deckTitle: body.deckTitle,
        productName: body.productName
      });
      return { ok: true, ...result };
    } catch (err) {
      if (err instanceof AiRequestError) {
        return reply.code(err.status).send({ error: err.message });
      }
      return reply.code(500).send({
        error: err instanceof Error ? err.message : "Не удалось выполнить запрос к ИИ"
      });
    }
  });

  app.post("/api/studio/import-pptx/preview", async (req, reply) => {
    const login = getStudioLogin(req.headers["x-user-login"]);
    const isDirector = isDirectorHeader(req.headers["x-director-pin"]);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин для импорта" });
    }

    if (req.isMultipart()) {
      let tmpFilePath: string | null = null;
      let filename = "presentation.pptx";
      const fields: Record<string, string> = {};

      try {
        for await (const part of req.parts()) {
          if (part.type === "file") {
            if (tmpFilePath) {
              part.file.resume();
              continue;
            }
            filename = part.filename || "presentation.pptx";
            const ext = path.extname(filename).toLowerCase();
            if (ext !== ".pptx" && ext !== ".pdf") {
              part.file.resume();
              return reply.code(400).send({ error: "Поддерживаются файлы .pptx и .pdf" });
            }
            tmpFilePath = path.join(os.tmpdir(), `cuestage-upload-${crypto.randomUUID()}${ext}`);
            await pipeline(part.file, fs.createWriteStream(tmpFilePath));
            if (part.file.truncated) {
              return reply.code(413).send({ error: "Максимальный размер файла — 200 МБ" });
            }
          } else {
            fields[part.fieldname] = typeof part.value === "string" ? part.value : String(part.value ?? "");
          }
        }

        if (!tmpFilePath) {
          return reply.code(400).send({ error: "Файл не передан" });
        }

        const preview = await parseUploadedPresentation({
          filename,
          filePath: tmpFilePath,
          uploadsDir,
          generateExact: fields.generateExact === "true" || fields.generateExact === "1",
          aiApiKey: fields.aiApiKey || undefined,
          aiProvider: (fields.aiProvider as AiProviderType | undefined) || undefined,
          aiBaseUrl: fields.aiBaseUrl || undefined,
          aiModel: fields.aiModel || undefined,
          aiCustomPrompt: fields.aiCustomPrompt || undefined,
          aiUseVision: fields.aiUseVision !== undefined ? fields.aiUseVision !== "false" : undefined,
          aiRestructureSlides:
            fields.aiRestructureSlides !== undefined ? fields.aiRestructureSlides !== "false" : undefined
        });
        return { ok: true, ...preview };
      } catch (err) {
        if ((err as { code?: string })?.code === "FST_REQ_FILE_TOO_LARGE") {
          return reply.code(413).send({ error: "Максимальный размер файла — 200 МБ" });
        }
        return reply.code(400).send({
          error: err instanceof Error ? err.message : "Не удалось разобрать презентацию"
        });
      } finally {
        if (tmpFilePath) {
          fs.rmSync(tmpFilePath, { force: true });
        }
      }
    }

    const body = (req.body ?? {}) as {
      filename?: string;
      dataBase64?: string;
      generateExact?: boolean;
      aiApiKey?: string;
      aiProvider?: AiProviderType;
      aiBaseUrl?: string;
      aiModel?: string;
      aiCustomPrompt?: string;
      aiUseVision?: boolean;
      aiRestructureSlides?: boolean;
    };
    const rawBase64 = (body.dataBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!rawBase64) {
      return reply.code(400).send({ error: "Пустой файл" });
    }
    const buffer = Buffer.from(rawBase64, "base64");
    if (buffer.length === 0 || buffer.length > 50 * 1024 * 1024) {
      return reply.code(400).send({ error: "Размер файла для JSON-импорта должен быть до 50 МБ (используйте multipart до 200 МБ)" });
    }

    try {
      const preview = await parseUploadedPresentation({
        filename: body.filename || "presentation.pptx",
        buffer,
        uploadsDir,
        generateExact: Boolean(body.generateExact),
        aiApiKey: body.aiApiKey,
        aiProvider: body.aiProvider,
        aiBaseUrl: body.aiBaseUrl,
        aiModel: body.aiModel,
        aiCustomPrompt: body.aiCustomPrompt,
        aiUseVision: body.aiUseVision,
        aiRestructureSlides: body.aiRestructureSlides
      });
      return { ok: true, ...preview };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : "Не удалось разобрать презентацию"
      });
    }
  });

  // Director Multi-Deck & Full Studio APIs (preserved)
  app.get("/api/director/decks", async (req, reply) => {
    if (!isDirectorHeader(req.headers["x-director-pin"])) {
      return reply.code(401).send({ error: "Неверный PIN-код режиссёра" });
    }
    return {
      activeDeckId: deckStore.getActiveDeckId(),
      decks: deckStore.listDecks()
    };
  });

  app.post("/api/director/decks", async (req, reply) => {
    if (!isDirectorHeader(req.headers["x-director-pin"])) {
      return reply.code(401).send({ error: "Неверный PIN-код режиссёра" });
    }
    const body = (req.body ?? {}) as { title?: string; subtitle?: string; cloneFromId?: string };
    const created = deckStore.createDeck({
      title: body.title || "Новая презентация",
      subtitle: body.subtitle,
      cloneFromId: body.cloneFromId
    });
    return { ok: true, deck: created };
  });

  app.post<{ Params: { deckId: string } }>("/api/director/decks/:deckId/activate", async (req, reply) => {
    if (!isDirectorHeader(req.headers["x-director-pin"])) {
      return reply.code(401).send({ error: "Неверный PIN-код режиссёра" });
    }
    const res = deckStore.activateDeck(req.params.deckId);
    if (!res.ok) {
      return reply.code(404).send({ error: res.message });
    }
    const room = broadcastManager.getOrCreateRoom(req.params.deckId);
    if (room) {
      room.interactive.syncConfig(deckStore.getConfig());
      room.store.resetForDeckSwitch();
    }
    const publicDeck = broadcastDeckAndSnapshot(req.params.deckId);
    return { ok: true, deck: publicDeck };
  });

  app.delete<{ Params: { deckId: string } }>("/api/director/decks/:deckId", async (req, reply) => {
    if (!isDirectorHeader(req.headers["x-director-pin"])) {
      return reply.code(401).send({ error: "Неверный PIN-код режиссёра" });
    }
    const res = deckStore.deleteDeck(req.params.deckId);
    if (!res.ok) {
      return reply.code(400).send({ error: res.message });
    }
    return { ok: true };
  });

  app.put("/api/director/deck", async (req, reply) => {
    if (!isDirectorHeader(req.headers["x-director-pin"])) {
      return reply.code(401).send({ error: "Неверный PIN-код режиссёра" });
    }
    const patch = (req.body ?? {}) as Partial<PresentationConfig>;
    const res = deckStore.saveFullDeck(patch);
    if (!res.ok) {
      return reply.code(400).send({ error: res.message });
    }
    const activeId = deckStore.getActiveDeckId();
    broadcastManager.syncDeckIfLoaded(activeId);
    const publicDeck = broadcastDeckAndSnapshot(activeId);
    return { ok: true, deck: publicDeck };
  });

  app.post("/api/director/decks/import", async (req, reply) => {
    if (!isDirectorHeader(req.headers["x-director-pin"])) {
      return reply.code(401).send({ error: "Неверный PIN-код режиссёра" });
    }
    const body = (req.body ?? {}) as { config?: Partial<PresentationConfig>; title?: string };
    if (!body.config || typeof body.config !== "object") {
      return reply.code(400).send({ error: "Некорректный JSON-файл презентации" });
    }
    const summary = deckStore.importDeck(body.config, body.title);
    return { ok: true, deck: summary };
  });

  app.get<{ Params: { deckId: string } }>("/api/director/decks/:deckId/export", async (req, reply) => {
    if (!isDirectorHeader(req.headers["x-director-pin"])) {
      return reply.code(401).send({ error: "Неверный PIN-код режиссёра" });
    }
    const exported = deckStore.exportDeck(req.params.deckId);
    if (!exported) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    reply.header("Content-Type", "application/json; charset=utf-8");
    reply.header("Content-Disposition", `attachment; filename="${req.params.deckId}.json"`);
    return exported;
  });

  // Director API: update curtain title/subtitle/effect
  app.put("/api/director/curtain", async (req, reply) => {
    if (!isDirectorHeader(req.headers["x-director-pin"])) {
      return reply.code(401).send({ error: "Неверный PIN-код режиссёра" });
    }

    const patch = (req.body ?? {}) as Partial<CurtainConfig>;
    deckStore.updateCurtain(patch);
    const activeId = deckStore.getActiveDeckId();
    const room = broadcastManager.getOrCreateRoom(activeId);
    if (room && patch.effect) {
      room.store.setCurtainEffect(patch.effect);
    }
    const publicDeck = broadcastDeckAndSnapshot(activeId);
    return { ok: true, deck: publicDeck };
  });

  // Director API: edit any product deck
  app.put<{ Params: { productId: string } }>("/api/director/product/:productId", async (req, reply) => {
    if (!isDirectorHeader(req.headers["x-director-pin"])) {
      return reply.code(401).send({ error: "Неверный PIN-код режиссёра" });
    }
    const payload = req.body as ProductUpdatePayload;
    const res = deckStore.updateProductDeck(req.params.productId, payload);
    if (!res.ok) {
      return reply.code(400).send({ error: res.message });
    }
    const activeId = deckStore.getActiveDeckId();
    broadcastManager.syncDeckIfLoaded(activeId);
    const publicDeck = broadcastDeckAndSnapshot(activeId);
    return { ok: true, deck: publicDeck };
  });

  app.get("/api/export/json", async (_req, reply) => {
    const bundle = getLegacyRoom().interactive.getExportBundle();
    reply.header("Content-Type", "application/json; charset=utf-8");
    reply.header("Content-Disposition", "attachment; filename=\"annual-2026-interactive.json\"");
    return bundle;
  });

  app.get("/api/export/csv", async (_req, reply) => {
    const bomCsv = buildInteractiveCsv(getLegacyRoom().interactive);
    reply.header("Content-Type", "text/csv; charset=utf-8");
    reply.header("Content-Disposition", "attachment; filename=\"annual-2026-interactive.csv\"");
    return bomCsv;
  });

  app.get<{ Params: { deckId: string } }>("/api/decks/:deckId/export/json", async (req, reply) => {
    const room = broadcastManager.getOrCreateRoom(req.params.deckId);
    if (!room) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    reply.header("Content-Type", "application/json; charset=utf-8");
    reply.header("Content-Disposition", `attachment; filename="${req.params.deckId}-interactive.json"`);
    return room.interactive.getExportBundle();
  });

  app.get<{ Params: { deckId: string } }>("/api/decks/:deckId/export/csv", async (req, reply) => {
    const room = broadcastManager.getOrCreateRoom(req.params.deckId);
    if (!room) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    reply.header("Content-Type", "text/csv; charset=utf-8");
    reply.header("Content-Disposition", `attachment; filename="${req.params.deckId}-interactive.csv"`);
    return buildInteractiveCsv(room.interactive);
  });

  if (fs.existsSync(WEB_DIST_DIR)) {
    await app.register(fastifyStatic, {
      root: WEB_DIST_DIR,
      wildcard: false
    });

    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/") || req.url.startsWith("/socket.io") || req.url.startsWith("/uploads/")) {
        return reply.code(404).send({ error: "Not found" });
      }
      return reply.sendFile("index.html");
    });
  }

  await app.listen({ port, host });
  return {
    app,
    io,
    db,
    deckStore,
    broadcastManager,
    get store() {
      return getLegacyRoom().store;
    },
    port,
    close: async () => {
      disposeGateway();
      await io.close();
      await app.close();
      db.close();
    }
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  startPresentationServer()
    .then(({ port }) => {
      console.log(`[annual-server] listening on http://localhost:${port}`);
    })
    .catch((err) => {
      console.error("[annual-server] failed to start:", err);
      process.exit(1);
    });
}

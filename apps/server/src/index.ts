import crypto from "node:crypto";
import { flushReport, readReports, resetReport } from "./analytics/show.js";
import JSZip from "jszip";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { Server } from "socket.io";
import {
  ALL_QUIZ_GROUPS_ID,
  MOOD_THEMES,
  MOOD_THEME_LIST,
  PRESENTATION_CONFIG,
  SLIDE_ARCHETYPES,
  buildDesignGuideMarkdown,
  blockingFigureIssue,
  getQuizGroupMeta,
  quizGroupIdForTitle,
  toStudioDeck,
  type AiProviderType,
  type BgStyle,
  type CuestagePackageManifest,
  type CurtainConfig,
  type DeckSummary,
  type LocalProject,
  type OriginalCatalog,
  type PollConfig,
  type PresentationConfig,
  type Product,
  type PublicPresentationConfig,
  type QuizConfig,
  type ServerToClientEvents,
  type ClientToServerEvents,
  type Slide,
  type StudioSavePayload,
  type StudioPatchPayload,
  type ThemeId
} from "@annual/shared";
import {
  AiRequestError,
  assistSlidesWithAi,
  getDefaultLlmRouterUrl,
  getTeamAiDefault,
  listAvailableModels,
  resolveAiCredentials,
  sanitizeCueStageSlide
} from "./ai/aiClient.js";
import { createDatabase } from "./db/database.js";
import {
  ArchiveError,
  MAX_DECK_JSON_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_MEDIA_BYTES,
  MAX_UPLOAD_BYTES,
  mediaTypeOf,
  mediaTypeOfMime,
  openZipArchive,
  type ZipArchive
} from "./import/archive.js";
import { MP3, isMp3 } from "./import/mp3.js";
import { detectExactCapabilities, parseUploadedPresentation } from "./import/pptxImporter.js";
import {
  checkFontsAvailability,
  ensureFontConfigFile,
  listCustomFonts,
  saveUploadedFonts
} from "./import/fontRegistry.js";
import { InteractiveEngine } from "./interactive/engine.js";
import { attachSocketGateway } from "./realtime/socketGateway.js";
import { BroadcastManager } from "./state/broadcastManager.js";
import { DeckImportError, DeckStore, normalizeLogin } from "./state/deckStore.js";
import { slideLists } from "./state/studioPatch.js";
import { TeamAccess, digest, readSessionCookie } from "./team/access.js";
import { TeamUploads } from "./team/uploads.js";
import { DesignRegistry } from "./team/designs.js";
import { registerTeamAccess, teamRequestOrigin } from "./team/routes.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "../../..");
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain && fs.existsSync(path.join(REPO_ROOT, ".env"))) {
  process.loadEnvFile(path.join(REPO_ROOT, ".env"));
  // npm starts the server from apps/server; relative paths in .env are meant from the repo root.
  process.chdir(REPO_ROOT);
}
const DEFAULT_DB_PATH = path.resolve(__dirname, "../../../data/presentation.sqlite");
const DEFAULT_UPLOADS_DIR = path.resolve(__dirname, "../../../data/uploads");
const DEFAULT_SERVER_TEMPLATES_PATH = path.resolve(
  __dirname,
  "../../../data/server-templates/templates.json"
);
const TEAM_ARCHIVE_DIR = path.resolve(__dirname, "../../../data");
const WEB_DIST_DIR = path.resolve(process.env.CUESTAGE_WEB_DIR || path.join(__dirname, "../../web/dist"));

export interface ServerOptions {
  port?: number;
  host?: string;
  dbPath?: string;
  uploadsDir?: string;
  fontsDir?: string;
  directorPin?: string;
  teamMode?: boolean;
  bootstrapToken?: string;
}

function escapeCsvCell(value: string | number | boolean | null): string {
  // Audience and slide text must stay literal when opened in a spreadsheet.
  const s = typeof value === "string" && /^\s*[=+@-]/u.test(value) ? "'" + value : String(value ?? "");
  return `"${s.replace(/"/g, '""')}"`;
}

export async function startPresentationServer(options: ServerOptions = {}) {
  const port = options.port ?? Number(process.env.PORT ?? 3001);
  const host = options.host ?? process.env.HOST ?? "127.0.0.1";
  const dbPath = options.dbPath ?? process.env.DB_PATH ?? DEFAULT_DB_PATH;
  const uploadsDir = options.uploadsDir ?? process.env.UPLOADS_DIR ?? DEFAULT_UPLOADS_DIR;
  const fontsDir = options.fontsDir ?? process.env.FONTS_DIR ?? path.join(path.dirname(uploadsDir), "fonts");
  const directorPin = options.directorPin ?? process.env.DIRECTOR_PIN ?? PRESENTATION_CONFIG.directorPin;
  const teamMode = options.teamMode ?? process.env.CUESTAGE_TEAM === "1";
  if (!teamMode && directorPin === PRESENTATION_CONFIG.directorPin && !/^(localhost|::1|127\.[\d.]+)$/.test(host)) {
    throw new Error(
      `HOST=${host} открывает сервер в сеть со стандартным PIN. Задайте свой DIRECTOR_PIN или включите командный режим (CUESTAGE_TEAM=1, см. README.md).`
    );
  }

  fs.mkdirSync(uploadsDir, { recursive: true });
  ensureFontConfigFile(fontsDir);

  const db = createDatabase(dbPath);
  const teamAccess = teamMode ? new TeamAccess(db, options.bootstrapToken ?? process.env.CUESTAGE_BOOTSTRAP_TOKEN) : undefined;
  const designs = new DesignRegistry(db, teamMode);
  const uploads = teamMode ? new TeamUploads(db) : undefined;
  const deckStore = new DeckStore(db, teamMode ? designs : undefined, uploads,
    filename => fs.statSync(path.join(uploadsDir, filename), { throwIfNoEntry: false })?.isFile() === true);
  const catalog = path.join(WEB_DIST_DIR, "brand/originals/catalog.json");
  const originals: OriginalCatalog = fs.existsSync(catalog) ? JSON.parse(fs.readFileSync(catalog, "utf8")) : {};
  const icons: Record<string, string> = {};
  for (const key of new Set(Object.values(originals).flatMap(master => master.masks ?? []))) {
    if (!/^[a-f0-9]+$/.test(key)) throw new Error("Invalid icon key in installed template kit");
    const bytes = fs.readFileSync(path.join(path.dirname(catalog), key + ".png"));
    icons[key] = "data:image/png;base64," + bytes.toString("base64");
  }
  const broadcastManager = new BroadcastManager(db, deckStore, originals, icons);

  const app = Fastify({
    // Method and path only: bodies, headers and query strings carry API keys, sessions and director keys.
    logger: { level: "warn", serializers: { req: (req) => ({ method: req.method, url: req.url.split("?")[0] }) } },
    bodyLimit: 1024 * 1024,
    trustProxy: "loopback"
  });
  // Only routes that take a deck, a slide or a base64 file. In team mode the login check runs before the body is read.
  const largeJson = { bodyLimit: MAX_DECK_JSON_BYTES };
  // Fastify logs thrown errors itself; this also covers routes that answer 5xx on their own.
  app.addHook("onResponse", async (req, reply) => {
    if (reply.statusCode >= 500) req.log.error({ req, statusCode: reply.statusCode }, "request failed");
  });
  if (!teamMode) await app.register(cors, { origin: true });
  await app.register(multipart, {
    limits: {
      fileSize: 200 * 1024 * 1024,
      files: 1,
      fields: 20,
      fieldSize: 256 * 1024
    }
  });

  const io = new Server<ClientToServerEvents, ServerToClientEvents>(app.server, {
    ...(teamMode ? {
      allowRequest: (req, callback) => {
        const protocol = "encrypted" in req.socket && req.socket.encrypted ? "https" : "http";
        const origin = req.headers.origin;
        callback(null, !origin || origin === teamRequestOrigin(req.headers.host, protocol));
      }
    } : { cors: { origin: true, credentials: true } }),
    // The largest packet the app sends is a 280-character question, under 3 KB. Decks and files go over HTTP.
    maxHttpBufferSize: 16 * 1024,
    pingInterval: 25000,
    pingTimeout: 20000,
    perMessageDeflate: false
  });

  const {
    dispose: disposeGateway, broadcastDeckAndSnapshot, broadcastParticipationReset, disconnectUser, disconnectSession, disconnectViewers, revokeDeckSockets
  } = attachSocketGateway(io, deckStore, directorPin, broadcastManager, teamAccess);
  registerTeamAccess(app, teamAccess, disconnectUser, disconnectSession, (deckId, asset) => {
    const room = broadcastManager.getRoomIfLoaded(deckId);
    if (!room?.isLive) return false;
    if (asset.startsWith("/brand/originals/")) return room.views.artwork.has(asset);
    return /\.(?:png|webp|svg|woff2)$/.test(asset);
  }, () => designs.enabledPackIds());
  designs.registerRoutes(app);

  if (teamMode) {
    for (const archive of ["skill", "brand", "mcp", "agent"]) {
      const name = `cuestage-${archive}.zip`;
      const filePath = path.join(TEAM_ARCHIVE_DIR, name);
      app.get(`/api/team/${archive}.zip`, async (req, reply) => {
        if (!fs.existsSync(filePath)) {
          return reply.code(404).send({ error: "Архив пока недоступен" });
        }
        reply.header("Content-Type", "application/zip");
        reply.header("Content-Disposition", `attachment; filename="${name}"`);
        if (archive === "brand") {
          // Snapshot only this member's personal presets and the shared team catalog.
          const kit = await JSZip.loadAsync(await fs.promises.readFile(filePath));
          kit.file("catalog.json", JSON.stringify(designs.catalog(req.teamUser!.login, false), null, 2));
          return reply.send(await kit.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }));
        }
        return reply.send(fs.createReadStream(filePath));
      });
    }
  }

  const getRequestBaseUrl = (req: { headers: Record<string, unknown>; protocol?: string }): string => {
    if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, "");
    if (teamMode) return teamRequestOrigin(String(req.headers.host || ""), req.protocol || "http") ?? `http://localhost:${port}`;
    const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
    const host = String(req.headers["x-forwarded-host"] || req.headers.host || "").split(",")[0].trim();
    return host ? `${proto}://${host}` : `http://localhost:${port}`;
  };

  const buildInteractiveCsv = (engine: InteractiveEngine): string => {
    const bundle = engine.getExportBundle();
    const lines: string[] = [];
    lines.push("Тип,Раздел,Автор/Вариант,Текст/Вопрос,Голоса/Очки,Статус");
    for (const poll of bundle.polls) {
      if (poll.pollMode === "guess" || poll.pollMode === "wheel") {
        const status = poll.targetNumber === undefined ? poll.phase :
          `${poll.phase} · число: ${poll.targetNumber} · ответ: ${poll.winnerGuess ?? "—"}`;
        lines.push([poll.pollMode === "guess" ? "Угадай число" : "Колесо фортуны", poll.id,
          poll.winnerName ?? "", poll.question, poll.totalVotes, status].map(escapeCsvCell).join(","));
        continue;
      }
      if (poll.pollMode === "wordcloud" && poll.words) {
        for (const w of poll.words) {
          lines.push(
            [
              escapeCsvCell("Облако слов"),
              escapeCsvCell(poll.id),
              escapeCsvCell(w.word),
              escapeCsvCell(poll.question),
              escapeCsvCell(w.count),
              escapeCsvCell(poll.phase)
            ].join(",")
          );
        }
        continue;
      }
      for (const opt of poll.options) {
        lines.push(
          [
            escapeCsvCell(poll.pollMode === "scale" ? "Шкала 1–10" : poll.pollMode === "rating" ? "Оценка 1-5" : "Опрос"),
            escapeCsvCell(poll.id),
            escapeCsvCell(opt.label),
            escapeCsvCell(poll.question),
            escapeCsvCell(opt.votes),
            escapeCsvCell(
              (poll.pollMode === "rating" || poll.pollMode === "scale") && poll.averageRating !== undefined
                ? `${poll.phase} (avg ${poll.averageRating})`
                : poll.phase
            )
          ].join(",")
        );
      }
    }
    for (const quiz of bundle.quiz.quizzes) {
      const qScope =
        quiz.quizGroupTitle && quiz.quizGroupTitle !== "Квиз" ? `${quiz.quizGroupTitle} · ${quiz.id}` : quiz.id;
      quiz.options.forEach((option, i) => {
        const status = i === quiz.correctIndex ? "Верный ответ" : "Другой вариант";
        lines.push(["Квиз", qScope, option, quiz.question, quiz.counts[i] ?? 0, status].map(escapeCsvCell).join(","));
      });
    }
    for (const [emoji, count] of Object.entries(bundle.reactions.byEmoji)) {
      lines.push(["Реакция", "Зал", emoji, "", count, ""].map(escapeCsvCell).join(","));
    }
    for (const q of bundle.qa) {
      lines.push(
        [
          escapeCsvCell("Q&A"),
          escapeCsvCell(q.productId ?? "Общее"),
          escapeCsvCell(q.author),
          escapeCsvCell(q.text),
          escapeCsvCell(q.upvotes),
          escapeCsvCell(q.hidden ? (q.answered ? "Скрыт, отвечен" : "Скрыт") : q.answered ? "Отвечен" : "Активен")
        ].join(",")
      );
    }
    const groups = bundle.quiz.groups ?? [];
    if (groups.length > 0) {
      for (const group of groups) {
        for (const entry of group.leaderboard) {
          lines.push(
            [
              escapeCsvCell(`Рейтинг: ${group.title}`),
              escapeCsvCell("Топ-10"),
              escapeCsvCell(entry.name),
              escapeCsvCell(`Правильных ответов: ${entry.correctCount}`),
              escapeCsvCell(entry.score),
              escapeCsvCell("Участник")
            ].join(",")
          );
        }
      }
    } else {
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
    }
    return "\uFEFF" + lines.join("\r\n");
  };

  // Managing accounts and design packs does not grant access to private decks.
  // The legacy director PIN is only valid outside team mode.
  const isDirectorHeader = (req: FastifyRequest): boolean =>
    !teamMode && req.headers["x-director-pin"] === directorPin;

  const getStudioLogin = (req: FastifyRequest): string => {
    if (teamMode) return req.teamUser?.onboarding.complete ? req.teamUser.login : "";
    const header = req.headers["x-user-login"];
    return normalizeLogin(typeof header === "string" ? header : "");
  };

  const needsAgentConfirmation = (req: FastifyRequest) =>
    teamMode && Boolean(req.headers.authorization) &&
    (req.body as { confirm?: boolean } | null)?.confirm !== true;

  const teamCanAccessDeck = (req: FastifyRequest, deckId: string): boolean =>
    Boolean(getStudioLogin(req) && deckStore.canAccessDeck(deckId, getStudioLogin(req), isDirectorHeader(req)));

  const broadcastInfo = (deckId: string, req: FastifyRequest) => {
    const baseUrl = getRequestBaseUrl(req);
    const info = broadcastManager.getBroadcastInfo(deckId, baseUrl);
    if (!teamMode || !info) return info;
    return { ...info, directorKey: "", directorUrl: `${baseUrl}/director/${encodeURIComponent(deckId)}` };
  };

  app.get("/api/health", async (req) => {
    if (teamMode && !req.teamUser?.onboarding.complete) {
      if (req.headers.authorization) return { ok: true, authenticated: false };
      return { ok: true };
    }
    const statuses = broadcastManager.listLiveStatuses();
    let liveBroadcastsCount = 0;
    for (const st of statuses.values()) {
      if (st.isLive) liveBroadcastsCount += 1;
    }
    return {
      ok: true,
      ...(teamMode ? { authenticated: true, login: req.teamUser?.login } : {}),
      decksCount: deckStore.countDecks(getStudioLogin(req), !teamMode || isDirectorHeader(req)),
      liveBroadcastsCount
    };
  });

  // Keep MP3 out of PPTX image/video detection. Only uploads and deck packages accept audio.
  const uploadType = (mime: string, filename = "") =>
    mime === MP3.mime || mime === "audio/mp3" || /\.mp3$/i.test(filename)
      ? MP3 : mediaTypeOfMime(mime) ?? mediaTypeOf(filename);
  const invalidAudio = "Не удалось прочитать файл MP3. Проверьте формат и целостность аудио.";
  app.post("/api/uploads", largeJson, async (req, reply) => {
    const userLogin = getStudioLogin(req);

    const validDirector = isDirectorHeader(req);
    const validUser = userLogin.length >= 2;

    if (!validDirector && !validUser) {
      return reply.code(401).send({ error: "Требуется логин или авторизация режиссёра" });
    }

    if (req.isMultipart()) {
      let targetPath: string | null = null;
      let storedName: string | null = null;
      let mime = "";
      let size = 0;
      let tooLarge = false;
      let invalidType = false;

      try {
        for await (const part of req.parts({ limits: { fileSize: MAX_UPLOAD_BYTES + 1, files: 1 } })) {
          if (part.type !== "file" || storedName) {
            if (part.type === "file") part.file.resume();
            continue;
          }
          const rawMime = (part.mimetype || "").toLowerCase().split(";")[0].trim();
          const type = uploadType(rawMime, part.filename);
          if (!type) {
            invalidType = true;
            part.file.resume();
            continue;
          }
          mime = type.mime;
          storedName = `${crypto.randomUUID()}.${type.ext}`;
          targetPath = path.join(uploadsDir, storedName);
          part.file.on("data", (chunk: Buffer) => {
            size += chunk.length;
          });
          await pipeline(part.file, fs.createWriteStream(targetPath));
          if (part.file.truncated || size > MAX_UPLOAD_BYTES) {
            tooLarge = true;
          } else if (type === MP3 && !isMp3(await fs.promises.readFile(targetPath))) {
            invalidType = true;
          }
        }
      } catch (err) {
        if (targetPath) fs.rmSync(targetPath, { force: true });
        if ((err as { code?: string })?.code === "FST_REQ_FILE_TOO_LARGE") {
          return reply.code(400).send({ error: "Размер файла должен быть до 20 МБ" });
        }
        throw err;
      }

      if (invalidType) {
        if (targetPath) fs.rmSync(targetPath, { force: true });
        return reply.code(400).send({ error: mime === MP3.mime ? invalidAudio : "Поддерживаются PNG, JPEG, WebP, GIF, MP4, WebM, MOV и MP3" });
      }
      if (tooLarge) {
        if (targetPath) fs.rmSync(targetPath, { force: true });
        return reply.code(400).send({ error: "Размер файла должен быть до 20 МБ" });
      }
      if (!storedName || size === 0) {
        if (targetPath) fs.rmSync(targetPath, { force: true });
        return reply.code(400).send({ error: "Пустые данные файла" });
      }

      uploads?.register(storedName, userLogin);
      return {
        url: `/uploads/${storedName}`,
        size,
        mimeType: mime
      };
    }

    const body = (req.body ?? {}) as { filename?: string; mimeType?: string; dataBase64?: string };
    const rawMime = typeof body.mimeType === "string" ? body.mimeType.toLowerCase().trim() : "";
    const type = uploadType(rawMime, typeof body.filename === "string" && /\.mp3$/i.test(body.filename) ? body.filename : "");
    if (!type) {
      return reply.code(400).send({ error: "Поддерживаются PNG, JPEG, WebP, GIF, MP4, WebM, MOV и MP3" });
    }

    const rawBase64 = (body.dataBase64 || "").replace(/^data:[^;]+;base64,/, "").trim();
    if (!rawBase64) {
      return reply.code(400).send({ error: "Пустые данные файла" });
    }

    const buffer = Buffer.from(rawBase64, "base64");
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
      return reply.code(400).send({ error: "Размер файла должен быть до 20 МБ" });
    }

    if (type === MP3 && !isMp3(buffer)) return reply.code(400).send({ error: invalidAudio });
    const storedName = `${crypto.randomUUID()}.${type.ext}`;
    const targetPath = path.join(uploadsDir, storedName);
    await fs.promises.writeFile(targetPath, buffer);
    uploads?.register(storedName, userLogin);

    return {
      url: `/uploads/${storedName}`,
      size: buffer.length,
      mimeType: type.mime
    };
  });

  const isEtagMatch = (header: unknown, etag: string): boolean => {
    if (typeof header !== "string" || !header.trim()) return false;
    return header
      .split(",")
      .map((tag) => tag.trim().replace(/^W\//, ""))
      .some((tag) => tag === "*" || tag === etag);
  };

  // Serve uploaded images & videos safely (supports Range for MP4/WebM playback + conditional ETag 304)
  app.get<{ Params: { filename: string } }>("/uploads/:filename", async (req, reply) => {
    const safeName = path.basename(req.params.filename || "");
    if (!safeName || safeName !== req.params.filename) {
      return reply.code(400).send({ error: "Invalid filename" });
    }
    if (uploads) {
      const user = req.headers.authorization
        ? teamAccess?.authenticateBearer(req.headers)
        : teamAccess?.authenticateSession(readSessionCookie(req.headers));
      const login = user?.onboarding.complete ? user.login : "";
      if (!uploads.canRead(safeName, login, deckId =>
        Boolean(login && deckStore.canAccessDeck(deckId, login)) ||
        broadcastManager.getRoomIfLoaded(deckId)?.isLive === true
      )) {
        reply.header("Cache-Control", "private, no-store");
        return reply.code(404).send({ error: "Not found" });
      }
    }
    const filePath = path.join(uploadsDir, safeName);
    if (!fs.existsSync(filePath)) {
      if (uploads) reply.header("Cache-Control", "private, no-store");
      return reply.code(404).send({ error: "Not found" });
    }

    const mime = uploadType("", safeName)?.mime ?? "application/octet-stream";
    if (mime === MP3.mime) reply.header("X-Content-Type-Options", "nosniff");
    const stat = fs.statSync(filePath);
    const range = req.headers.range;
    const etag = `"${safeName}-${stat.size}"`;

    if (uploads) {
      reply.header("Cache-Control", "private, no-cache, must-revalidate");
      reply.header("Vary", "Cookie, Authorization");
    } else {
      reply.header("Cache-Control", "public, max-age=31536000, immutable");
    }
    reply.header("ETag", etag);
    reply.header("Last-Modified", stat.mtime.toUTCString());
    reply.header("Accept-Ranges", "bytes");

    if (!range && isEtagMatch(req.headers["if-none-match"], etag)) {
      return reply.code(304).send();
    }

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

  // Collaborative Login-Based Studio APIs (no password required)
  app.get("/api/studio/capabilities", async () => {
    const caps = await detectExactCapabilities();
    const defaultAiRouterUrl = getDefaultLlmRouterUrl() || undefined;
    const team = getTeamAiDefault(teamMode);
    return { ...caps, defaultAiRouterUrl, aiTeamDefault: { available: Boolean(team), model: team?.model } };
  });

  app.get("/api/studio/server-templates", async (req, reply) => {
    if (teamMode && !req.teamUser) {
      return reply.code(401).send({ error: "Требуется вход" });
    }
    reply.header("Cache-Control", "private, no-cache");
    const filePath = process.env.CUESTAGE_SERVER_TEMPLATES_PATH || DEFAULT_SERVER_TEMPLATES_PATH;
    if (!fs.existsSync(filePath)) {
      return { templates: [] };
    }
    try {
      const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as { templates?: unknown };
      return { templates: Array.isArray(raw.templates) ? raw.templates : [] };
    } catch {
      return { templates: [] };
    }
  });

  app.get("/api/studio/design-guide", async (req) => {
    const login = getStudioLogin(req);
    const cat = designs.catalog(login, false);
    return {
      ok: true,
      guide: buildDesignGuideMarkdown(cat),
      themes: MOOD_THEME_LIST.map((t) => ({
        id: t.id,
        name: t.name,
        polarity: t.polarity,
        accent: t.accent
      })),
      archetypes: SLIDE_ARCHETYPES,
      designPacks: cat.packs,
      presets: cat.presets
    };
  });

  app.get<{ Params: { deckId: string } }>("/api/decks/:deckId/public", async (req, reply) => {
    const { deckId } = req.params;
    const visible = !teamMode || broadcastManager.getRoomIfLoaded(deckId)?.isLive || teamCanAccessDeck(req, deckId);
    const pub = visible && (broadcastManager.getRoomIfLoaded(deckId)?.views.phone ??
      deckStore.getAudienceConfigById(deckId, process.env.PUBLIC_URL));
    if (!pub) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    return pub;
  });

  app.get("/api/studio/decks", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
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
      decks
    };
  });

  app.get<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/version", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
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

  app.get<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/history", async (req, reply) => {
    const history = deckStore.history(req.params.deckId, getStudioLogin(req));
    if (!history) return reply.code(403).send({ error: "История доступна владельцу презентации." });
    return history;
  });

  app.post<{ Params: { deckId: string; version: string }; Body: { baseVersion?: number } }>(
    "/api/studio/decks/:deckId/history/:version/restore", async (req, reply) => {
      const { deckId, version } = req.params;
      if (needsAgentConfirmation(req)) return reply.code(400).send({ error: "Подтвердите восстановление версии." });
      if (broadcastManager.getRoomIfLoaded(deckId)?.isLive) {
        return reply.code(409).send({ error: "Завершите эфир перед восстановлением версии." });
      }
      const result = deckStore.restore(deckId, getStudioLogin(req), Number(version), req.body?.baseVersion);
      if (!result.ok) return reply.code(result.status).send({ error: result.message });
      syncActiveDeckIfMatched(deckId);
      return result;
    }
  );

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/save", largeJson, async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    const body = (req.body ?? {}) as StudioSavePayload | StudioPatchPayload;
    const saved = deckStore.saveStudioMerge(req.params.deckId, login, isDirector, body, process.env.PUBLIC_URL);
    if (!saved.ok) {
      return reply.code(saved.status).send({ error: saved.message, currentVersion: saved.currentVersion });
    }
    syncActiveDeckIfMatched(req.params.deckId, "patch" in body);
    return {
      ok: true,
      ...deckStore.studioUpdate(saved.payload, body.exactVersion ? body.baseVersion : undefined),
      mergedWithRemote: saved.mergedWithRemote
    };
  });

  app.get<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/broadcast", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const info = broadcastInfo(req.params.deckId, req);
    if (!info) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    return { ok: true, broadcast: info };
  });

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/broadcast/start", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    if (needsAgentConfirmation(req)) {
      return reply.code(400).send({ error: "Подтвердите запуск эфира" });
    }
    const config = deckStore.getRawConfigById(req.params.deckId);
    if (!config) return reply.code(404).send({ error: "Презентация не найдена" });
    const issue = blockingFigureIssue(config);
    if (issue) return reply.code(400).send({ error: issue });
    const room = broadcastManager.startBroadcast(req.params.deckId);
    if (!room) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    broadcastDeckAndSnapshot(req.params.deckId);
    const info = broadcastInfo(req.params.deckId, req);
    return { ok: true, broadcast: info };
  });

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/broadcast/stop", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    if (needsAgentConfirmation(req)) {
      return reply.code(400).send({ error: "Подтвердите завершение эфира" });
    }
    const room = broadcastManager.stopBroadcast(req.params.deckId);
    if (!room) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    if (teamMode) disconnectViewers(req.params.deckId);
    broadcastDeckAndSnapshot(req.params.deckId);
    const info = broadcastInfo(req.params.deckId, req);
    return { ok: true, broadcast: info };
  });

  app.get<{ Params: { deckId: string }; Querystring: { since?: string } }>("/api/studio/decks/:deckId", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин (минимум 2 символа)" });
    }
    const res = deckStore.getDeckForStudio(req.params.deckId, login, isDirector, process.env.PUBLIC_URL);
    if (!res.ok) {
      return reply.code(res.status).send({ error: res.message });
    }
    return deckStore.studioUpdate(res.payload, Number(req.query.since));
  });

  app.post("/api/studio/decks", async (req, reply) => {
    const login = getStudioLogin(req);
    if (login.length < 2) {
      return reply.code(401).send({ error: "Введите логин (минимум 2 символа)" });
    }
    const body = (req.body ?? {}) as {
      title?: string;
      subtitle?: string;
      cloneFromId?: string;
      isPublic?: boolean;
    };
    if (body.isPublic && needsAgentConfirmation(req)) {
      return reply.code(400).send({ error: "Подтвердите доступ всей команды" });
    }
    if (body.cloneFromId && !deckStore.canAccessDeck(body.cloneFromId, login, isDirectorHeader(req))) {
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
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    const body = (req.body ?? {}) as { sharedWith?: string[]; isPublic?: boolean };
    if (needsAgentConfirmation(req)) {
      return reply.code(400).send({ error: "Подтвердите изменение доступа" });
    }
    if (body.sharedWith !== undefined &&
        (!Array.isArray(body.sharedWith) || body.sharedWith.some((item) => typeof item !== "string"))) {
      return reply.code(400).send({ error: "Передайте sharedWith списком логинов" });
    }
    const res = deckStore.updateDeckSharing(req.params.deckId, login, body, isDirector);
    if (!res.ok) {
      return reply.code(res.status).send({ error: res.message });
    }
    if (teamMode) revokeDeckSockets(req.params.deckId);
    return { ok: true, meta: res.meta };
  });

  app.delete<{ Params: { deckId: string } }>("/api/studio/decks/:deckId", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    const res = deckStore.deleteDeckForUser(req.params.deckId, login, isDirector);
    if (!res.ok) {
      return reply.code(res.status).send({ error: res.message });
    }
    broadcastManager.removeBroadcast(req.params.deckId);
    revokeDeckSockets(req.params.deckId);
    return { ok: true };
  });

  app.post("/api/studio/decks/import-json", largeJson, async (req, reply) => {
    const login = getStudioLogin(req);
    if (login.length < 2) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    const body = (req.body ?? {}) as {
      config?: Partial<PresentationConfig>;
      title?: string;
      isPublic?: boolean;
      requestId?: string;
      targetDeckId?: string;
      baseVersion?: number;
    };
    if (!body.config || typeof body.config !== "object" || Array.isArray(body.config)) {
      return reply.code(400).send({ error: "Некорректный JSON-файл презентации" });
    }
    const rawTargetId = typeof body.targetDeckId === "string" ? body.targetDeckId.trim() : "";
    if (rawTargetId) {
      const updated = deckStore.updateDeckFromImport(rawTargetId, body.config, login, body.baseVersion, body.title);
      if (!updated.ok) {
        return reply.code(updated.status).send({ error: updated.message });
      }
      syncActiveDeckIfMatched(rawTargetId);
      return { ok: true, deck: updated.deck, version: updated.version, updated: true };
    }
    if (body.isPublic && needsAgentConfirmation(req)) {
      return reply.code(400).send({ error: "Подтвердите доступ всей команды" });
    }
    const config = body.config;
    const requestId = body.requestId;
    if (requestId !== undefined && (typeof requestId !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(requestId))) {
      return reply.code(400).send({ error: "Некорректный requestId" });
    }
    const requestKey = requestId ? `publish:${login}:${requestId}` : undefined;
    const fingerprint = requestKey ? digest(JSON.stringify([config, body.title, Boolean(body.isPublic)])) : undefined;
    let transactionOpen = false;
    if (requestKey) {
      db.db.exec("BEGIN IMMEDIATE");
      transactionOpen = true;
    }
    try {
      const existing = requestKey ? db.getKv<{ fingerprint: string; deck: DeckSummary } | null>(requestKey, null) : null;
      if (existing) {
        if (existing.fingerprint !== fingerprint) {
          return reply.code(409).send({ error: "Этот requestId уже использован для другой публикации" });
        }
        // A cached summary must never send the author to a deleted draft.
        if (deckStore.getDeckVersionInfo(existing.deck.id)) return { ok: true, deck: existing.deck };
      }
      if (teamMode) {
        if (!Array.isArray(config.slides) || config.slides.length < 1 ||
            config.slides.some((slide) => !slide || typeof slide !== "object" || typeof slide.id !== "string")) {
          return reply.code(400).send({ error: "Добавьте хотя бы один слайд с идентификатором" });
        }
        const mediaError = deckStore.mediaAttachmentError(config, login);
        if (mediaError) return reply.code(403).send({ error: mediaError });
        const designError = designs.validateChanges(config.slides);
        if (designError) return reply.code(400).send({ error: designError });
      }
      const summary = deckStore.importDeckForUser(config, login, body.title, Boolean(body.isPublic));
      if (requestKey) {
        db.setKv(requestKey, { fingerprint, deck: summary });
        db.db.exec("COMMIT");
        transactionOpen = false;
      }
      return { ok: true, deck: summary };
    } catch (err) {
      if (err instanceof DeckImportError) return reply.code(err.status).send({ error: err.message });
      throw err;
    } finally {
      if (transactionOpen) db.db.exec("ROLLBACK");
    }
  });

  app.get<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/export", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const exported = deckStore.exportDeck(req.params.deckId);
    if (!exported) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    if (login.length < 2 && !isDirector && Object.values(exported.polls).some(p => p.pollMode === "guess")) {
      return reply.code(403).send({ error: "Для выгрузки ответов войдите в Studio" });
    }
    reply.header("Cache-Control", "private, no-store");
    reply.header("Content-Type", "application/json; charset=utf-8");
    reply.header("Content-Disposition", `attachment; filename="${req.params.deckId}.json"`);
    return exported;
  });

  app.get<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/package", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    // Read content and revision together before any asynchronous media reads.
    const source = deckStore.getDeckForStudio(req.params.deckId, login, isDirector);
    if (!source.ok) return reply.code(source.status).send({ error: source.message });
    const { deck: exported, version: sourceVersion } = source.payload;
    if (login.length < 2 && !isDirector && Object.values(exported.polls).some(p => p.pollMode === "guess")) {
      return reply.code(403).send({ error: "Для выгрузки ответов войдите в Studio" });
    }
    reply.header("Cache-Control", "private, no-store");
    const deckJson = JSON.stringify(exported);
    if (Buffer.byteLength(deckJson) > MAX_DECK_JSON_BYTES) {
      return reply.code(413).send({ error: "Проект превышает лимит пакета 65 МБ. Уменьшите встроенные изображения или выгрузите JSON." });
    }
    const UPLOAD_RE = /\/uploads\/([a-zA-Z0-9_-]+\.[a-zA-Z0-9]+)/g;
    const zip = new JSZip();
    const packed = new Map<string, Readable>();
    let packageBytes = Buffer.byteLength(deckJson);
    for (const [, name] of deckJson.matchAll(UPLOAD_RE)) {
      const fullPath = path.join(uploadsDir, name);
      const stat = packed.has(name) ? undefined : fs.statSync(fullPath, { throwIfNoEntry: false });
      if (!stat?.isFile()) continue;
      if (uploads && !uploads.canRead(name, login, id => deckStore.canAccessDeck(id, login))) continue;
      packageBytes += stat.size;
      // Import refuses archives over this size. Media is stored uncompressed.
      if (packageBytes > MAX_MEDIA_BYTES) {
        return reply.code(413).send({ error: "Пакет больше 200 МБ нельзя загрузить обратно. Удалите или сожмите видео и повторите выгрузку." });
      }
      // The generator opens the file only when its turn comes, so a large deck does not hold hundreds of descriptors.
      const media = Readable.from((async function* () { yield* fs.createReadStream(fullPath); })());
      packed.set(name, media);
      zip.file(`media/${name}`, media);
    }
    const manifest: CuestagePackageManifest = {
      format: "cuestage-package-1",
      exportedAt: new Date().toISOString(),
      sourceDeckId: req.params.deckId,
      sourceVersion,
      sourceTitle: exported.title,
      mediaCount: packed.size
    };
    zip.file("manifest.json", JSON.stringify(manifest, null, 2), { compression: "DEFLATE" });
    zip.file(
      "deck.json",
      deckJson.replace(UPLOAD_RE, (url, name) => (packed.has(name) ? `media/${name}` : url)),
      { compression: "DEFLATE" }
    );
    const safeSlug = (exported.title || req.params.deckId)
      .replace(/[^a-zA-Z0-9а-яА-ЯёЁ_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || req.params.deckId;
    reply.header("Content-Type", "application/zip");
    reply.header(
      "Content-Disposition",
      `attachment; filename="${encodeURIComponent(safeSlug)}.cuestage.zip"; filename*=UTF-8''${encodeURIComponent(safeSlug)}.cuestage.zip`
    );
    reply.raw.once("close", () => packed.forEach((media) => media.destroy()));
    return reply.send(zip.generateNodeStream({ streamFiles: true }));
  });

  app.post("/api/studio/decks/import-package", async (req, reply) => {
    const login = getStudioLogin(req);
    if (login.length < 2) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    const query = (req.query ?? {}) as { targetDeckId?: string; title?: string; isPublic?: string };
    let zipSource: string | Buffer | null = null;
    let tmpFilePath: string | null = null;
    let archive: ZipArchive | undefined;
    let targetDeckId = typeof query.targetDeckId === "string" ? query.targetDeckId.trim() : "";
    let titleOverride = typeof query.title === "string" ? query.title.trim() : "";
    let isPublic = query.isPublic === "1" || query.isPublic === "true";

    try {
      if (req.isMultipart()) {
        for await (const part of req.parts({ limits: { fileSize: 200 * 1024 * 1024, files: 1 } })) {
          if (part.type === "file") {
            tmpFilePath = path.join(os.tmpdir(), `cuestage-upload-${crypto.randomUUID()}.zip`);
            await pipeline(part.file, fs.createWriteStream(tmpFilePath));
            if (fs.statSync(tmpFilePath).size > 0) zipSource = tmpFilePath;
          } else {
            const val = String(part.value ?? "").trim();
            if (part.fieldname === "targetDeckId" && val) targetDeckId = val;
            else if (part.fieldname === "title" && val) titleOverride = val;
            else if (part.fieldname === "isPublic") isPublic = val === "1" || val === "true";
          }
        }
      } else if (Buffer.isBuffer(req.body) && req.body.length > 0) {
        zipSource = req.body;
      }

      if (!zipSource) {
        return reply.code(400).send({ error: "Загрузите архив .cuestage.zip" });
      }
      if (isPublic && needsAgentConfirmation(req)) {
        return reply.code(400).send({ error: "Подтвердите доступ всей команды" });
      }

      try {
        // Package metadata is independent of the smaller cumulative PPTX XML budget.
        archive = await openZipArchive(zipSource, MAX_DECK_JSON_BYTES + MAX_MANIFEST_BYTES);
      } catch (err) {
        return reply.code(400).send({
          error: err instanceof ArchiveError ? err.message : "Не удалось прочитать архив .cuestage.zip"
        });
      }

      const deckPath = archive.has("deck.json")
        ? "deck.json"
        : archive.listPaths().find((name) => name.endsWith(".json") && path.basename(name) !== "manifest.json");
      if (!deckPath) {
        return reply.code(400).send({ error: "В архиве не найден deck.json" });
      }

      let baseVersion: number | undefined;
      if (targetDeckId) {
        if (!deckStore.canAccessDeck(targetDeckId, login)) {
          return reply.code(403).send({ error: "Нет доступа к этой презентации" });
        }
        let manifest: CuestagePackageManifest | undefined;
        try {
          const manifestText = await archive.readText("manifest.json", MAX_MANIFEST_BYTES);
          if (manifestText) manifest = JSON.parse(manifestText);
        } catch {
          return reply.code(400).send({ error: "Не удалось прочитать manifest.json" });
        }
        if (manifest?.format !== "cuestage-package-1" || manifest.sourceDeckId !== targetDeckId ||
            !Number.isSafeInteger(manifest.sourceVersion)) {
          return reply.code(409).send({ error: "Пакет без версии или от другой презентации. Откройте его как отдельную копию." });
        }
        baseVersion = manifest.sourceVersion;
        if (baseVersion !== deckStore.getDeckVersionInfo(targetDeckId)?.version) {
          return reply.code(409).send({ error: "После выгрузки пакета презентация изменилась. Откройте пакет как копию или скачайте свежую версию." });
        }
      }

      const skippedMedia: string[] = [];
      const writtenFiles: string[] = [];
      const cleanupWritten = () => {
        for (const f of writtenFiles) {
          try { fs.rmSync(f, { force: true }); } catch {}
          uploads?.unregister(path.basename(f));
        }
      };

      try {
        const replacements = new Map<string, string>();
        for (const name of archive.listPaths()) {
          if (!name.startsWith("media/")) continue;
          const rel = name.slice("media/".length);
          const type = rel.includes("/") ? undefined : uploadType("", rel);
          if (!type) {
            skippedMedia.push(name);
            continue;
          }
          if (archive.sizeOf(name) === 0) {
            cleanupWritten();
            return reply.code(400).send({ error: "В пакете есть пустое вложение." });
          }
          if (type === MP3 && archive.sizeOf(name) > MAX_UPLOAD_BYTES) {
            cleanupWritten();
            return reply.code(400).send({ error: "Размер файла MP3 должен быть до 20 МБ" });
          }
          const storedName = `${crypto.randomUUID()}.${type.ext}`;
          const targetPath = path.join(uploadsDir, storedName);
          await archive.extractToFile(name, targetPath);
          writtenFiles.push(targetPath);
          if (type === MP3 && !isMp3(await fs.promises.readFile(targetPath))) {
            cleanupWritten();
            return reply.code(400).send({ error: invalidAudio });
          }
          uploads?.register(storedName, login);
          replacements.set(name, `/uploads/${storedName}`);
        }

        let deckText = (await archive.readText(deckPath, MAX_DECK_JSON_BYTES))!;
        if (replacements.size > 0) {
          // One pass: thousands of replaceAll calls over a large deck.json would block live shows.
          const names = [...replacements.keys()].sort((a, b) => b.length - a.length);
          const pattern = names.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
          deckText = deckText.replace(new RegExp(pattern, "g"), (name) => replacements.get(name)!);
        }

        const parsed = JSON.parse(deckText) as Record<string, unknown>;
        const config: Partial<PresentationConfig> =
          parsed.format === "cuestage-local-1"
            ? toStudioDeck(parsed as unknown as LocalProject, true)
            : (parsed as Partial<PresentationConfig>);

        if (!Array.isArray(config.slides) || config.slides.length < 1) {
          cleanupWritten();
          return reply.code(400).send({ error: "В пакете нет слайдов" });
        }
        if (config.slides.some(slide => !slide?.id || typeof slide.id !== "string" || !slide.data) ||
            new Set(config.slides.map(slide => slide.id)).size !== config.slides.length) {
          cleanupWritten();
          return reply.code(400).send({ error: "В пакете есть повреждённые слайды или повторяющиеся идентификаторы." });
        }
        // An update is checked against the existing slides in updateDeckFromImport.
        if (teamMode && !targetDeckId) {
          const designError = designs.validateChanges(config.slides);
          if (designError) {
            cleanupWritten();
            return reply.code(400).send({ error: designError });
          }
        }

        if (targetDeckId) {
          const updated = deckStore.updateDeckFromImport(targetDeckId, config, login, baseVersion, titleOverride || undefined);
          if (!updated.ok) {
            cleanupWritten();
            return reply.code(updated.status).send({ error: updated.message });
          }
          writtenFiles.length = 0;
          syncActiveDeckIfMatched(targetDeckId);
          return {
            ok: true,
            deck: updated.deck,
            version: updated.version,
            updated: true,
            importedMedia: replacements.size,
            skippedMedia
          };
        }

        const created = deckStore.importDeckForUser(config, login, titleOverride || undefined, isPublic);
        return { ok: true, deck: created, importedMedia: replacements.size, skippedMedia };
      } catch (err) {
        cleanupWritten();
        if (err instanceof ArchiveError || err instanceof DeckImportError) {
          return reply.code(err.status).send({ error: err.message });
        }
        return reply.code(400).send({ error: "Некорректное содержимое архива .cuestage.zip" });
      }
    } finally {
      archive?.close();
      if (tmpFilePath) fs.rmSync(tmpFilePath, { force: true });
    }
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

  function syncActiveDeckIfMatched(deckId: string, coalesce = false) {
    if (broadcastManager.syncDeckIfLoaded(deckId)) {
      broadcastDeckAndSnapshot(deckId, coalesce);
    }
  }

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/products", largeJson, async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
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
    }, login);
    if (!res.ok) {
      return reply.code(400).send({ error: res.message });
    }
    syncActiveDeckIfMatched(req.params.deckId);
    const savedProd = res.deck.products.find((p) => p.id === product.id) || product;
    return { ok: true, product: savedProd, version: res.version, deck: res.deck };
  });

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/slides", largeJson, async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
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
    }, login);
    if (!res.ok) {
      return reply.code(400).send({ error: res.message });
    }
    syncActiveDeckIfMatched(req.params.deckId);
    return { ok: true, slides: sanitizedSlides, newProduct, version: res.version, deck: res.deck };
  });

  const staleDeckError = "Презентация изменилась. Прочитайте её заново и повторите правку.";

  app.patch<{ Params: { deckId: string; slideId: string } }>(
    "/api/studio/decks/:deckId/slides/:slideId",
    largeJson,
    async (req, reply) => {
      const login = getStudioLogin(req);
      const isDirector = isDirectorHeader(req);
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
        baseVersion?: number;
        layout?: Slide["layout"];
        data?: Record<string, unknown>;
        speakerNotes?: string;
        themeOverride?: ThemeId;
        accentOverride?: string;
        bgStyle?: BgStyle;
        productId?: string | null;
        design?: Slide["design"] | null;
        designLayout?: Slide["designLayout"] | null;
      };
      if (body.baseVersion !== undefined && body.baseVersion !== existing.payload.version) {
        return reply.code(409).send({ error: staleDeckError, version: existing.payload.version });
      }
      const current = existing.payload.deck.slides.find((s) => s.id === req.params.slideId);
      if (!current) {
        return reply.code(404).send({ error: "Слайд не найден" });
      }

      const targetLayout = body.layout || current.layout;
      const currentData = current.data as unknown as Record<string, unknown>;
      const sentData = body.data && typeof body.data === "object" ? body.data : {};
      let data: Record<string, unknown> = { ...currentData, ...sentData };
      const candidate = {
        ...current,
        productId: body.productId !== undefined ? body.productId : current.productId,
        speakerNotes: body.speakerNotes !== undefined ? String(body.speakerNotes ?? "") : current.speakerNotes
      } as Slide;

      if (targetLayout !== current.layout || !["canvas", "sandbox", "interactive"].includes(targetLayout)) {
        const clean = sanitizeCueStageSlide({
          layout: targetLayout,
          design: body.design ?? current.design,
          designLayout: body.designLayout ?? current.designLayout,
          data
        }, 0);
        const cleanData = clean.data as unknown as Record<string, unknown>;
        if (targetLayout !== current.layout) {
          candidate.layout = clean.layout;
          data = cleanData;
        } else {
          // The sanitizer fills gaps with samples and drops fields it does not know, so take only what was changed.
          data = { ...currentData };
          for (const [key, value] of Object.entries(sentData)) {
            if (isDeepStrictEqual(value, currentData[key])) continue;
            const known = Object.hasOwn(cleanData, key) || Object.hasOwn(currentData, key);
            const emptied = value === "" || typeof value === "boolean" || (Array.isArray(value) && !value.length);
            const requiredList = value === null && slideLists[current.layout] === key;
            if (clean.layout === current.layout && !requiredList) {
              // A cleared field or a switch stays as sent: the sanitizer would answer with its sample.
              if (known && (emptied || (key === "imageFit" && value === "fill"))) data[key] = value;
              else if (value === null && typeof cleanData[key] === "string") data[key] = "";
              else if (known || value === null) data[key] = cleanData[key];
            } else if (!requiredList && (value === null || typeof value === "string")) {
              // An unfinished slide, such as a picture without a file, does not pass the sanitizer but keeps its layout.
              data[key] = value ?? undefined;
            } else {
              return reply.code(400).send({ error: `Поле data.${key} не подходит макету ${current.layout}. Проверьте его значение.` });
            }
          }
        }
      }
      candidate.data = data as unknown as Slide["data"];

      if (body.themeOverride !== undefined) candidate.themeOverride = body.themeOverride;
      if (body.accentOverride !== undefined) candidate.accentOverride = body.accentOverride;
      if (body.bgStyle !== undefined) candidate.bgStyle = body.bgStyle;

      candidate.design = body.design === null ? undefined : body.design ?? current.design;
      candidate.designLayout = body.designLayout === null || body.design === null
        ? undefined : body.designLayout ?? current.designLayout;

      if (candidate.layout === "hero" && (body.design === null || body.designLayout === null ||
          (current.designLayout !== candidate.designLayout && !Object.hasOwn(body.data ?? {}, "templateValues")))) {
        delete candidate.data.templateValues;
      }
      const res = deckStore.patchSlide(req.params.deckId, req.params.slideId, candidate, login);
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
      const login = getStudioLogin(req);
      const isDirector = isDirectorHeader(req);
      if (login.length < 2 && !isDirector) {
        return reply.code(401).send({ error: "Введите логин" });
      }
      if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
        return reply.code(403).send({ error: "Нет доступа к презентации" });
      }
      const res = deckStore.applyStructureOp(req.params.deckId, {
        type: "deleteSlide",
        slideId: req.params.slideId
      }, login);
      if (!res.ok) {
        return reply.code(400).send({ error: res.message });
      }
      syncActiveDeckIfMatched(req.params.deckId);
      return { ok: true, version: res.version, deck: res.deck };
    }
  );

  app.patch<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/meta", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    if (!deckStore.canAccessDeck(req.params.deckId, login, isDirector)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const patch = (req.body ?? {}) as Partial<
      Pick<PublicPresentationConfig, "title" | "subtitle" | "year" | "bgStyle" | "zoomCleanMode" | "transitionMs" | "curtain">
    >;
    for (const value of [patch.title, patch.subtitle]) {
      if (value !== undefined && typeof value !== "string") {
        return reply.code(400).send({ error: "Передайте title и subtitle текстом" });
      }
    }
    const mediaError = deckStore.mediaAttachmentError({ curtain: patch.curtain }, login);
    if (mediaError) return reply.code(403).send({ error: mediaError });
    const res = deckStore.patchMeta(req.params.deckId, patch);
    if (!res.ok) {
      return reply.code(404).send({ error: res.message });
    }
    syncActiveDeckIfMatched(req.params.deckId);
    return { ok: true, version: res.version };
  });

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/interactive", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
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
      baseVersion?: number;
      kind?: "poll" | "quiz" | "quiz-results";
      productId?: string | null;
      slideId?: string;
      pollId?: string;
      quizId?: string;
      question?: string;
      options?: string[];
      multiSelect?: boolean;
      pollMode?: "choice" | "rating" | "wordcloud" | "guess" | "wheel" | "scale";
      targetNumber?: number;
      ratingMinLabel?: string;
      ratingMaxLabel?: string;
      maxWordsPerUser?: number;
      correctIndex?: number;
      durationSec?: number;
      quizGroupId?: string;
      quizGroupTitle?: string;
      headline?: string;
      subtitle?: string;
      speakerNotes?: string;
    };
    const kind = body.kind;
    if (kind !== "poll" && kind !== "quiz" && kind !== "quiz-results") {
      return reply.code(400).send({ error: "Укажите kind: poll, quiz или quiz-results" });
    }
    if (body.baseVersion !== undefined && body.baseVersion !== existing.payload.version) {
      return reply.code(409).send({ error: staleDeckError, version: existing.payload.version });
    }

    const deck: PublicPresentationConfig = JSON.parse(JSON.stringify(existing.payload.deck)) as PublicPresentationConfig;
    const existingSlideIdx = body.slideId ? deck.slides.findIndex((s) => s.id === body.slideId) : -1;
    if (body.slideId && existingSlideIdx < 0) {
      return reply.code(404).send({ error: "Слайд не найден" });
    }
    const existingSlide = existingSlideIdx >= 0 ? deck.slides[existingSlideIdx] : undefined;
    const targetProductId =
      body.productId !== undefined ? body.productId : (existingSlide?.productId ?? null);
    const oldInteractive = existingSlide?.layout === "interactive" ? existingSlide : undefined;
    // Texts and the linked activity are reused only while the slide keeps its kind.
    const oldData = oldInteractive?.data.interactiveType === kind ? oldInteractive.data : undefined;
    const targetSlideId = existingSlide?.id || `slide-int-${crypto.randomUUID().slice(0, 8)}`;

    let savedPoll: PollConfig | undefined;
    let savedQuiz: QuizConfig | undefined;
    let interactiveId = "";

    if (kind === "poll") {
      interactiveId = (body.pollId || "").trim() || oldData?.interactiveId || `poll-${crypto.randomUUID().slice(0, 8)}`;
      const old = deck.polls[interactiveId];
      const question = (body.question ?? old?.question ?? "").trim();
      const oldMode = old?.pollMode ?? "choice";
      const askedMode = body.pollMode ?? oldMode;
      const pollMode =
        askedMode === "rating" || askedMode === "wordcloud" || askedMode === "guess" ||
        askedMode === "scale" || askedMode === "wheel" ? askedMode : "choice";
      const targetNumber = body.targetNumber ?? old?.targetNumber;
      if (pollMode === "guess" && (!Number.isInteger(targetNumber) || Math.abs(targetNumber!) > 999999)) {
        return reply.code(400).send({ error: "Укажите целое число от −999999 до 999999" });
      }
      const sentOptions = body.options ?? (old && oldMode === pollMode ? old.options : []);
      const rawOptions = Array.isArray(sentOptions)
        ? sentOptions.map((o) => String(o).trim()).filter(Boolean)
        : [];
      const options = pollMode === "scale" ? Array.from({ length: 10 }, (_, i) => String(i + 1)) :
        pollMode === "rating"
          ? rawOptions.length >= 2
            ? rawOptions.slice(0, 10)
            : ["1", "2", "3", "4", "5"]
          : pollMode === "wordcloud" || pollMode === "guess" || pollMode === "wheel"
            ? []
            : rawOptions;
      if (!question || (pollMode === "choice" && (options.length < 2 || options.length > 8))) {
        return reply.code(400).send({ error: "Для опроса нужен вопрос и от 2 до 8 непустых вариантов" });
      }
      const ratingMinLabel = (body.ratingMinLabel ?? old?.ratingMinLabel)?.trim();
      const ratingMaxLabel = (body.ratingMaxLabel ?? old?.ratingMaxLabel)?.trim();
      savedPoll = {
        id: interactiveId,
        productId: targetProductId,
        question,
        options,
        multiSelect: pollMode === "choice" && Boolean(body.multiSelect ?? old?.multiSelect),
        ...(pollMode === "guess" ? { targetNumber } : {}),
        pollMode,
        ...(ratingMinLabel ? { ratingMinLabel: ratingMinLabel.slice(0, 40) } : {}),
        ...(ratingMaxLabel ? { ratingMaxLabel: ratingMaxLabel.slice(0, 40) } : {}),
        ...(pollMode === "wordcloud"
          ? { maxWordsPerUser: Math.max(1, Math.min(10, Number(body.maxWordsPerUser ?? old?.maxWordsPerUser ?? 3) || 3)) }
          : {})
      };
      deck.polls = { ...deck.polls, [interactiveId]: savedPoll };
    } else if (kind === "quiz") {
      interactiveId = (body.quizId || "").trim() || oldData?.interactiveId || `quiz-${crypto.randomUUID().slice(0, 8)}`;
      const old = deck.quizzes[interactiveId];
      const oldGroup = old && getQuizGroupMeta(old);
      const question = (body.question ?? old?.question ?? "").trim();
      const sentOptions = body.options ?? old?.options;
      const options = Array.isArray(sentOptions) ? sentOptions.map((o) => String(o).trim()).filter(Boolean) : [];
      if (!question || options.length < 2 || options.length > 6) {
        return reply.code(400).send({ error: "Для квиза нужен вопрос и от 2 до 6 непустых вариантов" });
      }
      let keptCorrect = old?.correctIndex ?? 0;
      const correctText = old?.options[keptCorrect]?.trim();
      if (body.correctIndex === undefined && old && options[keptCorrect] !== correctText) {
        const moved = options.indexOf(correctText ?? "");
        // The same number of options means the text was edited in place.
        if (moved >= 0) keptCorrect = moved;
        else if (options.length !== old.options.length) {
          return reply.code(400).send({ error: "Правильного ответа нет среди новых вариантов. Укажите correctIndex." });
        }
      }
      const rawCorrect = Number(body.correctIndex ?? keptCorrect);
      const correctIndex = Number.isFinite(rawCorrect)
        ? Math.max(0, Math.min(options.length - 1, Math.trunc(rawCorrect)))
        : 0;
      const rawDuration = Number(body.durationSec ?? old?.durationSec ?? 30);
      const durationSec = Number.isFinite(rawDuration)
        ? Math.max(10, Math.min(300, Math.trunc(rawDuration)))
        : 30;
      const quizGroupTitle = (body.quizGroupTitle || "").trim() || oldGroup?.title || "Квиз";
      // A new title names another group unless the caller gives the group itself.
      const quizGroupId = (body.quizGroupId || "").trim() ||
        (oldGroup && quizGroupTitle === oldGroup.title ? oldGroup.groupId : quizGroupIdForTitle(quizGroupTitle));
      savedQuiz = {
        id: interactiveId,
        productId: targetProductId,
        question,
        options,
        correctIndex,
        durationSec,
        quizGroupId,
        quizGroupTitle
      };
      deck.quizzes = { ...deck.quizzes, [interactiveId]: savedQuiz };
    } else {
      const groupTitle = (body.quizGroupTitle || "").trim();
      interactiveId = (body.quizGroupId || "").trim() ||
        (groupTitle ? quizGroupIdForTitle(groupTitle) : oldData?.interactiveId || ALL_QUIZ_GROUPS_ID);
    }

    const defaultHeadline =
      kind === "poll"
        ? "Интерактивный опрос"
        : kind === "quiz"
          ? "Быстрый квиз"
          : "Итоги квиза";
    const defaultSubtitle =
      kind === "poll"
        ? "Голосуйте со смартфона в реальном времени"
        : kind === "quiz"
          ? "Баллы начисляются за правильный и быстрый ответ"
          : body.quizGroupTitle?.trim() || "Таблица лидеров";

    const slide: Slide = {
      ...existingSlide,
      // A template of another layout cannot stay on an interactive slide.
      ...(oldInteractive ? {} : { design: undefined, designLayout: undefined }),
      id: targetSlideId,
      productId: targetProductId,
      layout: "interactive",
      speakerNotes:
        body.speakerNotes !== undefined
          ? String(body.speakerNotes)
          : (existingSlide?.speakerNotes ?? "Интерактивный раунд со зрителями."),
      data: {
        ...oldInteractive?.data,
        interactiveType: kind,
        interactiveId,
        headline: (body.headline || "").trim() || (oldData?.headline ?? defaultHeadline),
        subtitle: body.subtitle !== undefined ? String(body.subtitle).trim() : (oldData?.subtitle ?? defaultSubtitle)
      }
    };

    if (existingSlideIdx >= 0) {
      deck.slides[existingSlideIdx] = slide;
    } else {
      deck.slides.push(slide);
    }

    const saved = deckStore.saveStudioMerge(
      req.params.deckId,
      login,
      isDirector,
      {
        baseVersion: existing.payload.version,
        deck,
        dirtySlideIds: [targetSlideId],
        deletedSlideIds: [],
        dirtyProductIds: [],
        deletedProductIds: [],
        metaDirty: false,
        structureDirty: true,
        interactiveDirty: true
      },
      process.env.PUBLIC_URL
    );
    if (!saved.ok) {
      return reply.code(saved.status).send({ error: saved.message });
    }
    syncActiveDeckIfMatched(req.params.deckId);
    const savedSlide = saved.payload.deck.slides.find((s) => s.id === targetSlideId) || slide;
    return {
      ok: true,
      slide: savedSlide,
      poll: savedPoll,
      quiz: savedQuiz,
      version: saved.payload.version
    };
  });

  app.post<{ Params: { deckId: string } }>("/api/studio/decks/:deckId/import-section", largeJson, async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    const body = (req.body ?? {}) as {
      productId?: string | null;
      newProduct?: { name: string; tagline?: string; themeId?: ThemeId; slotDurationSec?: number };
      sourceDeckId?: string;
      slides?: Slide[];
      polls?: Record<string, PollConfig>;
      quizzes?: Record<string, QuizConfig>;
    };
    const res = deckStore.importSectionToDeck(
      req.params.deckId,
      login,
      isDirector,
      body,
      process.env.PUBLIC_URL
    );
    if (!res.ok) {
      return reply.code(res.status).send({ error: res.message });
    }
    syncActiveDeckIfMatched(req.params.deckId);
    return {
      ok: true,
      ...res.payload,
      productId: res.productId,
      importedCount: res.importedCount,
      newProduct: res.newProduct
    };
  });

  app.post("/api/studio/ai/models", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин для работы с ИИ" });
    }
    const body = (req.body ?? {}) as {
      provider?: AiProviderType;
      apiKey?: string;
      baseUrl?: string;
      useTeamDefault?: boolean;
    };
    try {
      const ai = resolveAiCredentials(body, teamMode, login, body.useTeamDefault || undefined);
      const result = await listAvailableModels({
        provider: ai.provider || "llm-router",
        apiKey: ai.apiKey || "",
        baseUrl: ai.baseUrl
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

  app.post("/api/studio/ai/assist", largeJson, async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин для работы с ИИ" });
    }
    const body = (req.body ?? {}) as {
      provider?: AiProviderType;
      apiKey?: string;
      baseUrl?: string;
      model?: string;
      useTeamDefault?: boolean;
      action?: "improve-slide" | "generate-slides";
      prompt?: string;
      currentSlide?: Slide;
      deckTitle?: string;
      productName?: string;
      preferredDesign?: string;
    };
    if (body.action !== "improve-slide" && body.action !== "generate-slides") {
      return reply.code(400).send({ error: "Неизвестное действие ИИ" });
    }
    try {
      const ai = resolveAiCredentials(body, teamMode, login, body.useTeamDefault || undefined);
      const cat = designs.catalog(login, false);
      const result = await assistSlidesWithAi({
        provider: ai.provider || "llm-router",
        apiKey: ai.apiKey || "",
        baseUrl: ai.baseUrl,
        model: ai.model || "",
        action: body.action,
        prompt: body.prompt || "",
        currentSlide: body.currentSlide,
        deckTitle: body.deckTitle,
        productName: body.productName,
        designCatalog: cat,
        preferredDesign: body.preferredDesign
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

  const importPresentation = async (
    reply: FastifyReply,
    login: string,
    opts: Omit<
      Parameters<typeof parseUploadedPresentation>[0],
      "uploadsDir" | "fontsDir" | "onUpload" | "designCatalog" | "signal"
    >
  ) => {
    const stored: string[] = [];
    const abort = new AbortController();
    reply.raw.once("close", () => {
      if (!reply.raw.writableEnded) abort.abort();
    });
    // The client may have left while the file was still being received.
    if (reply.raw.destroyed) abort.abort();
    try {
      const preview = await parseUploadedPresentation({
        ...opts,
        signal: abort.signal,
        uploadsDir,
        fontsDir,
        onUpload: name => {
          stored.push(name);
          uploads?.register(name, login);
        },
        designCatalog: designs.catalog(login, false)
      });
      // Nobody will receive the preview, so its files must go too.
      abort.signal.throwIfAborted();
      return preview;
    } catch (err) {
      for (const name of stored) {
        fs.rmSync(path.join(uploadsDir, name), { force: true });
        uploads?.unregister(name);
      }
      throw err;
    }
  };

  // An import without a key means "no AI", so the team default needs an explicit flag here.
  const importAi = (
    f: { aiApiKey?: string; aiProvider?: string; aiBaseUrl?: string; aiModel?: string },
    useTeamDefault: boolean,
    login: string
  ) =>
    resolveAiCredentials(
      { apiKey: f.aiApiKey, provider: f.aiProvider as AiProviderType | undefined, baseUrl: f.aiBaseUrl, model: f.aiModel },
      teamMode,
      login,
      useTeamDefault
    );

  app.post("/api/studio/import-pptx/preview", largeJson, async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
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

        const ai = importAi(fields, fields.aiUseTeamDefault === "true", login);
        const preview = await importPresentation(reply, login, {
          filename,
          filePath: tmpFilePath,
          generateExact: fields.generateExact === "true" || fields.generateExact === "1",
          aiApiKey: ai.apiKey || undefined,
          aiProvider: ai.provider || undefined,
          aiBaseUrl: ai.baseUrl || undefined,
          aiModel: ai.model || undefined,
          aiCustomPrompt: fields.aiCustomPrompt || undefined,
          aiUseVision: fields.aiUseVision !== undefined ? fields.aiUseVision !== "false" : undefined,
          aiRestructureSlides:
            fields.aiRestructureSlides !== undefined ? fields.aiRestructureSlides !== "false" : undefined,
          aiDesign: fields.aiDesign || undefined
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
      aiUseTeamDefault?: boolean;
      aiCustomPrompt?: string;
      aiUseVision?: boolean;
      aiRestructureSlides?: boolean;
      aiDesign?: string;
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
      const ai = importAi(body, body.aiUseTeamDefault === true, login);
      const preview = await importPresentation(reply, login, {
        filename: body.filename || "presentation.pptx",
        buffer,
        generateExact: Boolean(body.generateExact),
        aiApiKey: ai.apiKey,
        aiProvider: ai.provider,
        aiBaseUrl: ai.baseUrl,
        aiModel: ai.model,
        aiCustomPrompt: body.aiCustomPrompt,
        aiUseVision: body.aiUseVision,
        aiRestructureSlides: body.aiRestructureSlides,
        aiDesign: body.aiDesign
      });
      return { ok: true, ...preview };
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : "Не удалось разобрать презентацию"
      });
    }
  });

  // Font management for accurate LibreOffice PPTX-to-PNG rendering
  app.get("/api/studio/fonts", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин" });
    }
    return {
      ok: true,
      customFonts: listCustomFonts(fontsDir)
    };
  });

  app.post("/api/studio/fonts/check", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин для проверки шрифтов" });
    }
    const body = (req.body ?? {}) as { fonts?: unknown };
    const fonts = Array.isArray(body.fonts)
      ? body.fonts.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 80)
      : [];
    const checked = await checkFontsAvailability(fontsDir, fonts);
    return { ok: true, ...checked };
  });

  app.post("/api/studio/fonts/upload", async (req, reply) => {
    const login = getStudioLogin(req);
    const isDirector = isDirectorHeader(req);
    if (login.length < 2 && !isDirector) {
      return reply.code(401).send({ error: "Введите логин для загрузки шрифтов" });
    }
    if (!req.isMultipart()) {
      return reply.code(400).send({ error: "Отправьте файлы шрифтов через multipart/form-data" });
    }

    const files: Array<{ filename: string; buffer: Buffer }> = [];
    let checkFontsRaw = "";
    let totalBytes = 0;

    try {
      for await (const part of req.parts({ limits: { files: 30, fileSize: 25 * 1024 * 1024, fields: 10 } })) {
        if (part.type === "file") {
          const chunks: Buffer[] = [];
          for await (const chunk of part.file) {
            const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
            totalBytes += buf.length;
            if (totalBytes > 25 * 1024 * 1024) {
              part.file.resume();
              return reply.code(400).send({ error: "Общий размер загружаемых шрифтов — до 25 МБ" });
            }
            chunks.push(buf);
          }
          if (part.file.truncated) {
            return reply.code(400).send({ error: "Размер файла шрифта превышает 25 МБ" });
          }
          files.push({
            filename: part.filename || "font.ttf",
            buffer: Buffer.concat(chunks)
          });
        } else if (part.fieldname === "checkFonts") {
          checkFontsRaw = typeof part.value === "string" ? part.value : String(part.value ?? "");
        }
      }
    } catch (err) {
      if ((err as { code?: string })?.code === "FST_REQ_FILE_TOO_LARGE" || (err as { code?: string })?.code === "FST_FILES_LIMIT") {
        return reply.code(400).send({ error: "Превышен лимит на загрузку файлов шрифтов (до 30 файлов, 25 МБ)" });
      }
      throw err;
    }

    if (files.length === 0) {
      return reply.code(400).send({ error: "Выберите хотя бы один файл шрифта (.ttf, .otf, .ttc, .zip)" });
    }

    const saved = await saveUploadedFonts(fontsDir, files);
    if (saved.uploaded.length === 0) {
      return reply.code(400).send({
        error: saved.rejected[0] || "Не удалось установить ни одного корректного шрифта"
      });
    }

    let available: string[] | undefined;
    let missing: string[] | undefined;
    if (checkFontsRaw.trim()) {
      try {
        const parsed = JSON.parse(checkFontsRaw) as unknown;
        if (Array.isArray(parsed)) {
          const checkList = parsed.map((f) => String(f || "").trim()).filter(Boolean).slice(0, 80);
          const recheck = await checkFontsAvailability(fontsDir, checkList);
          available = recheck.available;
          missing = recheck.missing;
        }
      } catch {
        // ignore invalid checkFonts JSON
      }
    }

    return {
      ok: true,
      uploaded: saved.uploaded,
      installedFamilies: saved.installedFamilies,
      rejected: saved.rejected,
      customFonts: listCustomFonts(fontsDir),
      ...(available !== undefined ? { available, missing } : {})
    };
  });

  const canManageBroadcast = (req: FastifyRequest, deckId: string, destructive = false) => {
    if (teamMode) return teamCanAccessDeck(req, deckId);
    const pin = typeof req.headers["x-director-pin"] === "string" ? req.headers["x-director-pin"] : undefined;
    const directorKey = typeof req.headers["x-director-key"] === "string" ? req.headers["x-director-key"] : undefined;
    // Classic public access alone must not grant a destructive reset.
    const login = getStudioLogin(req);
    if (destructive && login && deckStore.hasNamedOwner(deckId, login)) return true;
    return broadcastManager.isValidDirectorAuth(deckId, { pin, directorKey, login: destructive ? undefined : login }, directorPin);
  };

  app.post<{ Params: { deckId: string }; Body: { confirm?: string } }>("/api/decks/:deckId/reset-participation", async (req, reply) => {
    const { deckId } = req.params;
    if (teamMode) {
      // Admins still need access to the deck: the role alone never opens a private one.
      const canReset = teamCanAccessDeck(req, deckId) &&
        (req.teamUser!.role === "admin" || deckStore.hasNamedOwner(deckId, req.teamUser!.login));
      if (!canReset) return reply.code(403).send({ error: "Сбросить участие может владелец презентации или администратор с доступом к ней" });
    } else if (!canManageBroadcast(req, deckId, true)) {
      return reply.code(403).send({ error: "Нужны права владельца или режиссёра" });
    }
    if (req.body?.confirm !== deckId) return reply.code(400).send({ error: "Подтвердите сброс данных этой презентации" });
    const room = broadcastManager.getOrCreateRoom(deckId);
    if (!room) return reply.code(404).send({ error: "Презентация не найдена" });
    room.interactive.resetParticipation();
    room.store.resetWinter();
    resetReport(room);
    broadcastParticipationReset(deckId);
    return { ok: true };
  });

  // Per-deck broadcast curtain update
  app.put<{ Params: { deckId: string } }>("/api/decks/:deckId/curtain", async (req, reply) => {
    const { deckId } = req.params;
    const login = getStudioLogin(req) || undefined;
    if (!canManageBroadcast(req, deckId)) {
      return reply.code(401).send({ error: "Нет доступа к управлению эфиром" });
    }

    const patch = (req.body ?? {}) as Partial<CurtainConfig>;
    const mediaError = deckStore.mediaAttachmentError({ curtain: patch as CurtainConfig }, login ?? "");
    if (mediaError) return reply.code(403).send({ error: mediaError });
    const updated = deckStore.updateCurtainForDeck(deckId, patch, process.env.PUBLIC_URL);
    if (!updated) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    const room = broadcastManager.syncDeckIfLoaded(deckId) ?? broadcastManager.getOrCreateRoom(deckId);
    if (room && patch.effect) {
      room.store.setCurtainEffect(patch.effect);
    }
    broadcastDeckAndSnapshot(deckId);
    return { ok: true, deck: updated };
  });

  app.get<{ Params: { deckId: string } }>("/api/decks/:deckId/export/json", async (req, reply) => {
    if (teamMode && !teamCanAccessDeck(req, req.params.deckId)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const room = broadcastManager.getOrCreateRoom(req.params.deckId);
    if (!room) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    reply.header("Content-Type", "application/json; charset=utf-8");
    reply.header("Cache-Control", "private, no-store");
    reply.header("Content-Disposition", `attachment; filename="${req.params.deckId}-interactive.json"`);
    return {
      deckId: room.deckId,
      title: room.views.team.title,
      ...(canManageBroadcast(req, room.deckId, true) ? { shows: readReports(room) } : {}),
      ...room.interactive.getExportBundle()
    };
  });

  app.get<{ Params: { deckId: string } }>("/api/decks/:deckId/export/csv", async (req, reply) => {
    if (teamMode && !teamCanAccessDeck(req, req.params.deckId)) {
      return reply.code(403).send({ error: "Нет доступа к презентации" });
    }
    const room = broadcastManager.getOrCreateRoom(req.params.deckId);
    if (!room) {
      return reply.code(404).send({ error: "Презентация не найдена" });
    }
    reply.header("Content-Type", "text/csv; charset=utf-8");
    reply.header("Cache-Control", "private, no-store");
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
    port,
    close: async () => {
      for (const id of broadcastManager.listLiveStatuses().keys()) flushReport(broadcastManager.getRoomIfLoaded(id));
      disposeGateway();
      await io.close();
      await app.close();
      db.close();
    }
  };
}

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

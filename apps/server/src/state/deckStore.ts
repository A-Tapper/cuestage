import { currentSlide, inStudioOrder, transitionTime, gameConfigError } from "@annual/shared";
import { stageSlide, viewerDeck } from "./audience.js";
import { applyStudioPatch, deckContentError, importedDeckError, slideListError } from "./studioPatch.js";
import { deleteParticipation } from "../interactive/participation.js";
import { visualUploadNames, type TeamUploads } from "../team/uploads.js";
import crypto from "node:crypto";
import {
  MOOD_THEMES,
  getQuizGroupMeta,
  PRESENTATION_CONFIG,
  type CurtainConfig,
  type DeckRevision,
  type DeckSummary,
  type PollConfig,
  type PresentationConfig,
  type Product,
  type PublicPresentationConfig,
  type QuizConfig,
  type Slide,
  type StudioDeckPayload,
  type StudioSavePayload,
  type StudioPatchPayload,
  type StudioStructureOp,
  type ThemeId
} from "@annual/shared";
import type { AppDatabase } from "../db/database.js";
import type { DesignRegistry } from "../team/designs.js";

function cloneConfig(cfg: PresentationConfig): PresentationConfig {
  return JSON.parse(JSON.stringify(cfg)) as PresentationConfig;
}

export class DeckImportError extends Error {
  constructor(message: string, readonly status = 403) { super(message); }
}

const DEFAULT_DECK_ID = "deck-annual-2026";

export function normalizeLogin(raw: string | undefined | null): string {
  return (raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9а-яё._@-]/g, "")
    .slice(0, 32);
}

interface RawDeckRow {
  id: string;
  title: string;
  config_json: string;
  is_active: number;
  updated_at: number;
  owner_login: string;
  shared_with_json: string;
  is_public: number;
  version: number;
}

interface ParsedDeckRecord {
  id: string;
  title: string;
  config: PresentationConfig;
  isActive: boolean;
  updatedAt: number;
  ownerLogin: string;
  sharedWith: string[];
  isPublic: boolean;
  version: number;
}

function buildStarterDeckConfig(title: string, subtitle: string): PresentationConfig {
  const base = cloneConfig(PRESENTATION_CONFIG);
  const prodId = "prod-01";
  return {
    ...base,
    speakers: [],
    title: title.trim() || "Новая презентация",
    subtitle: subtitle.trim() || "Собрано в конструкторе",
    year: new Date().getFullYear(),
    curtain: {
      badge: "PRESENTATION",
      title: title.trim() || "Новая презентация",
      subtitle: subtitle.trim() || "Нажмите «Раздвинуть шторки» для старта",
      effect: "spotlights"
    },
    products: [
      {
        id: prodId,
        index: 1,
        code: "01",
        name: "Раздел 1",
        tagline: "Ключевые идеи и результаты",
        themeId: "aurora-gold",
        slotDurationSec: 480,
        theme: {
          accent: MOOD_THEMES["aurora-gold"].accent,
          accentText: MOOD_THEMES["aurora-gold"].accentText,
          accentSoft: MOOD_THEMES["aurora-gold"].accentSoft,
          accentBorder: MOOD_THEMES["aurora-gold"].accentBorder,
          accentGlow: MOOD_THEMES["aurora-gold"].accentGlow,
          accentGlowStrong: MOOD_THEMES["aurora-gold"].accentGlowStrong
        },
        speakerIds: []
      }
    ],
    slides: [
      {
        id: `slide-anchor-${crypto.randomUUID().slice(0, 6)}`,
        productId: null,
        layout: "anchor",
        speakerNotes: "Вступительный якорь внимания.",
        data: {
          eyebrow: "ПРЕЗЕНТАЦИЯ",
          bigValue: "01",
          headline: title.trim() || "Новая презентация",
          subtext: subtitle.trim() || "Ключевой фокус выступления"
        }
      },
      {
        id: `slide-ch-${crypto.randomUUID().slice(0, 6)}`,
        productId: prodId,
        layout: "chapter",
        speakerNotes: "Первый раздел презентации.",
        data: {
          milestone: "Главная цель или результат раздела",
          statusLabel: "Глава 01"
        }
      }
    ],
    polls: {},
    quizzes: {}
  };
}

function studioFingerprint(deck: PresentationConfig) {
  const hash = (input: unknown) => crypto.createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const items = <T extends {id: string}>(list: T[]) => new Map(list.map(item => [item.id, hash(item)]));
  return {
    slides: items(deck.slides ?? []),
    products: items(deck.products ?? []),
    order: hash([(deck.slides ?? []).map(s => s.id), (deck.products ?? []).map(p => p.id)]),
    metadata: hash([deck.title, deck.subtitle, deck.year, deck.bgStyle, deck.zoomCleanMode, deck.curtain, deck.transitionMs]),
    interactive: hash([deck.polls, deck.quizzes]),
  };
}

// List previews go to everyone who can open the deck: same projection as the hall screen,
// without quiz answers or players, and small enough to repeat for every deck.
function coverSlide(first: Slide | undefined): Slide | undefined {
  if (!first || first.layout === "sandbox" || first.layout === "interactive") return undefined;
  try {
    let slide = stageSlide(currentSlide(first));
    if (slide.layout === "hero" && slide.data.quizCorrectIndex != null) {
      slide = { ...slide, data: { ...slide.data, quizCorrectIndex: -1 } };
    } else if (slide.layout === "canvas") {
      const { backgroundVideoUrl: _video, backgroundHtmlCode: _html, ...data } = slide.data;
      slide = { ...slide, data: { ...data, backgroundMode: "image",
        elements: data.elements.filter(el => el && !["video", "html", "embed"].includes(el.type)) } };
    }
    return JSON.stringify(slide).length > 60_000 ? undefined : slide;
  } catch {
    return undefined; // a malformed stored slide must not break the list
  }
}

function contentSummary(config: PresentationConfig) {
  return {
    subtitle: config.subtitle || "",
    year: config.year || 2026,
    productsCount: config.products?.length ?? 0,
    slidesCount: config.slides?.length ?? 0,
    firstSlideLayout: config.slides?.[0]?.designLayout,
    firstSlideDesign: config.slides?.[0]?.design,
    coverSlide: coverSlide(config.slides?.[0])
  };
}

// A new choice poll needs two options. The other modes define their own answers.
function importablePoll(poll: PollConfig | undefined): poll is PollConfig {
  return Array.isArray(poll?.options) && ((poll.pollMode ?? "choice") !== "choice" || poll.options.length >= 2);
}

export class DeckStore {
  private readonly summaries = new Map<string, { version: number; title: string; content: ReturnType<typeof contentSummary> }>();

  onRevision?: (deckId: string, version: number) => void;

  // Keep only identifiers, never presentation contents or access decisions. A missed
  // revision, reorder, import or restart falls back to the full authorized response.
  private lastEdits = new Map<string, { version: number; slides: Set<string>; products: Set<string> }>();

  studioUpdate(payload: StudioDeckPayload, since?: number) {
    const { meta, deck, version } = payload;
    const edit = this.lastEdits.get(meta.id);
    if (!edit || edit.version !== version || since !== version - 1) return payload;
    return { ...payload, deltaFrom: since, deck: {
      ...deck,
      slides: deck.slides.filter(slide => edit.slides.has(slide.id)),
      products: deck.products.filter(product => edit.products.has(product.id))
    } };
  }

  private archivedConfig(deckId: string, version: number): PresentationConfig | undefined {
    if (!Number.isSafeInteger(version) || version < 1) return;
    const row = this.db.db.prepare("SELECT config_json FROM deck_history WHERE deck_id = ? AND version = ?")
      .get(deckId, version);
    if (row) return inStudioOrder(JSON.parse(String(row.config_json)) as PresentationConfig);
  }

  history(deckId: string, login: string) {
    const rec = this.loadDeckRecord(deckId);
    if (!rec || !login || !this.isOwnerRecord(rec, login)) return;
    const revisions = this.db.db.prepare(
      "SELECT version, title, saved_at AS savedAt, slide_count AS slideCount FROM deck_history WHERE deck_id = ? ORDER BY version DESC"
    ).all(deckId).map((row): DeckRevision => ({
      version: Number(row.version), title: String(row.title),
      savedAt: Number(row.savedAt), slideCount: Number(row.slideCount)
    }));
    return { version: rec.version, revisions };
  }

  restore(deckId: string, login: string, version: number, baseVersion?: number) {
    const rec = this.loadDeckRecord(deckId);
    if (!rec || !login || !this.isOwnerRecord(rec, login)) {
      return { ok: false, status: 403, message: "Только владелец может восстановить версию." } as const;
    }
    if (rec.version !== baseVersion) return this.versionConflict();
    const snapshot = this.archivedConfig(deckId, version);
    if (!snapshot) return { ok: false, status: 404, message: "Версия не найдена в истории." } as const;
    // The snapshot is server-owned. Its attachments may no longer be on the current slides.
    snapshot.directorPin = rec.config.directorPin;
    snapshot.stageKey = rec.config.stageKey;
    const designError = this.teamDesigns?.validateChanges(snapshot.slides, rec.config.slides);
    if (designError) return { ok: false, status: 400, message: designError } as const;
    return this.replaceContent(rec, snapshot, login);
  }

  private versionConflict() {
    return { ok: false, status: 409, message: "Версии не совпадают. Откройте свежую версию в Studio или импортируйте файл как копию." } as const;
  }

  private replaceContent(rec: ParsedDeckRecord, next: PresentationConfig, login: string) {
    const error = this.interactiveChangeError(rec.id, next);
    if (error) return { ok: false, status: 409, message: error } as const;
    const version = this.persistDeckRecord(rec.id, next, rec.version);
    if (!version) return this.versionConflict();
    const updated = this.loadDeckRecord(rec.id) ?? { ...rec, config: next, version };
    return { ok: true, deck: this.toSummary(updated, login), version } as const;
  }
  private activeDeckId: string = DEFAULT_DECK_ID;
  private config: PresentationConfig;

  constructor(
    private readonly db: AppDatabase,
    private readonly teamDesigns?: DesignRegistry,
    private readonly teamUploads?: TeamUploads,
    private readonly musicExists?: (filename: string) => boolean
  ) {
    const existingRows = this.db.db
      .prepare("SELECT id, title, config_json, is_active, updated_at FROM decks ORDER BY updated_at DESC")
      .all() as { id: string; title: string; config_json: string; is_active: number; updated_at: number }[];

    if (existingRows.length === 0) {
      const legacy = this.db.getKv<PresentationConfig | null>("deck_config", null);
      const initialCfg =
        legacy && Array.isArray(legacy.products) && Array.isArray(legacy.slides) && legacy.curtain
          ? { ...legacy, id: DEFAULT_DECK_ID }
          : { ...cloneConfig(PRESENTATION_CONFIG), id: DEFAULT_DECK_ID };

      this.activeDeckId = DEFAULT_DECK_ID;
      this.config = inStudioOrder(initialCfg);
      this.db.db
        .prepare(
          "INSERT INTO decks (id, title, config_json, is_active, updated_at, owner_login, shared_with_json, is_public, version) VALUES (?, ?, ?, 1, ?, '', '[]', 1, 1)"
        )
        .run(DEFAULT_DECK_ID, initialCfg.title, JSON.stringify(this.config), Date.now());
    } else {
      const activeRow = existingRows.find((r) => Number(r.is_active) === 1) ?? existingRows[0];
      this.activeDeckId = activeRow.id;
      this.config = inStudioOrder(JSON.parse(activeRow.config_json) as PresentationConfig);
      this.config.id = activeRow.id;
      if (Number(activeRow.is_active) !== 1) {
        this.db.db.prepare("UPDATE decks SET is_active = CASE WHEN id = ? THEN 1 ELSE 0 END").run(activeRow.id);
      }
    }
  }

  private parseRow(r: RawDeckRow): ParsedDeckRecord {
    // Older decks can have a different section order in the flat slide array.
    // Project that order on read; opening a deck must not create a revision.
    const config = inStudioOrder(JSON.parse(r.config_json) as PresentationConfig);
    config.id = r.id;
    return {
      id: r.id,
      title: config.title || r.title,
      config,
      isActive: Number(r.is_active) === 1,
      updatedAt: Number(r.updated_at),
      ...this.accessFields(r),
      version: Number(r.version) || 1
    };
  }

  private loadDeckRecord(deckId: string): ParsedDeckRecord | null {
    const row = this.db.db
      .prepare(
        "SELECT id, title, config_json, is_active, updated_at, owner_login, shared_with_json, is_public, version FROM decks WHERE id = ?"
      )
      .get(deckId) as RawDeckRow | undefined;
    return row ? this.parseRow(row) : null;
  }

  private interactiveChangeError(deckId: string, next: PresentationConfig): string | undefined {
    for (const [id, cfg] of Object.entries(next.polls)) {
      if (!cfg || cfg.id !== id) return "Некорректная привязка опроса";
      const error = gameConfigError(cfg);
      if (error) return error;
    }
    const previous = this.loadDeckRecord(deckId)?.config;
    if (!previous) return;
    const usedPoll = this.db.db.prepare("SELECT 1 FROM poll_votes WHERE poll_id = ? LIMIT 1");
    const usedQuiz = this.db.db.prepare("SELECT 1 FROM quiz_answers WHERE quiz_id = ? LIMIT 1");
    for (const [id, poll] of Object.entries(previous.polls)) {
      const updated = next.polls[id];
      if ((!updated || poll.question !== updated.question || Boolean(poll.multiSelect) !== Boolean(updated.multiSelect) ||
          (poll.pollMode ?? "choice") !== (updated.pollMode ?? "choice") || poll.targetNumber !== updated.targetNumber ||
          JSON.stringify(poll.options) !== JSON.stringify(updated.options)) &&
          usedPoll.get(`${deckId}::${id}`)) {
        return "В опросе уже есть голоса. Сбросьте результаты или создайте новый опрос.";
      }
    }
    for (const [id, quiz] of Object.entries(previous.quizzes)) {
      const updated = next.quizzes[id];
      if ((!updated || quiz.question !== updated.question || JSON.stringify(quiz.options) !== JSON.stringify(updated.options) ||
          quiz.correctIndex !== updated.correctIndex || quiz.durationSec !== updated.durationSec ||
          getQuizGroupMeta(quiz).groupId !== getQuizGroupMeta(updated).groupId ||
          getQuizGroupMeta(quiz).title !== getQuizGroupMeta(updated).title) &&
          usedQuiz.get(`${deckId}::${id}`)) {
        return "В викторине уже есть ответы. Сбросьте результаты или создайте новую викторину.";
      }
    }
  }

  mediaAttachmentError(config: Partial<PresentationConfig>, login: string, undoDeckId?: string): string | undefined {
    const names = visualUploadNames(config);
    for (const name of names) if (/\.mp3$/i.test(name)) return "MP3 можно прикрепить только к музыке заставки.";
    const { musicUrl, musicVolume } = config.curtain ?? {};
    if (musicVolume !== undefined && (!Number.isFinite(musicVolume) || musicVolume < 0 || musicVolume > 100)) {
      return "Громкость должна быть от 0 до 100.";
    }
    if (musicUrl !== undefined && musicUrl !== "") {
      if (typeof musicUrl !== "string" || !/^\/uploads\/[a-zA-Z0-9_-]+\.mp3$/.test(musicUrl)) return "Загрузите файл MP3 для заставки.";
      const name = musicUrl.slice("/uploads/".length);
      if (!this.musicExists?.(name)) return "Медиафайл недоступен. Загрузите его в рабочее пространство заново.";
      names.add(name);
    }
    return this.teamUploads?.attachmentError(names, login, id => Boolean(login) && this.canAccessDeck(id, login), undoDeckId);
  }

  private persistDeckRecord(deckId: string, config: PresentationConfig, expectedVersion?: number): number {
    config.slides = inStudioOrder(config).slides;
    config.id = deckId;
    const now = Date.now();
    const row = this.db.db.prepare(
      "UPDATE decks SET title = ?, config_json = ?, updated_at = ?, version = version + 1 " +
      "WHERE id = ? AND version = coalesce(?, version) RETURNING version"
    ).get(config.title, JSON.stringify(config), now, deckId, expectedVersion ?? null);
    if (!row) return 0;

    if (deckId === this.activeDeckId) {
      this.config = config;
    }

    this.onRevision?.(deckId, Number(row.version));
    return Number(row.version);
  }

  private persistActiveConfig(): void {
    this.persistDeckRecord(this.activeDeckId, this.config);
  }

  toPublicConfig(cfg: PresentationConfig, deckId: string, publicUrlOverride?: string): PublicPresentationConfig {
    const { directorPin: _pin, ...rest } = cfg;
    return {
      ...rest,
      slides: rest.slides.map(currentSlide),
      id: deckId,
      publicUrl: publicUrlOverride
    };
  }

  private toSummary(rec: ParsedDeckRecord, login?: string): DeckSummary {
    return this.summaryOf(rec, contentSummary(rec.config), login);
  }

  private summaryOf(rec: Omit<ParsedDeckRecord, "config">, content: ReturnType<typeof contentSummary>, login?: string): DeckSummary {
    const norm = normalizeLogin(login);
    let role: DeckSummary["role"] = "public";
    if (norm && rec.ownerLogin === norm) role = "owner";
    else if (norm && rec.sharedWith.includes(norm)) role = "editor";
    else if (rec.isPublic || !rec.ownerLogin) role = "public";

    return {
      id: rec.id,
      title: rec.title,
      ...content,
      isActive: rec.isActive,
      updatedAt: rec.updatedAt,
      ownerLogin: rec.ownerLogin,
      sharedWith: rec.sharedWith,
      isPublic: rec.isPublic,
      role
    };
  }

  private accessFields(r: Pick<RawDeckRow, "owner_login" | "is_public" | "shared_with_json">) {
    let sharedWith: string[] = [];
    try {
      const arr = JSON.parse(r.shared_with_json || "[]");
      if (Array.isArray(arr)) {
        sharedWith = arr.map((x) => normalizeLogin(String(x))).filter(Boolean);
      }
    } catch {
      sharedWith = [];
    }
    return { ownerLogin: normalizeLogin(r.owner_login), isPublic: Number(r.is_public) === 1, sharedWith };
  }

  private canAccessRecord(rec: Pick<ParsedDeckRecord, "sharedWith" | "ownerLogin" | "isPublic">, login: string, isDirector = false): boolean {
    if (isDirector) return true;
    const norm = normalizeLogin(login);
    if (!norm) return false;
    if (rec.isPublic || !rec.ownerLogin) return true;
    if (rec.ownerLogin === norm) return true;
    return rec.sharedWith.includes(norm);
  }

  private isOwnerRecord(rec: ParsedDeckRecord, login: string, isDirector = false): boolean {
    if (isDirector) return true;
    const norm = normalizeLogin(login);
    if (!norm) return false;
    return !rec.ownerLogin || rec.ownerLogin === norm;
  }

  hasNamedOwner(deckId: string, login: string): boolean {
    const row = this.db.db.prepare("SELECT owner_login FROM decks WHERE id = ?").get(deckId) as { owner_login: string } | undefined;
    return !!login && !!row && normalizeLogin(row.owner_login) === normalizeLogin(login);
  }

  canAccessDeck(deckId: string, login: string, isDirector = false): boolean {
    // A director sends a control packet for each click. Leave the slide JSON in SQLite.
    const row = this.db.db.prepare("SELECT owner_login, is_public, shared_with_json FROM decks WHERE id = ?")
      .get(deckId) as Pick<RawDeckRow, "owner_login" | "is_public" | "shared_with_json"> | undefined;
    return !!row && this.canAccessRecord(this.accessFields(row), login, isDirector);
  }

  getConfig(): PresentationConfig {
    return this.config;
  }

  getPublicConfig(publicUrlOverride?: string): PublicPresentationConfig {
    return this.toPublicConfig(this.config, this.activeDeckId, publicUrlOverride);
  }

  getRawConfigById(deckId: string): PresentationConfig | null {
    const rec = this.loadDeckRecord(deckId);
    return rec ? rec.config : null;
  }

  private getPublicConfigById(deckId: string, publicUrlOverride?: string): PublicPresentationConfig | null {
    const rec = this.loadDeckRecord(deckId);
    return rec ? this.toPublicConfig(rec.config, rec.id, publicUrlOverride) : null;
  }

  getDeckVersionInfo(deckId: string): { version: number; updatedAt: number } | null {
    const row = this.db.db
      .prepare("SELECT version, updated_at FROM decks WHERE id = ?")
      .get(deckId) as { version: number; updated_at: number } | undefined;
    if (!row) return null;
    return {
      version: Number(row.version) || 1,
      updatedAt: Number(row.updated_at) || 0
    };
  }

  // Deck contents stay in SQLite until a listed deck changes.
  private accessibleDecks(login: string, isDirector: boolean) {
    const rows = this.db.db
      .prepare(
        "SELECT id, version, is_active, updated_at, owner_login, shared_with_json, is_public FROM decks INDEXED BY decks_list ORDER BY is_active DESC, updated_at DESC"
      )
      .all() as unknown as Omit<RawDeckRow, "title" | "config_json">[];
    if (this.summaries.size > rows.length) {
      const ids = new Set(rows.map((r) => r.id));
      for (const id of this.summaries.keys()) if (!ids.has(id)) this.summaries.delete(id);
    }
    return rows
      .map((r) => ({
        id: r.id,
        isActive: Number(r.is_active) === 1,
        updatedAt: Number(r.updated_at),
        ...this.accessFields(r),
        version: Number(r.version) || 1
      }))
      .filter((rec) => this.canAccessRecord(rec, login, isDirector));
  }

  countDecks(login: string, isDirector: boolean): number {
    return this.accessibleDecks(login, isDirector).length;
  }

  getAudienceConfigById(deckId: string, publicUrlOverride?: string): PublicPresentationConfig | null {
    const config = this.getPublicConfigById(deckId, publicUrlOverride);
    return config && viewerDeck(config, "phone");
  }

  listDecksForUser(login: string, isDirector = false): DeckSummary[] {
    return this.accessibleDecks(login, isDirector).map((rec) => {
      let cached = this.summaries.get(rec.id);
      if (cached?.version !== rec.version) {
        const { title, config } = this.loadDeckRecord(rec.id)!;
        cached = { version: rec.version, title, content: contentSummary(config) };
        this.summaries.set(rec.id, cached);
      }
      return this.summaryOf({ ...rec, title: cached.title }, cached.content, login);
    });
  }

  getDeckForStudio(
    deckId: string,
    login: string,
    isDirector = false,
    publicUrlOverride?: string
  ): { ok: true; payload: StudioDeckPayload } | { ok: false; status: number; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) {
      return { ok: false, status: 404, message: "Презентация не найдена" };
    }
    if (!this.canAccessRecord(rec, login, isDirector)) {
      return { ok: false, status: 403, message: "Нет доступа к этой презентации. Попросите владельца добавить ваш логин." };
    }
    return {
      ok: true,
      payload: {
        deck: this.toPublicConfig(rec.config, rec.id, publicUrlOverride),
        meta: this.toSummary(rec, login),
        version: rec.version
      }
    };
  }

  createDeckForUser(opts: {
    title: string;
    subtitle?: string;
    cloneFromId?: string;
    ownerLogin: string;
    isPublic?: boolean;
  }): DeckSummary {
    const newId = `deck-${crypto.randomUUID().slice(0, 8)}`;
    const owner = normalizeLogin(opts.ownerLogin);
    const isPublic = opts.isPublic !== undefined ? Boolean(opts.isPublic) : owner === "";
    let newConfig: PresentationConfig;

    if (opts.cloneFromId) {
      const row = this.loadDeckRecord(opts.cloneFromId);
      newConfig = row ? cloneConfig(row.config) : cloneConfig(this.config);
      newConfig.id = newId;
      newConfig.title = opts.title.trim() || `${newConfig.title} (копия)`;
      if (opts.subtitle !== undefined) {
        newConfig.subtitle = opts.subtitle.trim();
      }
    } else {
      newConfig = buildStarterDeckConfig(opts.title, opts.subtitle ?? "");
      newConfig.id = newId;
      if (this.teamDesigns) newConfig.stageKey = "";
    }

    const now = Date.now();
    this.db.db
      .prepare(
        "INSERT INTO decks (id, title, config_json, is_active, updated_at, owner_login, shared_with_json, is_public, version) VALUES (?, ?, ?, 0, ?, ?, '[]', ?, 1)"
      )
      .run(newId, newConfig.title, JSON.stringify(newConfig), now, owner, isPublic ? 1 : 0);

    return {
      id: newId,
      title: newConfig.title,
      subtitle: newConfig.subtitle,
      year: newConfig.year,
      productsCount: newConfig.products.length,
      slidesCount: newConfig.slides.length,
      coverSlide: coverSlide(newConfig.slides[0]),
      isActive: false,
      updatedAt: now,
      ownerLogin: owner,
      sharedWith: [],
      isPublic,
      role: owner ? "owner" : "public"
    };
  }

  updateDeckSharing(
    deckId: string,
    actorLogin: string,
    patch: { sharedWith?: string[]; isPublic?: boolean },
    isDirector = false
  ): { ok: true; meta: DeckSummary } | { ok: false; status: number; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return { ok: false, status: 404, message: "Презентация не найдена" };
    if (!this.isOwnerRecord(rec, actorLogin, isDirector)) {
      return { ok: false, status: 403, message: "Управлять доступом может только владелец презентации" };
    }

    const nextShared =
      patch.sharedWith !== undefined
        ? Array.from(
            new Set(
              patch.sharedWith
                .map((s) => normalizeLogin(s))
                .filter((s) => s.length >= 2 && s !== rec.ownerLogin)
            )
          )
        : rec.sharedWith;
    const nextPublic = patch.isPublic !== undefined ? Boolean(patch.isPublic) : rec.isPublic;

    this.db.db
      .prepare("UPDATE decks SET shared_with_json = ?, is_public = ?, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(nextShared), nextPublic ? 1 : 0, Date.now(), deckId);

    const updated = this.loadDeckRecord(deckId)!;
    return { ok: true, meta: this.toSummary(updated, actorLogin) };
  }

  deleteDeck(deckId: string): { ok: true } | { ok: false; message: string } {
    if (deckId === this.activeDeckId) {
      return { ok: false, message: "Нельзя удалить активную презентацию" };
    }
    const countRow = this.db.db.prepare("SELECT COUNT(*) as cnt FROM decks").get() as { cnt: number };
    if (Number(countRow?.cnt ?? 0) <= 1) {
      return { ok: false, message: "Должна остаться хотя бы одна презентация" };
    }
    this.db.db.exec("BEGIN IMMEDIATE");
    try {
      const res = this.db.db.prepare("DELETE FROM decks WHERE id = ?").run(deckId);
      if (!Number(res.changes)) {
        this.db.db.exec("ROLLBACK");
        return { ok: false, message: "Презентация не найдена" };
      }
      deleteParticipation(this.db, deckId);
      for (const key of [`broadcast_meta:${deckId}`, `session_nav:${deckId}`, `reactions_enabled:${deckId}`]) {
        this.db.db.prepare("DELETE FROM kv_state WHERE key = ?").run(key);
      }
      this.db.db.exec("COMMIT");
      return { ok: true };
    } catch (error) {
      this.db.db.exec("ROLLBACK");
      throw error;
    }
  }

  deleteDeckForUser(
    deckId: string,
    actorLogin: string,
    isDirector = false
  ): { ok: true } | { ok: false; status: number; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return { ok: false, status: 404, message: "Презентация не найдена" };
    if (!this.isOwnerRecord(rec, actorLogin, isDirector)) {
      return { ok: false, status: 403, message: "Удалить презентацию может только её владелец" };
    }
    const res = this.deleteDeck(deckId);
    if (!res.ok) return { ok: false, status: 400, message: res.message };
    return { ok: true };
  }

  importDeckForUser(
    rawConfig: Partial<PresentationConfig>,
    ownerLogin: string,
    titleOverride?: string,
    isPublic = false
  ): DeckSummary {
    const mediaError = this.mediaAttachmentError(rawConfig, normalizeLogin(ownerLogin));
    if (mediaError) throw new DeckImportError(mediaError);
    const newId = `deck-${crypto.randomUUID().slice(0, 8)}`;
    const owner = normalizeLogin(ownerLogin);
    const title = String(titleOverride || rawConfig.title || "").trim().slice(0, 100) || "Импортированная презентация";
    const base = buildStarterDeckConfig(title, "");
    const hasSlides = Array.isArray(rawConfig.slides) && rawConfig.slides.length > 0;
    const merged: PresentationConfig = {
      ...base,
      ...rawConfig,
      id: newId,
      directorPin: base.directorPin,
      title,
      subtitle: rawConfig.subtitle ?? "",
      year: rawConfig.year ?? base.year,
      curtain: rawConfig.curtain ?? base.curtain,
      transitionMs: transitionTime(rawConfig.transitionMs),
      products: Array.isArray(rawConfig.products) ? rawConfig.products : hasSlides ? [] : base.products,
      slides: hasSlides ? rawConfig.slides! : base.slides,
      stageKey: this.teamDesigns ? "" : rawConfig.stageKey ?? base.stageKey,
      speakers: Array.isArray(rawConfig.speakers) ? rawConfig.speakers : [],
      polls: rawConfig.polls ?? {},
      quizzes: rawConfig.quizzes ?? {}
    };
    const contentError = importedDeckError(merged);
    if (contentError) throw new DeckImportError(contentError, 400);
    for (const cfg of Object.values(merged.polls)) {
      const error = gameConfigError(cfg);
      if (error) throw new DeckImportError(error, 400);
    }

    const now = Date.now();
    this.db.db
      .prepare(
        "INSERT INTO decks (id, title, config_json, is_active, updated_at, owner_login, shared_with_json, is_public, version) VALUES (?, ?, ?, 0, ?, ?, '[]', ?, 1)"
      )
      .run(newId, merged.title, JSON.stringify(inStudioOrder(merged)), now, owner, isPublic ? 1 : 0);

    return {
      id: newId,
      title: merged.title,
      subtitle: merged.subtitle,
      year: merged.year,
      productsCount: merged.products.length,
      slidesCount: merged.slides.length,
      coverSlide: coverSlide(inStudioOrder(merged).slides[0]),
      isActive: false,
      updatedAt: now,
      ownerLogin: owner,
      sharedWith: [],
      isPublic,
      role: owner ? "owner" : "public"
    };
  }

  exportDeck(deckId: string): PublicPresentationConfig | null {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return null;
    return this.toPublicConfig(rec.config, rec.id);
  }

  updateDeckFromImport(
    deckId: string,
    rawConfig: Partial<PresentationConfig>,
    actorLogin: string,
    baseVersion: number | undefined,
    titleOverride?: string
  ): { ok: true; deck: DeckSummary; version: number } | { ok: false; status: number; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return { ok: false, status: 404, message: "Презентация не найдена" };
    const login = normalizeLogin(actorLogin);
    if (!this.canAccessRecord(rec, login)) {
      return { ok: false, status: 403, message: "Нет доступа к этой презентации" };
    }
    if (baseVersion !== rec.version) return this.versionConflict();
    const slides = Array.isArray(rawConfig.slides) ? rawConfig.slides : [];
    if (slides.length < 1 || slides.some((s) => !s || typeof s !== "object" || typeof s.id !== "string")) {
      return { ok: false, status: 400, message: "Добавьте хотя бы один слайд с идентификатором" };
    }
    const designError = this.teamDesigns?.validateChanges(slides, rec.config.slides);
    if (designError) return { ok: false, status: 400, message: designError };
    const mediaError = this.mediaAttachmentError({ slides, curtain: rawConfig.curtain }, login);
    if (mediaError) return { ok: false, status: 403, message: mediaError };

    const merged: PresentationConfig = {
      ...rec.config,
      id: deckId,
      directorPin: rec.config.directorPin,
      title: (titleOverride || rawConfig.title || rec.config.title).trim().slice(0, 100) || rec.config.title,
      subtitle: rawConfig.subtitle !== undefined ? String(rawConfig.subtitle).trim().slice(0, 200) : rec.config.subtitle,
      year: rawConfig.year !== undefined ? Number(rawConfig.year) || rec.config.year : rec.config.year,
      bgStyle: rawConfig.bgStyle !== undefined ? rawConfig.bgStyle : rec.config.bgStyle,
      zoomCleanMode: rawConfig.zoomCleanMode !== undefined ? Boolean(rawConfig.zoomCleanMode) : rec.config.zoomCleanMode,
      transitionMs: transitionTime(rawConfig.transitionMs ?? rec.config.transitionMs),
      curtain: rawConfig.curtain ? { ...rec.config.curtain, ...rawConfig.curtain } : rec.config.curtain,
      products: Array.isArray(rawConfig.products) ? rawConfig.products : rec.config.products,
      slides,
      polls: rawConfig.polls && typeof rawConfig.polls === "object" ? rawConfig.polls : rec.config.polls,
      quizzes: rawConfig.quizzes && typeof rawConfig.quizzes === "object" ? rawConfig.quizzes : rec.config.quizzes
    };
    const contentError = importedDeckError(merged);
    if (contentError) return { ok: false, status: 400, message: contentError };
    return this.replaceContent(rec, merged, login);
  }

  // Granular collaborative studio mutations
  patchSlide(
    deckId: string,
    slideId: string,
    slide: Slide,
    login = ""
  ): { ok: true; version: number; slide: Slide } | { ok: false; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return { ok: false, message: "Презентация не найдена" };

    const idx = rec.config.slides.findIndex((s) => s.id === slideId);
    if (idx === -1) return { ok: false, message: "Слайд не найден" };

    const updatedSlide: Slide = { ...slide, id: slideId };
    const designError = this.teamDesigns?.validateChanges([updatedSlide], [rec.config.slides[idx]]);
    if (designError) return { ok: false, message: designError };
    const mediaError = this.mediaAttachmentError({ slides: [updatedSlide] }, login);
    if (mediaError) return { ok: false, message: mediaError };
    rec.config.slides[idx] = updatedSlide;
    const version = this.persistDeckRecord(deckId, rec.config);
    return { ok: true, version, slide: updatedSlide };
  }

  patchMeta(
    deckId: string,
    patch: Partial<Pick<PublicPresentationConfig, "title" | "subtitle" | "year" | "bgStyle" | "zoomCleanMode" | "transitionMs" | "curtain">>
  ): { ok: true; version: number } | { ok: false; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return { ok: false, message: "Презентация не найдена" };

    if (patch.title !== undefined) {
      rec.config.title = patch.title.trim().slice(0, 100) || rec.config.title;
    }
    if (patch.subtitle !== undefined) {
      rec.config.subtitle = patch.subtitle.trim().slice(0, 200);
    }
    if (patch.year !== undefined) {
      rec.config.year = Number(patch.year) || rec.config.year;
    }
    if (patch.bgStyle !== undefined) {
      rec.config.bgStyle = patch.bgStyle || undefined;
    }
    if (patch.zoomCleanMode !== undefined) {
      rec.config.zoomCleanMode = Boolean(patch.zoomCleanMode);
    }
    if (patch.transitionMs !== undefined) rec.config.transitionMs = transitionTime(patch.transitionMs);
    if (patch.curtain) {
      rec.config.curtain = { ...rec.config.curtain, ...patch.curtain,
        audienceLogoUrl: rec.config.curtain.audienceLogoUrl,
        audienceBackgroundUrl: rec.config.curtain.audienceBackgroundUrl };
    }

    const version = this.persistDeckRecord(deckId, rec.config);
    return { ok: true, version };
  }

  patchInteractive(
    deckId: string,
    kind: "poll" | "quiz",
    id: string,
    config: PollConfig | QuizConfig
  ): { ok: true; version: number } | { ok: false; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return { ok: false, message: "Презентация не найдена" };

    if (kind === "poll") {
      rec.config.polls[id] = { ...(config as PollConfig), id };
    } else {
      rec.config.quizzes[id] = { ...(config as QuizConfig), id };
    }

    const error = this.interactiveChangeError(deckId, rec.config);
    if (error) return { ok: false, message: error };
    const version = this.persistDeckRecord(deckId, rec.config);
    return { ok: true, version };
  }

  applyStructureOp(
    deckId: string,
    op: Extract<StudioStructureOp, { type: "deleteSlide" | "addProduct" | "importSlides" }>,
    login = ""
  ): { ok: true; version: number; deck: PublicPresentationConfig } | { ok: false; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return { ok: false, message: "Презентация не найдена" };

    const cfg = rec.config;
    const previousSlides = [...cfg.slides];

    switch (op.type) {
      case "deleteSlide": {
        if (cfg.slides.length <= 1) {
          return { ok: false, message: "Нельзя удалить последний слайд презентации" };
        }
        const next = cfg.slides.filter((s) => s.id !== op.slideId);
        if (next.length === 0) {
          return { ok: false, message: "Нельзя удалить последний слайд презентации" };
        }
        cfg.slides = next;
        break;
      }

      case "addProduct": {
        if (!cfg.products.some((p) => p.id === op.product.id)) {
          const nextIndex = cfg.products.length + 1;
          const prod: Product = {
            ...op.product,
            index: nextIndex,
            code: String(nextIndex).padStart(2, "0")
          };
          cfg.products.push(prod);
          cfg.slides.push({ ...op.initialSlide, productId: prod.id });
        }
        break;
      }

      case "importSlides": {
        let targetProductId = op.productId;
        if (op.newProduct) {
          const nextIdx = cfg.products.length + 1;
          const prod: Product = {
            ...op.newProduct,
            index: nextIdx,
            code: String(nextIdx).padStart(2, "0")
          };
          cfg.products.push(prod);
          targetProductId = prod.id;
        }
        const pollIdMap = new Map<string, string>();
        for (const [oldId, pollCfg] of Object.entries(op.polls ?? {})) {
          if (!importablePoll(pollCfg)) continue;
          const nextId = cfg.polls[oldId] ? `poll-${crypto.randomUUID().slice(0, 8)}` : oldId;
          pollIdMap.set(oldId, nextId);
          cfg.polls[nextId] = { ...pollCfg, id: nextId, productId: targetProductId };
        }
        const quizIdMap = new Map<string, string>();
        for (const [oldId, quizCfg] of Object.entries(op.quizzes ?? {})) {
          if (!quizCfg || !Array.isArray(quizCfg.options) || quizCfg.options.length < 2) continue;
          const nextId = cfg.quizzes[oldId] ? `quiz-${crypto.randomUUID().slice(0, 8)}` : oldId;
          quizIdMap.set(oldId, nextId);
          cfg.quizzes[nextId] = { ...quizCfg, id: nextId, productId: targetProductId };
        }
        const existingIds = new Set(cfg.slides.map((s) => s.id));
        const stamped = op.slides.map((raw) => {
          const cloned = JSON.parse(JSON.stringify(raw)) as Slide;
          const slideId = existingIds.has(cloned.id) ? `slide-imp-${crypto.randomUUID().slice(0, 8)}` : cloned.id;
          existingIds.add(slideId);
          cloned.id = slideId;
          cloned.productId = targetProductId;
          if (cloned.layout === "interactive") {
            if (cloned.data.interactiveType === "poll") {
              cloned.data.interactiveId = pollIdMap.get(cloned.data.interactiveId) ?? cloned.data.interactiveId;
            } else if (cloned.data.interactiveType === "quiz") {
              cloned.data.interactiveId = quizIdMap.get(cloned.data.interactiveId) ?? cloned.data.interactiveId;
            }
          }
          return cloned;
        });

        cfg.slides.push(...stamped);
        break;
      }
    }

    const mediaError = this.mediaAttachmentError(cfg, login);
    if (mediaError) return { ok: false, message: mediaError };
    const designError = this.teamDesigns?.validateChanges(cfg.slides, previousSlides);
    if (designError) return { ok: false, message: designError };
    const error = this.interactiveChangeError(deckId, cfg);
    if (error) return { ok: false, message: error };
    const version = this.persistDeckRecord(deckId, cfg);
    return {
      ok: true,
      version,
      deck: this.toPublicConfig(cfg, deckId)
    };
  }

  updateCurtain(patch: Partial<CurtainConfig>): PublicPresentationConfig {
    this.config.curtain = {
      ...this.config.curtain,
      ...curtainVisuals(patch),
      musicUrl: patch.musicUrl ?? this.config.curtain.musicUrl,
      musicVolume: patch.musicVolume ?? this.config.curtain.musicVolume,
      badge: patch.badge !== undefined ? patch.badge.trim().slice(0, 80) : this.config.curtain.badge,
      title: patch.title !== undefined ? patch.title.trim().slice(0, 120) : this.config.curtain.title,
      subtitle: patch.subtitle !== undefined ? patch.subtitle.trim().slice(0, 200) : this.config.curtain.subtitle,
      effect: patch.effect ?? this.config.curtain.effect
    };
    this.persistActiveConfig();
    return this.getPublicConfig();
  }

  updateCurtainForDeck(
    deckId: string,
    patch: Partial<CurtainConfig>,
    publicUrlOverride?: string
  ): PublicPresentationConfig | null {
    if (deckId === this.activeDeckId) {
      this.updateCurtain(patch);
      return this.getPublicConfig(publicUrlOverride);
    }
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return null;
    rec.config.curtain = {
      ...rec.config.curtain,
      ...curtainVisuals(patch),
      musicUrl: patch.musicUrl ?? rec.config.curtain.musicUrl,
      musicVolume: patch.musicVolume ?? rec.config.curtain.musicVolume,
      badge: patch.badge !== undefined ? patch.badge.trim().slice(0, 80) : rec.config.curtain.badge,
      title: patch.title !== undefined ? patch.title.trim().slice(0, 120) : rec.config.curtain.title,
      subtitle: patch.subtitle !== undefined ? patch.subtitle.trim().slice(0, 200) : rec.config.curtain.subtitle,
      effect: patch.effect ?? rec.config.curtain.effect
    };
    this.persistDeckRecord(deckId, rec.config);
    return this.toPublicConfig(rec.config, deckId, publicUrlOverride);
  }

  // Only edits to existing, unchanged slides can skip a round trip. All
  // structural operations and same-slide conflicts still rebase in Studio.
  private independentSlides(rec: ParsedDeckRecord, request: StudioPatchPayload) {
    if (!request.allowIndependentSlides || request.baseVersion >= rec.version || !Array.isArray(request.patch)) return false;
    const ids = new Set<string>();
    for (const op of request.patch) {
      if (!op || typeof op !== "object" || !("path" in op) || !Array.isArray(op.path) ||
          op.path[0] !== "slides" || typeof op.path[1] !== "string" || op.path[2] === "productId") return false;
      ids.add(op.path[1]);
    }
    const old = this.archivedConfig(rec.id, request.baseVersion);
    if (!old || old.slides.length !== rec.config.slides.length || !ids.size) return false;
    for (const [i, slide] of old.slides.entries()) {
      const current = rec.config.slides[i];
      if (current.id !== slide.id) return false;
      if (ids.has(slide.id)) {
        if (JSON.stringify(slide) !== JSON.stringify(current)) return false;
        ids.delete(slide.id);
      }
    }
    return !ids.size;
  }

  saveStudioMerge(
    deckId: string,
    login: string,
    isDirector: boolean,
    payload: StudioSavePayload | StudioPatchPayload,
    publicUrlOverride?: string
  ):
    | { ok: true; payload: StudioDeckPayload; mergedWithRemote: boolean }
    | { ok: false; status: number; message: string; currentVersion?: number } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) {
      return { ok: false, status: 404, message: "Презентация не найдена" };
    }
    if (!this.canAccessRecord(rec, login, isDirector)) {
      return { ok: false, status: 403, message: "Нет доступа к этой презентации" };
    }

    const remoteVersion = rec.version;
    if (!payload || typeof payload !== "object") return { ok: false, status: 400, message: "Некорректная правка." };
    if ((payload.exactVersion || "patch" in payload) && payload.baseVersion !== remoteVersion &&
        !("patch" in payload && this.independentSlides(rec, payload))) {
      return { ok: false, status: 409, currentVersion: remoteVersion, message: "Версия презентации изменилась." };
    }
    if ("patch" in payload) {
      let result: ReturnType<typeof applyStudioPatch>;
      try {
        result = applyStudioPatch(rec.config, payload);
      } catch {
        return { ok: false, status: 400, message: "Правка не соответствует текущему содержимому презентации." };
      }
      return this.commitStudio(rec, result.next, login, payload.baseVersion !== remoteVersion, publicUrlOverride,
        result.structure ? undefined : result.changed);
    }

    // Older clients may send a whole stale outline even for one change.
    // An ID appearing in the outline alone never authorizes an insert or update.
    const mergedWithRemote = Number(payload.baseVersion || 0) < remoteVersion;
    if (payload.baseVersion !== remoteVersion) {
      const archived = this.archivedConfig(deckId, payload.baseVersion);
      const base = archived && studioFingerprint(archived);
      const remote = studioFingerprint(rec.config);
      const changed = (before: Map<string, string>, after: Map<string, string>, ids: string[]) =>
        ids.some(id => before.get(id) !== after.get(id));
      if (!base || !mergedWithRemote ||
          changed(base.slides, remote.slides, [...(payload.dirtySlideIds ?? []), ...(payload.deletedSlideIds ?? [])]) ||
          changed(base.products, remote.products, [...(payload.dirtyProductIds ?? []), ...(payload.deletedProductIds ?? [])]) ||
          (payload.metaDirty && base.metadata !== remote.metadata) ||
          (payload.interactiveDirty && base.interactive !== remote.interactive) ||
          (payload.structureDirty && base.order !== remote.order)) {
        return { ok: false, status: 409, message: "Конфликт изменений. Коллега изменил эту часть презентации. Ваши правки остались в редакторе." };
      }
    }
    const next: PresentationConfig = JSON.parse(JSON.stringify(rec.config)) as PresentationConfig;
    const incoming = payload.deck;

    // 1. Metadata merge
    if (payload.metaDirty && incoming) {
      if (typeof incoming.title === "string" && incoming.title.trim()) {
        next.title = incoming.title.slice(0, 120);
      }
      if (incoming.subtitle !== undefined) {
        next.subtitle = String(incoming.subtitle).slice(0, 200);
      }
      if (incoming.year !== undefined) {
        next.year = Number(incoming.year) || next.year;
      }
      if (incoming.bgStyle !== undefined) {
        next.bgStyle = incoming.bgStyle || undefined;
      }
      if (incoming.zoomCleanMode !== undefined) {
        next.zoomCleanMode = Boolean(incoming.zoomCleanMode);
      }
      if (incoming.transitionMs !== undefined) next.transitionMs = transitionTime(incoming.transitionMs);
      if (incoming.curtain) {
        next.curtain = {
          ...curtainVisuals(next.curtain),
          ...curtainVisuals(incoming.curtain),
          musicUrl: incoming.curtain.musicUrl === undefined ? next.curtain.musicUrl : incoming.curtain.musicUrl,
          musicVolume: incoming.curtain.musicVolume === undefined ? next.curtain.musicVolume : incoming.curtain.musicVolume,
          audienceLogoUrl: incoming.curtain.audienceLogoUrl ?? next.curtain.audienceLogoUrl,
          audienceBackgroundUrl: incoming.curtain.audienceBackgroundUrl ?? next.curtain.audienceBackgroundUrl,
          audienceBackgroundColor: incoming.curtain.audienceBackgroundColor ?? next.curtain.audienceBackgroundColor,
          audienceColor: incoming.curtain.audienceColor ?? next.curtain.audienceColor,
          badge: String(incoming.curtain.badge ?? next.curtain.badge).slice(0, 80),
          title: String(incoming.curtain.title ?? next.curtain.title).slice(0, 120),
          subtitle: String(incoming.curtain.subtitle ?? next.curtain.subtitle).slice(0, 200),
          effect: incoming.curtain.effect ?? next.curtain.effect
        };
      }
    }

    // 2. Interactive polls / quizzes merge
    if (payload.interactiveDirty && incoming) {
      if (incoming.polls && typeof incoming.polls === "object" && !Array.isArray(incoming.polls)) {
        next.polls = incoming.polls;
      }
      if (incoming.quizzes && typeof incoming.quizzes === "object" && !Array.isArray(incoming.quizzes)) {
        next.quizzes = incoming.quizzes;
      }
    }

    // 3. Products merge (preserve untouched colleague products on concurrent save)
    const deletedProductSet = new Set(payload.deletedProductIds ?? []);
    const dirtyProductSet = new Set(payload.dirtyProductIds ?? []);
    let nextProducts = (next.products ?? []).filter((p) => !deletedProductSet.has(p.id));
    const localProducts = Array.isArray(incoming?.products) ? incoming.products : [];
    const localProdById = new Map(localProducts.map((p) => [p.id, p]));

    nextProducts = nextProducts.map((p) => {
      if (dirtyProductSet.has(p.id)) {
        const edited = localProdById.get(p.id);
        if (edited) return payload.exactVersion ? edited : { ...p, ...edited, id: p.id };
      }
      return p;
    });

    const remoteProdIds = new Set(nextProducts.map((p) => p.id));
    for (const lp of localProducts) {
      if (!remoteProdIds.has(lp.id) && dirtyProductSet.has(lp.id) && !deletedProductSet.has(lp.id)) {
        if (payload.exactVersion || !payload.structureDirty) return this.legacyInsertConflict();
        nextProducts.push(lp);
        remoteProdIds.add(lp.id);
      }
    }

    if (payload.structureDirty && localProducts.length > 0) {
      const byId = new Map(nextProducts.map((p) => [p.id, p]));
      const reordered: Product[] = [];
      for (const lp of localProducts) {
        const found = byId.get(lp.id);
        if (found) {
          reordered.push(found);
          byId.delete(lp.id);
        }
      }
      for (const extra of byId.values()) {
        reordered.push(extra);
      }
      nextProducts = reordered;
    }
    next.products = nextProducts;

    // 4. Slides merge (preserve untouched colleague slides on concurrent save)
    const deletedSlideSet = new Set(payload.deletedSlideIds ?? []);
    const dirtySlideSet = new Set(payload.dirtySlideIds ?? []);
    let nextSlides = (next.slides ?? []).filter((s) => !deletedSlideSet.has(s.id));
    const localSlides = Array.isArray(incoming?.slides) ? incoming.slides : [];
    const localSlideById = new Map(localSlides.map((s) => [s.id, s]));

    nextSlides = nextSlides.map((s) => {
      if (dirtySlideSet.has(s.id)) {
        const edited = localSlideById.get(s.id);
        if (edited) return { ...edited, id: s.id };
      }
      return s;
    });

    // Append new slides added locally
    const existingSlideIds = new Set(nextSlides.map((s) => s.id));
    const addedSlides = localSlides.filter(
      (ls) => !existingSlideIds.has(ls.id) && dirtySlideSet.has(ls.id) && !deletedSlideSet.has(ls.id)
    );
    if (addedSlides.length > 0) {
      if (payload.exactVersion || !payload.structureDirty) return this.legacyInsertConflict();
      nextSlides = [...nextSlides, ...addedSlides];
    }

    if (payload.structureDirty && localSlides.length > 0) {
      const byId = new Map(nextSlides.map((slide) => [slide.id, slide]));
      const reordered: Slide[] = [];
      for (const slide of localSlides) {
        const found = byId.get(slide.id);
        if (found) {
          reordered.push(found);
          byId.delete(slide.id);
        }
      }
      nextSlides = [...reordered, ...byId.values()];
    }

    if (!nextSlides.length) return { ok: false, status: 400, message: "Нужно оставить хотя бы один слайд." };
    next.slides = nextSlides;
    return this.commitStudio(rec, next, login, mergedWithRemote, publicUrlOverride,
      payload.exactVersion && !payload.structureDirty ? { slides: dirtySlideSet, products: dirtyProductSet } : undefined);
  }

  private legacyInsertConflict() {
    return { ok: false as const, status: 409, message: "Обновите вкладку Studio перед добавлением слайдов и разделов." };
  }

  private commitStudio(rec: ParsedDeckRecord, next: PresentationConfig, login: string, mergedWithRemote: boolean,
    publicUrlOverride?: string, changes?: { slides: Set<string>; products: Set<string> }) {
    const { id: deckId, version: remoteVersion } = rec;
    // Undo may bring back a colleague's picture that only the history of this deck still holds.
    const mediaError = this.mediaAttachmentError(next, login, deckId);
    if (mediaError) return { ok: false as const, status: 403, message: mediaError };
    const designError = this.teamDesigns?.validateChanges(next.slides, rec.config.slides);
    if (designError) return { ok: false as const, status: 400, message: designError };
    const error = this.interactiveChangeError(deckId, next);
    if (error) return { ok: false as const, status: 409, message: error };
    const version = this.persistDeckRecord(deckId, next, remoteVersion);
    if (!version) return this.versionConflict();
    const sameOrder = (before: { id: string }[], after: { id: string }[]) =>
      before.length === after.length && before.every((item, i) => item.id === after[i].id);
    if (changes &&
        sameOrder(rec.config.slides, next.slides) && sameOrder(rec.config.products, next.products)) {
      this.lastEdits.delete(deckId);
      this.lastEdits.set(deckId, { version, ...changes });
      if (this.lastEdits.size > 64) this.lastEdits.delete(this.lastEdits.keys().next().value!);
    }
    const updatedRec = this.loadDeckRecord(deckId) ?? { ...rec, config: next, version };
    return {
      ok: true as const,
      mergedWithRemote,
      payload: {
        deck: this.toPublicConfig(updatedRec.config, deckId, publicUrlOverride),
        meta: this.toSummary(updatedRec, login),
        version
      }
    };
  }

  importSectionToDeck(
    deckId: string,
    login: string,
    isDirector: boolean,
    payload: {
      productId?: string | null;
      newProduct?: { name: string; tagline?: string; themeId?: ThemeId; slotDurationSec?: number };
      sourceDeckId?: string;
      slides?: Slide[];
      polls?: Record<string, PollConfig>;
      quizzes?: Record<string, QuizConfig>;
    },
    publicUrlOverride?: string
  ):
    | {
        ok: true;
        payload: StudioDeckPayload;
        productId: string | null;
        importedCount: number;
        newProduct?: Product;
      }
    | { ok: false; status: number; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) {
      return { ok: false, status: 404, message: "Презентация не найдена" };
    }
    if (!this.canAccessRecord(rec, login, isDirector)) {
      return { ok: false, status: 403, message: "Нет доступа к этой презентации" };
    }

    let sourceSlides: Slide[] | undefined = payload.slides;
    let sourcePolls: Record<string, PollConfig> = payload.polls ?? {};
    let sourceQuizzes: Record<string, QuizConfig> = payload.quizzes ?? {};

    if (payload.sourceDeckId) {
      const srcRec = this.loadDeckRecord(payload.sourceDeckId);
      if (!srcRec) {
        return { ok: false, status: 404, message: "Исходная презентация не найдена" };
      }
      if (!this.canAccessRecord(srcRec, login, isDirector)) {
        return { ok: false, status: 403, message: "Нет доступа к исходной презентации" };
      }
      sourceSlides = srcRec.config.slides;
      sourcePolls = srcRec.config.polls ?? {};
      sourceQuizzes = srcRec.config.quizzes ?? {};
    }

    if (
      !Array.isArray(sourceSlides) ||
      sourceSlides.length === 0 ||
      sourceSlides.some((s) => !s || typeof s !== "object" || typeof s.id !== "string" || typeof s.layout !== "string")
    ) {
      return { ok: false, status: 400, message: "Нет корректных слайдов для импорта" };
    }
    const contentError = deckContentError({ ...rec.config, slides: sourceSlides });
    if (contentError) return { ok: false, status: 400, message: contentError };

    const cfg = cloneConfig(rec.config);
    const previousSlides = [...cfg.slides];
    let targetProductId: string | null = null;
    let createdProduct: Product | undefined;

    if (payload.newProduct) {
      const tid: ThemeId =
        payload.newProduct.themeId && payload.newProduct.themeId in MOOD_THEMES
          ? payload.newProduct.themeId
          : "aurora-gold";
      const theme = MOOD_THEMES[tid];
      const nextIdx = cfg.products.length + 1;
      createdProduct = {
        id: `prod-${crypto.randomUUID().slice(0, 6)}`,
        index: nextIdx,
        code: String(nextIdx).padStart(2, "0"),
        name: (payload.newProduct.name || "Импортированный раздел").trim().slice(0, 60),
        tagline: (payload.newProduct.tagline || "Импортированный раздел").trim().slice(0, 120),
        themeId: tid,
        slotDurationSec: Math.max(60, Math.min(3600, Number(payload.newProduct.slotDurationSec) || 480)),
        theme: {
          accent: theme.accent,
          accentText: theme.accentText,
          accentSoft: theme.accentSoft,
          accentBorder: theme.accentBorder,
          accentGlow: theme.accentGlow,
          accentGlowStrong: theme.accentGlowStrong
        },
        speakerIds: ["spk-01"]
      };
      cfg.products.push(createdProduct);
      targetProductId = createdProduct.id;
    } else if (payload.productId) {
      if (!cfg.products.some((p) => p.id === payload.productId)) {
        return { ok: false, status: 404, message: "Целевой раздел не найден" };
      }
      targetProductId = payload.productId;
    }

    const pollIdMap = new Map<string, string>();
    for (const [oldId, pollCfg] of Object.entries(sourcePolls)) {
      if (!importablePoll(pollCfg)) continue;
      const nextId = cfg.polls[oldId] ? `poll-${crypto.randomUUID().slice(0, 8)}` : oldId;
      pollIdMap.set(oldId, nextId);
      cfg.polls[nextId] = { ...JSON.parse(JSON.stringify(pollCfg)), id: nextId, productId: targetProductId };
    }

    const quizIdMap = new Map<string, string>();
    for (const [oldId, quizCfg] of Object.entries(sourceQuizzes)) {
      if (!quizCfg || !Array.isArray(quizCfg.options) || quizCfg.options.length < 2) continue;
      const nextId = cfg.quizzes[oldId] ? `quiz-${crypto.randomUUID().slice(0, 8)}` : oldId;
      quizIdMap.set(oldId, nextId);
      cfg.quizzes[nextId] = { ...JSON.parse(JSON.stringify(quizCfg)), id: nextId, productId: targetProductId };
    }

    const existingIds = new Set(cfg.slides.map((s) => s.id));
    const stampedSlides: Slide[] = sourceSlides.map((raw) => {
      const cloned = JSON.parse(JSON.stringify(raw)) as Slide;
      const slideId = existingIds.has(cloned.id) ? `slide-imp-${crypto.randomUUID().slice(0, 8)}` : cloned.id;
      existingIds.add(slideId);
      cloned.id = slideId;
      cloned.productId = targetProductId;
      if (cloned.layout === "interactive") {
        if (cloned.data.interactiveType === "poll") {
          cloned.data.interactiveId = pollIdMap.get(cloned.data.interactiveId) ?? cloned.data.interactiveId;
        } else if (cloned.data.interactiveType === "quiz") {
          cloned.data.interactiveId = quizIdMap.get(cloned.data.interactiveId) ?? cloned.data.interactiveId;
        }
      }
      return cloned;
    });

    const listError = stampedSlides.map((s, i) => slideListError(s, i + 1)).find(Boolean);
    if (listError) return { ok: false, status: 400, message: listError };
    cfg.slides.push(...stampedSlides);

    const mediaError = this.mediaAttachmentError(cfg, login);
    if (mediaError) return { ok: false, status: 403, message: mediaError };
    const designError = this.teamDesigns?.validateChanges(cfg.slides, previousSlides);
    if (designError) return { ok: false, status: 400, message: designError };
    const interactiveErr = this.interactiveChangeError(deckId, cfg);
    if (interactiveErr) return { ok: false, status: 409, message: interactiveErr };

    const version = this.persistDeckRecord(deckId, cfg);
    const updatedRec = this.loadDeckRecord(deckId) ?? { ...rec, config: cfg, version };
    return {
      ok: true,
      productId: targetProductId,
      importedCount: stampedSlides.length,
      newProduct: createdProduct,
      payload: {
        deck: this.toPublicConfig(updatedRec.config, deckId, publicUrlOverride),
        meta: this.toSummary(updatedRec, login),
        version
      }
    };
  }
}

function curtainVisuals({ opening, snow }: Partial<CurtainConfig>) {
  return {
    ...(opening === "lift" || opening === "split" ? { opening } : {}),
    ...(typeof snow === "boolean" ? { snow } : {})
  };
}

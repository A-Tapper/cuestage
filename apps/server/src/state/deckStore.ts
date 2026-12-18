import type { TeamUploads } from "../team/uploads.js";
import crypto from "node:crypto";
import {
  MOOD_THEMES,
  PRESENTATION_CONFIG,
  type CurtainConfig,
  type DeckSummary,
  type PollConfig,
  type PresentationConfig,
  type Product,
  type ProductUpdatePayload,
  type PublicPresentationConfig,
  type QuizConfig,
  type Slide,
  type StudioDeckPayload,
  type StudioSavePayload,
  type StudioStructureOp
} from "@annual/shared";
import type { AppDatabase } from "../db/database.js";
import type { DesignRegistry } from "../team/designs.js";

function cloneConfig(cfg: PresentationConfig): PresentationConfig {
  return JSON.parse(JSON.stringify(cfg)) as PresentationConfig;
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
        speakerIds: ["spk-01"]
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

export class DeckStore {
  private activeDeckId: string = DEFAULT_DECK_ID;
  private config: PresentationConfig;

  constructor(
    private readonly db: AppDatabase,
    private readonly teamDesigns?: DesignRegistry,
    private readonly teamUploads?: TeamUploads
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
      this.config = initialCfg;
      this.db.db
        .prepare(
          "INSERT INTO decks (id, title, config_json, is_active, updated_at, owner_login, shared_with_json, is_public, version) VALUES (?, ?, ?, 1, ?, '', '[]', 1, 1)"
        )
        .run(DEFAULT_DECK_ID, initialCfg.title, JSON.stringify(initialCfg), Date.now());
    } else {
      const activeRow = existingRows.find((r) => Number(r.is_active) === 1) ?? existingRows[0];
      this.activeDeckId = activeRow.id;
      this.config = JSON.parse(activeRow.config_json) as PresentationConfig;
      this.config.id = activeRow.id;
      if (Number(activeRow.is_active) !== 1) {
        this.db.db.prepare("UPDATE decks SET is_active = CASE WHEN id = ? THEN 1 ELSE 0 END").run(activeRow.id);
      }
    }
  }

  private parseRow(r: RawDeckRow): ParsedDeckRecord {
    const config = JSON.parse(r.config_json) as PresentationConfig;
    config.id = r.id;
    let sharedWith: string[] = [];
    try {
      const arr = JSON.parse(r.shared_with_json || "[]");
      if (Array.isArray(arr)) {
        sharedWith = arr.map((x) => normalizeLogin(String(x))).filter(Boolean);
      }
    } catch {
      sharedWith = [];
    }
    return {
      id: r.id,
      title: config.title || r.title,
      config,
      isActive: Number(r.is_active) === 1,
      updatedAt: Number(r.updated_at),
      ownerLogin: normalizeLogin(r.owner_login),
      sharedWith,
      isPublic: Number(r.is_public) === 1,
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
    const previous = this.loadDeckRecord(deckId)?.config;
    if (!previous) return;
    const usedPoll = this.db.db.prepare("SELECT 1 FROM poll_votes WHERE poll_id = ? LIMIT 1");
    const usedQuiz = this.db.db.prepare("SELECT 1 FROM quiz_answers WHERE quiz_id = ? LIMIT 1");
    for (const [id, poll] of Object.entries(previous.polls)) {
      const updated = next.polls[id];
      if ((!updated || poll.question !== updated.question || Boolean(poll.multiSelect) !== Boolean(updated.multiSelect) ||
          JSON.stringify(poll.options) !== JSON.stringify(updated.options)) &&
          usedPoll.get(`${deckId}::${id}`)) {
        return "В опросе уже есть голоса. Сбросьте результаты или создайте новый опрос.";
      }
    }
    for (const [id, quiz] of Object.entries(previous.quizzes)) {
      const updated = next.quizzes[id];
      if ((!updated || quiz.question !== updated.question || JSON.stringify(quiz.options) !== JSON.stringify(updated.options) ||
          quiz.correctIndex !== updated.correctIndex || quiz.durationSec !== updated.durationSec) &&
          usedQuiz.get(`${deckId}::${id}`)) {
        return "В викторине уже есть ответы. Сбросьте результаты или создайте новую викторину.";
      }
    }
  }

  mediaAttachmentError(config: Partial<PresentationConfig>, login: string): string | undefined {
    return this.teamUploads?.attachmentError(config, login, id => Boolean(login) && this.canAccessDeck(id, login));
  }

  private persistDeckRecord(deckId: string, config: PresentationConfig): number {
    config.id = deckId;
    const now = Date.now();
    this.db.db
      .prepare("UPDATE decks SET title = ?, config_json = ?, updated_at = ?, version = version + 1 WHERE id = ?")
      .run(config.title, JSON.stringify(config), now, deckId);

    if (deckId === this.activeDeckId) {
      this.config = config;
    }

    const row = this.db.db.prepare("SELECT version FROM decks WHERE id = ?").get(deckId) as
      | { version: number }
      | undefined;
    return Number(row?.version ?? 1);
  }

  private persistActiveConfig(): void {
    this.persistDeckRecord(this.activeDeckId, this.config);
  }

  private toPublicConfig(cfg: PresentationConfig, deckId: string, publicUrlOverride?: string): PublicPresentationConfig {
    const { directorPin: _pin, ...rest } = cfg;
    return {
      ...rest,
      id: deckId,
      publicUrl: publicUrlOverride
    };
  }

  private toSummary(rec: ParsedDeckRecord, login?: string): DeckSummary {
    const norm = normalizeLogin(login);
    let role: DeckSummary["role"] = "public";
    if (norm && rec.ownerLogin === norm) role = "owner";
    else if (norm && rec.sharedWith.includes(norm)) role = "editor";
    else if (rec.isPublic || !rec.ownerLogin) role = "public";

    return {
      id: rec.id,
      title: rec.title,
      subtitle: rec.config.subtitle || "",
      year: rec.config.year || 2026,
      productsCount: rec.config.products?.length ?? 0,
      slidesCount: rec.config.slides?.length ?? 0,
      firstSlideLayout: rec.config.slides?.[0]?.designLayout,
      firstSlideDesign: rec.config.slides?.[0]?.design,
      isActive: rec.isActive,
      updatedAt: rec.updatedAt,
      ownerLogin: rec.ownerLogin,
      sharedWith: rec.sharedWith,
      isPublic: rec.isPublic,
      role
    };
  }

  private canAccessRecord(rec: ParsedDeckRecord, login: string, isDirector = false): boolean {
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

  canAccessDeck(deckId: string, login: string, isDirector = false): boolean {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return false;
    return this.canAccessRecord(rec, login, isDirector);
  }

  getActiveDeckId(): string {
    return this.activeDeckId;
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

  getPublicConfigById(deckId: string, publicUrlOverride?: string): PublicPresentationConfig | null {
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

  listDecks(): DeckSummary[] {
    const rows = this.db.db
      .prepare(
        "SELECT id, title, config_json, is_active, updated_at, owner_login, shared_with_json, is_public, version FROM decks ORDER BY is_active DESC, updated_at DESC"
      )
      .all() as unknown as RawDeckRow[];
    return rows.map((r) => this.toSummary(this.parseRow(r)));
  }

  getAudienceConfigById(deckId: string, publicUrlOverride?: string): PublicPresentationConfig | null {
    const config = this.getPublicConfigById(deckId, publicUrlOverride);
    return config && this.forAudience(config);
  }

  forAudience(config: PublicPresentationConfig): PublicPresentationConfig {
    return {
      id: config.id,
      title: config.title,
      subtitle: config.subtitle,
      year: config.year,
      bgStyle: config.bgStyle,
      zoomCleanMode: config.zoomCleanMode,
      publicUrl: config.publicUrl,
      curtain: config.curtain,
      stageKey: "",
      products: config.products,
      speakers: config.speakers.map(({ id, name, role, initials, productIds }) => ({
        id, name, role, initials, productIds, token: ""
      })),
      slides: config.slides.map((slide) => ({ ...slide, speakerNotes: "" })),
      polls: config.polls,
      quizzes: Object.fromEntries(Object.entries(config.quizzes).map(([id, quiz]) => [
        id, { ...quiz, correctIndex: -1 }
      ]))
    };
  }

  listDecksForUser(login: string, isDirector = false): DeckSummary[] {
    const norm = normalizeLogin(login);
    const rows = this.db.db
      .prepare(
        "SELECT id, title, config_json, is_active, updated_at, owner_login, shared_with_json, is_public, version FROM decks ORDER BY is_active DESC, updated_at DESC"
      )
      .all() as unknown as RawDeckRow[];

    return rows
      .map((r) => this.parseRow(r))
      .filter((rec) => this.canAccessRecord(rec, norm, isDirector))
      .map((rec) => this.toSummary(rec, norm));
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

  createDeck(opts: { title: string; subtitle?: string; cloneFromId?: string }): DeckSummary {
    return this.createDeckForUser({
      ...opts,
      ownerLogin: "",
      isPublic: true
    });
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
      if (this.teamDesigns) {
        newConfig.speakers = [];
        newConfig.stageKey = "";
      }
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

  activateDeck(deckId: string): { ok: true; deck: PublicPresentationConfig } | { ok: false; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) {
      return { ok: false, message: "Презентация не найдена" };
    }

    this.db.db.prepare("UPDATE decks SET is_active = CASE WHEN id = ? THEN 1 ELSE 0 END").run(deckId);
    this.activeDeckId = deckId;
    this.config = rec.config;
    this.config.id = deckId;
    return { ok: true, deck: this.getPublicConfig() };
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
      const prefix = `${deckId}::`;
      this.db.db.prepare("DELETE FROM poll_votes WHERE substr(poll_id, 1, length(?)) = ?").run(prefix, prefix);
      this.db.db.prepare("DELETE FROM quiz_answers WHERE substr(quiz_id, 1, length(?)) = ?").run(prefix, prefix);
      this.db.db.prepare("DELETE FROM qa_upvotes WHERE question_id IN (SELECT id FROM qa_questions WHERE deck_id = ?)").run(deckId);
      this.db.db.prepare("DELETE FROM qa_questions WHERE deck_id = ?").run(deckId);
      for (const key of [
        `broadcast_meta:${deckId}`, `session_nav:${deckId}`, `poll_phases:${deckId}`,
        `quiz_meta:${deckId}`, `reactions_enabled:${deckId}`, `reactions_enabled:${deckId}:counts`
      ]) {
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

  saveFullDeck(
    patch: Partial<PresentationConfig>
  ): { ok: true; deck: PublicPresentationConfig } | { ok: false; message: string } {
    if (patch.slides && (!Array.isArray(patch.slides) || patch.slides.length === 0)) {
      return { ok: false, message: "В презентации должен быть хотя бы один слайд" };
    }

    const next = {
      ...this.config,
      title: patch.title !== undefined ? patch.title.trim().slice(0, 100) || this.config.title : this.config.title,
      subtitle: patch.subtitle !== undefined ? patch.subtitle.trim().slice(0, 200) : this.config.subtitle,
      year: patch.year !== undefined ? Number(patch.year) || this.config.year : this.config.year,
      bgStyle: patch.bgStyle !== undefined ? (patch.bgStyle || undefined) : this.config.bgStyle,
      zoomCleanMode: patch.zoomCleanMode !== undefined ? Boolean(patch.zoomCleanMode) : this.config.zoomCleanMode,
      curtain: patch.curtain ? { ...this.config.curtain, ...patch.curtain } : this.config.curtain,
      products: Array.isArray(patch.products) ? patch.products : this.config.products,
      slides: Array.isArray(patch.slides) ? patch.slides : this.config.slides,
      polls: patch.polls ?? this.config.polls,
      quizzes: patch.quizzes ?? this.config.quizzes
    };

    const error = this.interactiveChangeError(this.activeDeckId, next);
    if (error) return { ok: false, message: error };
    this.persistDeckRecord(this.activeDeckId, next);
    return { ok: true, deck: this.getPublicConfig() };
  }

  importDeck(rawConfig: Partial<PresentationConfig>, titleOverride?: string): DeckSummary {
    return this.importDeckForUser(rawConfig, "", titleOverride, true);
  }

  importDeckForUser(
    rawConfig: Partial<PresentationConfig>,
    ownerLogin: string,
    titleOverride?: string,
    isPublic = false
  ): DeckSummary {
    const newId = `deck-${crypto.randomUUID().slice(0, 8)}`;
    const owner = normalizeLogin(ownerLogin);
    const base = cloneConfig(PRESENTATION_CONFIG);
    const merged: PresentationConfig = {
      ...base,
      ...rawConfig,
      id: newId,
      directorPin: base.directorPin,
      title: (titleOverride || rawConfig.title || "Импортированная презентация").trim().slice(0, 100),
      curtain: rawConfig.curtain ?? base.curtain,
      products: Array.isArray(rawConfig.products) ? rawConfig.products : base.products,
      slides: Array.isArray(rawConfig.slides) && rawConfig.slides.length > 0 ? rawConfig.slides : base.slides,
      stageKey: this.teamDesigns ? "" : rawConfig.stageKey ?? base.stageKey,
      speakers: this.teamDesigns
        ? Array.isArray(rawConfig.speakers) ? rawConfig.speakers : []
        : Array.isArray(rawConfig.speakers) && rawConfig.speakers.length > 0 ? rawConfig.speakers : base.speakers,
      polls: rawConfig.polls ?? {},
      quizzes: rawConfig.quizzes ?? {}
    };

    const now = Date.now();
    this.db.db
      .prepare(
        "INSERT INTO decks (id, title, config_json, is_active, updated_at, owner_login, shared_with_json, is_public, version) VALUES (?, ?, ?, 0, ?, ?, '[]', ?, 1)"
      )
      .run(newId, merged.title, JSON.stringify(merged), now, owner, isPublic ? 1 : 0);

    return {
      id: newId,
      title: merged.title,
      subtitle: merged.subtitle,
      year: merged.year,
      productsCount: merged.products.length,
      slidesCount: merged.slides.length,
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

  patchProduct(
    deckId: string,
    productId: string,
    product: Product
  ): { ok: true; version: number; product: Product } | { ok: false; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return { ok: false, message: "Презентация не найдена" };

    const idx = rec.config.products.findIndex((p) => p.id === productId);
    if (idx === -1) return { ok: false, message: "Раздел не найден" };

    const updatedProduct: Product = { ...product, id: productId };
    rec.config.products[idx] = updatedProduct;
    const version = this.persistDeckRecord(deckId, rec.config);
    return { ok: true, version, product: updatedProduct };
  }

  patchMeta(
    deckId: string,
    patch: Partial<Pick<PublicPresentationConfig, "title" | "subtitle" | "year" | "bgStyle" | "zoomCleanMode" | "curtain">>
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
    if (patch.curtain) {
      rec.config.curtain = { ...rec.config.curtain, ...patch.curtain };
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
    op: StudioStructureOp,
    login = ""
  ): { ok: true; version: number; deck: PublicPresentationConfig } | { ok: false; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) return { ok: false, message: "Презентация не найдена" };

    const cfg = rec.config;
    const previousSlides = [...cfg.slides];

    switch (op.type) {
      case "addSlide": {
        let insertIdx = cfg.slides.length;
        if (op.afterSlideId) {
          const idx = cfg.slides.findIndex((s) => s.id === op.afterSlideId);
          if (idx >= 0) insertIdx = idx + 1;
        } else if (op.slide.productId !== null) {
          let lastProdIdx = -1;
          cfg.slides.forEach((s, i) => {
            if (s.productId === op.slide.productId) lastProdIdx = i;
          });
          if (lastProdIdx >= 0) {
            insertIdx = lastProdIdx + 1;
          } else {
            const finaleIdx = cfg.slides.findIndex((s) => s.id.startsWith("slide-99-"));
            insertIdx = finaleIdx >= 0 ? finaleIdx : cfg.slides.length;
          }
        } else {
          const firstProdIdx = cfg.slides.findIndex((s) => s.productId !== null);
          insertIdx = firstProdIdx >= 0 ? firstProdIdx : cfg.slides.length;
        }
        cfg.slides.splice(insertIdx, 0, op.slide);
        if (op.newPoll) cfg.polls[op.newPoll.id] = op.newPoll;
        if (op.newQuiz) cfg.quizzes[op.newQuiz.id] = op.newQuiz;
        break;
      }

      case "duplicateSlide": {
        const idx = cfg.slides.findIndex((s) => s.id === op.slideId);
        if (idx === -1) return { ok: false, message: "Слайд не найден" };
        const copy = JSON.parse(JSON.stringify(cfg.slides[idx])) as Slide;
        copy.id = op.newSlideId;
        cfg.slides.splice(idx + 1, 0, copy);
        break;
      }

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

      case "moveSlide": {
        const fromIdx = cfg.slides.findIndex((s) => s.id === op.slideId);
        const toIdx = cfg.slides.findIndex((s) => s.id === op.targetSlideId);
        if (fromIdx === -1 || toIdx === -1) {
          return { ok: false, message: "Слайд не найден для перемещения" };
        }
        const tmp = cfg.slides[fromIdx];
        cfg.slides[fromIdx] = cfg.slides[toIdx];
        cfg.slides[toIdx] = tmp;
        break;
      }

      case "reassignSlide": {
        const slide = cfg.slides.find((s) => s.id === op.slideId);
        if (!slide) return { ok: false, message: "Слайд не найден" };
        slide.productId = op.productId;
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

      case "moveProduct": {
        const productIdx = cfg.products.findIndex((p) => p.id === op.productId);
        const targetIdx = productIdx + op.direction;
        if (productIdx === -1 || targetIdx < 0 || targetIdx >= cfg.products.length) {
          return { ok: false, message: "Невозможно переместить раздел" };
        }
        const reordered = [...cfg.products];
        const [moved] = reordered.splice(productIdx, 1);
        reordered.splice(targetIdx, 0, moved);
        cfg.products = reordered.map((p, i) => ({
          ...p,
          index: i + 1,
          code: String(i + 1).padStart(2, "0")
        }));

        const firstProdSlideIdx = cfg.slides.findIndex((s) => s.productId !== null);
        const leadingGeneral: Slide[] = [];
        const trailingGeneral: Slide[] = [];
        const byProd = new Map<string, Slide[]>();
        cfg.slides.forEach((s, i) => {
          if (s.productId === null) {
            if (firstProdSlideIdx === -1 || i < firstProdSlideIdx) leadingGeneral.push(s);
            else trailingGeneral.push(s);
          } else {
            const list = byProd.get(s.productId) ?? [];
            list.push(s);
            byProd.set(s.productId, list);
          }
        });
        cfg.slides = [
          ...leadingGeneral,
          ...cfg.products.flatMap((p) => byProd.get(p.id) ?? []),
          ...trailingGeneral
        ];
        break;
      }

      case "deleteProduct": {
        const remainingSlides = cfg.slides.filter((s) => s.productId !== op.productId);
        if (remainingSlides.length === 0) {
          return { ok: false, message: "Нельзя удалить последний раздел, если не останется слайдов" };
        }
        cfg.products = cfg.products
          .filter((p) => p.id !== op.productId)
          .map((p, i) => ({
            ...p,
            index: i + 1,
            code: String(i + 1).padStart(2, "0")
          }));
        cfg.slides = remainingSlides;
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
        const stamped = op.slides.map((s) => ({
          ...s,
          productId: targetProductId
        }));

        if (targetProductId) {
          let lastProdIdx = -1;
          cfg.slides.forEach((s, i) => {
            if (s.productId === targetProductId) lastProdIdx = i;
          });
          if (lastProdIdx >= 0) {
            cfg.slides.splice(lastProdIdx + 1, 0, ...stamped);
          } else {
            const finaleIdx = cfg.slides.findIndex((s) => s.id.startsWith("slide-99-"));
            const insertIdx = finaleIdx >= 0 ? finaleIdx : cfg.slides.length;
            cfg.slides.splice(insertIdx, 0, ...stamped);
          }
        } else {
          const finaleIdx = cfg.slides.findIndex((s) => s.id.startsWith("slide-99-"));
          const insertIdx = finaleIdx >= 0 ? finaleIdx : cfg.slides.length;
          cfg.slides.splice(insertIdx, 0, ...stamped);
        }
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

  updateProductDeck(
    productId: string,
    payload: ProductUpdatePayload
  ): { ok: true; deck: PublicPresentationConfig } | { ok: false; message: string } {
    const next = cloneConfig(this.config);
    const prodIdx = next.products.findIndex((p) => p.id === productId);
    if (prodIdx === -1) {
      return { ok: false, message: "Продукт не найден" };
    }
    if (!Array.isArray(payload.slides) || payload.slides.length === 0) {
      return { ok: false, message: "У продукта должен оставаться хотя бы один слайд" };
    }

    const prevProd = next.products[prodIdx];
    const cleanName = payload.name.trim().slice(0, 80) || prevProd.name;
    const cleanTagline = payload.tagline.trim().slice(0, 200) || prevProd.tagline;

    next.products[prodIdx] = {
      ...prevProd,
      name: cleanName,
      tagline: cleanTagline,
      themeId: payload.themeId ?? prevProd.themeId,
      accentOverride:
        payload.accentOverride !== undefined
          ? payload.accentOverride || undefined
          : prevProd.accentOverride,
      bgStyle:
        payload.bgStyle !== undefined
          ? payload.bgStyle || undefined
          : prevProd.bgStyle,
      slotDurationSec: payload.slotDurationSec ?? prevProd.slotDurationSec,
      theme: payload.theme ?? prevProd.theme
    };

    const sanitizedSlides: Slide[] = payload.slides.map((s) => ({
      ...s,
      productId
    }));

    const firstIdx = next.slides.findIndex((s) => s.productId === productId);
    const remainingSlides = next.slides.filter((s) => s.productId !== productId);

    if (firstIdx !== -1) {
      let insertAt = 0;
      for (let i = 0; i < firstIdx; i++) {
        if (next.slides[i].productId !== productId) {
          insertAt += 1;
        }
      }
      remainingSlides.splice(insertAt, 0, ...sanitizedSlides);
      next.slides = remainingSlides;
    } else {
      const finaleIdx = remainingSlides.findIndex((s) => s.id.startsWith("slide-99-"));
      if (finaleIdx >= 0) {
        remainingSlides.splice(finaleIdx, 0, ...sanitizedSlides);
        next.slides = remainingSlides;
      } else {
        next.slides = [...remainingSlides, ...sanitizedSlides];
      }
    }

    if (payload.polls) {
      for (const [pollId, pollCfg] of Object.entries(payload.polls)) {
        if (pollCfg && Array.isArray(pollCfg.options) && pollCfg.options.length >= 2) {
          next.polls[pollId] = {
            ...pollCfg,
            id: pollId,
            productId
          };
        }
      }
    }

    if (payload.quizzes) {
      for (const [quizId, quizCfg] of Object.entries(payload.quizzes)) {
        if (quizCfg && Array.isArray(quizCfg.options) && quizCfg.options.length >= 2) {
          next.quizzes[quizId] = {
            ...quizCfg,
            id: quizId,
            productId
          };
        }
      }
    }

    const error = this.interactiveChangeError(this.activeDeckId, next);
    if (error) return { ok: false, message: error };
    this.persistDeckRecord(this.activeDeckId, next);
    return { ok: true, deck: this.getPublicConfig() };
  }

  updateCurtain(patch: Partial<CurtainConfig>): PublicPresentationConfig {
    this.config.curtain = {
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
      badge: patch.badge !== undefined ? patch.badge.trim().slice(0, 80) : rec.config.curtain.badge,
      title: patch.title !== undefined ? patch.title.trim().slice(0, 120) : rec.config.curtain.title,
      subtitle: patch.subtitle !== undefined ? patch.subtitle.trim().slice(0, 200) : rec.config.curtain.subtitle,
      effect: patch.effect ?? rec.config.curtain.effect
    };
    this.persistDeckRecord(deckId, rec.config);
    return this.toPublicConfig(rec.config, deckId, publicUrlOverride);
  }

  saveStudioMerge(
    deckId: string,
    login: string,
    isDirector: boolean,
    payload: StudioSavePayload,
    publicUrlOverride?: string
  ):
    | { ok: true; payload: StudioDeckPayload; mergedWithRemote: boolean }
    | { ok: false; status: number; message: string } {
    const rec = this.loadDeckRecord(deckId);
    if (!rec) {
      return { ok: false, status: 404, message: "Презентация не найдена" };
    }
    if (!this.canAccessRecord(rec, login, isDirector)) {
      return { ok: false, status: 403, message: "Нет доступа к этой презентации" };
    }

    const remoteVersion = rec.version;
    const mergedWithRemote = Number(payload.baseVersion || 0) < remoteVersion;
    const next: PresentationConfig = JSON.parse(JSON.stringify(rec.config)) as PresentationConfig;
    const incoming = payload.deck;

    // 1. Metadata merge
    if (payload.metaDirty && incoming) {
      if (typeof incoming.title === "string" && incoming.title.trim()) {
        next.title = incoming.title.trim().slice(0, 120);
      }
      if (incoming.subtitle !== undefined) {
        next.subtitle = String(incoming.subtitle).trim().slice(0, 200);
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
      if (incoming.curtain) {
        next.curtain = {
          badge: String(incoming.curtain.badge ?? next.curtain.badge).trim().slice(0, 80),
          title: String(incoming.curtain.title ?? next.curtain.title).trim().slice(0, 120),
          subtitle: String(incoming.curtain.subtitle ?? next.curtain.subtitle).trim().slice(0, 200),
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
      if (dirtyProductSet.has(p.id) || !mergedWithRemote) {
        const edited = localProdById.get(p.id);
        if (edited) return { ...p, ...edited, id: p.id };
      }
      return p;
    });

    const remoteProdIds = new Set(nextProducts.map((p) => p.id));
    for (const lp of localProducts) {
      if (!remoteProdIds.has(lp.id) && (dirtyProductSet.has(lp.id) || !mergedWithRemote)) {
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
      if (dirtySlideSet.has(s.id) || (!mergedWithRemote && payload.structureDirty)) {
        const edited = localSlideById.get(s.id);
        if (edited) return { ...edited, id: s.id };
      }
      return s;
    });

    // Append new slides added locally
    const existingSlideIds = new Set(nextSlides.map((s) => s.id));
    const addedSlides = localSlides.filter(
      (ls) => !existingSlideIds.has(ls.id) && (dirtySlideSet.has(ls.id) || !mergedWithRemote)
    );
    if (addedSlides.length > 0) {
      nextSlides = [...nextSlides, ...addedSlides];
    }

    if (payload.structureDirty && localSlides.length > 0) {
      if (!mergedWithRemote) {
        // Direct order from client when no concurrent remote edit happened
        const byId = new Map(nextSlides.map((s) => [s.id, s]));
        const reordered: Slide[] = [];
        for (const ls of localSlides) {
          const found = byId.get(ls.id);
          if (found) {
            reordered.push(found);
            byId.delete(ls.id);
          }
        }
        for (const extra of byId.values()) {
          reordered.push(extra);
        }
        nextSlides = reordered;
      } else {
        // Preserve relative order of colleague slides while honoring new/moved local slides
        const byId = new Map(nextSlides.map((s) => [s.id, s]));
        const reordered: Slide[] = [];
        for (const ls of localSlides) {
          const found = byId.get(ls.id);
          if (found) {
            reordered.push(found);
            byId.delete(ls.id);
          }
        }
        for (const extra of byId.values()) {
          reordered.push(extra);
        }
        nextSlides = reordered;
      }
    }

    if (nextSlides.length > 0) {
      next.slides = nextSlides;
    }

    const mediaError = this.mediaAttachmentError(next, login);
    if (mediaError) return { ok: false, status: 403, message: mediaError };
    const designError = this.teamDesigns?.validateChanges(next.slides, rec.config.slides);
    if (designError) return { ok: false, status: 400, message: designError };
    const error = this.interactiveChangeError(deckId, next);
    if (error) return { ok: false, status: 409, message: error };
    const version = this.persistDeckRecord(deckId, next);
    const updatedRec = this.loadDeckRecord(deckId) ?? { ...rec, config: next, version };
    return {
      ok: true,
      mergedWithRemote,
      payload: {
        deck: this.toPublicConfig(updatedRec.config, deckId, publicUrlOverride),
        meta: this.toSummary(updatedRec, login),
        version
      }
    };
  }
}

import crypto from "node:crypto";
import { attachReport, beginReport, endReport, dropReport } from "../analytics/show.js";
import { viewerDeck, stageOriginals } from "./audience.js";
import type { BroadcastInfo, PresentationConfig, OriginalCatalog } from "@annual/shared";
import type { AppDatabase } from "../db/database.js";
import { InteractiveEngine } from "../interactive/engine.js";
import type { DeckStore } from "./deckStore.js";
import { LiveSessionStore } from "./liveSessionStore.js";

interface PersistedBroadcastMeta {
  isLive: boolean;
  startedAt: number | null;
  directorKey: string;
}

export interface BroadcastRoom {
  deckId: string;
  store: LiveSessionStore;
  views: ReturnType<BroadcastManager["buildViews"]>;
  interactive: InteractiveEngine;
  isLive: boolean;
  startedAt: number | null;
  directorKey: string;
}

export class BroadcastManager {
  private rooms = new Map<string, BroadcastRoom>();

  constructor(
    private readonly db: AppDatabase,
    private readonly deckStore: DeckStore,
    private readonly originals: OriginalCatalog = {},
    private readonly icons: Record<string, string> = {}
  ) {
    // Hydrate rooms that were marked as live before server restart
    const rows = this.db.db
      .prepare("SELECT key, value FROM kv_state WHERE key LIKE 'broadcast_meta:%'")
      .all() as { key: string; value: string }[];

    for (const r of rows) {
      const deckId = r.key.slice("broadcast_meta:".length);
      if (!deckId) continue;
      try {
        const meta = JSON.parse(r.value) as Partial<PersistedBroadcastMeta>;
        if (meta.isLive) {
          this.getOrCreateRoom(deckId);
        }
      } catch {
        // ignore malformed kv
      }
    }
  }

  private metaKey(deckId: string): string {
    return `broadcast_meta:${deckId}`;
  }

  private loadMeta(deckId: string): PersistedBroadcastMeta {
    const saved = this.db.getKv<Partial<PersistedBroadcastMeta>>(this.metaKey(deckId), {});
    const directorKey =
      typeof saved.directorKey === "string" && saved.directorKey.length >= 8
        ? saved.directorKey
        : crypto.randomUUID().replace(/-/g, "").slice(0, 12);
    return {
      isLive: Boolean(saved.isLive),
      startedAt: typeof saved.startedAt === "number" ? saved.startedAt : null,
      directorKey
    };
  }

  private persistMeta(deckId: string, room: PersistedBroadcastMeta): void {
    this.db.setKv(this.metaKey(deckId), {
      isLive: room.isLive,
      startedAt: room.startedAt,
      directorKey: room.directorKey
    });
  }

  getRoomIfLoaded(deckId: string): BroadcastRoom | null {
    return this.rooms.get(deckId) ?? null;
  }

  // Exactly one immutable set of projections per loaded deck revision.
  buildViews(deckId: string, config: PresentationConfig) {
    const team = this.deckStore.toPublicConfig(config, deckId, process.env.PUBLIC_URL);
    const stage = viewerDeck(team, "stage");
    const originals = stageOriginals(this.originals, stage.slides);
    const artwork = new Set(Object.values(originals).flatMap(master =>
      master.slots.filter(s => s.type === "image" && s.value).map(s => s.value)));
    const keys = new Set(Object.values(originals).flatMap(master => master.masks ?? []));
    const icons = Object.fromEntries([...keys].map(key => [key, this.icons[key]]));
    return { config, team, stage, phone: viewerDeck(team, "phone"), originals, artwork, icons };
  }

  getOrCreateRoom(deckId: string): BroadcastRoom | null {
    const existing = this.rooms.get(deckId);
    if (existing) return existing;

    const cfg = this.deckStore.getRawConfigById(deckId);
    if (!cfg) return null;

    const meta = this.loadMeta(deckId);
    const scopeKey = deckId;
    const navKey = `session_nav:${deckId}`;

    const interactive = new InteractiveEngine(this.db, cfg, scopeKey);
    const store = new LiveSessionStore(this.db, deckId, cfg, interactive, navKey, meta.isLive);

    const room: BroadcastRoom = {
      deckId,
      views: this.buildViews(deckId, cfg),
      store,
      interactive,
      isLive: meta.isLive,
      startedAt: meta.startedAt,
      directorKey: meta.directorKey
    };

    this.rooms.set(deckId, room);
    attachReport(this.db, room);
    if (!this.db.getKv<Partial<PersistedBroadcastMeta> | null>(this.metaKey(deckId), null)) {
      this.persistMeta(deckId, room);
    }
    return room;
  }

  startBroadcast(deckId: string): BroadcastRoom | null {
    const room = this.syncDeckIfLoaded(deckId) ?? this.getOrCreateRoom(deckId);
    if (!room) return null;
    room.store.checkpoint();
    room.isLive = true;
    room.startedAt = room.startedAt ?? Date.now();
    this.persistMeta(deckId, room);
    beginReport(room);
    return room;
  }

  stopBroadcast(deckId: string): BroadcastRoom | null {
    const room = this.getOrCreateRoom(deckId);
    if (!room) return null;
    room.interactive.lockOthers();
    room.interactive.reactions.clearDisplay();
    room.store.resetWinter();
    room.store.thanksNames.clear();
    if (room.interactive.qa.screenOpen) room.interactive.qa.setFeatured(null);
    room.interactive.qa.screenOpen = false;
    endReport(room);
    room.isLive = false;
    room.startedAt = null;
    this.persistMeta(deckId, room);
    return room;
  }

  removeBroadcast(deckId: string): void {
    this.rooms.get(deckId)?.interactive.reactions.clearDisplay();
    dropReport(this.db, deckId, this.rooms.get(deckId));
    this.rooms.delete(deckId);
  }

  syncDeckIfLoaded(deckId: string): BroadcastRoom | null {
    const room = this.rooms.get(deckId);
    if (!room) return null;
    const cfg = this.deckStore.getRawConfigById(deckId);
    if (cfg) {
      room.views = this.buildViews(deckId, cfg);
      room.store.syncConfig(cfg, room.isLive);
    }
    return room;
  }

  isValidDirectorAuth(
    deckId: string,
    opts: { pin?: string; directorKey?: string; login?: string },
    globalDirectorPin: string
  ): boolean {
    if (opts.pin && opts.pin === globalDirectorPin) return true;
    const room = this.getOrCreateRoom(deckId);
    if (room && opts.directorKey && opts.directorKey === room.directorKey) {
      return true;
    }
    if (opts.login && this.deckStore.canAccessDeck(deckId, opts.login, false)) {
      return true;
    }
    return false;
  }

  getBroadcastInfo(deckId: string, baseUrl: string): BroadcastInfo | null {
    // Opening the Studio details pane must not retain a large, inactive deck in RAM.
    const active = this.getRoomIfLoaded(deckId);
    if (!active && !this.deckStore.getDeckVersionInfo(deckId)) return null;
    const room = active ?? this.loadMeta(deckId);
    if (!active && !this.db.getKv(this.metaKey(deckId), null)) this.persistMeta(deckId, room);
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const encDeckId = encodeURIComponent(deckId);
    return {
      deckId,
      isLive: room.isLive,
      startedAt: room.startedAt,
      audienceCount: active?.store.getAudienceCount() ?? 0,
      directorKey: room.directorKey,
      stageUrl: `${cleanBase}/stage/${encDeckId}`,
      directorUrl: `${cleanBase}/director/${encDeckId}?key=${encodeURIComponent(room.directorKey)}`,
      joinUrl: `${cleanBase}/join/${encDeckId}`
    };
  }

  listLiveStatuses(): Map<string, { isLive: boolean; audienceCount: number }> {
    const map = new Map<string, { isLive: boolean; audienceCount: number }>();
    for (const [id, room] of this.rooms.entries()) {
      map.set(id, {
        isLive: room.isLive,
        audienceCount: room.store.getAudienceCount()
      });
    }
    return map;
  }
}

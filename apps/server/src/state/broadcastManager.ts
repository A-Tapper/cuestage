import crypto from "node:crypto";
import type { BroadcastInfo, PresentationConfig } from "@annual/shared";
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
  interactive: InteractiveEngine;
  isLive: boolean;
  startedAt: number | null;
  directorKey: string;
}

export class BroadcastManager {
  private rooms = new Map<string, BroadcastRoom>();

  constructor(
    private readonly db: AppDatabase,
    private readonly deckStore: DeckStore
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

  private persistMeta(deckId: string, room: BroadcastRoom): void {
    this.db.setKv(this.metaKey(deckId), {
      isLive: room.isLive,
      startedAt: room.startedAt,
      directorKey: room.directorKey
    });
  }

  getRoomIfLoaded(deckId: string): BroadcastRoom | null {
    return this.rooms.get(deckId) ?? null;
  }

  getOrCreateRoom(deckId: string): BroadcastRoom | null {
    const existing = this.rooms.get(deckId);
    if (existing) return existing;

    const cfg = this.deckStore.getRawConfigById(deckId);
    if (!cfg) return null;

    const meta = this.loadMeta(deckId);
    const scopeKey = deckId;
    const navKey = `session_nav:${deckId}`;

    const getConfig = (): PresentationConfig => {
      return this.deckStore.getRawConfigById(deckId) ?? cfg;
    };

    const interactive = new InteractiveEngine(this.db, cfg, scopeKey);
    const store = new LiveSessionStore(this.db, deckId, getConfig, interactive, navKey);

    const room: BroadcastRoom = {
      deckId,
      store,
      interactive,
      isLive: meta.isLive,
      startedAt: meta.startedAt,
      directorKey: meta.directorKey
    };

    this.rooms.set(deckId, room);
    if (!this.db.getKv<Partial<PersistedBroadcastMeta> | null>(this.metaKey(deckId), null)) {
      this.persistMeta(deckId, room);
    }
    return room;
  }

  startBroadcast(deckId: string): BroadcastRoom | null {
    const room = this.getOrCreateRoom(deckId);
    if (!room) return null;
    const cfg = this.deckStore.getRawConfigById(deckId);
    if (cfg) {
      room.interactive.syncConfig(cfg);
      room.store.clampCurrentSlide();
    }
    room.isLive = true;
    room.startedAt = room.startedAt ?? Date.now();
    this.persistMeta(deckId, room);
    return room;
  }

  stopBroadcast(deckId: string): BroadcastRoom | null {
    const room = this.getOrCreateRoom(deckId);
    if (!room) return null;
    room.interactive.lockOthers();
    room.isLive = false;
    room.startedAt = null;
    this.persistMeta(deckId, room);
    return room;
  }

  removeBroadcast(deckId: string): void {
    this.rooms.delete(deckId);
    this.db.db.prepare("DELETE FROM kv_state WHERE key = ? OR key = ?").run(
      this.metaKey(deckId), `session_nav:${deckId}`
    );
  }

  syncDeckIfLoaded(deckId: string): BroadcastRoom | null {
    const room = this.rooms.get(deckId);
    if (!room) return null;
    const cfg = this.deckStore.getRawConfigById(deckId);
    if (cfg) {
      room.interactive.syncConfig(cfg);
      room.store.clampCurrentSlide();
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
    const room = this.getOrCreateRoom(deckId);
    if (!room) return null;
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const encDeckId = encodeURIComponent(deckId);
    return {
      deckId,
      isLive: room.isLive,
      startedAt: room.startedAt,
      audienceCount: room.store.getAudienceCount(),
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

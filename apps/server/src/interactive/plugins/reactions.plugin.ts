import crypto from "node:crypto";
import { REACTION_EMOJIS, type ReactionBurstPayload, type ReactionEmoji } from "@annual/shared";
import type { AppDatabase } from "../../db/database.js";
import type { ServerInteractivePlugin } from "../pluginTypes.js";

export class ReactionsPlugin implements ServerInteractivePlugin<{ enabled: boolean; totalSent: number }> {
  readonly id = "reactions";
  private enabled = true;
  private totalSent = 0;
  private rateMap = new Map<string, number[]>();
  private globalTimestamps: number[] = [];

  constructor(
    private readonly db: AppDatabase,
    private readonly scopeKey = ""
  ) {}

  private kvKey(): string {
    return this.scopeKey ? `reactions_enabled:${this.scopeKey}` : "reactions_enabled";
  }

  hydrate(): void {
    this.enabled = this.db.getKv<boolean>(this.kvKey(), true);
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    this.db.setKv(this.kvKey(), enabled);
  }

  tryCreateBurst(socketId: string, emoji: ReactionEmoji): ReactionBurstPayload | null {
    if (!this.enabled) return null;
    if (!REACTION_EMOJIS.includes(emoji)) return null;

    const now = Date.now();
    const recent = (this.rateMap.get(socketId) ?? []).filter((ts) => now - ts < 2000);
    if (recent.length >= 4) {
      return null;
    }
    recent.push(now);
    this.rateMap.set(socketId, recent);
    this.totalSent += 1;

    // Global cap: max 20 visual bursts per 1000ms across all viewers to avoid overwhelming Stage/Directors
    this.globalTimestamps = this.globalTimestamps.filter((ts) => now - ts < 1000);
    if (this.globalTimestamps.length >= 20) {
      return null;
    }
    this.globalTimestamps.push(now);

    return {
      id: crypto.randomUUID().slice(0, 8),
      emoji,
      xPercent: 10 + Math.floor(Math.random() * 80),
      createdAt: now
    };
  }

  clearSocket(socketId: string): void {
    this.rateMap.delete(socketId);
  }

  getExportData(): { enabled: boolean; totalSent: number } {
    return { enabled: this.enabled, totalSent: this.totalSent };
  }
}

import crypto from "node:crypto";
import { MAX_VISIBLE_REACTIONS, REACTION_LIFETIME_MS, REACTION_EMOJIS, type ReactionBurstPayload, type ReactionEmoji } from "@annual/shared";
import type { AppDatabase } from "../../db/database.js";
import type { ServerInteractivePlugin } from "../pluginTypes.js";

export class ReactionsPlugin implements ServerInteractivePlugin<{ enabled: boolean; totalSent: number }> {
  readonly id = "reactions";
  private enabled = true;
  private counts: Partial<Record<ReactionEmoji, number>> = {};
  private rateMap = new Map<string, number[]>();
  private lanes = Array<number>(MAX_VISIBLE_REACTIONS).fill(0);

  constructor(
    private readonly db: AppDatabase,
    private readonly scopeKey = ""
  ) {}

  private kvKey(): string {
    return this.scopeKey ? `reactions_enabled:${this.scopeKey}` : "reactions_enabled";
  }

  hydrate(): void {
    this.enabled = this.db.getKv<boolean>(this.kvKey(), true);
    this.counts = this.db.getKv(this.kvKey() + ":counts", {});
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
    const recent = (this.rateMap.get(socketId) ?? []).filter((ts) => now - ts < REACTION_LIFETIME_MS);
    if (recent.length >= 4) {
      return null;
    }
    recent.push(now);
    this.rateMap.set(socketId, recent);
    this.counts[emoji] = (this.counts[emoji] ?? 0) + 1;
    this.db.setKv(this.kvKey() + ":counts", this.counts);

    // Count accepted reactions above, but never queue a backlog for the stage.
    const lane = this.lanes.findIndex(until => until <= now);
    if (lane < 0) return null;
    this.lanes[lane] = now + REACTION_LIFETIME_MS;

    return {
      id: crypto.randomUUID().slice(0, 8),
      emoji,
      xPercent: (lane + 0.5) * 100 / MAX_VISIBLE_REACTIONS,
      createdAt: now
    };
  }

  resetActivity(): void {
    this.counts = {};
    this.rateMap.clear();
    this.lanes.fill(0);
  }

  clearSocket(socketId: string): void {
    this.rateMap.delete(socketId);
  }

  getExportData() {
    const totalSent = Object.values(this.counts).reduce((sum, count) => sum + count, 0);
    return { enabled: this.enabled, totalSent, byEmoji: { ...this.counts } };
  }
}

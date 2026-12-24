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
  private waiting: ReactionEmoji[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private deliver?: (burst: ReactionBurstPayload) => void;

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
    if (!enabled) this.clearDisplay();
    this.db.setKv(this.kvKey(), enabled);
  }

  tryCreateBurst(socketId: string, emoji: ReactionEmoji, deliver?: (burst: ReactionBurstPayload) => void): ReactionBurstPayload | null {
    if (!this.enabled) return null;
    if (!REACTION_EMOJIS.includes(emoji)) return null;

    const now = Date.now();
    const recent = (this.rateMap.get(socketId) ?? []).filter((ts) => now - ts < REACTION_LIFETIME_MS);
    if (recent.length >= 2 * MAX_VISIBLE_REACTIONS) {
      return null;
    }
    recent.push(now);
    this.rateMap.set(socketId, recent);
    this.counts[emoji] = (this.counts[emoji] ?? 0) + 1;
    this.db.setKv(this.kvKey() + ":counts", this.counts);

    // Keep at most two waves, so a busy room can't replay minutes of stale applause.
    if (deliver && (this.waiting.length || Math.min(...this.lanes) > now)) {
      this.deliver = deliver;
      if (this.waiting.length < MAX_VISIBLE_REACTIONS * 2) this.waiting.push(emoji);
      this.schedule();
      return null;
    }
    return this.takeLane(emoji, now);
  }

  private takeLane(emoji: ReactionEmoji, now: number): ReactionBurstPayload | null {
    const lane = this.lanes.findIndex(until => until <= now);
    if (lane < 0) return null;
    this.lanes[lane] = now + REACTION_LIFETIME_MS;

    return {
      id: crypto.randomUUID().slice(0, 8),
      emoji,
      xPercent: 100 - (lane + 0.5) * 100 / MAX_VISIBLE_REACTIONS,
      createdAt: now
    };
  }

  private schedule(): void {
    if (this.timer || !this.waiting.length) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      while (this.waiting.length) {
        const burst = this.takeLane(this.waiting[0], Date.now());
        if (!burst) break;
        this.waiting.shift();
        this.deliver?.(burst);
      }
      if (!this.waiting.length) this.deliver = undefined;
      else this.schedule();
    }, Math.max(0, Math.min(...this.lanes) - Date.now()));
  }

  clearDisplay(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.deliver = undefined;
    this.waiting = [];
    this.lanes.fill(0);
    this.rateMap.clear();
  }

  resetActivity(): void {
    this.counts = {};
    this.clearDisplay();
  }

  clearSocket(socketId: string): void {
    this.rateMap.delete(socketId);
  }

  getExportData() {
    const totalSent = Object.values(this.counts).reduce((sum, count) => sum + count, 0);
    return { enabled: this.enabled, totalSent, byEmoji: { ...this.counts } };
  }
}

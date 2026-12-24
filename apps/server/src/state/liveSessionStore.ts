import {
  getSlideMaxStep,
  type ClientRole,
  type ConnectedSpeakerInfo,
  type CurtainEffect,
  type FloorControlMode,
  type PresentationConfig,
  type PresentationSnapshot,
  type Slide,
  type VideoPlaybackCommand,
  type WinterState
} from "@annual/shared";
import type { AppDatabase } from "../db/database.js";
import type { InteractiveEngine } from "../interactive/engine.js";

interface PersistedSessionNav {
  winter?: Omit<WinterState, "count">;
  slideId?: string;
  blackout?: boolean;
  currentSlideIndex: number;
  currentStepIndex: number;
  curtainOpen: boolean;
  curtainEffect: CurtainEffect;
  floorMode: FloorControlMode;
  manualSpeakerId: string | null;
  qrOverlayOpen?: boolean;
  phoneFollowEnabled?: boolean;
}

export class LiveSessionStore {
  private currentSlideIndex = 0;
  private currentStepIndex = 0;
  private curtainOpen = false;
  private curtainEffect: CurtainEffect = "spotlights";
  private floorMode: FloorControlMode = "auto";
  private manualSpeakerId: string | null = null;
  private blackout = false;
  private qrOverlayOpen = false;
  private phoneFollowEnabled = false;
  private videoPlayback: VideoPlaybackCommand | null = null;
  private videoNonce = 0;
  private winter: Omit<WinterState, "count"> = { scene: "off", snow: false, round: Date.now() };
  private readonly lights = new Set<string>();

  private speakerSockets = new Map<string, { speakerId: string; name: string; connectedAt: number }>();
  private audienceSockets = new Map<string, string>();
  // Private to this broadcast, independent of online presence and tree resets.
  readonly thanksNames = new Map<string, string>();
  private readonly kvKey: string;

  constructor(
    private readonly db: AppDatabase,
    private readonly deckId: string,
    private config: PresentationConfig,
    private readonly interactive: InteractiveEngine,
    kvKey?: string,
    recoveringLive = false
  ) {
    this.kvKey = kvKey || `session_nav:${deckId}`;
    const cfg = this.config;
    const saved = this.db.getKv<Partial<PersistedSessionNav>>(this.kvKey, {});

    // A crash can land between the deck revision and navigation writes.
    const moved = recoveringLive && saved.slideId ? cfg.slides.findIndex(s => s.id === saved.slideId) : -1;
    this.currentSlideIndex = this.clampSlideIndex(moved >= 0 ? moved : saved.currentSlideIndex ?? 0);
    this.blackout = saved.blackout === true;
    this.currentStepIndex = this.clampStepIndex(saved.currentStepIndex ?? 0);
    this.curtainOpen = typeof saved.curtainOpen === "boolean" ? saved.curtainOpen : false;
    this.curtainEffect = saved.curtainEffect ?? cfg.curtain.effect ?? "spotlights";
    this.floorMode = saved.floorMode ?? "auto";
    this.qrOverlayOpen = Boolean(saved.qrOverlayOpen);
    this.phoneFollowEnabled = Boolean(saved.phoneFollowEnabled);
    if (recoveringLive && saved.winter) {
      this.winter = saved.winter;
      const rows = this.db.db.prepare("SELECT audience_id FROM winter_lights WHERE deck_id=? AND round=?")
        .all(deckId, this.winter.round);
      for (const row of rows) this.lights.add(String(row.audience_id));
    }
    this.manualSpeakerId =
      saved.manualSpeakerId && cfg.speakers.some((s) => s.id === saved.manualSpeakerId)
        ? saved.manualSpeakerId
        : null;

    this.interactive.syncToSlide(this.getCurrentSlide());
  }

  private clampSlideIndex(idx: number): number {
    const len = this.config.slides.length;
    if (!Number.isFinite(idx) || len <= 0) return 0;
    return Math.max(0, Math.min(len - 1, Math.trunc(idx)));
  }

  private clampStepIndex(step: number, slide = this.getCurrentSlide()): number {
    const maxStep = getSlideMaxStep(slide);
    if (!Number.isFinite(step) || maxStep <= 0) return 0;
    return Math.max(0, Math.min(maxStep, Math.trunc(step)));
  }

  checkpoint(): void {
    this.persistNav();
  }

  private persistNav(): void {
    this.db.setKv(this.kvKey, {
      winter: this.winter,
      slideId: this.getCurrentSlide()?.id,
      blackout: this.blackout,
      currentSlideIndex: this.currentSlideIndex,
      currentStepIndex: this.currentStepIndex,
      curtainOpen: this.curtainOpen,
      curtainEffect: this.curtainEffect,
      floorMode: this.floorMode,
      manualSpeakerId: this.manualSpeakerId,
      qrOverlayOpen: this.qrOverlayOpen,
      phoneFollowEnabled: this.phoneFollowEnabled
    });
  }

  syncConfig(config: PresentationConfig, live = false): void {
    // Reordering a section during a show must not advance the projector.
    const previousId = this.getCurrentSlide()?.id;
    const visibleId = live && this.curtainOpen ? previousId : undefined;
    this.config = config;
    this.interactive.syncConfig(config);
    const moved = visibleId ? config.slides.findIndex(slide => slide.id === visibleId) : -1;
    this.clampCurrentSlide(moved >= 0 ? moved : this.currentSlideIndex);
    if (previousId !== this.getCurrentSlide()?.id) this.persistNav();
  }

  clampCurrentSlide(index = this.currentSlideIndex): void {
    const nextIdx = this.clampSlideIndex(index);
    if (this.videoPlayback?.slideId !== this.config.slides[nextIdx]?.id) this.videoPlayback = null;
    const nextStep = this.clampStepIndex(this.currentStepIndex, this.config.slides[nextIdx]);
    if (nextIdx !== this.currentSlideIndex || nextStep !== this.currentStepIndex) {
      this.currentSlideIndex = nextIdx;
      this.currentStepIndex = nextStep;
      this.persistNav();
    }
    this.interactive.syncToSlide(this.getCurrentSlide());
  }

  getCurrentSlide(): Slide | undefined {
    return this.config.slides[this.currentSlideIndex];
  }

  getActiveSpeakerIds(): string[] {
    const cfg = this.config;
    if (this.floorMode === "open") {
      return cfg.speakers.map((s) => s.id);
    }
    if (this.floorMode === "manual") {
      return this.manualSpeakerId ? [this.manualSpeakerId] : [];
    }
    const slide = this.getCurrentSlide();
    if (!slide?.productId) return [];
    const prod = cfg.products.find((p) => p.id === slide.productId);
    return prod ? [...prod.speakerIds] : [];
  }

  canControl(role: ClientRole, speakerId?: string, stageFailsafe = false): boolean {
    if (role === "director") return true;
    if (role === "stage" && stageFailsafe) return true;
    if (role !== "speaker" || !speakerId) return false;
    return this.getActiveSpeakerIds().includes(speakerId);
  }

  gotoSlide(index: number): boolean {
    const dismissed = this.dismissWinter();
    const nextIdx = this.clampSlideIndex(index);
    if (nextIdx === this.currentSlideIndex && this.currentStepIndex === 0) return dismissed;
    this.currentSlideIndex = nextIdx;
    this.currentStepIndex = 0;
    this.videoPlayback = null;
    this.interactive.syncToSlide(this.getCurrentSlide());
    this.persistNav();
    return true;
  }

  nextSlide(): boolean {
    return this.gotoSlide(this.currentSlideIndex + 1);
  }

  nextStep(): boolean {
    if (this.dismissWinter()) return true;
    const maxStep = getSlideMaxStep(this.getCurrentSlide());
    if (this.currentStepIndex < maxStep) {
      this.currentStepIndex += 1;
      this.persistNav();
      return true;
    }
    // Move to next slide at step 0
    const len = this.config.slides.length;
    if (this.currentSlideIndex < len - 1) {
      return this.gotoSlide(this.currentSlideIndex + 1);
    }
    return false;
  }

  prevStep(): boolean {
    if (this.dismissWinter()) return true;
    if (this.currentStepIndex > 0) {
      this.currentStepIndex -= 1;
      this.persistNav();
      return true;
    }
    if (this.currentSlideIndex > 0) {
      this.currentSlideIndex -= 1;
      this.videoPlayback = null;
      this.currentStepIndex = getSlideMaxStep(this.getCurrentSlide());
      this.interactive.syncToSlide(this.getCurrentSlide());
      this.persistNav();
      return true;
    }
    return false;
  }

  setCurtainOpen(open: boolean): void {
    if (!open) this.winter.scene = "off";
    this.curtainOpen = open;
    this.persistNav();
  }

  setCurtainEffect(effect: CurtainEffect): void {
    this.curtainEffect = effect;
    this.persistNav();
  }

  setBlackout(enabled: boolean): void {
    this.blackout = Boolean(enabled);
    if (this.blackout) this.interactive.reactions.clearDisplay();
    this.persistNav();
  }

  isBlackout(): boolean { return this.blackout; }

  setQrOverlay(open: boolean): void {
    this.qrOverlayOpen = Boolean(open);
    this.persistNav();
  }

  setPhoneFollow(enabled: boolean): void {
    this.phoneFollowEnabled = Boolean(enabled);
    this.persistNav();
  }

  setVideoCommand(slideId: string, action: "play" | "pause" | "restart"): void {
    if (slideId !== this.getCurrentSlide()?.id) return;
    this.videoNonce += 1;
    this.videoPlayback = {
      slideId,
      playing: action !== "pause",
      restart: action === "restart",
      nonce: this.videoNonce
    };
  }

  resetWinter(): void {
    this.setWinter({ scene: "off", snow: false, reset: true });
  }

  dismissWinter(): boolean {
    if (this.winter.scene === "off") return false;
    this.winter.scene = "off";
    this.persistNav();
    return true;
  }

  setWinter({ scene, snow, reset }: { scene?: WinterState["scene"]; snow?: boolean; reset?: boolean }): void {
    if (reset) {
      this.db.db.prepare("DELETE FROM winter_lights WHERE deck_id=?").run(this.deckId);
      this.lights.clear();
      this.winter.round = Math.max(Date.now(), this.winter.round + 1);
    }
    if (snow !== undefined) this.winter.snow = snow;
    if (scene !== undefined) {
      this.winter.scene = scene;
      this.winter.sceneStartedAt = Date.now();
      if (scene !== "off") this.curtainOpen = true;
    }
    this.persistNav();
  }

  canShine(started: number) {
    return this.winter.scene === 'stars' && started === this.winter.sceneStartedAt && this.curtainOpen && !this.blackout;
  }

  litRound(id: string): number | undefined {
    return this.lights.has(id) ? this.winter.round : undefined;
  }

  lightWinter(id: string, round: number): number | undefined {
    if (this.winter.scene !== "tree" || this.winter.round !== round || this.blackout || !this.curtainOpen || this.lights.has(id)) return;
    this.db.db.prepare("INSERT INTO winter_lights(deck_id,round,audience_id) VALUES(?,?,?)").run(this.deckId, round, id);
    this.lights.add(id);
    return this.lights.size;
  }

  setFloorMode(mode: FloorControlMode): void {
    this.floorMode = mode;
    if (mode === "manual" && !this.manualSpeakerId) {
      const cfg = this.config;
      const slide = this.getCurrentSlide();
      const autoActive = slide?.productId
        ? cfg.products.find((p) => p.id === slide.productId)?.speakerIds[0] ?? null
        : null;
      this.manualSpeakerId = autoActive ?? cfg.speakers[0]?.id ?? null;
    }
    this.persistNav();
  }

  assignManualSpeaker(speakerId: string | null): boolean {
    if (speakerId !== null && !this.config.speakers.some((s) => s.id === speakerId)) {
      return false;
    }
    this.manualSpeakerId = speakerId;
    if (speakerId !== null) {
      this.floorMode = "manual";
    }
    this.persistNav();
    return true;
  }

  registerSpeakerSocket(socketId: string, speakerId: string, name: string): void {
    this.speakerSockets.set(socketId, { speakerId, name, connectedAt: Date.now() });
  }

  registerAudienceSocket(socketId: string, audienceId: string): void {
    this.audienceSockets.set(socketId, audienceId);
  }

  unregisterSocket(socketId: string): boolean {
    const hadSpeaker = this.speakerSockets.delete(socketId);
    const hadAudience = this.audienceSockets.delete(socketId);
    return hadSpeaker || hadAudience;
  }

  getConnectedSpeakers(): ConnectedSpeakerInfo[] {
    const unique = new Map<string, ConnectedSpeakerInfo>();
    for (const entry of this.speakerSockets.values()) {
      if (!unique.has(entry.speakerId)) {
        unique.set(entry.speakerId, {
          speakerId: entry.speakerId,
          name: entry.name,
          connectedAt: entry.connectedAt
        });
      }
    }
    return Array.from(unique.values());
  }

  getAudienceCount(): number {
    return new Set(this.audienceSockets.values()).size;
  }

  getSnapshot(): PresentationSnapshot {
    return {
      activeDeckId: this.deckId,
      currentSlideIndex: this.currentSlideIndex,
      currentStepIndex: this.currentStepIndex,
      curtainOpen: this.curtainOpen,
      curtainEffect: this.curtainEffect,
      blackout: this.blackout,
      qrOverlayOpen: this.qrOverlayOpen,
      phoneFollowEnabled: this.phoneFollowEnabled,
      videoPlayback: this.videoPlayback,
      winter: { ...this.winter, count: this.lights.size,
        sceneElapsedMs: this.winter.sceneStartedAt ? Date.now()-this.winter.sceneStartedAt : undefined },
      floorMode: this.floorMode,
      manualSpeakerId: this.manualSpeakerId,
      activeSpeakerIds: this.getActiveSpeakerIds(),
      connectedSpeakers: this.getConnectedSpeakers(),
      audienceCount: this.getAudienceCount(),
      interactive: this.interactive.getSnapshot(this.getCurrentSlide()),
      updatedAt: Date.now()
    };
  }
}

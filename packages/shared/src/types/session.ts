import type { CurtainEffect } from "./deck.js";
import type { InteractiveSnapshot } from "./interactive.js";

export type ClientRole = "stage" | "director" | "speaker" | "audience" | "studio";

export type FloorControlMode = "auto" | "manual" | "open";

export interface ConnectedSpeakerInfo {
  speakerId: string;
  name: string;
  connectedAt: number;
}

export interface VideoPlaybackCommand {
  slideId: string;
  playing: boolean;
  nonce: number;
  restart?: boolean;
}

export interface WinterState {
  snow: boolean;
  scene: "off" | "gift" | "thanks" | "tree" | "celebrate" | "stars" | "credits";
  sceneStartedAt?: number;
  sceneElapsedMs?: number;
  count: number;
  round: number;
}

export interface PresentationSnapshot {
  winter?: WinterState;
  broadcastLive?: boolean;
  broadcastStartedAt?: number | null;
  activeDeckId: string;
  currentSlideIndex: number;
  currentStepIndex: number;
  curtainOpen: boolean;
  curtainEffect: CurtainEffect;
  blackout?: boolean;
  qrOverlayOpen?: boolean;
  phoneFollowEnabled?: boolean;
  videoPlayback?: VideoPlaybackCommand | null;
  floorMode: FloorControlMode;
  manualSpeakerId: string | null;
  activeSpeakerIds: string[];
  connectedSpeakers: ConnectedSpeakerInfo[];
  audienceCount: number;
  interactive: InteractiveSnapshot;
  updatedAt: number;
}

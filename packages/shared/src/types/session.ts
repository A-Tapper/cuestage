import type { CurtainEffect } from "./deck.js";
import type { InteractiveSnapshot } from "./interactive.js";

export type ClientRole = "stage" | "director" | "speaker" | "audience" | "studio";

export type FloorControlMode = "auto" | "manual" | "open";

export interface ConnectedSpeakerInfo {
  speakerId: string;
  name: string;
  connectedAt: number;
}

export interface PresentationSnapshot {
  broadcastLive?: boolean;
  broadcastStartedAt?: number | null;
  activeDeckId: string;
  currentSlideIndex: number;
  currentStepIndex: number;
  curtainOpen: boolean;
  curtainEffect: CurtainEffect;
  floorMode: FloorControlMode;
  manualSpeakerId: string | null;
  activeSpeakerIds: string[];
  connectedSpeakers: ConnectedSpeakerInfo[];
  audienceCount: number;
  interactive: InteractiveSnapshot;
  updatedAt: number;
}

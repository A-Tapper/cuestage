import type {
  CurtainEffect,
  PublicPresentationConfig,
  Slide,
  StudioCollaborator
} from "../types/deck.js";
import type { InteractivePhase, ReactionEmoji } from "../types/interactive.js";
import type { FloorControlMode, PresentationSnapshot, WinterState } from "../types/session.js";

export type OriginalNode = string | {
  tag: string;
  attrs?: Record<string, string>;
  children?: OriginalNode[];
  slot?: string;
};
export type OriginalSlot = { key: string; type: "text" | "image" | "number"; label: string; value: string; max?: number };
export type OriginalMaster = { masks?: string[]; nodes: OriginalNode[]; slots: OriginalSlot[]; steps: number };

export type OriginalCatalog = Record<string, OriginalMaster>;

export type ActivityAck = (result: { ok: boolean; message?: string }) => void;
/** Counts only: asset URLs, errors and credentials stay on the device. */
export type PreloadProgress = { total: number; loaded: number; failed: number };
export type ScreenProgress = { id: string; progress: PreloadProgress | null };
export const SOUND_IDS = ["laughter", "applause", "fanfare", "drumroll", "rimshot", "crickets", "correct", "buzzer", "trombone", "boing"] as const;
export type SoundId = typeof SOUND_IDS[number];
export type SoundCommand =
  | { action: "play"; id: SoundId; volume: number }
  | { action: "volume"; volume: number }
  | { action: "stop" };
export type AudienceChoices = {
  qaVotes?: string[];
  polls: Record<string, number>;
  quizzes: Record<string, number>;
  /** Own place among all players of the revealed rounds, by quiz group. */
  quizRanks?: Record<string, { rank: number; score: number }>;
  pollWords?: Record<string, string[]>;
};
export interface LaserPointerPayload {
  x: number;
  y: number;
  active: boolean;
}
export interface StageMirrorSlidePayload {
  slideIndex: number;
  stepIndex: number;
  slide: Slide | null;
}
export interface ClientToServerEvents {
  "preload:progress": (progress: PreloadProgress) => void;
  "preload:check": () => void;
  "preload:retry": () => void;
  "sound:ready": (ready: boolean) => void;
  "sound:check": () => void;
  "sound:command": (command: SoundCommand) => void;
  "slide:goto": (payload: { slideIndex: number }) => void;

  "step:next": () => void;
  "step:prev": () => void;

  "curtain:setOpen": (payload: { open: boolean }) => void;
  "curtain:setEffect": (payload: { effect: CurtainEffect }) => void;

  "floor:setMode": (payload: { mode: FloorControlMode }) => void;
  "floor:assignSpeaker": (payload: { speakerId: string | null }) => void;

  "poll:setPhase": (payload: { pollId: string; phase: InteractivePhase }) => void;
  "poll:vote": (payload: { pollId: string; optionIndex: number; audienceId: string }, ack?: ActivityAck) => void;
  "poll:submitWord": (payload: { pollId: string; word: string; audienceId: string }, ack?: ActivityAck) => void;

  "stage:laser": (payload: LaserPointerPayload) => void;
  "stage:setBlackout": (payload: { enabled: boolean }) => void;
  "stage:setQrOverlay": (payload: { open: boolean }) => void;
  "stage:setPhoneFollow": (payload: { enabled: boolean }) => void;
  "stage:videoCommand": (payload: { slideId: string; action: "play" | "pause" | "restart" }) => void;
  "winter:set": (payload: { scene?: WinterState["scene"]; snow?: boolean; reset?: boolean }) => void;
  "winter:light": (payload: { round: number }) => void;
  "winter:shine": (payload: { started: number }) => void;

  "qa:submit": (payload: { productId: string | null; author: string; text: string; audienceId: string }, ack?: ActivityAck) => void;
  "qa:upvote": (payload: { questionId: string; audienceId: string }, ack?: ActivityAck) => void;
  "qa:feature": (payload: { questionId: string | null }) => void;
  "qa:screen": (payload: { open: boolean }) => void;
  "qa:ticker": (payload: { enabled: boolean }) => void;
  "qa:page": (payload: { page: number }) => void;
  "qa:markAnswered": (payload: { questionId: string; answered: boolean }) => void;
  "qa:hide": (payload: { questionId: string; hidden: boolean }) => void;

  "quiz:setPhase": (payload: { quizId: string; phase: InteractivePhase }) => void;
  "quiz:answer": (payload: { quizId: string; optionIndex: number; audienceId: string; name: string }, ack?: ActivityAck) => void;
  "quiz:revealGroup": (payload: { groupId: string }) => void;
  "quiz:resetGroup": (payload: { groupId: string }) => void;

  "reactions:toggle": (payload: { enabled: boolean }) => void;
  "reactions:send": (payload: { emoji: ReactionEmoji }) => void;

  // Collaborative Studio events
  "studio:join": (payload: { deckId: string }) => void;
  "studio:presence": (payload: { deckId: string; activeSlideId: string | null }) => void;
}

export interface ReactionBurstPayload {
  id: string;
  emoji: ReactionEmoji;
  xPercent: number;
  createdAt: number;
}

export interface ErrorNoticePayload {
  code: string;
  message: string;
}

export interface ServerToClientEvents {
  "preload:screens": (screens: ScreenProgress[]) => void;
  "preload:retry": () => void;
  "sound:outputs": (count: number) => void;
  "sound:command": (command: SoundCommand) => void;
  "session:access": (access: { stageCanControl: boolean; stageCanUnlock:boolean; participantId: string }) => void;
  "audience:choices": (choices: AudienceChoices) => void;
  "participation:reset": () => void;
  "winter:lit": (payload: { round: number }) => void;
  "winter:names": (payload: { names: string[] }) => void;
  "winter:flash": (payload: { index: number; started: number }) => void;
  "winter:spark": (payload: { name: string; count: number; round: number }) => void;
  "session:snapshot": (snapshot: PresentationSnapshot) => void;
  "stage:originals": (catalog: OriginalCatalog, icons: Record<string, string>) => void;
  "deck:updated": (deck: PublicPresentationConfig) => void;
  "reaction:burst": (burst: ReactionBurstPayload) => void;
  "stage:laser": (payload: LaserPointerPayload) => void;
  "stage:mirrorSlide": (payload: StageMirrorSlidePayload) => void;
  "error:notice": (notice: ErrorNoticePayload) => void;

  // Collaborative Studio broadcasts
  "studio:collaborators": (payload: { deckId: string; collaborators: StudioCollaborator[] }) => void;
  "studio:version": (payload: { deckId: string; version: number }) => void;
}

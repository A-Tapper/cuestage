import type {
  CurtainEffect,
  Product,
  PublicPresentationConfig,
  Slide,
  StudioCollaborator,
  StudioStructureOp
} from "../types/deck.js";
import type { InteractivePhase, PollConfig, QuizConfig, ReactionEmoji } from "../types/interactive.js";
import type { FloorControlMode, PresentationSnapshot } from "../types/session.js";

export interface ClientToServerEvents {
  "slide:next": () => void;
  "slide:prev": () => void;
  "slide:goto": (payload: { slideIndex: number }) => void;

  "step:next": () => void;
  "step:prev": () => void;
  "step:goto": (payload: { stepIndex: number }) => void;

  "curtain:setOpen": (payload: { open: boolean }) => void;
  "curtain:setEffect": (payload: { effect: CurtainEffect }) => void;

  "floor:setMode": (payload: { mode: FloorControlMode }) => void;
  "floor:assignSpeaker": (payload: { speakerId: string | null }) => void;

  "poll:setPhase": (payload: { pollId: string; phase: InteractivePhase }) => void;
  "poll:vote": (payload: { pollId: string; optionIndex: number; audienceId: string }) => void;

  "qa:submit": (payload: { productId: string | null; author: string; text: string; audienceId: string }) => void;
  "qa:upvote": (payload: { questionId: string; audienceId: string }) => void;
  "qa:feature": (payload: { questionId: string | null }) => void;
  "qa:markAnswered": (payload: { questionId: string; answered: boolean }) => void;
  "qa:hide": (payload: { questionId: string; hidden: boolean }) => void;

  "quiz:setPhase": (payload: { quizId: string; phase: InteractivePhase }) => void;
  "quiz:answer": (payload: { quizId: string; optionIndex: number; audienceId: string; name: string }) => void;

  "reactions:toggle": (payload: { enabled: boolean }) => void;
  "reactions:send": (payload: { emoji: ReactionEmoji }) => void;

  // Collaborative Studio events
  "studio:join": (payload: { deckId: string }) => void;
  "studio:leave": (payload: { deckId: string }) => void;
  "studio:presence": (payload: { deckId: string; activeSlideId: string | null }) => void;
  "studio:patchSlide": (payload: { deckId: string; slideId: string; slide: Slide }) => void;
  "studio:patchProduct": (payload: { deckId: string; productId: string; product: Product }) => void;
  "studio:patchMeta": (payload: {
    deckId: string;
    patch: Partial<Pick<PublicPresentationConfig, "title" | "subtitle" | "year" | "bgStyle" | "zoomCleanMode" | "curtain">>;
  }) => void;
  "studio:patchInteractive": (payload: {
    deckId: string;
    kind: "poll" | "quiz";
    id: string;
    config: PollConfig | QuizConfig;
  }) => void;
  "studio:structureOp": (payload: { deckId: string; op: StudioStructureOp }) => void;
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
  "session:snapshot": (snapshot: PresentationSnapshot) => void;
  "deck:updated": (deck: PublicPresentationConfig) => void;
  "reaction:burst": (burst: ReactionBurstPayload) => void;
  "error:notice": (notice: ErrorNoticePayload) => void;

  // Collaborative Studio broadcasts
  "studio:collaborators": (payload: { deckId: string; collaborators: StudioCollaborator[] }) => void;
  "studio:slidePatched": (payload: { deckId: string; slideId: string; slide: Slide; byLogin: string; version: number }) => void;
  "studio:productPatched": (payload: { deckId: string; productId: string; product: Product; byLogin: string; version: number }) => void;
  "studio:metaPatched": (payload: {
    deckId: string;
    patch: Partial<Pick<PublicPresentationConfig, "title" | "subtitle" | "year" | "bgStyle" | "zoomCleanMode" | "curtain">>;
    byLogin: string;
    version: number;
  }) => void;
  "studio:interactivePatched": (payload: {
    deckId: string;
    kind: "poll" | "quiz";
    id: string;
    config: PollConfig | QuizConfig;
    byLogin: string;
    version: number;
  }) => void;
  "studio:deckSynced": (payload: { deckId: string; deck: PublicPresentationConfig; byLogin: string; version: number }) => void;
}

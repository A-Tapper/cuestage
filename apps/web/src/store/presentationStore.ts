import { MAX_VISIBLE_REACTIONS } from "@annual/shared";
import { create } from "zustand";
import type {
  AudienceChoices,
  ErrorNoticePayload,
  LaserPointerPayload,
  PresentationSnapshot,
  PublicPresentationConfig,
  ReactionBurstPayload,
  StageMirrorSlidePayload
} from "@annual/shared";

const AUDIENCE_ID_KEY = "annual_audience_id";
const AUDIENCE_NAME_KEY = "annual_audience_name";

function getOrCreateAudienceId(): string {
  try {
    let id = localStorage.getItem(AUDIENCE_ID_KEY);
    if (!id) {
      id = "aud-" + Array.from(crypto.getRandomValues(new Uint8Array(16))).map(v=>v.toString(16).padStart(2,"0")).join("");
      localStorage.setItem(AUDIENCE_ID_KEY, id);
    }
    return id;
  } catch {
    return "aud-" + Array.from(crypto.getRandomValues(new Uint8Array(16))).map(v=>v.toString(16).padStart(2,"0")).join("");
  }
}

function getSavedAudienceName(): string {
  try {
    return localStorage.getItem(AUDIENCE_NAME_KEY) || "";
  } catch {
    return "";
  }
}

interface PresentationStoreState {
  deck: PublicPresentationConfig | null;
  snapshot: PresentationSnapshot | null;
  connected: boolean;
  connectionError: string | null;
  lastNotice: ErrorNoticePayload | null;
  reactions: ReactionBurstPayload[];
  audienceId: string;
  audienceName: string;
  participantId: string;
  winterLit: number | null;
  winterNames: string[];
  stageCanControl: boolean;
  stageCanUnlock: boolean;
  choices: AudienceChoices | null;
  laser: LaserPointerPayload | null;
  mirrorSlide: StageMirrorSlidePayload | null;

  setDeck: (deck: PublicPresentationConfig) => void;
  setSnapshot: (snapshot: PresentationSnapshot) => void;
  setConnected: (connected: boolean) => void;
  setConnectionError: (msg: string | null) => void;
  setNotice: (notice: ErrorNoticePayload | null) => void;
  setLaser: (laser: LaserPointerPayload | null) => void;
  setMirrorSlide: (mirror: StageMirrorSlidePayload | null) => void;
  pushReaction: (burst: ReactionBurstPayload) => void;
  removeReaction: (id: string) => void;
  setAudienceName: (name: string) => void;
}

export const usePresentationStore = create<PresentationStoreState>((set) => ({
  deck: null,
  snapshot: null,
  connected: false,
  connectionError: null,
  lastNotice: null,
  reactions: [],
  audienceId: getOrCreateAudienceId(),
  audienceName: getSavedAudienceName(),
  participantId: "",
  winterLit: null,
  winterNames: [],
  stageCanControl: false,
  stageCanUnlock: false,
  choices: null,
  laser: null,
  mirrorSlide: null,

  setDeck: (deck) => set({ deck }),
  setSnapshot: (snapshot) => set(snapshot.interactive.reactionsEnabled && !snapshot.blackout
    ? { snapshot } : { snapshot, reactions: [] }),
  setConnected: (connected) => set({ connected }),
  setConnectionError: (connectionError) => set({ connectionError }),
  setNotice: (lastNotice) => set({ lastNotice }),
  setLaser: (laser) => set({ laser }),
  setMirrorSlide: (mirrorSlide) => set({ mirrorSlide }),
  pushReaction: (burst) =>
    set((state) => ({
      reactions: [...state.reactions.filter(r => r.xPercent !== burst.xPercent).slice(1 - MAX_VISIBLE_REACTIONS), burst]
    })),
  removeReaction: (id) =>
    set((state) => ({
      reactions: state.reactions.filter((r) => r.id !== id)
    })),
  setAudienceName: (name) => {
    try {
      localStorage.setItem(AUDIENCE_NAME_KEY, name);
    } catch {
      // ignore storage quota errors
    }
    set({ audienceName: name });
  }
}));

import { create } from "zustand";
import type {
  AudienceChoices,
  ErrorNoticePayload,
  PresentationSnapshot,
  PublicPresentationConfig,
  ReactionBurstPayload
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
  stageCanControl: boolean;
  stageCanUnlock: boolean;
  choices: AudienceChoices | null;

  setDeck: (deck: PublicPresentationConfig) => void;
  setSnapshot: (snapshot: PresentationSnapshot) => void;
  setConnected: (connected: boolean) => void;
  setConnectionError: (msg: string | null) => void;
  setNotice: (notice: ErrorNoticePayload | null) => void;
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
  stageCanControl: false,
  stageCanUnlock: false,
  choices: null,

  setDeck: (deck) => set({ deck }),
  setSnapshot: (snapshot) => set({ snapshot }),
  setConnected: (connected) => set({ connected }),
  setConnectionError: (connectionError) => set({ connectionError }),
  setNotice: (lastNotice) => set({ lastNotice }),
  pushReaction: (burst) =>
    set((state) => ({
      reactions: [...state.reactions.slice(-24), burst]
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

export async function loadDeckConfig(deckId: string): Promise<PublicPresentationConfig> {
  const url = `/api/decks/${encodeURIComponent(deckId)}/public`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Не удалось загрузить конфигурацию презентации (${res.status})`);
  }
  const data = (await res.json()) as PublicPresentationConfig;
  usePresentationStore.getState().setDeck(data);
  return data;
}

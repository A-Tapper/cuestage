import { io, type Socket } from "socket.io-client";
import type {
  ClientRole,
  ClientToServerEvents,
  ServerToClientEvents
} from "@annual/shared";
import { usePresentationStore } from "../store/presentationStore";

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export interface ConnectSocketOptions {
  role: ClientRole;
  deckId?: string;
  token?: string;
  pin?: string;
  directorKey?: string;
  login?: string;
  name?: string;
}

let activeSocket: AppSocket | null = null;
let noticeTimer: number | null = null;

export function getSocket(): AppSocket | null {
  return activeSocket;
}

export function connectPresentationSocket(opts: ConnectSocketOptions): () => void {
  const store = usePresentationStore.getState();

  if (activeSocket) {
    activeSocket.disconnect();
    activeSocket = null;
  }

  const socket: AppSocket = io("/", {
    transports: ["websocket", "polling"],
    auth: {
      role: opts.role,
      deckId: opts.deckId,
      token: opts.token,
      pin: opts.pin,
      directorKey: opts.directorKey,
      login: opts.login,
      audienceId: store.audienceId,
      name: opts.name ?? store.audienceName.trim()
    }
  });

  activeSocket = socket;

  socket.on("connect", () => {
    usePresentationStore.getState().setConnected(true);
    usePresentationStore.getState().setConnectionError(null);
  });

  socket.on("disconnect", () => {
    usePresentationStore.getState().setConnected(false);
  });

  socket.on("connect_error", (err) => {
    usePresentationStore.getState().setConnected(false);
    usePresentationStore.getState().setConnectionError(err.message || "Ошибка подключения к серверу");
  });

  socket.on("session:snapshot", (snapshot) => {
    usePresentationStore.getState().setSnapshot(snapshot);
  });

  socket.on("deck:updated", (deck) => {
    usePresentationStore.getState().setDeck(deck);
  });

  socket.on("reaction:burst", (burst) => {
    usePresentationStore.getState().pushReaction(burst);
    window.setTimeout(() => {
      usePresentationStore.getState().removeReaction(burst.id);
    }, 2100);
  });

  socket.on("error:notice", (notice) => {
    usePresentationStore.getState().setNotice(notice);
    if (noticeTimer) window.clearTimeout(noticeTimer);
    noticeTimer = window.setTimeout(() => {
      usePresentationStore.getState().setNotice(null);
    }, 3500);
  });

  return () => {
    socket.disconnect();
    if (activeSocket === socket) {
      activeSocket = null;
    }
    usePresentationStore.getState().setConnected(false);
  };
}

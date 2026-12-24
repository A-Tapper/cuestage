import { replaceOriginals } from "../handoff/originals";
import { io, type Socket } from "socket.io-client";
import { REACTION_LIFETIME_MS } from "@annual/shared";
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
let laserTimer: number | null = null;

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
      qaPaging: opts.role === "audience",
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
  usePresentationStore.setState({
    choices: null, snapshot: null, reactions: [], participantId: "", stageCanControl: false, stageCanUnlock:false,
    laser: null, mirrorSlide: null, winterLit: null, winterNames: [],
    deck: store.deck?.id === opts.deckId ? store.deck : null, lastNotice: null, connectionError: null
  });
  socket.on("session:access", access => {
    if (activeSocket === socket) usePresentationStore.setState(access);
  });
  socket.on("winter:lit", ({round}) => {
    if (activeSocket === socket) usePresentationStore.setState({winterLit:round});
  });
  socket.on("winter:names", ({names}) => {
    if (activeSocket === socket) usePresentationStore.setState({winterNames:names});
  });
  socket.on("audience:choices", choices => {
    if (activeSocket === socket) usePresentationStore.setState({ choices });
  });
  socket.on("participation:reset", () => {
    if (activeSocket === socket) usePresentationStore.setState({ reactions: [], lastNotice: null });
  });

  socket.on("connect", () => {
    usePresentationStore.getState().setConnected(true);
    usePresentationStore.getState().setConnectionError(null);
  });

  socket.on("disconnect", () => {
    if(activeSocket===socket) usePresentationStore.setState({connected:false, stageCanControl:false,choices:null});
  });

  socket.on("connect_error", (err) => {
    usePresentationStore.getState().setConnected(false);
    usePresentationStore.getState().setConnectionError(err.message || "Ошибка подключения к серверу");
  });

  socket.on("session:snapshot", (snapshot) => {
    if (activeSocket !== socket) return;
    if (!["thanks","stars","credits"].includes(snapshot.winter?.scene ?? "") && usePresentationStore.getState().winterNames.length) {
      usePresentationStore.setState({winterNames:[]});
    }
    usePresentationStore.getState().setSnapshot(snapshot);
  });

  socket.on("stage:originals", (catalog, icons) => {
    if (activeSocket === socket && opts.role === "stage") replaceOriginals(catalog, undefined, icons);
  });

  socket.on("deck:updated", (deck) => {
    usePresentationStore.getState().setDeck(deck);
  });

  socket.on("reaction:burst", (burst) => {
    usePresentationStore.getState().pushReaction(burst);
    window.setTimeout(() => {
      usePresentationStore.getState().removeReaction(burst.id);
    }, REACTION_LIFETIME_MS);
  });

  socket.on("stage:laser", (laser) => {
    if (activeSocket !== socket) return;
    usePresentationStore.getState().setLaser(laser.active ? laser : null);
    if (laserTimer) window.clearTimeout(laserTimer);
    if (laser.active) {
      laserTimer = window.setTimeout(() => {
        usePresentationStore.getState().setLaser(null);
      }, 2500);
    }
  });

  socket.on("stage:mirrorSlide", (payload) => {
    if (activeSocket !== socket) return;
    usePresentationStore.getState().setMirrorSlide(payload.slide ? payload : null);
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
      usePresentationStore.setState({ connected:false, stageCanControl:false, choices:null });
    }
  };
}

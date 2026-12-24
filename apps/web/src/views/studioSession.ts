import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import type { PublicPresentationConfig, StudioCollaborator } from "@annual/shared";
import type { AppSocket } from "../app/socketClient";

function sessionKey(login: string, id: string) {
  return JSON.stringify(["cuestage.studio.position", login, id]);
}

export function readPosition(login: string, id: string, deck: PublicPresentationConfig) {
  let slideId = deck.slides[0]?.id ?? null;
  let collapsed: Record<string, boolean> = {};
  try {
    const data = JSON.parse(sessionStorage.getItem(sessionKey(login, id)) || "{}");
    const groups = new Set(["__general__", "__finale__", ...deck.products.map(p => p.id)]);
    if (Array.isArray(data.groups)) {
      collapsed = Object.fromEntries(data.groups.filter((key: string) => groups.has(key)).map((key: string) => [key, true]));
    }
    if (deck.slides.some(s => s.id === data.slideId)) slideId = data.slideId;
    else if (Number.isInteger(data.index)) slideId = deck.slides[Math.min(deck.slides.length - 1, data.index)]?.id ?? slideId;
  } catch { /* Storage is optional in private windows. */ }
  return { slideId, collapsed };
}

export function useStudioSession(login: string, id: string | undefined, slideId: string | null,
  index: number, collapsed: Record<string, boolean>, onVersion: (version: number) => void) {
  const socketRef = useRef<AppSocket | null>(null);
  const [peers, setPeers] = useState<StudioCollaborator[]>([]);
  const [connected, setConnected] = useState(false);
  const current = useRef(slideId);
  useEffect(() => {
    current.current = slideId;
    const socket = socketRef.current;
    if (id && socket?.connected) socket.emit("studio:presence", { deckId: id, activeSlideId: slideId });
  }, [slideId, id]);

  useEffect(() => {
    if (!login || !id || !slideId) return;
    try {
      const groups = Object.keys(collapsed).filter(key => collapsed[key]);
      sessionStorage.setItem(sessionKey(login, id), JSON.stringify({ slideId, index, groups }));
    } catch { /* Quota or disabled storage. */ }
  }, [login, id, slideId, index, collapsed]);

  useEffect(() => {
    setConnected(false);
    setPeers([]);
    if (!login || !id) return;
    const socket: AppSocket = io("/", { auth: { role: "studio", login }, autoConnect: false });
    socketRef.current = socket;
    socket.on("connect", () => {
      socket.emit("studio:join", { deckId: id });
      socket.emit("studio:presence", { deckId: id, activeSlideId: current.current });
    });
    socket.on("studio:collaborators", ({ deckId, collaborators }) => {
      if (deckId !== id) return;
      setConnected(true);
      setPeers(collaborators.filter(peer => peer.socketId !== socket.id));
    });
    socket.on("studio:version", ({ deckId, version }) => {
      if (deckId === id) onVersion(version);
    });
    socket.on("disconnect", () => {
      setConnected(false);
      setPeers([]);
    });
    socket.connect();
    // The server closes the socket of an ended session, and socket.io does not return from that by itself.
    const relogin = () => { socket.disconnect().connect(); };
    window.addEventListener("cue-login", relogin);

    // Reconcile after a sleeping tab or dropped connection, even if sockets are blocked.
    const controller = new AbortController();
    const check = async () => {
      try {
        const res = await fetch("/api/studio/decks/" + encodeURIComponent(id) + "/version", {
          signal: controller.signal, headers: { "x-user-login": login }, cache: "no-store"
        });
        if (res.ok) {
          const { version } = await res.json();
          if (!controller.signal.aborted && Number.isInteger(version)) onVersion(version);
        }
      } catch { /* Retry on focus or the next interval. */ }
    };
    const timer = window.setInterval(() => { if (!socket.connected) void check(); }, 3000);
    window.addEventListener("focus", check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("cue-login", relogin);
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [login, id, onVersion]);
  return { peers, connected };
}

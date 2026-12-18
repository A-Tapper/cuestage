import { useCallback, useEffect, useState } from "react";
import { fetchRoomPreview } from "@annual/shared";
import { connectPresentationSocket, getSocket, type ConnectSocketOptions } from "../app/socketClient";
import { usePresentationStore } from "../store/presentationStore";

type Phase = "connecting" | "ready" | "offline" | "waiting" | "denied";
export const PIN_KEY = "annual_director_pin";

export function readPin() {
  try { return sessionStorage.getItem(PIN_KEY) || ""; } catch { return ""; }
}
export function savePin(pin: string) {
  try { sessionStorage.setItem(PIN_KEY, pin); } catch { /* session storage is optional */ }
}

export function useRoom({role, deckId, name, login, pin, directorKey}: ConnectSocketOptions, enabled = true) {
  const [phase, setPhase] = useState<Phase>("connecting");
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(a => a + 1), []);
  const deck = usePresentationStore(s => s.deck);
  const snapshot = usePresentationStore(s => s.snapshot);
  const connected = usePresentationStore(s => s.connected);
  const error = usePresentationStore(s => s.connectionError);
  const notice = usePresentationStore(s => s.lastNotice);
  const matched = deck?.id === deckId && snapshot?.activeDeckId === deckId;
  const joining = role === "audience" && (!name || name.length < 2);

  useEffect(() => {
    if (!deckId || !enabled) return;
    let active = true;
    let disconnect: (() => void) | undefined;
    let timeout: number;
    function update(next: Phase) {
      if (!active) return;
      window.clearTimeout(timeout);
      setPhase(next);
    }
    // Keep the retry button in place during automatic retries.
    setPhase(previous => previous === "offline" || previous === "waiting" ? previous : "connecting");
    const request = new AbortController();
    timeout = window.setTimeout(() => {
      request.abort();
      update("offline");
    }, 10000);
    if (joining) {
      fetchRoomPreview("/api/decks/" + encodeURIComponent(deckId) + "/public", request.signal)
        .then(async response => {
          if (!response.ok) return update([403,404].includes(response.status) ? "waiting" : "offline");
          const value = await response.json();
          if (!active || value?.id !== deckId) return update("offline");
          usePresentationStore.getState().setDeck(value);
          update("ready");
        }).catch(() => update("offline"));
    } else {
      disconnect = connectPresentationSocket({role, deckId, pin, directorKey, login, name});
      const socket = getSocket();
      const check = () => {
        const s = usePresentationStore.getState();
        if (s.deck?.id === deckId && s.snapshot?.activeDeckId === deckId &&
          (role !== "audience" || s.choices)) update("ready");
      };
      socket?.on("session:snapshot", check);
      socket?.on("deck:updated", check);
      socket?.on("audience:choices", check);
      socket?.on("connect_error", e => {
        if (role !== "director" && /эфир|вещани|не найден/i.test(e.message)) update("waiting");
        else if (!socket.active && role !== "audience") update("denied");
        else update("offline");
      });
      socket?.on("disconnect", reason => update(reason === "io server disconnect" && role !== "director" ? "waiting" : "offline"));
    }
    return () => {
      active = false;
      window.clearTimeout(timeout);
      request.abort();
      disconnect?.();
    };
  }, [deckId, joining, enabled, role, login, name, pin, directorKey, attempt]);

  useEffect(() => {
    if (phase !== "waiting" && phase !== "offline") return;
    const timer = window.setTimeout(retry, 10000);
    window.addEventListener("online", retry);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", retry);
    };
  }, [phase, retry, attempt]);

  return {phase, retry, error, notice, deck: deck?.id === deckId ? deck : null,
    snapshot: matched ? snapshot : null, ready: phase === "ready" && matched && connected};
}

import { useCallback, useEffect, useRef, useState } from "react";
import type { PresentationSnapshot, PublicPresentationConfig } from "@annual/shared";
import { fetchRoomPreview } from "@annual/shared";
import { connectPresentationSocket, getSocket, type ConnectSocketOptions } from "../app/socketClient";
import { usePresentationStore } from "../store/presentationStore";

type Phase = "connecting" | "ready" | "offline" | "waiting" | "denied";
export type Recovery = { lostAt: number; restoredAt?: number; count: number };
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
  const lastFrame = useRef<{deck: PublicPresentationConfig; snapshot: PresentationSnapshot} | null>(null);
  const [recovery, setRecovery] = useState<Recovery | null>(null);

  // Never reuse a previous user's projection or keep it after access is revoked.
  useEffect(() => {
    lastFrame.current = null;
    setRecovery(null);
    // The stage picture is the same with and without a PIN: entering one mid-show must not blank it.
  }, [deckId, enabled, role, login, name, role === "stage" ? "" : pin, directorKey]);

  useEffect(() => {
    if (!deckId || !enabled) return;
    let active = true;
    let disconnect: (() => void) | undefined;
    let timeout: number;
    function update(next: Phase) {
      if (!active) return;
      window.clearTimeout(timeout);
      if (next === "waiting" || next === "denied") lastFrame.current = null;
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
      if (!socket) return () => {active = false; window.clearTimeout(timeout); disconnect?.();};
      let freshDeck = false, freshSnapshot = false;
      const check = () => {
        // Socket.IO reconnects in place: the store can still contain the old
        // snapshot while the replacement deck is already arriving.
        if (!active || !socket.connected || !freshDeck || !freshSnapshot) return;
        const s = usePresentationStore.getState();
        if (s.deck?.id === deckId && s.snapshot?.activeDeckId === deckId &&
          (role !== "audience" || s.choices)) {
          if (role !== "audience") lastFrame.current = {deck:s.deck, snapshot:s.snapshot};
          if (role === "director") setRecovery(old => old && !old.restoredAt ? {...old, restoredAt:Date.now()} : old);
          update("ready");
        }
      };
      socket.on("session:snapshot", () => {freshSnapshot = true; check();});
      socket.on("deck:updated", () => {freshDeck = true; check();});
      socket.on("audience:choices", check);
      socket.on("connect_error", e => {
        if (role !== "director" && /эфир|вещани|не найден/i.test(e.message)) update("waiting");
        else if (!socket.active && role !== "audience") {
          update("denied");
          window.dispatchEvent(new Event("cue-expired"));
        }
        else update("offline");
      });
      socket.on("disconnect", reason => {
        if (!active) return;
        if (freshSnapshot && role === "director") {
          setRecovery(old => ({lostAt:Date.now(), count:(old?.count ?? 0)+1}));
        }
        freshDeck = freshSnapshot = false;
        if (reason === "io server disconnect") {
          lastFrame.current = null;
          usePresentationStore.setState({deck:null,snapshot:null,mirrorSlide:null});
          update(role === "director" ? "offline" : "waiting");
          window.dispatchEvent(new Event("cue-expired"));
        } else update("offline");
      });
      // Discard accidental clicks queued while disconnected, before Socket.IO
      // flushes them into a potentially different slide or round.
      const discardBuffered = () => {socket.sendBuffer.length = 0;};
      socket.io.on("reconnect", discardBuffered);
      const close = disconnect;
      disconnect = () => {socket.io.off("reconnect", discardBuffered); close();};
    }
    return () => {
      active = false;
      window.clearTimeout(timeout);
      request.abort();
      disconnect?.();
    };
  }, [deckId, joining, enabled, role, login, name, pin, directorKey, attempt]);

  useEffect(() => {
    if (!enabled || !deckId || (phase !== "waiting" && phase !== "offline")) return;
    const timer = window.setTimeout(retry, 10000);
    window.addEventListener("online", retry);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("online", retry);
    };
  }, [phase, retry, attempt, enabled, deckId]);

  // An open socket keeps the cookie it connected with, so a new sign-in needs a new socket.
  useEffect(() => {
    window.addEventListener("cue-login", retry);
    return () => window.removeEventListener("cue-login", retry);
  }, [retry]);

  const frozen = phase !== "ready" && enabled && lastFrame.current?.deck.id === deckId ? lastFrame.current : null;
  return {phase, retry, error, notice, recovery, deck: frozen?.deck ?? (deck?.id === deckId ? deck : null),
    snapshot: frozen?.snapshot ?? (matched ? snapshot : null), ready: phase === "ready" && matched && connected};
}

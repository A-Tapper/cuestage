import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { DeckSummary, PublicPresentationConfig as Deck, StudioDeckPayload, StudioPatchPayload } from "@annual/shared";
import { expandUpdate, mapSelection, mergeStudio, same, studioChanges } from "./studioMerge";

type TextControl = HTMLInputElement | HTMLTextAreaElement;
type Params = {
  deckId?: string;
  login: string;
  draft: Deck | null;
  draftRef: RefObject<Deck | null>;
  paused: boolean;
  apply: (next: Deck, meta: DeckSummary, remoteBase?: Deck, remote?: Deck) => void;
};

export function useStudioSync({ deckId, login, draft, draftRef, paused, apply }: Params) {
  const [base, setBase] = useState<Deck | null>(null);
  const [version, setVersion] = useState(1);
  const [remoteVersion, setRemoteVersion] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [collision, setCollision] = useState<{ mine: Deck; theirs: Deck; meta: DeckSummary;
    preview?: { mine: string; theirs: string } }>();
  const [blocked, setBlocked] = useState<Deck>();
  const [retryAt, setRetryAt] = useState(0);
  const generation = useRef(0);
  const posting = useRef(false);
  const uncertain = useRef<Deck | null>(null);
  const selection = useRef<{ target: Deck; el: TextControl; value: string; start: number; end: number;
    direction: TextControl["selectionDirection"] } | null>(null);
  const announce = useCallback((v: number) => setRemoteVersion(prev => Math.max(prev, v)), []);
  const reset = useCallback((deck: Deck | null, v = 1) => {
    generation.current++;
    posting.current = false;
    uncertain.current = null;
    selection.current = null;
    setSaving(false);
    setBase(deck);
    setVersion(v);
    setRemoteVersion(v);
    setCollision(undefined);
    setBlocked(undefined);
    setRetryAt(0);
    setError("");
  }, []);
  useEffect(() => () => { generation.current++; }, [deckId, login]);

  const changes = useMemo(() => base && draft && studioChanges(base, draft), [base, draft]);
  const dirty = !!changes?.length;
  const pending = remoteVersion > version;
  const url = "/api/studio/decks/" + encodeURIComponent(deckId ?? "");

  useLayoutEffect(() => {
    const saved = selection.current;
    selection.current = null;
    // A keystroke can commit before the queued save acknowledgement. Never
    // project an older caret onto that local edit, only onto the received deck.
    if (saved && draft === saved.target && saved.el === document.activeElement && saved.el.value !== saved.value) {
      const { el, value, start, end, direction } = saved;
      el.setSelectionRange(mapSelection(value, el.value, start), mapSelection(value, el.value, end), direction ?? undefined);
    }
  }, [draft]);

  const receive = useCallback((payload: StudioDeckPayload & { mergedWithRemote?: boolean }, ancestor: Deck, own: boolean) => {
    const local = draftRef.current;
    if (!local || !base || payload.meta.id !== deckId) return false;
    const remote = expandUpdate(payload, base, version);
    // The server can commit a POST whose response is lost. Replaying a later
    // keystroke against the pre-POST text would insert the sent prefix twice.
    if (!own && uncertain.current && !studioChanges(uncertain.current, remote).length) {
      ancestor = uncertain.current;
      own = true;
    }
    uncertain.current = null;
    // An exact echo acknowledges the submitted snapshot, not the current edit.
    // Advance the baseline without queuing a replacement or reading the caret.
    const echo = own && !payload.mergedWithRemote && same(ancestor, remote);
    const result = echo ? { deck: local, conflict: false, preview: undefined } : mergeStudio(ancestor, local, remote);
    if (!own && result.conflict) {
      const theirs = mergeStudio(ancestor, local, remote, true).deck;
      setCollision({ mine: result.deck, theirs, meta: payload.meta, preview: result.preview });
    }
    const el = result.deck !== local ? document.activeElement : null;
    selection.current = (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
      el.selectionStart !== null && el.selectionEnd !== null
      ? { target: result.deck, el, value: el.value, start: el.selectionStart, end: el.selectionEnd, direction: el.selectionDirection }
      : null;
    apply(result.deck, payload.meta, own && !payload.mergedWithRemote ? undefined : ancestor, remote);
    setBase(echo ? ancestor : remote);
    setVersion(payload.version);
    announce(payload.version);
    setBlocked(undefined);
    setError("");
    setRetryAt(0);
    return !result.conflict && local === ancestor;
  }, [draftRef, deckId, announce, apply, base, version]);

  // A socket event may arrive before the POST acknowledgement, or while another GET is in flight.
  // Never apply it to a newer baseline, or count our own edit twice.
  useEffect(() => {
    if (!pending || saving || !base || paused || collision || !deckId) return;
    const controller = new AbortController();
    const epoch = generation.current;
    const alive = () => !controller.signal.aborted && epoch === generation.current && !posting.current;
    let timer: number;
    async function pull() {
      try {
        const res = await fetch(url + "?since=" + version, {
          signal: AbortSignal.any?.([controller.signal, AbortSignal.timeout(20000)]) ?? controller.signal,
          cache: "no-store", headers: { "x-user-login": login }
        });
        const data = await res.json();
        if (!alive()) return;
        if (!res.ok) {
          setError(data.error || "Не удалось получить изменения коллег");
          if (res.status === 403 || res.status === 404) return;
        } else if (data.version > version && data.meta.id === deckId) {
          receive(data, base!, false);
          return;
        }
      } catch {
        if (!alive()) return;
        setError("Нет связи с сервером. Повторяем синхронизацию…");
      }
      timer = window.setTimeout(pull, 2500);
    }
    void pull();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [base, pending, saving, paused, collision, deckId, url, login, receive, version]);

  const save = useCallback(async () => {
    if (collision || posting.current || !deckId || !draft || !changes || !login || draft !== draftRef.current) return false;
    if (!dirty) return !pending;
    if (pending) return false;
    if (!draft.title.trim() && changes.some(op => "path" in op && op.path[0] === "title")) {
      setError("Укажите название презентации для сохранения");
      setBlocked(draft);
      return false;
    }
    posting.current = true;
    const epoch = generation.current;
    setSaving(true);
    setError("");
    try {
      const payload: StudioPatchPayload = { baseVersion: version, exactVersion: true, allowIndependentSlides: true, patch: changes };
      const res = await fetch(url + "/save", {
        method: "POST", headers: { "Content-Type": "application/json", "x-user-login": login },
        body: JSON.stringify(payload), signal: AbortSignal.timeout?.(30000)
      });
      const data = await res.json();
      if (epoch !== generation.current) return false;
      if (res.status === 409 && data.currentVersion > version) {
        announce(data.currentVersion);
        return false;
      }
      if (!res.ok || !data.deck) {
        setError(data.error || "Не удалось сохранить изменения");
        // 401: TeamGate asks to sign in over the open editor, then this retry saves the draft.
        if (res.status >= 500 || res.status === 429 || res.status === 401) setRetryAt(Date.now() + 4000);
        else setBlocked(draft);
        return false;
      }
      return receive(data, draft, true);
    } catch {
      if (epoch === generation.current) {
        uncertain.current = draft;
        setError("Нет связи с сервером. Повторяем сохранение…");
        setRetryAt(Date.now() + 3000);
      }
      return false;
    } finally {
      if (epoch === generation.current) {
        posting.current = false;
        setSaving(false);
      }
    }
  }, [deckId, login, url, draft, draftRef, changes, dirty, pending, version, collision, announce, receive]);

  const firstEdit = useRef(0);
  useEffect(() => {
    if (!dirty) firstEdit.current = 0;
    if (!dirty || paused || pending || saving || collision || blocked === draft) return;
    const now = Date.now();
    firstEdit.current ||= now;
    const removing = changes?.some(op => op.op === "remove");
    const delay = Math.max(retryAt - now, removing ? 0 : Math.min(230, firstEdit.current + 700 - now));
    const timer = window.setTimeout(() => {
      firstEdit.current = 0;
      void save();
    }, delay);
    return () => window.clearTimeout(timer);
  }, [dirty, draft, changes, save, pending, saving, paused, collision, blocked, retryAt]);

  function resolve(useMine: boolean) {
    if (!collision || !draft) return;
    if (!useMine) apply(mergeStudio(collision.mine, draft, collision.theirs, true).deck, collision.meta);
    setCollision(undefined);
  }
  return { version, saving, dirty, save, error, reset, announce, collision, resolve, blocked: !!blocked };
}

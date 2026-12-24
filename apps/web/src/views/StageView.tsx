import { useCallback, useEffect, useRef, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { Clock, Keyboard, Maximize2, Minimize2, RefreshCw, Scan, X } from "lucide-react";
import { getSocket } from "../app/socketClient";
import { ShowScreen } from "../interactive/ShowScreen";
import { StageSound } from "../interactive/modules/sounds/StageSound";
import { CurtainMusic } from "../interactive/modules/sounds/CurtainMusic";
import { WinterMusicOutput, winterMusicActive } from "../winter/Music";
import { readPin, savePin, useRoom } from "../interactive/useRoom";
import { StagePreflight } from "../preload/Preflight";
import { usePresentationStore } from "../store/presentationStore";
import { Logo } from "../team/Logo";
import { usePresentationWindow } from "../components/StageLauncher";

// Across presentation tabs on the same machine, keep the first output until it closes.
function useVideoOutput(deckId: string | undefined, ready: boolean) {
  const [owner, setOwner] = useState<string>();
  useEffect(() => {
    if (!deckId || !ready || !navigator.locks) return;
    const controller = new AbortController();
    const { signal } = controller;
    void navigator.locks.request(`cuestage-video:${deckId}`, { signal }, () => {
      if (signal.aborted) return;
      setOwner(deckId);
      return new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }));
    }).catch(error => { if (!signal.aborted) console.warn("Video output unavailable", error); });
    return () => { controller.abort(); setOwner(undefined); };
  }, [deckId, ready]);
  return ready && (!navigator.locks || owner === deckId);
}

export function StageView() {
  const { deckId } = useParams<{ deckId?: string }>();
  const clean = new URLSearchParams(location.search).get("display") === "zoom";
  usePresentationWindow(deckId ?? "", clean);
  const [panel, setPanel] = useState(false);
  const hidden = clean && !panel;
  const [pin, setPin] = useState("");
  const {deck, snapshot, ready, phase, error, notice, retry} = useRoom({deckId, role:"stage", pin});
  const videoAudio = useVideoOutput(deckId, ready);
  const permitted = usePresentationStore(s => s.stageCanControl);
  const canUnlock = usePresentationStore(s => s.stageCanUnlock);
  const [safe, setSafe] = useState(false);
  const [timer, setTimer] = useState(false);
  const [keys, setKeys] = useState(false);
  const [idle, setIdle] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [alert, setAlert] = useState("");
  const [remaining, setRemaining] = useState(480);
  const container = useRef<HTMLDivElement>(null);
  const current = snapshot && deck?.slides[snapshot.currentSlideIndex];
  const product = deck?.products.find(p => p.id === current?.productId);
  const duration = product?.slotDurationSec ?? 480;
  const intro = snapshot?.curtainOpen === false;

  useEffect(() => setRemaining(duration), [product?.id, duration]);
  useEffect(() => {
    if (!timer || !ready) return;
    const id = window.setInterval(() => setRemaining(n => n - 1), 1000);
    return () => window.clearInterval(id);
  }, [timer, ready]);

  useEffect(() => {
    if (!ready || clean) return;
    if (keys && !permitted) {
      setKeys(false);
      setAlert("Управление со сцены недоступно. Проверьте права или PIN.");
      savePin("");
    }
    let timeout: number;
    function wake() {
      setIdle(false);
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => setIdle(true), 2700);
    }
    wake();
    window.addEventListener("pointermove", wake);
    window.addEventListener("pointerdown", wake);
    return () => {
      window.removeEventListener("pointermove", wake);
      window.removeEventListener("pointerdown", wake);
      window.clearTimeout(timeout);
    };
  }, [keys, permitted, ready, clean]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await container.current?.requestFullscreen();
    } catch {
      setAlert("В этом браузере нельзя включить полноэкранный режим.");
    }
  }, []);

  useEffect(() => {
    const changed = () => setFullscreen(!!document.fullscreenElement);
    function onKey(e: KeyboardEvent) {
      if (!ready || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (clean && e.code === "KeyH") setPanel(v => !v);
      else if (e.code === "KeyF") void toggleFullscreen();
      else if (hidden) return;
      else if (e.code === "KeyZ") setSafe(v => !v);
      else if (e.code === "KeyT") setTimer(v => !v);
      else if (keys && permitted && getSocket()?.connected) {
        if (e.code === "Space" && e.target instanceof HTMLButtonElement) return;
        if (["ArrowRight", "Space", "PageDown"].includes(e.code)) {
          e.preventDefault();
          if (intro) getSocket()?.emit("curtain:setOpen", {open:true});
          else getSocket()?.emit("step:next");
        } else if (["ArrowLeft", "PageUp"].includes(e.code)) {
          e.preventDefault();
          getSocket()?.emit("step:prev");
        }
      }
    }
    document.addEventListener("fullscreenchange", changed);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      window.removeEventListener("keydown", onKey);
    };
  }, [keys, permitted, ready, toggleFullscreen, intro, clean, hidden]);

  if (!deckId) return <Navigate to="/studio" replace />;
  if (!deck || !snapshot || phase === "denied" || phase === "waiting") {
    return <main className="show-gate"><div role="status">
      <Logo/>
      <h1>{phase === "denied" ? "Нет доступа к экрану" : phase === "waiting" ? "Ждём начала эфира" :
        phase === "offline" ? "Потеряна связь" : "Подключаем экран…"}</h1>
      {phase !== "connecting" && <>
        <p>{phase === "denied" ? error : "Проверьте ссылку и подключение. Повторим попытку автоматически."}</p>
        <button onClick={retry}><RefreshCw size={17}/>Подключиться снова</button>
      </>}
    </div></main>;
  }
  const time = Math.abs(remaining);
  const message = !ready ? "Связь прервалась. Восстанавливаем показ…" : alert || notice?.message;
  return <div ref={container} className="show-page" data-idle={hidden || (idle && !message)}
    onPointerMove={clean && hidden ? e => { if (e.clientY >= window.innerHeight - 12) setPanel(true); } : undefined}>
    <div className="show-window">
      <ShowScreen deck={deck} snapshot={snapshot} safe={safe} videoAudio={videoAudio}/>
    </div>
    <StagePreflight key={deckId} deck={deck} index={snapshot.currentSlideIndex} ready={ready} live={clean || !!snapshot.broadcastLive}/>
    {!hidden && message && <div className="show-alert" role="alert">{message}
      {!ready ? <button onClick={retry}>Повторить</button> : alert && <button onClick={()=>setAlert("")} aria-label="Закрыть"><X size={16}/></button>}
    </div>}
    {!hidden && timer && <div className="show-timer" data-late={remaining < 0}>
      {remaining < 0 ? "−" : ""}{String(Math.floor(time / 60)).padStart(2, "0")}:{String(time % 60).padStart(2, "0")}
    </div>}
    <div className="show-toolbar" style={hidden ? {display:"none"} : undefined} role="toolbar" aria-label="Экран показа"
      onClick={e => {if (e.detail > 0) (e.target as HTMLElement).closest("button")?.blur();}}>
      <span data-live={ready && snapshot.broadcastLive}>{!ready ? "Нет связи" : snapshot.broadcastLive ? "В эфире" : "Репетиция"}</span>
      {clean && <button onClick={()=>setPanel(false)}>Скрыть панель <kbd>H</kbd></button>}
      <button aria-pressed={safe} title="Зона Zoom (Z)" onClick={()=>setSafe(v=>!v)}><Scan/>Зона Zoom <kbd>Z</kbd></button>
      <button aria-pressed={timer} title="Таймер (T)" onClick={()=>setTimer(v=>!v)}><Clock/>Таймер <kbd>T</kbd></button>
      <StageSound key={deckId} popup={clean ? deckId : undefined} connected={ready} live={!!snapshot.broadcastLive}/>
      {deck.curtain.musicUrl && <CurtainMusic key={`music:${deckId}`} popup={clean ? deckId : undefined} url={deck.curtain.musicUrl}
        volume={deck.curtain.musicVolume ?? 35} active={ready && intro && !snapshot.blackout}/>}
      {clean && ready && winterMusicActive(snapshot) && <WinterMusicOutput key={deckId} deckId={deckId}/>}
      {(permitted || canUnlock) && <button disabled={!ready} aria-pressed={keys && permitted}
        title="Листать стрелками или пробелом" onClick={() => {
          if (!permitted && !keys) {
            const value = readPin() || window.prompt("Введите PIN ведущего для управления со сцены")?.trim();
            if (!value) return;
            savePin(value);
            if (value === pin) retry();
            setPin(value);
          }
          setKeys(v=>!v);
        }}><Keyboard/>Листать стрелками</button>}
      {permitted && !snapshot.curtainOpen && <button onClick={()=>getSocket()?.connected && getSocket()?.emit("curtain:setOpen",{open:true})}>Показать слайд</button>}
      {document.fullscreenEnabled && <button title="Полный экран (F)" onClick={toggleFullscreen}>
        {fullscreen ? <Minimize2/> : <Maximize2/>}{fullscreen ? "Выйти" : "Полный экран"} <kbd>F</kbd>
      </button>}
    </div>
  </div>;
}

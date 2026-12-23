import { useEffect, useRef, useState } from "react";
import { ExternalLink, Monitor } from "lucide-react";
import "./stageLauncher.css";

const windows = new Map<string, Window>();
const nameFor = (id: string) => `cuestage-show-${encodeURIComponent(id)}`;

// Studio and the console can belong to separate browsing context groups.
export function usePresentationWindow(id: string, clean: boolean) {
  useEffect(() => {
    if (!clean) return;
    const previous = document.title;
    document.title = "CoreStudio — Демонстрация";
    const bus = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(nameFor(id)) : null;
    const announce = () => bus?.postMessage("open");
    const leave = () => bus?.postMessage("closed");
    if (bus) bus.onmessage = ({ data }) => {
      if (data === "focus") window.focus();
      if (data === "ping" || data === "focus") announce();
    };
    announce();
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", announce);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", announce);
      leave(); bus?.close();
      document.title = previous;
    };
  }, [id, clean]);
}

export function StageLauncher({deckId, mode}: {deckId:string; mode:"console"|"studio"|"card"}) {
  const path = `/stage/${encodeURIComponent(deckId)}`;
  const [open, setOpen] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    const bus = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(nameFor(deckId)) : null;
    channel.current = bus;
    let last = 0;
    if (bus) bus.onmessage = ({data}) => {
      if (data === "open") { last = Date.now(); setOpen(true); setBlocked(false); }
      if (data === "closed") { last = 0; setOpen(false); }
    };
    const check = () => {
      if (windows.get(deckId)?.closed) windows.delete(deckId);
      setOpen(windows.has(deckId) || Date.now() - last < 8000);
      bus?.postMessage("ping");
    };
    check();
    const timer = window.setInterval(check, 2000);
    return () => { window.clearInterval(timer); bus?.close(); channel.current = null; };
  }, [deckId]);

  function launch() {
    const existing = windows.get(deckId);
    if (existing && !existing.closed) { existing.focus(); return; }
    if (!existing && open && channel.current) { channel.current.postMessage("focus"); return; }
    const unit = Math.max(20, Math.floor(Math.min(80, (screen.availWidth - 32)/16, (screen.availHeight - 100)/9)));
    const popup = window.open("", nameFor(deckId), `popup=yes,width=${unit*16},height=${unit*9},toolbar=no,menubar=no,location=no,status=no`);
    if (!popup) { setBlocked(true); return; }
    const url = path + "?display=zoom";
    try {
      if (popup.location.href !== location.origin + url) popup.location.replace(url);
    } catch { popup.location.href = url; }
    windows.set(deckId, popup);
    setBlocked(false);
    setOpen(true);
    popup.focus();
  }

  const status = open ? "Экран открыт" : "Экран закрыт";
  const button = mode === "console" ? "dc-btn" : "le-button";
  const card = mode === "card";
  return <div className={card ? "stage-card" : "stage-launcher"}>
    <button type="button" className={card ? undefined : button} aria-label="Открыть экран" onClick={launch}
      title={`${status} · В Zoom выберите «CoreStudio — Демонстрация». H — настройки звука, F — полный экран`}>
      <Monitor/><i data-open={open} aria-label={status} role="status"/>
      {card ? <span><strong>{open ? "Вернуться к экрану" : "Открыть экран"}</strong>
        <small>В Zoom выберите «CoreStudio — Демонстрация». H — панель звука и настроек.</small></span>
        : <span>{mode === "studio" ? "Экран" : open ? "Экран открыт" : "Открыть экран"}</span>}
    </button>
    <a className={card ? undefined : button} href={path} target="_blank" rel="noreferrer" title="Открыть в обычной вкладке" aria-label="Открыть в обычной вкладке">
      {card && "Открыть в обычной вкладке"}<ExternalLink size={16}/>
    </a>
    {blocked && <div role="alert" className="stage-blocked">Разрешите всплывающие окна для этого сайта или <a href={path} target="_blank" rel="noreferrer" onClick={()=>setBlocked(false)}>откройте экран во вкладке</a>.
      <button type="button" onClick={()=>setBlocked(false)} aria-label="Закрыть">×</button></div>}
  </div>;
}

import { useEffect, useRef, useState } from "react";
import { Music, Volume2 } from "lucide-react";

type Kind = "sound" | "music";
type Status = "off" | "loading" | "ready" | "paused" | "failed" | "blocked";
const name = (id: string) => `cuestage-popup-audio:${id}`;

// Only the clean presentation window listens. Ordinary tabs retain independent audio.
export function usePopupAudio(id: string | undefined, kind: Kind, status: Status, toggle: () => void) {
  const latest = useRef({ status, toggle });
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => { latest.current = { status, toggle }; }, [status, toggle]);
  useEffect(() => { channel.current?.postMessage({ kind, status }); }, [status, kind]);
  useEffect(() => {
    if (!id || typeof BroadcastChannel === "undefined") return;
    const bus = new BroadcastChannel(name(id));
    channel.current = bus;
    const announce = () => bus.postMessage({ kind, status: latest.current.status });
    const leave = () => bus.postMessage({ kind, status: null });
    bus.onmessage = ({ data }) => {
      if (data === "check") return announce();
      if (data?.set !== kind) return;
      const current = latest.current;
      const on = ["ready", "paused", "loading"].includes(current.status);
      if (typeof data.enabled === "boolean" && data.enabled !== on) current.toggle();
      else announce();
    };
    announce();
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", announce);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", announce);
      leave(); bus.close(); channel.current = null;
    };
  }, [id, kind]);
}

export function PopupAudio({ deckId, connected }: { deckId: string; connected: boolean }) {
  const [state, setState] = useState<Partial<Record<Kind, Status>>>({});
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const bus = new BroadcastChannel(name(deckId));
    channel.current = bus;
    const last = { sound: 0, music: 0 };
    bus.onmessage = ({ data }) => {
      if (data?.kind !== "sound" && data?.kind !== "music") return;
      const kind: Kind = data.kind;
      last[kind] = data.status ? Date.now() : 0;
      setState(old => old[kind] === data.status ? old : { ...old, [kind]: data.status });
    };
    bus.postMessage("check");
    const timer = window.setInterval(() => {
      for (const kind of ["sound", "music"] as const) {
        if (last[kind] && Date.now() - last[kind] > 8000) {
          last[kind] = 0;
          setState(old => ({ ...old, [kind]: undefined }));
        }
      }
      bus.postMessage("check");
    }, 2000);
    return () => { clearInterval(timer); bus.close(); channel.current = null; };
  }, [deckId]);
  if (!state.sound) return null;
  function button(kind: Kind) {
    const status = state[kind];
    const enabled = status === "ready" || status === "paused";
    const label = kind === "sound" ? "звуки" : "музыку";
    return <button type="button" className="dc-btn" aria-pressed={enabled}
      disabled={!connected || !status} onClick={() => channel.current?.postMessage({ set: kind, enabled: !enabled && status !== "loading" })}>
      {kind === "sound" ? <Volume2 size={16}/> : <Music size={16}/>}
      {!status ? "Нет трека" : status === "loading" ? "Отменить загрузку" : (enabled ? "Выключить " : "Включить ") + label}
    </button>;
  }
  return <div className="dc-popup-audio">
    <strong>Окно показа</strong>
    <div>{button("sound")}{button("music")}</div>
    {!state.music && <p>Добавьте трек в настройках заставки.</p>}
    {state.music === "paused" && <p>Музыка включена и ждёт заставки.</p>}
    {Object.values(state).includes("blocked") && <p role="alert">Браузер ждёт клика в окне показа. Откройте там панель клавишей H и включите звук или музыку.</p>}
    {Object.values(state).includes("failed") && <p role="alert">Не удалось загрузить аудио. Проверьте файл и повторите.</p>}
  </div>;
}

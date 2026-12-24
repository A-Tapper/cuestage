import { useEffect, useRef, useState } from "react";
import { Music } from "lucide-react";
import { usePopupAudio } from "./PopupAudio";

// Enable per projector (not per room) so multiple open screens don't produce an echo.
export function CurtainMusic({url, volume, active, popup}: {url:string; volume:number; active:boolean; popup?:string}) {
  const ref = useRef<HTMLAudioElement>(null);
  const [enabled,setEnabled] = useState(false);
  const [failed,setFailed] = useState<"blocked" | "failed" | null>(null);
  const [playing,setPlaying] = useState(false);
  function toggle() {
    if (failed) ref.current?.load();
    setFailed(null);
    setEnabled(!enabled);
  }
  usePopupAudio(popup, "music", failed ?? (!enabled ? "off" : !active ? "paused" : playing ? "ready" : "loading"), toggle);
  useEffect(() => { if (ref.current) ref.current.volume = volume / 100; }, [volume,url]);
  useEffect(() => {
    const audio = ref.current!;
    if (!active || !enabled) return;
    let current = true;
    void audio.play().then(() => { if (current) setPlaying(true); }).catch(error => {
      if (current) { setFailed(error.name === "NotAllowedError" ? "blocked" : "failed"); setEnabled(false); }
    });
    return () => { current = false; audio.pause(); setPlaying(false); };
  }, [active, enabled, url]);
  return <>
    <audio ref={ref} src={url} loop preload="none" onError={()=>{setFailed("failed");setEnabled(false);}}/>
    <button aria-pressed={enabled} onClick={toggle} title="Музыка заставки на этом экране">
      <Music/>{failed ? "Ошибка музыки · Повторить" : enabled ? active ? "Выключить музыку" : "Музыка на паузе" : "Включить музыку"}
    </button>
  </>;
}

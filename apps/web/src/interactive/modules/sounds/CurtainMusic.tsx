import { useEffect, useRef, useState } from "react";
import { Music } from "lucide-react";

// Enable per projector (not per room) so multiple open screens don't produce an echo.
export function CurtainMusic({url, volume, active}: {url:string; volume:number; active:boolean}) {
  const ref = useRef<HTMLAudioElement>(null);
  const [enabled,setEnabled] = useState(false);
  const [failed,setFailed] = useState(false);
  useEffect(() => { if (ref.current) ref.current.volume = volume / 100; }, [volume,url]);
  useEffect(() => {
    const audio = ref.current!;
    if (!active || !enabled) return;
    let current = true;
    void audio.play().catch(() => {
      if (current) { setFailed(true); setEnabled(false); }
    });
    return () => { current = false; audio.pause(); };
  }, [active, enabled, url]);
  return <>
    <audio ref={ref} src={url} loop preload="none" onError={()=>{setFailed(true);setEnabled(false);}}/>
    <button aria-pressed={enabled} onClick={()=>{
      if (failed) ref.current?.load();
      setFailed(false);
      setEnabled(!enabled);
    }} title="Музыка заставки на этом экране">
      <Music/>{failed ? "Ошибка музыки · Повторить" : enabled ? active ? "Выключить музыку" : "Музыка на паузе" : "Включить музыку"}
    </button>
  </>;
}

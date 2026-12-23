import type { CurtainConfig } from "@annual/shared";
import { useEffect, useRef, useState } from "react";
import { uploadMediaMultipart } from "./ImageUploader";

export function CurtainMusicEditor({curtain, headers, change}: {
  curtain: CurtainConfig; headers: Record<string,string>;
  change: (patch: Pick<CurtainConfig, "musicUrl" | "musicVolume">) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const preview = useRef<HTMLAudioElement>(null);
  const [percent, setPercent] = useState<number>();
  const [error,setError] = useState("");
  const url = curtain.musicUrl;
  const volume = curtain.musicVolume ?? 35;
  useEffect(() => { if (preview.current) preview.current.volume = volume / 100; }, [url,volume]);
  async function upload(track: File) {
    setError("");
    if (!/\.mp3$/i.test(track.name) || !track.size || track.size > 20 * 1024 * 1024) {
      setError("Выберите MP3 до 20 МБ");
      return;
    }
    setPercent(0);
    try {
      const {url: musicUrl} = await uploadMediaMultipart(track, headers, setPercent);
      if (musicUrl && file.current) change({musicUrl});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить музыку");
    } finally { setPercent(undefined); }
  }
  return <details className="cs-fields" onToggle={e=>{ if (!e.currentTarget.open) preview.current?.pause(); }}>
    <summary>Музыка заставки{url ? " · MP3" : ""}</summary>
    <div className="cs-fields">
      <input hidden ref={file} type="file" accept="audio/mpeg,.mp3" aria-label="MP3 для заставки" onChange={e=>{
        const track=e.currentTarget.files?.[0];
        e.currentTarget.value="";
        if (track) void upload(track);
      }}/>
      {url && <>
        <audio key={url} ref={preview} controls preload="metadata" src={url} style={{width:"100%",minWidth:0}} aria-label="Прослушать музыку заставки"/>
        <label>Громкость на экране · {volume}%
          <input type="range" min={0} max={100} value={volume} onChange={e=>change({musicVolume:e.currentTarget.valueAsNumber})}/>
        </label>
      </>}
      <div className="cs-segments">
        <button type="button" disabled={percent !== undefined} onClick={()=>file.current?.click()}>
          {percent !== undefined ? `Загрузка ${percent}%` : url ? "Заменить" : "Загрузить MP3"}
        </button>
        {url && <button type="button" disabled={percent !== undefined} onClick={()=>{setError(""); change({musicUrl:""});}}>Убрать</button>}
      </div>
      {error && <span role="alert">{error}</span>}
      <small>{url ? "На экране показа нажмите «Включить музыку». Трек повторяется, пока видна заставка." : "До 20 МБ. Музыка будет звучать только на заставке."}</small>
    </div>
  </details>;
}

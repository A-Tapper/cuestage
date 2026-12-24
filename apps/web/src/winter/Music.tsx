import { useEffect, useRef, useState } from "react";
import { Music, Play, Square, Trash2 } from "lucide-react";
import type { PresentationSnapshot } from "@annual/shared";
import "./music.css";

export function winterMusicActive(s: PresentationSnapshot) {
  return !!(s.broadcastLive && s.curtainOpen && !s.blackout && s.winter &&
    (s.winter.snow || s.winter.scene !== "off"));
}

// The library stays in this browser. Send the selected File by structured clone,
// not a path or a temporary URL whose lifetime would depend on the director tab.
function library(deckId: string, files?: File[]): Promise<File[]> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("cuestage-winter-music", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("tracks");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction("tracks", files ? "readwrite" : "readonly");
        const store = tx.objectStore("tracks");
        const read = files ? undefined : store.get(deckId);
        if (files) store.put(files, deckId);
        tx.oncomplete = () => resolve(files ?? read?.result ?? []);
        tx.onabort = () => reject(tx.error);
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
}

const channelName = (deckId: string) => `cuestage-winter-music:${deckId}`;
const fileId = (file: File) => JSON.stringify([file.name, file.size, file.lastModified]);
type Player = { status: "idle" | "loading" | "playing" | "video" | "blocked" | "failed"; name?: string; volume: number };

export function WinterMusicPanel({snapshot}: {snapshot: PresentationSnapshot}) {
  const deckId = snapshot.activeDeckId;
  const [files, setFiles] = useState<File[]>();
  const [selected, setSelected] = useState("");
  const [volume, setVolume] = useState(25);
  const [output, setOutput] = useState<Player>();
  const [warning, setWarning] = useState("");
  const bus = useRef<BroadcastChannel | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const track = files?.find(f => fileId(f) === selected) ?? files?.[0];
  const active = winterMusicActive(snapshot);
  const supported = typeof BroadcastChannel !== "undefined" && !!navigator.locks;
  useEffect(() => {
    let disposed = false;
    library(deckId).then(list => { if (!disposed) setFiles(list); }, () => {
      if (!disposed) { setFiles([]); setWarning("Хранилище недоступно. Файлы останутся только до закрытия панели."); }
    });
    return () => { disposed = true; };
  }, [deckId]);
  useEffect(() => {
    if (!supported || !active) return;
    const channel = new BroadcastChannel(channelName(deckId));
    bus.current = channel;
    let last = 0;
    channel.onmessage = ({data}) => {
      if (data?.type !== "state") return;
      last = Date.now();
      setOutput(data.player);
      if (data.player?.name) setVolume(data.player.volume);
    };
    channel.postMessage({type:"check"});
    const timer = window.setInterval(() => {
      if (Date.now() - last > 8000) setOutput(undefined);
      channel.postMessage({type:"check"});
    }, 2000);
    return () => { clearInterval(timer); channel.close(); bus.current = null; setOutput(undefined); };
  }, [deckId, active, supported]);

  function save(list: File[]) {
    setFiles(list);
    setWarning("");
    void library(deckId, list).catch(() => setWarning("Не удалось сохранить список в браузере. Проверьте свободное место."));
  }
  function add(incoming: File[]) {
    if (!incoming.length) return;
    if (incoming.some(f => !/\.mp3$/i.test(f.name) || !f.size)) {
      setWarning("Выберите непустые файлы MP3."); return;
    }
    const all = new Map([...(files ?? []), ...incoming].map(f => [fileId(f), f]));
    save([...all.values()]);
    setSelected(fileId(incoming[0]));
  }
  const stop = () => bus.current?.postMessage({type:"stop"});
  const status = !supported ? "Для музыки откройте сайт в Chrome или Edge по HTTPS." :
    !active ? "Откройте слайды со снегом или новогоднюю сцену." :
    !output ? "Откройте экран показа в этом браузере." :
    output.status === "blocked" ? "Браузер ждёт клика. В окне показа нажмите H, затем «Разрешить музыку»." :
    output.status === "failed" ? "Не удалось воспроизвести MP3. Выберите другой файл." :
    output.status === "video" ? "Музыка на паузе, пока звучит видео." :
    output.status === "loading" ? "Загружаем трек…" :
    output.name ? `Играет: ${output.name}` : "Окно показа готово.";
  return <section className="winter-music" aria-label="Музыка зимних сцен">
    <div className="dc-row"><strong><Music size={16}/> Музыка</strong>
      <button type="button" className="dc-btn" disabled={!files} onClick={()=>input.current?.click()}>Добавить MP3</button>
      <input hidden ref={input} type="file" aria-label="Зимние MP3" accept=".mp3,audio/mpeg" multiple
        onChange={e=>{ add(Array.from(e.target.files ?? [])); e.target.value = ""; }}/>
    </div>
    {track && <>
      <div className="dc-row"><select aria-label="Зимний трек" value={fileId(track)} onChange={e=>setSelected(e.target.value)}>
        {files?.map(f=><option key={fileId(f)} value={fileId(f)}>{f.name}</option>)}
      </select>
        <button type="button" className="dc-btn dc-icon" aria-label="Убрать трек из списка" title="Убрать трек из списка"
          onClick={()=>{ if (output?.name === track.name) stop(); save(files!.filter(f=>f!==track)); }}><Trash2/></button>
      </div>
      <label>Громкость <input type="range" aria-label="Громкость зимней музыки" value={volume} min="0" max="100"
        onChange={e=>{const n = Number(e.target.value); setVolume(n); bus.current?.postMessage({type:"volume",volume:n}); }}/>{volume}%</label>
    </>}
    {(track || output?.name) && <div className="dc-row">
      <button type="button" className="dc-btn" disabled={!output || !track || !active}
        onClick={()=>bus.current?.postMessage({type:"play",file:track,volume})}><Play/>Запустить трек</button>
      <button type="button" className="dc-btn" disabled={!output?.name} onClick={stop}><Square/>Стоп</button>
    </div>}
    <p role="status">{status}</p>
    {warning && <p role="alert">{warning}</p>}
    <p>MP3 хранятся только в этом браузере. Трек повторяется в окне показа до остановки.</p>
  </section>;
}

// Only one clean popup can own this deck's winter output. Closing it hands
// control over to the next popup, never starting a track without a new command.
export function WinterMusicOutput({deckId}: {deckId:string}) {
  const [owner, setOwner] = useState(false);
  useEffect(() => {
    if (!navigator.locks || typeof BroadcastChannel === "undefined") return;
    const controller = new AbortController();
    const {signal} = controller;
    void navigator.locks.request(channelName(deckId), {signal}, () => {
      if (signal.aborted) return;
      setOwner(true);
      return new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), {once:true}));
    }).catch(error=>{ if (!signal.aborted) console.warn("Winter audio unavailable", error); });
    return () => controller.abort();
  }, [deckId]);
  return owner ? <PopupPlayer deckId={deckId}/> : null;
}

function PopupPlayer({deckId}: {deckId:string}) {
  const ref = useRef<HTMLAudioElement>(null);
  const retry = useRef<()=>void>(()=>{});
  const stop = useRef<()=>void>(()=>{});
  const [state, setState] = useState<Player["status"]>("idle");
  useEffect(() => {
    const audio = ref.current!;
    const channel = new BroadcastChannel(channelName(deckId));
    let source = "";
    let revision = 0;
    const player: Player = {status:"idle",volume:25};
    function announce(status = player.status) {
      player.status = status;
      setState(status);
      channel.postMessage({type:"state",player});
    }
    function clear() {
      ++revision;
      if (source) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        URL.revokeObjectURL(source);
        source = "";
      }
      delete player.name;
    }
    const videoPlaying = () => Array.from(document.querySelectorAll<HTMLVideoElement>(".show-frame video"))
      .some(video => !video.paused && !video.ended && !video.muted && video.volume > 0);
    function play() {
      if (!source) return;
      if (videoPlaying()) { announce("video"); return; }
      const current = ++revision;
      announce("loading");
      void audio.play().then(()=>{ if (current === revision) announce("playing"); }, error=>{
        if (current === revision) announce(error.name === "NotAllowedError" ? "blocked" : "failed");
      });
    }
    function checkVideo() {
      if (!source) return;
      if (videoPlaying()) {
        if (player.status === "playing" || player.status === "loading") {
          ++revision; audio.pause(); announce("video");
        }
      } else if (player.status === "video") play();
    }
    retry.current = play;
    stop.current = () => { clear(); announce("idle"); };
    const events = ["play", "pause", "volumechange", "ended"];
    for (const event of events) document.addEventListener(event, checkVideo, true);
    channel.onmessage = ({data}) => {
      if (data?.type === "check") { checkVideo(); announce(); return; }
      if (data?.type === "stop") { stop.current(); return; }
      if (data?.type !== "volume" && data?.type !== "play") return;
      if (!Number.isFinite(data.volume) || data.volume < 0 || data.volume > 100) return;
      player.volume = data.volume;
      audio.volume = player.volume / 100;
      if (data.type === "volume") { announce(); return; }
      if (!(data.file instanceof File) || !/\.mp3$/i.test(data.file.name)) return;
      clear();
      source = URL.createObjectURL(data.file);
      audio.src = source;
      player.name = data.file.name;
      play();
    };
    announce();
    window.addEventListener("pagehide", stop.current);
    return () => {
      window.removeEventListener("pagehide", stop.current);
      for (const event of events) document.removeEventListener(event, checkVideo, true);
      clear(); channel.postMessage({type:"state"}); channel.close();
    };
  }, [deckId]);
  return <>
    <audio ref={ref} className="winter-output" loop preload="none"/>
    {state === "blocked" && <button onClick={()=>retry.current()}><Music/>Разрешить музыку</button>}
    {state !== "idle" && <button onClick={()=>stop.current()}><Square/>Стоп · Новый год</button>}
  </>;
}

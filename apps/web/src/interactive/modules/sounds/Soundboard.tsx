import { useEffect, useRef, useState } from "react";
import { Headphones, Radio, Square, Volume2 } from "lucide-react";
import { SOUND_IDS, type SoundId, type SoundCommand } from "@annual/shared";
import { getSocket } from "../../../app/socketClient";
import { clips, SoundPlayer } from "./player";
import "./soundboard.css";
import { PopupAudio } from "./PopupAudio";

export function Soundboard({ active, connected, live, deckId }: {active:boolean; connected:boolean; live:boolean; deckId:string}) {
  const local = useRef<SoundPlayer | null>(null);
  const [preview,setPreview] = useState<SoundId | null>(null);
  const [playing,setPlaying] = useState<SoundId | null>(null);
  const [outputs,setOutputs] = useState(0);
  const [volume,setVolume] = useState(.7);
  const [error,setError] = useState(false);

  function stopPreview() {
    local.current?.stop();
    setPreview(null);
    setError(false);
  }
  useEffect(() => () => {
    local.current?.close();
    local.current = null;
  }, []);
  useEffect(() => {
    if (!active) stopPreview();
  }, [active]);
  useEffect(() => {
    const socket = getSocket();
    setOutputs(0);
    setPlaying(null);
    if (!connected || !socket) return;
    let timer: number;
    function receive(command: SoundCommand) {
      if (command.action !== "stop") setVolume(command.volume);
      if (command.action === "volume") return;
      clearTimeout(timer);
      if (command.action === "stop") return setPlaying(null);
      setPlaying(command.id);
      timer = window.setTimeout(() => setPlaying(null), clips[command.id].seconds * 1000);
    }
    function availability(count:number) {
      setOutputs(count);
      if (!count) receive({action:"stop"});
    }
    socket.on("sound:outputs",availability);
    socket.on("sound:command",receive);
    socket.emit("sound:check");
    return () => {
      clearTimeout(timer);
      socket.off("sound:outputs",availability);
      socket.off("sound:command",receive);
    };
  },[connected,live]);

  function send(command: SoundCommand) {
    const socket = getSocket();
    if (outputs && socket?.connected) socket.emit("sound:command",command);
  }

  async function listen(id: SoundId) {
    stopPreview();
    if (preview === id) return;
    setPreview(id);
    try {
      local.current ??= new SoundPlayer();
      await local.current.preview(id,volume,() => setPreview(null));
    } catch {
      setPreview(null);
      setError(true);
    }
  }

  return <section className="dc-pane dc-sounds" hidden={!active}>
    <div className="dc-sound-mixer">
      <div className="dc-row">
        <h2>Звуки</h2>
        <button className="dc-btn" disabled={!playing && !preview} onClick={()=>{
          stopPreview();
          if (playing) send({action:"stop"});
        }}><Square size={14} fill="currentColor"/>Стоп</button>
      </div>
      <PopupAudio deckId={deckId} connected={connected}/>
      <label><Volume2 size={18}/><input aria-label="Громкость звуков" type="range"
        min={0} max={100} value={Math.round(volume*100)} onChange={event=>{
          const level = Number(event.target.value)/100;
          setVolume(level);
          local.current?.command({action:"volume",volume:level});
          if (!preview || playing) send({action:"volume",volume:level});
        }}/><span>{Math.round(volume*100)}%</span>
      </label>
      <div className="dc-sound-status" role="status" data-on={outputs>0}>
        {preview ? <><Headphones/>У вас · {clips[preview].label}</> :
         error ? "Не удалось включить звук. Попробуйте ещё раз." :
         !outputs ? <span>Нажмите «Открыть экран» вверху пульта и включите звуки здесь или на панели окна показа (H).</span> :
         <><Radio/>{playing ? "В зале · "+clips[playing].label : outputs===1 ? "Экран готов" : "Экранов со звуком · "+outputs}</>}
      </div>
    </div>
    <div className="dc-sound-grid">
      {SOUND_IDS.map(id=>{
        const {label,emoji,color} = clips[id];
        return <div key={id} className="dc-pad" style={{backgroundColor:color}} data-playing={playing===id}>
          <button className="dc-pad-main" disabled={!outputs} aria-pressed={playing===id}
            aria-label={"В зал · "+label} title={outputs ? "Воспроизвести в зале" : "Включите звуки на экране показа"}
            onClick={()=>{
              stopPreview();
              send(playing===id ? {action:"stop"} : {action:"play",id,volume});
            }}>
            <span aria-hidden="true">{emoji}</span>{label}
          </button>
          <button className="dc-pad-preview" title="Прослушать только у себя" aria-pressed={preview===id}
            aria-label={"Прослушать · "+label} onClick={()=>listen(id)}>
            {preview===id ? <Square size={14} fill="currentColor"/> : <Headphones size={16}/>}
          </button>
        </div>;
      })}
    </div>
    <p className="dc-sound-help">Нажмите на эмодзи для зала или на наушники, чтобы послушать у себя.</p>
    <details className="dc-sound-help">
      <summary>Авторы записей</summary>
      <a href="https://commons.wikimedia.org/wiki/File:Small_group_laughter.ogg" target="_blank" rel="noreferrer">Small group laughter</a>
      {" — Ch0cchi · "}<a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>. Монтаж, наложение голосов, изменение высоты и громкости.
      <br/><a href="https://commons.wikimedia.org/wiki/File:Sound_Effects_-_Applause_after_a_concert.ogg" target="_blank" rel="noreferrer">Applause after a concert</a>
      {" — Amada44 · "}<a href="https://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noreferrer">CC0</a>. Фрагмент с обработкой громкости.
    </details>
  </section>;
}

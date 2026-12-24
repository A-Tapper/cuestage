import { useEffect, useState } from "react";
import { Download, Scan, Smartphone } from "lucide-react";
import type { CurtainConfig, CurtainEffect, FloorControlMode, PresentationSnapshot, PublicPresentationConfig } from "@annual/shared";
import { CurtainMusicEditor } from "../components/CurtainMusicEditor";
import { ResetParticipation } from "../components/ResetParticipation";
import { getSocket } from "../app/socketClient";
import { ReactionsDirectorToggle } from "./modules/reactions/ReactionsDirectorToggle";

type Props = {
  deck:PublicPresentationConfig; snapshot:PresentationSnapshot;
  safe:boolean; toggleSafe:()=>void; headers:Record<string,string>;
};

export function DirectorSettings({deck,snapshot,safe,toggleSafe,headers}:Props) {
  const [title,setTitle] = useState(deck.curtain.title);
  const [subtitle,setSubtitle] = useState(deck.curtain.subtitle);
  const [visuals, setVisuals] = useState<Pick<CurtainConfig, "opening" | "snow">>({});
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const [music,setMusic] = useState<Pick<CurtainConfig,"musicUrl"|"musicVolume">>({});
  const base = "/api/decks/" + encodeURIComponent(deck.id || "");
  useEffect(() => {
    setTitle(deck.curtain.title);
    setSubtitle(deck.curtain.subtitle);
  }, [deck.curtain.title, deck.curtain.subtitle]);

  async function save() {
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(base + "/curtain", {method:"PUT", headers:{...headers,"Content-Type":"application/json"},
        body:JSON.stringify({title:title.trim(),subtitle:subtitle.trim(),...music,...visuals}), signal:AbortSignal.timeout(10000)});
      if (response.ok) { setMusic({}); setVisuals({}); }
      setMessage(response.ok ? "Заставка обновлена" : "Изменения не сохранены. Проверьте доступ.");
    } catch { setMessage("Нет связи. Попробуйте сохранить ещё раз."); }
    finally { setBusy(false); }
  }
  return <div className="dc-settings">
    <ReactionsDirectorToggle enabled={snapshot.interactive.reactionsEnabled}/>
    <button className="dc-toggle" role="switch" aria-checked={safe} onClick={toggleSafe}><Scan size={18}/>Зона Zoom на пульте<span/></button>
    <button
      className="dc-toggle"
      role="switch"
      aria-checked={Boolean(snapshot.phoneFollowEnabled)}
      onClick={() => getSocket()?.emit("stage:setPhoneFollow", { enabled: !snapshot.phoneFollowEnabled })}
    >
      <Smartphone size={18}/>Показывать слайды зрителям<span/>
    </button>
    <section>
      <h2>Заставка</h2>
      <label>Открытие штор
        <select disabled={busy} value={visuals.opening ?? deck.curtain.opening ?? "split"} onChange={event => {
          setVisuals(prev => ({ ...prev, opening: event.target.value === "lift" ? "lift" : "split" })); setMessage("");
        }}>
          <option value="split">Разъезд от центра</option><option value="lift">Подъём вверх</option>
        </select>
      </label>
      <button className="dc-toggle" role="switch" disabled={busy} aria-checked={visuals.snow ?? deck.curtain.snow ?? true}
        onClick={() => {setVisuals(prev => ({ ...prev, snow: !(prev.snow ?? deck.curtain.snow ?? true) })); setMessage("");}}>
        Снег и сугробы<span/>
      </button>
      <label>Фон
        <select value={snapshot.curtainEffect} onChange={event=>getSocket()?.emit("curtain:setEffect",{effect:event.target.value as CurtainEffect})}>
          <option value="prism">Призма</option><option value="spotlights">Прожекторы</option>
          <option value="aurora">Сияние</option><option value="starlight">Звёзды</option>
        </select>
      </label>
      <label>Заголовок<textarea rows={1} value={title} maxLength={120} placeholder={deck.title} onChange={event=>{setTitle(event.target.value); setMessage("");}}/></label>
      <label>Подзаголовок<textarea rows={1} value={subtitle} maxLength={140} onChange={event=>{setSubtitle(event.target.value); setMessage("");}}/></label>
      <fieldset disabled={busy} style={{minWidth:0}}>
        <CurtainMusicEditor curtain={{...deck.curtain,...music}} headers={headers} change={patch=>{
          setMusic(prev=>({...prev,...patch})); setMessage("Сохраните заставку, чтобы применить изменения.");
        }}/>
      </fieldset>
      <button className="dc-btn" disabled={busy} onClick={save}>{busy?"Сохраняем…":Object.keys(music).length || Object.keys(visuals).length ? "Сохранить заставку" : "Сохранить текст"}</button>
      {message && <p role="status">{message}</p>}
    </section>
    <section>
      <h2>Управление слайдами</h2>
      <label>Кто листает кроме ведущего
        <select value={snapshot.floorMode} onChange={event=>getSocket()?.emit("floor:setMode",{mode:event.target.value as FloorControlMode})}>
          <option value="auto">Спикеры текущего раздела</option>
          <option value="manual">Выбранный спикер</option>
          <option value="open">Все спикеры</option>
        </select>
      </label>
      {deck.speakers.length === 0 ? <p>В презентации нет других спикеров.</p> : deck.speakers.map(speaker=>{
        const online = snapshot.connectedSpeakers.some(s=>s.speakerId===speaker.id);
        const active = snapshot.activeSpeakerIds.includes(speaker.id);
        return <div className="dc-row" key={speaker.id}>
          <div><strong>{speaker.name}</strong><p>{[speaker.role,online?"В сети":"Не в сети"].filter(Boolean).join(" · ")}</p></div>
          <button className="dc-btn" aria-pressed={active} onClick={()=>getSocket()?.emit("floor:assignSpeaker",{speakerId:speaker.id})}>
            {active?"Управляет":"Передать"}
          </button>
        </div>;
      })}
    </section>
    <section>
      <h2>Ответы и вопросы</h2>
      <div className="dc-row"><a className="dc-btn" href={base + "/export/csv"} download><Download/>Скачать CSV</a>
        <a className="dc-btn" href={base + "/export/json"} download><Download/>Скачать JSON</a></div>
      {deck.id && <ResetParticipation key={deck.id} deckId={deck.id} title={deck.title} headers={headers} className="dc-btn"/>}
    </section>
  </div>;
}

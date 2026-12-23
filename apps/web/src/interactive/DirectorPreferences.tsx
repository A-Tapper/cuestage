import { useState } from "react";
import { Contrast } from "lucide-react";

const defaults = {next:"N",prev:"P",laser:"L",qr:"Q",pause:"B",jump:"G"};
type Action = keyof typeof defaults;
const labels:Record<Action,string> = {laser:"Указка",qr:"QR-код",pause:"Чёрный экран",jump:"Перейти к слайду",next:"Вперёд",prev:"Назад"};
const fixed:Partial<Record<Action,string[]>> = {next:["→","Пробел"],prev:["←"]};
const id = "cuestage.director.v1";
function load() {
  const initial = {keys:defaults,contrast:false};
  try {
    const value = JSON.parse(localStorage.getItem(id) || "null");
    if (value && Object.keys(defaults).every(k=>/^[A-Z]$/.test(value.keys[k]))) return {keys:value.keys as typeof defaults,contrast:!!value.contrast};
  } catch { /* Storage is optional. */ }
  return initial;
}

export function useDirectorPreferences() {
  const [prefs,setPrefs] = useState(load);
  function save(next:typeof prefs) {
    setPrefs(next);
    try { localStorage.setItem(id,JSON.stringify(next)); } catch { /* Use session state. */ }
  }
  const {keys,contrast} = prefs;
  const toggle = <button type="button" className="dc-toggle" role="switch" aria-checked={contrast}
    onClick={()=>save({...prefs,contrast:!contrast})}><Contrast size={18}/>Высокая контрастность<span/></button>;
  const settings = <div className="dc-shortcuts">
    {(Object.keys(defaults) as Action[]).map(k=><div key={k}>
      <label htmlFor={"key-"+k}>{labels[k]}</label>
      <span>{fixed[k]?.map(key=><kbd key={key}>{key}</kbd>)}<select id={"key-"+k} value={keys[k]} onChange={event=>save({...prefs,keys:{...keys,[k]:event.target.value}})}>
        {Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ",letter=>
          <option key={letter} disabled={letter!==keys[k] && Object.values(keys).includes(letter)}>{letter}</option>)}
      </select></span>
    </div>)}
    <p>Клавиши работают в любой раскладке. Настройки сохраняются в этом браузере.</p>
    <button className="dc-btn" onClick={()=>save({...prefs,keys:defaults})}>Сбросить клавиши</button>
  </div>;
  return {keys,contrast,toggle,settings};
}

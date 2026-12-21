import { useState } from "react";

const defaults = {laser:"L",qr:"Q",pause:"B",jump:"G",next:"N",prev:"P"};
type Action = keyof typeof defaults;
const labels:Record<Action,string> = {laser:"Указка",qr:"QR-код",pause:"Пауза",jump:"Перейти к слайду",next:"Вперёд",prev:"Назад"};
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
  const toggle = <button type="button" className="dc-btn" aria-pressed={contrast}
    onClick={()=>save({...prefs,contrast:!contrast})}>Высокая контрастность</button>;
  const settings = <div className="dc-shortcuts">
    <div><kbd>→ / Пробел</kbd><span>Следующий шаг</span></div>
    <div><kbd>←</kbd><span>Предыдущий шаг</span></div>
    {(Object.keys(defaults) as Action[]).map(k=><div key={k}>
      <label htmlFor={"key-"+k}>{labels[k]}</label>
      <select id={"key-"+k} value={keys[k]} onChange={event=>save({...prefs,keys:{...keys,[k]:event.target.value}})}>
        {Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ",letter=>
          <option key={letter} disabled={letter!==keys[k] && Object.values(keys).includes(letter)}>{letter}</option>)}
      </select>
    </div>)}
    <p>Клавиши работают в любой раскладке. Настройки сохраняются в этом браузере.</p>
    <button className="dc-btn" onClick={()=>save({...prefs,keys:defaults})}>Сбросить клавиши</button>
  </div>;
  return {keys,contrast,toggle,settings};
}

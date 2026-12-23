import { useEffect, useMemo, useRef, useState } from "react";
import type { PreloadProgress, PublicPresentationConfig, ScreenProgress } from "@annual/shared";
import { CheckCircle2, CircleAlert, Download, X } from "lucide-react";
import { getSocket } from "../app/socketClient";
import { useTeam } from "../team/api";
import { collectAssets } from "./manifest";
import { MediaQueue, type Report } from "./queue";
import "./preflight.css";

type Props = {deck: PublicPresentationConfig; index: number; ready: boolean};
const labels = { image:"Изображения", video:"Видео", audio:"Аудио", font:"Шрифты" };
const mb = (n: number) => (n / 1048576).toLocaleString("ru", {maximumFractionDigits:1}) + " МБ";
const percent = (r: PreloadProgress) => !r.total ? 100 : Math.floor(100 * r.loaded / r.total);
const attrs = (r?: PreloadProgress | null) => ({"data-total": r?.total, "data-loaded":r?.loaded, "data-failed": r?.failed});
function status(r?: PreloadProgress | null) {
  return !r ? "Проверяем…" : r.failed ? `Ошибок: ${r.failed}` : r.loaded === r.total ? "Готово" : `${percent(r)}%`;
}
function usePreparation(deck: PublicPresentationConfig, index: number) {
  const {user, teamMode} = useTeam();
  const scope = JSON.stringify([teamMode ? user?.login ?? null : "classic", deck.id]);
  const assets = useMemo(() => collectAssets(deck), [deck]);
  const [report,setReport] = useState<Report>();
  const queue = useRef<MediaQueue | null>(null);
  useEffect(() => {
    setReport(undefined);
    const q = queue.current = new MediaQueue(scope, setReport);
    return () => q.dispose();
  }, [scope]);
  useEffect(() => queue.current?.update(assets,index), [assets,scope]);
  useEffect(() => queue.current?.move(index), [index]);
  const retry = () => queue.current?.retry();
  return {report, assets, retry};
}

function Summary({state}: {state: ReturnType<typeof usePreparation>}) {
  const {report:r, assets} = state;
  if (!r) return <p>Проверяем ресурсы…</p>;
  return <>
    <div className="pf-row"><strong>{r.loaded} из {r.total} файлов</strong><span>{mb(r.bytes)} загружено</span></div>
    <progress max={r.total || 1} value={r.total ? r.loaded : 1}/>
    <div className="pf-groups">{Object.entries(labels).map(([kind,label]) => {
      const count = assets.filter(a => a.kind === kind).length;
      return count ? <span key={kind}>{label}: {count}</span> : null;
    })}</div>
    {r.remaining != null && <small>Доступно браузеру на старте: {mb(r.remaining)}</small>}
    {!r.cached && r.loaded + r.failed === r.total && <p>Защищённый кеш недоступен. Браузер может запросить файлы повторно.</p>}
    {!!r.failed && <div role="alert"><strong>Не удалось загрузить: {r.failed}</strong>
      {r.failures.map((a,i) => <p key={i}>{labels[a.kind]} · {a.slides.length ? `слайды ${a.slides.map(s=>s+1).join(", ")}` : "заставка"}</p>)}
    </div>}
  </>;
}
function Panel({state, close, screens, retry}: {state: ReturnType<typeof usePreparation>; close:()=>void; screens?:ScreenProgress[]; retry:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return <dialog ref={ref} className="pf-panel" aria-label="Готовность к эфиру" onCancel={close} onKeyDown={e=>e.stopPropagation()}>
    <div className="pf-row"><h2>Готовность к эфиру</h2><button aria-label="Закрыть" onClick={close}><X size={20}/></button></div>
    <div className="pf-row" data-preflight={screens ? undefined : "studio"} {...attrs(state.report)}>
      <b>{screens ? "Спикер" : "Это устройство"}</b><strong>{status(state.report)}</strong>
    </div>
    <Summary state={state}/>
    {screens ? <section><h3>Экраны показа</h3>
      {!screens.length && <p>Пока нет подключённых экранов.</p>}
      {screens.map(({id,progress},i) => <div className="pf-row" key={id} data-screen={i+1} {...attrs(progress)}>
        <span>Экран {i+1} · {id.slice(-4)}</span><strong>{status(progress)}</strong>
      </div>)}
    </section> : <p>Проверка черновика не запускает вещание. Готовность подключённых экранов видна на пульте спикера.</p>}
    <div className="pf-row">
      <button data-preflight-retry onClick={retry} disabled={!state.report?.failed && !screens?.some(s=>s.progress?.failed)}>Повторить загрузку</button>
      <button className="pf-primary" onClick={close}>Закрыть</button>
    </div>
  </dialog>;
}
export function StudioPreflight({deck,close}: Pick<Props,"deck"> & {close:()=>void}) {
  const state = usePreparation(deck, 0);
  return <Panel state={state} close={close} retry={state.retry}/>;
}
export function DirectorPreflight({deck,index,ready}: Props) {
  const state = usePreparation(deck,index);
  const [open,setOpen] = useState(false);
  const [screens,setScreens] = useState<ScreenProgress[]>([]);
  useEffect(() => {
    const socket = getSocket();
    if (!ready || !socket) {setScreens([]); return;}
    socket.on("preload:screens",setScreens);
    socket.emit("preload:check");
    return () => {socket.off("preload:screens",setScreens);};
  }, [ready,deck.id]);
  const all = [state.report, ...screens.map(s=>s.progress)];
  const worst = all.find(r=>r?.failed) ?? (all.every(Boolean) ? all.reduce((a,b)=>percent(a!) < percent(b!) ? a : b) : null);
  const Icon = worst?.failed ? CircleAlert : worst && worst.loaded === worst.total ? CheckCircle2 : Download;
  return <>
    <button className="dc-btn pf-trigger" data-preflight="director" {...attrs(state.report)} title="Готовность к эфиру"
      aria-label={`Готовность к эфиру: ${status(worst)}`} onClick={()=>setOpen(true)}>
      <Icon color={worst?.failed ? "#b91c1c" : worst && worst.loaded===worst.total ? "#18724e" : "#6743d3"}/><span>{status(worst)}</span>
    </button>
    {open && <Panel state={state} screens={screens} close={()=>setOpen(false)} retry={()=>{
      state.retry();
      if (ready) getSocket()?.emit("preload:retry");
    }}/>}
  </>;
}
export function StagePreflight({deck,index,ready,live}: Props & {live:boolean}) {
  const state = usePreparation(deck,index);
  const {report:r} = state;
  const [skipped,setSkipped] = useState(live);
  const last = useRef(0);
  const loading = !r || r.loaded + r.failed < r.total;
  useEffect(() => { if (live || !loading) setSkipped(true); }, [live,loading]);
  useEffect(() => {
    const socket = getSocket();
    if (!ready || !socket) return;
    const retry = state.retry;
    socket.on("preload:retry",retry);
    return () => {socket.off("preload:retry",retry);};
  }, [ready,deck.id]);
  useEffect(() => {
    if (!ready || !r) return;
    const {total,loaded,failed} = r;
    const send = () => {
      last.current = Date.now();
      const socket = getSocket();
      if (socket?.connected) socket.emit("preload:progress",{total,loaded,failed});
    };
    const wait = last.current + 250 - Date.now();
    if (wait <= 0 || !loading) {send(); return;}
    const timer = setTimeout(send,wait);
    return () => clearTimeout(timer);
  }, [ready,r?.total,r?.loaded,r?.failed,deck.id]);
  return <div data-preflight="stage" {...attrs(r)}>
    {!skipped && !live && loading && <div className="pf-cover"><div className="pf-panel">
      <h2>Подготовка презентации</h2><Summary state={state}/>
      <button className="pf-primary" onClick={()=>setSkipped(true)}>Показать сейчас</button>
    </div></div>}
  </div>;
}

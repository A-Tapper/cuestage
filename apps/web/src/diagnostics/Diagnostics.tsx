import { useEffect, useState } from "react";
import type { PresentationSnapshot, ScreenProgress } from "@annual/shared";
import { getSocket } from "../app/socketClient";
import type { Recovery } from "../interactive/useRoom";

type Props = {
  ready: boolean;
  snapshot: PresentationSnapshot;
  recovery: Recovery | null;
  local: boolean;
  retry: () => void;
};

const time = (stamp: number) => new Date(stamp).toLocaleTimeString("ru");

export function Diagnostics({ready,snapshot,recovery,local,retry}: Props) {
  const [screens,setScreens] = useState<ScreenProgress[]>();
  const [audio,setAudio] = useState<number>();
  const [latency,setLatency] = useState<number | null>();
  useEffect(() => {
    const socket = getSocket();
    setScreens(undefined);
    setAudio(undefined);
    setLatency(undefined);
    if (!ready || !socket) return;
    socket.on("preload:screens",setScreens);
    socket.on("sound:outputs",setAudio);
    socket.emit("preload:check");
    socket.emit("sound:check");

    let active = true;
    let request: AbortController;
    async function probe() {
      const current = request = new AbortController();
      const timeout = window.setTimeout(()=>current.abort(),4000);
      const start = performance.now();
      try {
        const response = await fetch("/api/health", {cache:"no-store",signal:current.signal});
        const ok = response.ok && (await response.json()).ok;
        if (active) setLatency(ok ? Math.round(performance.now()-start) : null);
      } catch {
        if (active) setLatency(null);
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void probe();
    const timer = window.setInterval(probe,10000);
    return () => {
      active = false;
      window.clearInterval(timer);
      request.abort();
      socket.off("preload:screens",setScreens);
      socket.off("sound:outputs",setAudio);
    };
  }, [ready,snapshot.activeDeckId]);

  const loaded = screens?.filter(({progress:p})=>p && !p.failed && p.loaded === p.total).length;
  return <>
    <div role="status" className="dc-row"><b>Пульт</b><strong>{ready ? `Подключён · ${getSocket()?.io.engine?.transport.name}` : "Восстанавливаем связь…"}</strong></div>
    <div className="dc-row">Последние данные<b>Слайд {snapshot.currentSlideIndex+1} · {time(snapshot.updatedAt)}</b></div>
    {recovery && <p>Разрывов: {recovery.count}. Последний в {time(recovery.lostAt)}.
      {recovery.restoredAt && ` Связь восстановлена в ${time(recovery.restoredAt)}.`}</p>}
    {ready ? <>
      <div className="dc-row">Ответ сервера (HTTP)<b>{latency === undefined ? "Проверяем…" : latency === null ? "Нет ответа" : `${latency} мс`}</b></div>
      <div className="dc-row">В зале<b>{snapshot.audienceCount}</b></div>
      <div className="dc-row">Экраны показа<b>{screens?.length ?? "…"}</b></div>
      {screens && (screens.length ? <>
        <div className="dc-row">Медиа загружены<b>{loaded} из {screens.length}</b></div>
        <div className="dc-row">Звук включён на экранах<b>{audio ?? "…"} из {screens.length}</b></div>
        {loaded !== screens.length && <p className="dc-warning">Проверьте файлы в разделе «Готовность к эфиру».</p>}
        {audio === 0 && <p className="dc-warning">Чтобы использовать отбивки, разрешите звук на экране показа.</p>}
      </> : <p className="dc-warning">Нет экранов. Нажмите «Открыть экран» на пульте.</p>)}
      {local && <p className="dc-warning">Локальная ссылка для зрителей не откроется с телефона.</p>}
    </> : <>
      <p className="dc-warning">Показаны последние полученные данные. Управление продолжится после синхронизации с сервером.</p>
      <button className="dc-btn dc-primary" onClick={retry}>Подключиться снова</button>
    </>}
  </>;
}

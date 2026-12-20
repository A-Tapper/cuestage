import { useEffect, useState } from "react";
import type { DeckRevision } from "@annual/shared";
import { EditorDialog } from "../local/EditorDialog";
import { message } from "../team/api";

type Props = {
  deckId: string;
  headers: Record<string, string>;
  version: number;
  dirty: boolean;
  close: () => void;
  restored: (version: number) => void;
};

export function VersionHistory({ deckId, headers, version, dirty, close, restored }: Props) {
  const url = "/api/studio/decks/" + encodeURIComponent(deckId) + "/history";
  const [history, setHistory] = useState<{ version: number; revisions: DeckRevision[] }>();
  const [choice, setChoice] = useState<DeckRevision>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { headers, cache: "no-store", signal: controller.signal })
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        setHistory(data);
      })
      .catch(e => { if (!controller.signal.aborted) setError(message(e)); });
    return () => controller.abort();
  }, [url, headers]);

  async function restore() {
    if (!choice || dirty || version !== history?.version || busy) return;
    setBusy(true);
    try {
      const res = await fetch(url + "/" + choice.version + "/restore", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ baseVersion: version })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      restored(data.version);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }

  const stale = history && history.version !== version;
  return <EditorDialog title="История версий" close={close} busy={busy} footer={<>
    <button className="le-button" disabled={busy} onClick={close}>Отмена</button>
    <button className="le-button le-play" disabled={!choice || dirty || stale || busy} onClick={restore}>
      {busy ? "Восстанавливаем…" : choice ? "Восстановить версию " + choice.version : "Восстановить"}
    </button>
  </>}>
    {error && <p role="alert">{error}</p>}
    {dirty ? <p role="alert">Сначала сохраните правки в редакторе.</p> :
      stale && <p role="alert">На сервере версия {history.version}. Обновите презентацию в редакторе.</p>}
    {!history && !error && <p>Загружаем историю…</p>}
    {history && <>
      <p>Сейчас на сервере версия {history.version}. При восстановлении появится новая версия. Текущая останется в истории.</p>
      {!history.revisions.length && <p className="le-hint">Здесь появятся предыдущие версии после следующего сохранения.</p>}
      <div className="le-revisions">
        {history.revisions.map(item => <label key={item.version}>
          <input type="radio" name="revision" checked={choice === item} disabled={busy || dirty || stale}
            onChange={() => { setChoice(item); setError(""); }} />
          <span><strong>Версия {item.version} · {item.title}</strong>
            <small>{new Date(item.savedAt).toLocaleString("ru-RU")} · Слайдов {item.slideCount}</small></span>
        </label>)}
      </div>
    </>}
  </EditorDialog>;
}

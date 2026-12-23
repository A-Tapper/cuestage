import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Trash2 } from "lucide-react";
import { EditorDialog } from "../local/EditorDialog";

type Props = {
  deckId: string;
  title: string;
  headers: Record<string, string>;
  className: string;
  retrySave?: boolean;
  onReset?: () => void;
};

export function ResetParticipation({ deckId, title, headers, className, retrySave, onReset }: Props) {
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const request = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => request.current?.abort(), [deckId]);

  async function reset() {
    if (!deckId || !confirmed || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/decks/${encodeURIComponent(deckId)}/reset-participation`, {
        method: "POST", headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: deckId }),
        signal: AbortSignal.any?.([controller.signal, AbortSignal.timeout(20000)]) ?? controller.signal
      });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok || !data.ok) {
        setError(data.error || "Не удалось сбросить данные аудитории.");
        return;
      }
    } catch {
      if (!controller.signal.aborted) setError("Нет подтверждения от сервера. Проверьте результаты перед повторным сбросом.");
      return;
    } finally {
      request.current = undefined;
      setBusy(false);
    }
    setOpen(false);
    setDone(true);
    onReset?.();
  }

  return <>
    <button type="button" className={className} style={{ color: "#a62c30" }} onClick={() => {
      setConfirmed(false); setError(""); setDone(false); setOpen(true);
    }}><Trash2 size={16}/>Сбросить данные аудитории</button>
    {done && !onReset && <p role="status">Данные аудитории сброшены.</p>}
    {open && createPortal(<EditorDialog title="Сбросить данные аудитории?" busy={busy} close={() => setOpen(false)}
      footer={<>
        <button type="button" className="le-button" disabled={busy} onClick={() => setOpen(false)}>Отмена</button>
        <button type="button" className="le-button le-stop" disabled={!confirmed || busy} onClick={reset}>
          {busy ? "Сбрасываем…" : "Сбросить навсегда"}
        </button>
      </>}>
      <p style={{ overflowWrap: "anywhere" }}>Будут удалены данные <strong>всех показов</strong> презентации «{title || deckId}»: голоса и облака слов, ответы и баллы викторин, вопросы из зала и голоса за них, реакции. Открытые раунды будут сброшены.</p>
      <p>Сброс не затронет слайды, настройки и другие презентации. {retrySave && "После сброса Studio повторит сохранение ваших правок."}</p>
      <a className="underline" href={`/results/${encodeURIComponent(deckId)}`} target="_blank" rel="noreferrer">Открыть результаты в новой вкладке для скачивания</a>
      <label className="flex items-center gap-2 cursor-pointer">
        <input type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.currentTarget.checked)}/>
        Понимаю, что данные нельзя восстановить
      </label>
      {error && <p role="alert">{error}</p>}
    </EditorDialog>, document.body)}
  </>;
}

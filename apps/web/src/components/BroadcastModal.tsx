import { useEffect, useMemo, useRef, useState } from "react";
import { checkPresentation, type BroadcastInfo, type PublicPresentationConfig } from "@annual/shared";
import { QRCodeSVG } from "qrcode.react";
import { BarChart3, Check, Copy, ExternalLink, Monitor, Play, Radio, SlidersHorizontal, Square } from "lucide-react";
import { needsLocalViewer } from "../interactive/audienceLink";
import { EditorDialog } from "../local/EditorDialog";
import { PresentationCheck } from "../local/PresentationCheck";
import { message } from "../team/api";

interface BroadcastModalProps {
  deckId: string;
  deckTitle: string;
  userLogin: string;
  onClose: () => void;
  onStatusChange?: (info: BroadcastInfo) => void;
  onEnsureSaved?: () => Promise<boolean>;
  draft?: PublicPresentationConfig;
  jump?: (slideId: string) => void;
}

export function BroadcastModal({
  deckId,
  deckTitle,
  userLogin,
  onClose,
  onStatusChange,
  onEnsureSaved,
  draft,
  jump,
}: BroadcastModalProps) {
  const [info, setInfo] = useState<BroadcastInfo>();
  const [saved, setSaved] = useState<PublicPresentationConfig>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [copied, setCopied] = useState("");
  const [fallback, setFallback] = useState("");
  const [stop, setStop] = useState<"" | "asking" | "cancelled">("");
  const statusRef = useRef(onStatusChange);
  statusRef.current = onStatusChange;
  const url = "/api/studio/decks/" + encodeURIComponent(deckId);
  const headers = useMemo<Record<string, string>>(() => ({ "x-user-login": userLogin }), [userLogin]);
  const deck = draft || saved;
  const issues = useMemo(() => (deck ? checkPresentation(deck) : []), [deck]);
  const fromEditor = Boolean(draft);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      setError("");
      const [status, config] = await Promise.all([
        fetch(url + "/broadcast", { headers, signal, cache: "no-store" }),
        fromEditor ? undefined : fetch(url, { headers, signal, cache: "no-store" }),
      ]);
      const payload = await status.json();
      if (!status.ok || !payload.broadcast)
        throw new Error(payload.error || "Не удалось узнать статус эфира.");
      if (config) {
        const loaded = await config.json();
        if (!config.ok || !loaded.deck) throw new Error(loaded.error || "Не удалось проверить слайды.");
        if (!signal.aborted) setSaved(loaded.deck);
      }
      if (signal.aborted) return;
      setInfo(payload.broadcast);
      statusRef.current?.(payload.broadcast);
    }
    load().catch((e) => {
      if (!signal.aborted) setError(message(e));
    });
    return () => controller.abort();
  }, [url, headers, fromEditor, retry]);

  async function toggle() {
    if (!info || busy) return;
    setBusy(true);
    setError("");
    try {
      if (!info.isLive && onEnsureSaved && !(await onEnsureSaved()))
        throw new Error("Проверьте сохранение слайдов перед началом эфира.");
      const response = await fetch(url + "/broadcast/" + (info.isLive ? "stop" : "start"), {
        method: "POST",
        headers,
      });
      const json = await response.json();
      if (!response.ok || !json.broadcast) throw new Error(json.error || "Не удалось изменить статус эфира.");
      setInfo(json.broadcast);
      setStop("");
      statusRef.current?.(json.broadcast);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function copy(value: string) {
    setFallback("");
    setCopied("");
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      window.setTimeout(() => setCopied((current) => (current === value ? "" : current)), 2000);
    } catch {
      setFallback(value);
    }
  }
  function copyLink(value: string, label: string) {
    return (
      <button className="le-button" onClick={() => void copy(value)}>
        {copied === value ? <Check /> : <Copy />}
        {copied === value ? "Скопировано" : label}
      </button>
    );
  }
  const live = info?.isLive;
  const localViewer = info && needsLocalViewer(info.joinUrl);
  return (
    <EditorDialog
      title="Вещание"
      close={onClose}
      busy={busy}
      wide
      footer={
        <>
          {info && !live && (
            <button
              type="button"
              className="le-button le-play"
              disabled={busy || issues.some((i) => i.severity === "error")}
              onClick={toggle}
            >
              <Play />
              {busy ? "Обновляем…" : "Начать вещание"}
            </button>
          )}
          {live && stop === "asking" && (
            <>
              <p id="air-stop-text" className="basis-full text-sm">
                <strong className="block">Остановить вещание?</strong>
                Зрители отключатся от эфира. Ответы и вопросы сохранятся в результатах.
              </p>
              <button
                type="button"
                className="le-button"
                autoFocus
                aria-describedby="air-stop-text"
                disabled={busy}
                onClick={() => setStop("cancelled")}
              >
                Отмена
              </button>
              <button type="button" className="le-button le-stop" disabled={busy} onClick={toggle}>
                {busy ? "Обновляем…" : "Остановить вещание"}
              </button>
            </>
          )}
          {live && stop !== "asking" && (
            <>
              <button
                type="button"
                className="le-button mr-auto border-transparent! bg-transparent! text-[#a62c30]! hover:bg-[#fff5f5]!"
                autoFocus={stop === "cancelled"}
                onClick={() => setStop("asking")}
              >
                <Square />
                Остановить вещание
              </button>
              <a className="le-button le-play" href={info.directorUrl} target="_blank" rel="noreferrer">
                Открыть пульт <ExternalLink />
              </a>
            </>
          )}
        </>
      }
    >
      {error && <p role="alert">{error}</p>}
      {!info ? (
        error ? (
          <button className="le-button" onClick={() => setRetry(retry + 1)}>
            Повторить
          </button>
        ) : (
          <p role="status">Проверяем презентацию…</p>
        )
      ) : (
        <>
          <div className="le-air-title">
            <strong>{deckTitle}</strong>
            <span data-live={live}>
              <Radio size={15} />
              {live ? "В эфире" : "До эфира"}
            </span>
          </div>
          {!live && (
            <>
              <p>
                После запуска откройте пульт и экран в разных вкладках. На встрече показывайте только вкладку
                с экраном.
              </p>
              {deck && <p className="cs-tip" role="status">
                Проверено слайдов · {deck.slides.length}. Интерактивов · {deck.slides.filter(s=>s.layout==="interactive").length}.
                {issues.length ? " Замечаний · " + issues.length : " Можно начинать эфир."}
              </p>}
              <PresentationCheck
                issues={issues}
                ids={deck?.slides.map((s) => s.id) || []}
                jump={
                  jump
                    ? (id) => {
                        onClose();
                        jump(id);
                      }
                    : undefined
                }
              />
              {!jump && issues.length > 0 && (
                <a className="le-button" href={"/studio/" + encodeURIComponent(deckId)}>
                  Проверить в редакторе
                </a>
              )}
            </>
          )}
          {live && (
            <div className="le-air-links">
              <a href={info.directorUrl} target="_blank" rel="noreferrer">
                <SlidersHorizontal />
                <span>
                  <strong>Пульт ведущего</strong>
                  <small>Слайды, заметки и опросы. Оставьте у себя.</small>
                </span>
                <ExternalLink size={17} />
              </a>
              <a href={info.stageUrl} target="_blank" rel="noreferrer">
                <Monitor />
                <span>
                  <strong>Открыть экран</strong>
                  <small>Эту вкладку покажите зрителям.</small>
                </span>
                <ExternalLink size={17} />
              </a>
            </div>
          )}
          {localViewer ? (
            <p className="le-hint">
              {live
                ? "Эфир доступен только на этом устройстве. В новой вкладке можно посмотреть эфир глазами зрителя."
                : "Эфир будет доступен только на этом устройстве."}
            </p>
          ) : (
            <div className="le-audience-invite">
              <QRCodeSVG value={info.joinUrl} size={108} title="QR-код для зрителей" />
              <div>
                <strong>Ссылка для зрителей</strong>
                <small>
                  {live
                    ? "Покажите QR-код или отправьте ссылку в чат."
                    : "Отправьте её заранее. Войти можно после запуска."}
                </small>
                {copyLink(info.joinUrl, "Копировать ссылку")}
              </div>
            </div>
          )}
          {live && (
            <div className="le-air-actions">
              <a className="le-link" target="_blank" rel="noreferrer" href={info.joinUrl}>
                Открыть как зритель <ExternalLink size={15} />
              </a>
              <small>Зрителей при открытии · {info.audienceCount}</small>
            </div>
          )}
          <a className="le-button" href={"/results/" + encodeURIComponent(deckId)} target="_blank" rel="noreferrer">
            <BarChart3 /> Результаты <ExternalLink />
          </a>
          <details className="le-air-team">
            <summary>{localViewer ? "Ссылки для этого устройства" : "Ссылки для команды"}</summary>
            <small>
              Ссылка на пульт даёт доступ к управлению эфиром.
              {!localViewer && " Передавайте её только соведущим."}
            </small>
            {copyLink(info.stageUrl, "Экран")}
            {copyLink(info.directorUrl, "Пульт")}
          </details>
          {fallback && (
            <label>
              Скопируйте ссылку вручную
              <input
                className="le-data"
                key={fallback}
                readOnly
                autoFocus
                value={fallback}
                onFocus={(e) => e.target.select()}
              />
            </label>
          )}
        </>
      )}
    </EditorDialog>
  );
}

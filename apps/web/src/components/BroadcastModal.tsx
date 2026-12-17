import { useCallback, useEffect, useState } from "react";
import type { BroadcastInfo } from "@annual/shared";
import { QRCodeSVG } from "qrcode.react";
import {
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Monitor,
  Play,
  QrCode,
  Radio,
  Sliders,
  Square,
  Users,
  X
} from "lucide-react";

interface BroadcastModalProps {
  deckId: string;
  deckTitle: string;
  userLogin: string;
  onClose: () => void;
  onStatusChange?: (info: BroadcastInfo) => void;
  onEnsureSaved?: () => Promise<boolean>;
}

export function BroadcastModal({
  deckId,
  deckTitle,
  userLogin,
  onClose,
  onStatusChange,
  onEnsureSaved
}: BroadcastModalProps) {
  const [info, setInfo] = useState<BroadcastInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadInfo = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/studio/decks/${encodeURIComponent(deckId)}/broadcast`, {
        headers: userLogin ? { "x-user-login": userLogin } : {}
      });
      const json = (await res.json()) as { ok?: boolean; broadcast?: BroadcastInfo; error?: string };
      if (!res.ok || !json.broadcast) {
        setError(json.error || "Не удалось загрузить статус вещания");
        return;
      }
      setInfo(json.broadcast);
      onStatusChange?.(json.broadcast);
    } catch {
      setError("Ошибка соединения с сервером");
    } finally {
      setLoading(false);
    }
  }, [deckId, userLogin, onStatusChange]);

  useEffect(() => {
    void loadInfo();
  }, [loadInfo]);

  const handleToggleBroadcast = async () => {
    if (!info) return;
    setBusy(true);
    setError(null);
    try {
      if (!info.isLive && onEnsureSaved) {
        const ok = await onEnsureSaved();
        if (!ok) {
          setError("Сначала исправьте ошибку сохранения перед запуском вещания");
          setBusy(false);
          return;
        }
      }
      const action = info.isLive ? "stop" : "start";
      const res = await fetch(`/api/studio/decks/${encodeURIComponent(deckId)}/broadcast/${action}`, {
        method: "POST",
        headers: userLogin ? { "x-user-login": userLogin } : {}
      });
      const json = (await res.json()) as { ok?: boolean; broadcast?: BroadcastInfo; error?: string };
      if (!res.ok || !json.broadcast) {
        setError(json.error || "Не удалось переключить статус вещания");
        return;
      }
      setInfo(json.broadcast);
      onStatusChange?.(json.broadcast);
    } catch {
      setError("Не удалось обновить статус вещания");
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Fallback ignored in non-secure origins
    }
  };

  const linkRows = info
    ? [
        {
          id: "stage",
          label: "Экран для Zoom / сцены",
          hint: "Транслируйте это окно участникам встречи",
          url: info.stageUrl,
          icon: Monitor
        },
        {
          id: "director",
          label: "Пульт режиссёра и спикеров",
          hint: "Ссылка с ключом доступа без ввода PIN-кода",
          url: info.directorUrl,
          icon: Sliders
        },
        {
          id: "join",
          label: "Вход для зрителей",
          hint: "Отправьте в чат Zoom или покажите QR-код",
          url: info.joinUrl,
          icon: QrCode
        }
      ]
    : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="aurora-card w-full max-w-2xl p-6 text-white relative max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-white/10">
          <div>
            <div className="inline-flex items-center gap-2 text-xs text-violet-300 font-medium mb-1">
              <Radio className="w-3.5 h-3.5" />
              Комната вещания
            </div>
            <h2 className="text-lg font-bold leading-snug">{deckTitle}</h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 transition"
            title="Закрыть"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading && !info ? (
          <div className="py-14 flex items-center justify-center gap-2 text-sm text-slate-300">
            <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
            Загрузка параметров вещания…
          </div>
        ) : (
          <div className="mt-5 space-y-5">
            {error && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-400/30 text-xs text-rose-200">
                {error}
              </div>
            )}

            {/* Status & Primary Action */}
            <div className="aurora-card-subtle p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span
                  className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold border ${
                    info?.isLive
                      ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-300"
                      : "bg-white/5 border-white/10 text-slate-300"
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      info?.isLive ? "bg-emerald-400 animate-pulse" : "bg-slate-500"
                    }`}
                  />
                  {info?.isLive ? "В эфире" : "Не запущено"}
                </span>

                <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                  <Users className="w-3.5 h-3.5 text-violet-300" />
                  Зрителей: <strong className="text-white">{info?.audienceCount ?? 0}</strong>
                </span>
              </div>

              <button
                type="button"
                disabled={busy || !info}
                onClick={() => void handleToggleBroadcast()}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold transition disabled:opacity-50 ${
                  info?.isLive
                    ? "bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-100"
                    : "reflect-btn-primary"
                }`}
              >
                {busy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : info?.isLive ? (
                  <Square className="w-3.5 h-3.5" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                {info?.isLive ? "Остановить вещание" : "Начать вещание"}
              </button>
            </div>

            {/* Isolated Links */}
            <div className="space-y-3">
              {linkRows.map((row) => {
                const Icon = row.icon;
                const isCopied = copiedKey === row.id;
                return (
                  <div key={row.id} className="aurora-card-subtle p-3.5 flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-violet-300 shrink-0" />
                        <div>
                          <div className="text-xs font-semibold text-white">{row.label}</div>
                          <div className="text-[11px] text-slate-400">{row.hint}</div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopy(row.id, row.url)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-medium text-slate-200 transition"
                        >
                          {isCopied ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                              Скопировано
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              Копировать
                            </>
                          )}
                        </button>
                        <a
                          href={row.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/30 text-[11px] font-medium text-violet-100 transition"
                        >
                          Открыть
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                    <div className="px-2.5 py-1.5 rounded-lg bg-black/35 border border-white/5 font-mono text-[11px] text-slate-300 truncate select-all">
                      {row.url}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Compact QR Preview for Audience */}
            {info?.joinUrl && (
              <div className="aurora-card-subtle p-4 flex items-center gap-4">
                <div className="p-2 rounded-xl bg-white shrink-0">
                  <QRCodeSVG value={info.joinUrl} size={84} />
                </div>
                <div className="text-xs text-slate-300 leading-relaxed">
                  <div className="font-semibold text-white mb-1">QR-код для входа зрителей</div>
                  Покажите этот код перед началом или отправьте ссылку выше — участники попадут именно в эту
                  комнату и не пересекутся с другими параллельными вещаниями.
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

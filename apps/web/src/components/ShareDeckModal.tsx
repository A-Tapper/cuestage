import { useState, type FormEvent } from "react";
import type { DeckSummary } from "@annual/shared";
import { Check, Copy, Globe, Lock, Plus, Users, X } from "lucide-react";

interface ShareDeckModalProps {
  open: boolean;
  meta: DeckSummary;
  currentLogin: string;
  authHeaders: Record<string, string>;
  onClose: () => void;
  onUpdated: (meta: DeckSummary) => void;
}

export function ShareDeckModal({
  open,
  meta,
  currentLogin,
  authHeaders,
  onClose,
  onUpdated
}: ShareDeckModalProps) {
  const [loginInput, setLoginInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const isOwner = !meta.ownerLogin || meta.ownerLogin === currentLogin;
  const shareUrl = `${window.location.origin}/studio/${meta.id}`;

  const savePatch = async (patch: { sharedWith?: string[]; isPublic?: boolean }) => {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/studio/decks/${meta.id}/share`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify(patch)
      });
      const json = (await res.json()) as { ok?: boolean; meta?: DeckSummary; error?: string };
      if (!res.ok || !json.ok || !json.meta) {
        throw new Error(json.error || "Не удалось обновить доступ");
      }
      onUpdated(json.meta);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка обновления доступа");
    } finally {
      setSaving(false);
    }
  };

  const handleAddLogin = async (e: FormEvent) => {
    e.preventDefault();
    const clean = loginInput
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9а-яё._@-]/g, "");
    if (clean.length < 2) {
      setError("Логин должен содержать минимум 2 символа");
      return;
    }
    if (clean === meta.ownerLogin) {
      setError("Владелец уже имеет полный доступ");
      return;
    }
    const next = Array.from(new Set([...meta.sharedWith, clean]));
    await savePatch({ sharedWith: next });
    setLoginInput("");
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="aurora-card w-full max-w-lg p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-amber-300 text-xs font-bold uppercase tracking-wider">
              <Users className="w-4 h-4" />
              <span>Совместный доступ</span>
            </div>
            <h2 className="text-lg font-bold text-white mt-1">{meta.title}</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Владелец:{" "}
              <strong className="text-slate-200">{meta.ownerLogin || "общая презентация"}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Direct Link */}
        <div className="space-y-1.5">
          <label className="text-xs text-slate-300">Прямая ссылка для коллег</label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={shareUrl}
              className="flex-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-slate-200 font-mono"
            />
            <button
              type="button"
              onClick={() => void copyLink()}
              className="px-3 py-2 rounded-lg text-xs font-semibold bg-white/10 hover:bg-white/15 text-white inline-flex items-center gap-1.5 shrink-0"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? "Скопировано" : "Копировать"}
            </button>
          </div>
        </div>

        {/* Public Toggle */}
        <label
          className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
            isOwner ? "cursor-pointer" : "opacity-60 cursor-not-allowed"
          } ${meta.isPublic ? "bg-emerald-500/10 border-emerald-400/40" : "bg-white/5 border-white/10"}`}
        >
          <div className="flex items-center gap-3">
            {meta.isPublic ? (
              <Globe className="w-5 h-5 text-emerald-300 shrink-0" />
            ) : (
              <Lock className="w-5 h-5 text-amber-300 shrink-0" />
            )}
            <div>
              <div className="text-xs font-bold text-white">
                {meta.isPublic ? "Открытый доступ для всех" : "Только по приглашённым логинам"}
              </div>
              <div className="text-[11px] text-slate-400">
                {meta.isPublic
                  ? "Любой пользователь студии сможет открыть и редактировать презентацию"
                  : "Редактировать могут только вы и коллеги из списка ниже"}
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            disabled={!isOwner || saving}
            checked={meta.isPublic}
            onChange={(e) => void savePatch({ isPublic: e.target.checked })}
          />
        </label>

        {/* Collaborators by login */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-slate-200">
            Коллеги с доступом по логину ({meta.sharedWith.length})
          </div>

          {isOwner && (
            <form onSubmit={handleAddLogin} className="flex items-center gap-2">
              <input
                type="text"
                value={loginInput}
                onChange={(e) => setLoginInput(e.target.value)}
                placeholder="Например: ivan или maria.k"
                className="flex-1 rounded-lg bg-white/5 border border-white/15 px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={saving}
                className="px-3.5 py-2 rounded-lg text-xs font-bold aurora-accent-gradient text-slate-950 inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" /> Выдать доступ
              </button>
            </form>
          )}

          {error && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-400/40 text-xs text-rose-200">
              {error}
            </div>
          )}

          <div className="flex flex-wrap gap-2 max-h-[160px] overflow-y-auto pt-1">
            {meta.sharedWith.length === 0 ? (
              <span className="text-xs text-slate-500">Пока никого не добавили</span>
            ) : (
              meta.sharedWith.map((login) => (
                <span
                  key={login}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/8 border border-white/15 text-xs text-white"
                >
                  <span>@{login}</span>
                  {isOwner && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void savePatch({
                          sharedWith: meta.sharedWith.filter((l) => l !== login)
                        })
                      }
                      className="text-slate-400 hover:text-rose-300"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

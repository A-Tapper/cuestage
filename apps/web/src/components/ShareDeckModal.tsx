import { useState, type FormEvent } from "react";
import type { DeckSummary } from "@annual/shared";
import { Check, Copy, Plus, X } from "lucide-react";
import { EditorDialog } from "../local/EditorDialog";
import { message, useTeam } from "../team/api";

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
  onUpdated,
}: ShareDeckModalProps) {
  const { user, teamMode } = useTeam();
  const [input, setInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  if (!open) return null;
  const owner = !meta.ownerLogin || meta.ownerLogin === currentLogin || user?.role === "admin";
  const shared = "/studio/" + encodeURIComponent(meta.id);
  const url = location.origin + shared;
  async function patch(patch: { sharedWith?: string[]; isPublic?: boolean }) {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/studio/decks/" + encodeURIComponent(meta.id) + "/share", {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...authHeaders },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok || !json.meta) throw new Error(json.error || "Не удалось изменить доступ.");
      onUpdated(json.meta);
      return true;
    } catch (e) {
      setError(message(e));
      return false;
    } finally {
      setSaving(false);
    }
  }
  async function add(e: FormEvent) {
    e.preventDefault();
    if (saving) return;
    const login = input.trim().toLowerCase().replace(/^@/, "");
    if (!/^[a-z0-9а-яё._@-]{2,}$/i.test(login)) {
      setError("Проверьте логин. Укажите минимум два символа без пробелов.");
      return;
    }
    if (meta.sharedWith.includes(login) || login === meta.ownerLogin) {
      setError("У этого пользователя уже есть доступ.");
      return;
    }
    if (await patch({ sharedWith: [...meta.sharedWith, login] })) setInput("");
  }
  return (
    <EditorDialog
      title="Доступ к презентации"
      close={onClose}
      busy={saving}
      footer={
        <button className="le-button le-play" disabled={saving} onClick={onClose}>
          Готово
        </button>
      }
    >
      <div className="le-project-card">
        <strong>{meta.title}</strong>
        <small>{meta.ownerLogin ? "Владелец · @" + meta.ownerLogin : "Общая презентация"}</small>
      </div>
      <label className="le-check">
        <input
          type="checkbox"
          checked={meta.isPublic}
          disabled={!owner || saving}
          onChange={(e) => void patch({ isPublic: e.target.checked })}
        />
        <span>
          Открыть всем {teamMode ? "в команде" : "в Studio"}
          <small>
            {meta.isPublic
              ? "Любой пользователь Studio может редактировать слайды."
              : "Доступ по логину. Сама ссылка не даёт права на редактирование."}
          </small>
        </span>
      </label>
      {owner && (
        <form className="le-access" onSubmit={add}>
          <input
            className="le-data"
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Логин коллеги"
            aria-label="Логин коллеги"
          />
          <button className="le-button" type="submit" disabled={saving || !input.trim()}>
            <Plus />
            Выдать доступ
          </button>
        </form>
      )}
      {meta.sharedWith.length > 0 && (
        <div className="le-comments">
          <strong>Редакторы</strong>
          {meta.sharedWith.map((login) => (
            <div key={login} className="le-access">
              <span>@{login}</span>
              {owner && (
                <button
                  className="le-icon"
                  aria-label={"Убрать доступ у " + login}
                  disabled={saving}
                  onClick={() => void patch({ sharedWith: meta.sharedWith.filter((l) => l !== login) })}
                >
                  <X />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="le-access">
        <input
          className="le-data"
          readOnly
          aria-label="Ссылка на редактор"
          value={url}
          onFocus={(e) => e.target.select()}
        />
        <button
          className="le-button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(url);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            } catch {
              setError("Выделите и скопируйте ссылку вручную.");
            }
          }}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? "Скопировано" : "Копировать"}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!owner && <p className="le-hint">Изменить доступ может владелец презентации.</p>}
    </EditorDialog>
  );
}

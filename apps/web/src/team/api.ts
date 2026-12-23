import { createContext, useContext } from "react";
import {
  DESIGN_PACKS,
  DESIGN_IDS,
  type DesignId,
  type DesignLayout,
  type LocalProject,
  toStudioDeck,
} from "@annual/shared";

export type TeamUser = {
  login: string;
  displayName: string;
  role: "admin" | "member";
  active: boolean;
  pending: boolean;
  hasMcpToken: boolean;
  mcpLastUsedAt: number | null;
  mcpTokenCreatedAt: number | null;
  inviteExpiresAt: number | null;
  onboarding: { completedSteps: number[]; complete: boolean };
};
export type Session = { enabledPackIds?: DesignId[]; teamMode: boolean; user: TeamUser | null; bootstrapAvailable: boolean };
export type Preset = {
  shared?: boolean;
  packVersion?: string;
  description?: string;
  updatedAt?: string;
  id: string;
  name: string;
  packId: DesignId;
  layout: DesignLayout;
};
export type Catalog = { packs: typeof DESIGN_PACKS; enabledPackIds: DesignId[]; presets: Preset[] };
export const defaults: Catalog = { packs: DESIGN_PACKS, enabledPackIds: [...DESIGN_IDS], presets: [] };
export const TeamContext = createContext({
  user: null as TeamUser | null,
  teamMode: false,
  catalog: defaults,
  refresh: async () => {},
  reloadCatalog: async () => {},
  logout: async () => {},
});
export const useTeam = () => useContext(TeamContext);
export async function api<T>(url: string, method = "GET", data?: unknown): Promise<T> {
  const resp = await fetch(url, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    ...(data === undefined
      ? {}
      : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
  });
  const payload = await resp.json().catch(() => null);
  if (!resp.ok || payload === null) {
    if (resp.status === 401 && !url.startsWith("/api/auth/")) window.dispatchEvent(new Event("cue-expired"));
    throw new Error(payload?.error || "Не удалось выполнить запрос. Проверьте подключение к Studio.");
  }
  return payload;
}
const plural = new Intl.PluralRules("ru");
export function count(value: number, one: string, few: string, many: string) {
  const rule = plural.select(value);
  return value + " " + (rule === "one" ? one : rule === "few" ? few : many);
}
export function message(error: unknown) {
  return error instanceof Error ? error.message : "Не удалось выполнить действие";
}
export function inviteUrl(token: string) {
  return location.origin + "/#invite=" + encodeURIComponent(token);
}

// Keep the same request ID on a transport retry. A later explicit publication creates
// a fresh private copy, even if the author edited the previous copy online.
const pendingPublications = new Map<string, string>();

export async function sendProject(project: LocalProject, includeNotes = false, targetDeckId?: string, baseVersion?: number) {
  const config = toStudioDeck(project, includeNotes);
  if (targetDeckId) {
    return api<{ deck: { id: string }; updated?: boolean; version?: number }>(
      "/api/studio/decks/import-json",
      "POST",
      { config, targetDeckId, baseVersion }
    );
  }
  const bytes = new TextEncoder().encode(JSON.stringify(config));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const fingerprint = Array.from(new Uint8Array(digest))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
  const requestId = pendingPublications.get(fingerprint) ?? "local-" + crypto.randomUUID();
  pendingPublications.set(fingerprint,requestId);
  const response = await api<{ deck: { id: string }; version?: number }>("/api/studio/decks/import-json", "POST", {
    config,
    isPublic: false,
    requestId,
  });
  pendingPublications.delete(fingerprint);
  return response;
}

export async function importPackageFile(
  file: File,
  opts?: { targetDeckId?: string; title?: string; isPublic?: boolean; authHeaders?: Record<string, string> }
) {
  const form = new FormData();
  form.append("file", file, file.name);
  if (opts?.targetDeckId) form.append("targetDeckId", opts.targetDeckId);
  if (opts?.title) form.append("title", opts.title);
  if (opts?.isPublic) form.append("isPublic", "1");

  const headers: Record<string, string> = {};
  if (opts?.authHeaders) {
    for (const [k, v] of Object.entries(opts.authHeaders)) {
      if (k.toLowerCase() !== "content-type") headers[k] = v;
    }
  }
  const resp = await fetch("/api/studio/decks/import-package", {
    method: "POST",
    credentials: "same-origin",
    headers,
    body: form
  });
  const payload = (await resp.json().catch(() => null)) as {
    ok?: boolean;
    error?: string;
    deck?: { id: string; title?: string };
    updated?: boolean;
    importedMedia?: number;
    skippedMedia?: string[];
  } | null;
  if (!resp.ok || !payload?.ok || !payload.deck?.id) {
    throw new Error(payload?.error || "Не удалось импортировать пакет .cuestage.zip");
  }
  // shortcut: every caller navigates away right after import, so a blocking notice is the one place the author sees this; move to an in-page notice if callers gain one
  if (payload.skippedMedia?.length) {
    window.alert(`Не перенесены вложения: ${payload.skippedMedia.join(", ")}. Поддерживаются PNG, JPEG, WebP, GIF, MP4, WebM и MOV. Добавьте их в слайды заново.`);
  }
  return payload as { ok: true; deck: { id: string; title?: string }; updated?: boolean; importedMedia?: number };
}
export function downloadFile(blob: Blob, name: string, revokeAfterMs = 30000) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), revokeAfterMs);
}

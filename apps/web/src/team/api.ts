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
  onboarding: { completedSteps: number[]; complete: boolean };
};
export type Session = { teamMode: boolean; user: TeamUser | null; bootstrapAvailable: boolean };
export type Preset = {
  shared?: boolean;
  packVersion?: string;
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
export function message(error: unknown) {
  return error instanceof Error ? error.message : "Не удалось выполнить действие";
}
export function inviteUrl(token: string) {
  return location.origin + "/#invite=" + encodeURIComponent(token);
}

export async function sendProject(project: LocalProject, includeNotes = false) {
  const config = toStudioDeck(project, includeNotes);
  const bytes = new TextEncoder().encode(JSON.stringify(config));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const requestId =
    "local-" +
    Array.from(new Uint8Array(digest))
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("");
  return api<{ deck: { id: string } }>("/api/studio/decks/import-json", "POST", {
    config,
    isPublic: false,
    requestId,
  });
}
export function downloadFile(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

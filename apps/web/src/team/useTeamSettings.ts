import { useState, useEffect, useRef } from "react";
import type { Definition } from "./PresetCheck";
import { useLocation } from "react-router-dom";
import type { DesignId } from "@annual/shared";
import { api, useTeam, type TeamUser, message, inviteUrl, downloadFile } from "./api";

type Issued = { user: TeamUser; token: string };
export function useTeamSettings() {
  const { user, catalog, reloadCatalog, refresh } = useTeam();
  const { pathname } = useLocation();
  const [users, setUsers] = useState<TeamUser[]>([]);
  const [invite, setInvite] = useState<{ login: string; url: string } | null>(null);
  const [token, setToken] = useState("");
  const [loading,setLoading] = useState(false);
  const [revision,setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const clearInvite = () => setInvite(null);
  const clearError = () => setError("");
  const clearToken = () => setToken("");
  function update(entry: TeamUser) {
    setUsers((prev) =>
      prev.some((u) => u.login === entry.login)
        ? prev.map((u) => (u.login === entry.login ? entry : u))
        : [...prev, entry],
    );
  }
  useEffect(() => {
    let active = true;
    clearInvite();
    clearToken();
    setError("");
    setNotice("");
    if (user?.role === "admin" && pathname === "/admin") {
      setLoading(true);
      api<{ users: TeamUser[] }>("/api/admin/users")
        .then((data) => {
          if (active) setUsers(data.users);
        })
        .catch((e) => {
          if (active) setError(message(e));
        }).finally(() => { if (active) setLoading(false); });
    }
    return () => {
      active = false;
    };
  }, [pathname, user?.login,revision]);
  async function act(fn: () => Promise<void>, result: string) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await fn();
      setNotice(result);
      return true;
    } catch (e) {
      setError(e instanceof TypeError ? "Сервер недоступен. Проверьте подключение и попробуйте ещё раз." : message(e));
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  function issueInvite(path: string, body: object, successMessage = "Приглашение готово") {
    return act(async () => {
      clearInvite();
      const result = await api<Issued>(path, "POST", body);
      update(result.user);
      setInvite({ login: result.user.login, url: inviteUrl(result.token) });
    }, successMessage);
  }
  const issue = (login: string, displayName: string, role: TeamUser["role"]) =>
    issueInvite("/api/admin/users", { login, displayName, role });
  const renew = (login: string) =>
    issueInvite("/api/admin/users/" + encodeURIComponent(login) + "/invite", {});
  const resetPassword = (login: string) =>
    issueInvite(
      "/api/admin/users/" + encodeURIComponent(login) + "/reset-password",
      {},
      "Ссылка для сброса пароля готова"
    );
  const changePassword = (currentPassword: string, newPassword: string) =>
    act(async () => {
      await api("/api/auth/password", "POST", { currentPassword, newPassword });
    }, "Пароль обновлён. Остальные сеансы завершены");
  const toggle = (login: string, active: boolean) =>
    act(
      async () => {
        const result = await api<{ user: TeamUser }>(
          "/api/admin/users/" + encodeURIComponent(login),
          "PATCH",
          { active },
        );
        if (invite?.login === login) clearInvite();
        update(result.user);
        if (user?.login === login) await refresh();
      },
      active ? "Доступ восстановлен" : "Доступ отозван",
    );
  const togglePack = (id: DesignId) =>
    act(async () => {
      const ids = catalog.enabledPackIds;
      await api("/api/admin/design-packs", "PUT", {
        enabledPackIds: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
      });
      await reloadCatalog();
    }, "Каталог обновлён");
  const savePreset = (preset: Definition, id?: string) =>
    act(async () => {
      if (id) await api("/api/admin/design-presets/" + encodeURIComponent(id), "PATCH", preset);
      else await api("/api/admin/design-presets/import", "POST", {format:"cuestage-presets-1",presets:[preset]});
      await reloadCatalog();
    }, id ? "Макет обновлён для всей команды" : "Макет добавлен в каталог команды");
  const changeRole = (login: string, role: TeamUser["role"]) =>
    act(async () => {
      const result = await api<{user: TeamUser}>("/api/admin/users/" + encodeURIComponent(login), "PATCH", {role});
      update(result.user);
    }, "Роль изменена");
  const revokeMemberKey = (login: string) =>
    act(async () => {
      const result = await api<{user: TeamUser}>("/api/admin/users/" + encodeURIComponent(login) + "/mcp-token", "DELETE");
      update(result.user);
    }, "Личный ключ отозван");
  const removePreset = (id: string) =>
    act(async () => {
      await api("/api/design-presets/" + encodeURIComponent(id), "DELETE");
      await reloadCatalog();
    }, "Макет удалён");
  const rotateToken = () =>
    act(async () => {
      const result = await api<Issued>("/api/auth/mcp-token", "POST", {});
      setToken(result.token);
      await refresh();
    }, "Ключ создан. Сохраните его сейчас");
  const revokeToken = () =>
    act(async () => {
      await api("/api/auth/mcp-token", "DELETE");
      clearToken();
      await refresh();
    }, "Ключ отозван");
  const downloadExample = () => {
    const pack = catalog.enabledPackIds[0] || "bets";
    const preset = { name: "Итоги квартала", packId: pack, layout: "tiles", description: "Сравнение результатов нескольких направлений за квартал" };
    downloadFile(
      new Blob([JSON.stringify({ format: "cuestage-presets-1", presets: [preset] }, null, 2)], {
        type: "application/json",
      }),
      "templates.json",
    );
  };
  const importPresets = (presets: Definition[]) =>
    act(async () => {
      await api("/api/admin/design-presets/import", "POST", {format:"cuestage-presets-1",presets});
      await reloadCatalog();
    }, "Макеты добавлены в каталог команды");
  return {
    user,
    catalog,
    users,
    loading,
    refreshUsers:() => setRevision(n => n+1),
    busy,
    error,
    notice,
    invite,
    token,
    clearInvite,
    clearError,
    clearToken,
    issue,
    renew,
    resetPassword,
    changePassword,
    toggle,
    togglePack,
    changeRole,
    revokeMemberKey,
    savePreset,
    removePreset,
    rotateToken,
    revokeToken,
    importPresets,
    downloadExample,
  };
}

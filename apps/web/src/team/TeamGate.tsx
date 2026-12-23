import { DESIGN_PACKS, toStudioDeck, type DeckSummary, type DesignId } from "@annual/shared";
import { readOriginals, replaceOriginals } from "../handoff/originals";
import { lazy, Suspense, useCallback, useEffect, useState, useRef } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { api, defaults, message, TeamContext, type Session, type TeamUser, type Catalog } from "./api";
import { demo } from "../local/project";
import { clearMediaCache } from "../preload/cache";
import { Logo } from "./Logo";
const Welcome = lazy(() => import("./Welcome").then((m) => ({ default: m.Welcome })));

export function TeamGate() {
  const [session, setSession] = useState<Session>();
  const [catalog, setCatalog] = useState<Catalog>(defaults);
  const [error, setError] = useState("");
  const location = useLocation();
  const navigate = useNavigate();
  const sequence = useRef(0);
  // A second invitation can arrive via same-tab hash navigation without a reload.
  const fragment = new URLSearchParams(location.hash.slice(1));
  const invite = fragment.get("invite") || "";
  const bootstrap = fragment.get("bootstrap") || "";
  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const next = await api<Session>("/api/auth/session");
      if (id !== sequence.current) return;
      const owner = next.teamMode ? next.user?.login : "classic";
      if (session?.user && session.user.login !== owner) void clearMediaCache().catch(() => {});
      const originals = owner ? await readOriginals(owner) : {};
      if (id !== sequence.current) return;
      if (next.user?.onboarding.complete) {
        const packs = await api<Catalog>("/api/design-packs");
        if (id !== sequence.current) return;
        setCatalog(packs);
      } else setCatalog(defaults);
      replaceOriginals(originals, owner);
      setError("");
      setSession(next);
    } catch (e) {
      if (id === sequence.current && !session?.user) setError(message(e));
    }
  }, [session?.user?.login]);
  const reloadCatalog = useCallback(async () => setCatalog(await api<Catalog>("/api/design-packs")), []);
  const logout = useCallback(async () => {
    await api("/api/auth/logout", "POST", {});
    void clearMediaCache().catch(() => {});
    sequence.current++;
    setCatalog(defaults);
    replaceOriginals({});
    setSession({ teamMode: true, bootstrapAvailable: false, user: null });
    navigate("/", { replace: true });
  }, [navigate]);

  useEffect(() => {
    if (session?.user && bootstrap && !invite) {
      navigate(location.pathname + location.search, { replace: true });
    }
  }, [location.hash, session?.user?.login]);
  useEffect(() => {
    void refresh();
    const check = () => {
      if (!document.hidden && navigator.onLine) void refresh();
    };
    const timer = window.setInterval(check, 45000);
    window.addEventListener("focus", check);
    window.addEventListener("cue-expired", check);
    return () => {
      sequence.current++;
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
      window.removeEventListener("cue-expired", check);
    };
  }, [refresh]);
  const updateUser = async (user: TeamUser, allowed?: DesignId[]) => {
    const id = ++sequence.current;
    const originals = await readOriginals(user.login);
    const latest = user.onboarding.complete ? await api<Catalog>("/api/design-packs") : undefined;
    const enabledPackIds = latest?.enabledPackIds ?? allowed ?? session?.enabledPackIds ?? defaults.enabledPackIds;
    if (id !== sequence.current) return enabledPackIds;
    replaceOriginals(originals, user.login);
    if (invite || bootstrap) navigate(location.pathname + location.search, { replace: true });
    setCatalog(latest ?? defaults);
    setSession({ teamMode:true, user, bootstrapAvailable:false, enabledPackIds });
    return enabledPackIds;
  };
  if (error)
    return (
      <main className="cue-gate" role="alert">
        <Logo />
        <p>{error}</p>
        <button onClick={() => void refresh()}>Повторить</button>
      </main>
    );
  if (!session) return <main className="cue-gate" role="status">Открываем CoreStudio…</main>;
  const { teamMode, user } = session;
  const replay = location.pathname === "/demo" && !!user?.onboarding.complete;
  const welcome = teamMode && (!user?.onboarding.complete || replay || !!invite);
  const denied = location.pathname === "/admin" && user?.role !== "admin";
  return (
    <TeamContext.Provider value={{ user, teamMode, catalog, refresh, reloadCatalog, logout }}>
      <Suspense fallback={<main className="cue-gate" role="status">Открываем CoreStudio…</main>}>
        {welcome ? (
          <Welcome
            key={location.key}
            session={replay ? {...session,enabledPackIds:catalog.enabledPackIds} : session}
            invite={invite}
            bootstrap={bootstrap}
            onUser={updateUser}
            replay={replay}
            onFinish={async (style, unavailable, mode) => {
              if (mode === "studio" && style) {
                try {
                  const chosen = style === "classic" ? undefined : style;
                  const packName = DESIGN_PACKS.find((p) => p.id === chosen)?.name || "Пример";
                  const config = toStudioDeck({ ...demo, title: "Пример · " + packName, design: chosen }, true);
                  const res = await api<{ ok: boolean; deck: DeckSummary }>("/api/studio/decks/import-json", "POST", {
                    config,
                    isPublic: false
                  });
                  navigate("/studio/" + encodeURIComponent(res.deck.id), {
                    replace: true,
                    state: unavailable ? { unavailable: true } : null
                  });
                  return;
                } catch {
                  navigate("/", { replace: true, state: unavailable ? { unavailable: true } : null });
                  return;
                }
              }
              navigate("/", { replace: true, state: unavailable ? { unavailable: true } : null });
            }}
          />
        ) : denied ? (
          <Navigate to="/" replace />
        ) : (
          <Outlet key={user?.login || "solo"} />
        )}
      </Suspense>
    </TeamContext.Provider>
  );
}

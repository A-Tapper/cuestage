import { lazy, Suspense, useCallback, useEffect, useState, useRef } from "react";
import { Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { api, defaults, message, TeamContext, type Session, type TeamUser, type Catalog } from "./api";
const Welcome = lazy(() => import("./Welcome").then((m) => ({ default: m.Welcome })));

export function TeamGate() {
  const [session, setSession] = useState<Session>();
  const [catalog, setCatalog] = useState<Catalog>(defaults);
  const [error, setError] = useState("");
  const location = useLocation();
  const navigate = useNavigate();
  const sequence = useRef(0);
  const [initialToken, setToken] = useState(() => {
    const fragment = new URLSearchParams(window.location.hash.slice(1));
    return { invite: fragment.get("invite") || "", bootstrap: fragment.get("bootstrap") || "" };
  });
  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const next = await api<Session>("/api/auth/session");
      if (id !== sequence.current) return;
      if (next.user?.onboarding.complete) {
        const packs = await api<Catalog>("/api/design-packs");
        if (id !== sequence.current) return;
        setCatalog(packs);
      } else setCatalog(defaults);
      setError("");
      setSession(next);
    } catch (e) {
      if (id === sequence.current && !session?.user) setError(message(e));
    }
  }, [session?.user?.login]);
  const reloadCatalog = useCallback(async () => setCatalog(await api<Catalog>("/api/design-packs")), []);
  const logout = useCallback(async () => {
    await api("/api/auth/logout", "POST", {});
    sequence.current++;
    setToken({ invite: "", bootstrap: "" });
    setCatalog(defaults);
    setSession({ teamMode: true, bootstrapAvailable: false, user: null });
    navigate("/", { replace: true });
  }, [navigate]);

  useEffect(() => {
    if (
      session?.user &&
      !initialToken.invite &&
      (location.hash.startsWith("#invite=") || location.hash.startsWith("#bootstrap="))
    ) {
      navigate(location.pathname + location.search, { replace: true });
    }
  }, [location.hash, initialToken.invite, session?.user?.login]);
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
  const updateUser = async (user: TeamUser) => {
    sequence.current++;
    setToken({ invite: "", bootstrap: "" });
    if (user.onboarding.complete) await reloadCatalog();
    setSession({ teamMode: true, user, bootstrapAvailable: false });
  };
  if (error)
    return (
      <main role="alert">
        {error} <button onClick={() => void refresh()}>Повторить</button>
      </main>
    );
  if (!session) return <main role="status">Открываем CueStage…</main>;
  const { teamMode, user } = session;
  const replay = location.pathname === "/demo" && !!user?.onboarding.complete;
  const welcome = teamMode && (!user?.onboarding.complete || replay || !!initialToken.invite);
  const denied = location.pathname === "/admin" && user?.role !== "admin";
  return (
    <TeamContext.Provider value={{ user, teamMode, catalog, refresh, reloadCatalog, logout }}>
      <Suspense fallback={<main role="status">Открываем CueStage…</main>}>
        {welcome ? (
          <Welcome
            session={session}
            invite={initialToken.invite}
            bootstrap={initialToken.bootstrap}
            onUser={updateUser}
            replay={replay}
            onFinish={() => navigate("/", { replace: true })}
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

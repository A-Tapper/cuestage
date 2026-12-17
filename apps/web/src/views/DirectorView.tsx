import {useTeam} from "../team/api";
import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router-dom";
import { getSlideMaxStep, type CurtainEffect, type FloorControlMode, type Slide } from "@annual/shared";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Lock,
  Monitor,
  PencilLine,
  Radio,
  ScrollText,
  ShieldAlert,
  Sparkles,
  Type,
  Users
} from "lucide-react";
import { connectPresentationSocket, getSocket } from "../app/socketClient";
import { StageCanvas } from "../design-system/StageCanvas";
import { QaDirectorControls } from "../interactive/modules/qa/QaDirectorControls";
import { QaStageOverlay } from "../interactive/modules/qa/QaStageOverlay";
import { ReactionsDirectorToggle } from "../interactive/modules/reactions/ReactionsDirectorToggle";
import { ReactionsOverlay } from "../interactive/modules/reactions/ReactionsOverlay";
import { renderDirectorInteractiveControls } from "../interactive/registry";
import { SlideRenderer } from "../slides/SlideRenderer";
import { loadDeckConfig, usePresentationStore } from "../store/presentationStore";

const DIRECTOR_PIN_STORAGE = "annual_director_pin";

function slideLabel(slide: Slide): string {
  if (slide.layout === "chapter") return slide.data.milestone || "Титул главы";
  if (slide.layout === "quote") return `«${slide.data.quote.slice(0, 30)}…»`;
  if ("headline" in slide.data && slide.data.headline) return slide.data.headline;
  return slide.id;
}

export function DirectorView() {
  const { deckId } = useParams<{ deckId?: string }>();
  const [searchParams] = useSearchParams();
  const directorKey = searchParams.get("key")?.trim() || "";
  const { user } = useTeam();
  const studioLogin = user?.login ?? (() => {
    try {
      return localStorage.getItem("annual_user_login")?.trim() || "";
    } catch {
      return "";
    }
  })();

  const deck = usePresentationStore((s) => s.deck);
  const snapshot = usePresentationStore((s) => s.snapshot);
  const connected = usePresentationStore((s) => s.connected);
  const connectionError = usePresentationStore((s) => s.connectionError);
  const lastNotice = usePresentationStore((s) => s.lastNotice);

  const [pinInput, setPinInput] = useState("");
  const [savedPin, setSavedPin] = useState<string>(() => {
    try {
      return sessionStorage.getItem(DIRECTOR_PIN_STORAGE) || "";
    } catch {
      return "";
    }
  });
  const [showZoomSafe, setShowZoomSafe] = useState(false);
  const [curtainTitle, setCurtainTitle] = useState("");
  const [curtainSubtitle, setCurtainSubtitle] = useState("");
  const [curtainSavedMsg, setCurtainSavedMsg] = useState<string | null>(null);
  const [notesLarge, setNotesLarge] = useState(false);

  const canAutoConnect = Boolean(directorKey || studioLogin);

  useEffect(() => {
    if (!deckId) return;
    loadDeckConfig(deckId).catch(() => {});
  }, [deckId]);

  useEffect(() => {
    if (!connected) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.code === "ArrowRight" || e.code === "Space" || e.code === "PageDown") {
        e.preventDefault();
        getSocket()?.emit("step:next");
      } else if (e.code === "ArrowLeft" || e.code === "PageUp") {
        e.preventDefault();
        getSocket()?.emit("step:prev");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [connected]);

  useEffect(() => {
    if (deck?.curtain) {
      setCurtainTitle(deck.curtain.title);
      setCurtainSubtitle(deck.curtain.subtitle);
    }
  }, [deck?.curtain.title, deck?.curtain.subtitle]);

  useEffect(() => {
    if (!deckId || (!savedPin && !canAutoConnect)) return;
    const disconnect = connectPresentationSocket({
      role: "director",
      deckId,
      pin: savedPin || undefined,
      directorKey: directorKey || undefined,
      login: studioLogin || undefined
    });
    return disconnect;
  }, [deckId, savedPin, canAutoConnect, directorKey, studioLogin]);

  if (!deckId) {
    return <Navigate to="/studio" replace />;
  }

  const submitPin = (e: FormEvent) => {
    e.preventDefault();
    const clean = pinInput.trim();
    if (!clean) return;
    try {
      sessionStorage.setItem(DIRECTOR_PIN_STORAGE, clean);
    } catch {
      // ignore
    }
    setSavedPin(clean);
  };

  if ((!savedPin && !canAutoConnect) || (connectionError && !connected)) {
    return (
      <div className="min-h-screen aurora-bg text-slate-50 flex items-center justify-center p-6">
        <form onSubmit={submitPin} className="aurora-card p-6 w-full max-w-sm space-y-4">
          <div className="flex items-center gap-2.5 text-amber-300">
            <Lock className="w-5 h-5" />
            <h1 className="text-lg font-bold text-white">Пульт режиссёра</h1>
          </div>
          <p className="text-xs text-slate-300">
            Введите PIN-код ведущего для управления эфиром, спикерами и интерактивами (по умолчанию: <code className="text-amber-300 font-bold">2026</code>).
          </p>
          {connectionError && (
            <div className="p-2.5 rounded-lg bg-rose-500/20 border border-rose-400/40 text-xs text-rose-200">
              {connectionError}
            </div>
          )}
          <input
            type="password"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="PIN-код"
            autoFocus
            className="w-full rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
          />
          <button
            type="submit"
            className="w-full py-2.5 rounded-xl text-sm font-bold aurora-accent-gradient text-slate-950 transition hover:opacity-95"
          >
            Войти в консоль
          </button>
        </form>
      </div>
    );
  }

  if (!deck || !snapshot) {
    return (
      <div className="min-h-screen aurora-bg flex items-center justify-center text-slate-300 text-sm">
        Загрузка консоли режиссёра...
      </div>
    );
  }

  const currentSlide = deck.slides[snapshot.currentSlideIndex];
  const nextSlide = deck.slides[snapshot.currentSlideIndex + 1];
  const currentProduct = currentSlide?.productId
    ? deck.products.find((p) => p.id === currentSlide.productId)
    : undefined;
  const connectedIds = new Set(snapshot.connectedSpeakers.map((s) => s.speakerId));
  const featuredQuestion = snapshot.interactive.featuredQaId
    ? snapshot.interactive.qa.find((q) => q.id === snapshot.interactive.featuredQaId && !q.hidden)
    : undefined;

  const setFloorMode = (mode: FloorControlMode) => {
    getSocket()?.emit("floor:setMode", { mode });
  };

  const saveCurtainText = async () => {
    setCurtainSavedMsg(null);
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (savedPin) headers["x-director-pin"] = savedPin;
    if (directorKey) headers["x-director-key"] = directorKey;
    if (studioLogin) headers["x-user-login"] = studioLogin;

    const res = await fetch(`/api/decks/${encodeURIComponent(deckId)}/curtain`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ title: curtainTitle, subtitle: curtainSubtitle })
    });
    if (res.ok) {
      setCurtainSavedMsg("Обновлено");
      window.setTimeout(() => setCurtainSavedMsg(null), 2000);
    }
  };

  return (
    <div className="min-h-screen aurora-bg text-slate-50 p-4 space-y-4">
      {/* Top Bar */}
      <header className="aurora-card px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="aurora-pill px-3 py-1 text-xs font-bold uppercase tracking-wider">
            Director Console
          </span>
          <h1 className="text-base font-bold text-white">{deck.title}</h1>
          <span
            className={`text-xs px-2.5 py-0.5 rounded-full border ${
              connected
                ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-300"
                : "bg-rose-500/15 border-rose-400/40 text-rose-300"
            }`}
          >
            {connected ? "● Live" : "○ Офлайн"}
          </span>
          <span className="text-xs text-slate-300">
            Зрителей: <strong className="text-white tabular">{snapshot.audienceCount}</strong> · Спикеров онлайн:{" "}
            <strong className="text-white tabular">{snapshot.connectedSpeakers.length}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={`/studio/${deckId}`}
            className="px-3 py-1.5 rounded-lg text-xs font-bold reflect-btn-primary inline-flex items-center gap-1.5"
          >
            <PencilLine className="w-3.5 h-3.5" />
            Конструктор презентаций
          </Link>
          <a
            href={`/stage/${encodeURIComponent(deckId)}`}
            target="_blank"
            rel="noreferrer"
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 inline-flex items-center gap-1.5"
          >
            <Monitor className="w-3.5 h-3.5 text-violet-300" />
            Экран
          </a>
          <button
            type="button"
            onClick={() => setShowZoomSafe((v) => !v)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1.5 transition ${
              showZoomSafe
                ? "bg-amber-500/20 border-amber-400 text-amber-200"
                : "bg-white/5 border-white/15 text-slate-200"
            }`}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            Зона Zoom
          </button>
          <a
            href={`/api/decks/${encodeURIComponent(deckId)}/export/csv`}
            download
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            CSV
          </a>
          <a
            href={`/api/decks/${encodeURIComponent(deckId)}/export/json`}
            download
            className="px-3 py-1.5 rounded-lg text-xs font-medium border border-white/15 bg-white/5 text-slate-200 hover:bg-white/10 inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            JSON
          </a>
        </div>
      </header>

      {lastNotice && (
        <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/50 text-xs text-rose-200">
          {lastNotice.message}
        </div>
      )}

      {/* 3-Column Mission Control */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT: Slide Deck Navigator */}
        <aside className="lg:col-span-3 aurora-card p-3.5 space-y-2 max-h-[82vh] overflow-y-auto">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-300 px-1">
            Сценарий и слайды ({deck.slides.length})
          </div>
          <div className="space-y-3">
            {(() => {
              const generalEntries = deck.slides
                .map((s, idx) => ({ s, idx }))
                .filter((e) => e.s.productId === null);

              const renderSlideButton = (s: Slide, idx: number) => {
                const active = idx === snapshot.currentSlideIndex;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => getSocket()?.emit("slide:goto", { slideIndex: idx })}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition flex items-start gap-2 ${
                      active
                        ? "bg-amber-500/18 border-amber-400 text-white"
                        : "bg-white/4 border-transparent hover:bg-white/8 text-slate-300"
                    }`}
                  >
                    <span className="text-[11px] font-mono tabular text-amber-300 mt-0.5 shrink-0">
                      {String(idx + 1).padStart(2, "0")}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold truncate">{slideLabel(s)}</div>
                      <div className="text-[10px] text-slate-400 uppercase">{s.layout}</div>
                    </div>
                  </button>
                );
              };

              return (
                <>
                  {generalEntries.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold px-1">
                        Общие слайды
                      </div>
                      <div className="pl-2 border-l border-white/15 space-y-1">
                        {generalEntries.map(({ s, idx }) => renderSlideButton(s, idx))}
                      </div>
                    </div>
                  )}

                  {deck.products.map((prod) => {
                    const entries = deck.slides
                      .map((s, idx) => ({ s, idx }))
                      .filter((e) => e.s.productId === prod.id);
                    if (entries.length === 0) return null;
                    return (
                      <div key={prod.id} className="space-y-1">
                        <div className="text-[11px] font-bold text-amber-200 px-1 truncate flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: prod.accentOverride || prod.theme.accent }}
                          />
                          <span className="truncate">
                            {prod.code} · {prod.name}
                          </span>
                        </div>
                        <div
                          className="pl-2 border-l-2 space-y-1"
                          style={{ borderLeftColor: prod.accentOverride || prod.theme.accent }}
                        >
                          {entries.map(({ s, idx }) => renderSlideButton(s, idx))}
                        </div>
                      </div>
                    );
                  })}
                </>
              );
            })()}
          </div>
        </aside>

        {/* CENTER: Curtain Control + Live Stage Monitor + Floor Control */}
        <section className="lg:col-span-5 space-y-4">
          {/* Curtain Control Card */}
          <div className="aurora-card p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
                <Sparkles className="w-4 h-4" />
                <span>Шторки (первый экран)</span>
              </div>
              <button
                type="button"
                onClick={() => getSocket()?.emit("curtain:setOpen", { open: !snapshot.curtainOpen })}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition ${
                  snapshot.curtainOpen
                    ? "bg-white/10 border border-white/20 text-white hover:bg-white/15"
                    : "aurora-accent-gradient text-slate-950 shadow-lg"
                }`}
              >
                {snapshot.curtainOpen ? "Закрыть шторки" : "Раздвинуть шторки"}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ["spotlights", "Прожекторы"],
                  ["aurora", "Северное сияние"],
                  ["starlight", "Звёздный зал"],
                  ["prism", "Световые лучи"]
                ] as [CurtainEffect, string][]
              ).map(([eff, label]) => (
                <button
                  key={eff}
                  type="button"
                  onClick={() => getSocket()?.emit("curtain:setEffect", { effect: eff })}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition ${
                    snapshot.curtainEffect === eff
                      ? "bg-amber-500/20 border-amber-400 text-amber-200 font-semibold"
                      : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-12 gap-2">
              <input
                type="text"
                value={curtainTitle}
                onChange={(e) => setCurtainTitle(e.target.value)}
                placeholder="Заголовок на шторках"
                className="col-span-5 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <input
                type="text"
                value={curtainSubtitle}
                onChange={(e) => setCurtainSubtitle(e.target.value)}
                placeholder="Подзаголовок"
                className="col-span-5 rounded-lg bg-white/5 border border-white/15 px-2.5 py-1 text-xs text-white focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={saveCurtainText}
                className="col-span-2 rounded-lg bg-white/10 hover:bg-white/15 text-[11px] font-semibold text-white transition"
              >
                {curtainSavedMsg || "Ок"}
              </button>
            </div>
          </div>

          <div className="aurora-card overflow-hidden relative">
            <StageCanvas
              deck={deck}
              snapshot={snapshot}
              showZoomSafe={showZoomSafe}
              qaOverlay={
                featuredQuestion ? (
                  <QaStageOverlay question={featuredQuestion} products={deck.products} />
                ) : undefined
              }
            >
              <SlideRenderer deck={deck} snapshot={snapshot} />
              <ReactionsOverlay />
            </StageCanvas>
          </div>

          <div className="aurora-card p-3.5 flex items-center justify-between gap-3">
            <button
              type="button"
              disabled={snapshot.currentSlideIndex === 0 && snapshot.currentStepIndex === 0}
              onClick={() => getSocket()?.emit("step:prev")}
              className="px-4 py-2 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 disabled:opacity-35 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ChevronLeft className="w-4 h-4" /> Назад
            </button>
            <div className="text-center">
              <div className="text-xs tabular text-slate-300">
                Слайд <strong className="text-white">{snapshot.currentSlideIndex + 1}</strong> из {deck.slides.length}
              </div>
              {getSlideMaxStep(currentSlide) > 0 && (
                <div className="text-[11px] text-amber-300 tabular">
                  Шаг {snapshot.currentStepIndex} из {getSlideMaxStep(currentSlide)}
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={
                snapshot.currentSlideIndex >= deck.slides.length - 1 &&
                snapshot.currentStepIndex >= getSlideMaxStep(currentSlide)
              }
              onClick={() => getSocket()?.emit("step:next")}
              className="px-4 py-2 rounded-xl aurora-accent-gradient text-slate-950 disabled:opacity-35 text-xs font-bold inline-flex items-center gap-1.5"
            >
              {getSlideMaxStep(currentSlide) > 0 &&
              snapshot.currentStepIndex < getSlideMaxStep(currentSlide)
                ? "Следующий шаг"
                : "Следующий слайд"}{" "}
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Teleprompter (Суфлёр) */}
          <div className="aurora-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ScrollText className="w-4 h-4 text-amber-300 shrink-0" />
                <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                  Суфлёр
                </span>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/8 border border-white/10 text-slate-200 truncate">
                  {currentProduct ? `${currentProduct.code} · ${currentProduct.name}` : "Общий слайд"}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[10px] text-slate-400 hidden sm:inline">← / → / Пробел</span>
                <button
                  type="button"
                  onClick={() => setNotesLarge((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white px-2 py-1 rounded-lg bg-white/5 border border-white/10"
                >
                  <Type className="w-3.5 h-3.5" />
                  {notesLarge ? "Обычный" : "Крупнее"}
                </button>
              </div>
            </div>

            {currentSlide?.speakerNotes?.trim() ? (
              <p
                className={`text-slate-100 whitespace-pre-wrap leading-relaxed ${
                  notesLarge ? "text-lg" : "text-sm"
                }`}
              >
                {currentSlide.speakerNotes}
              </p>
            ) : (
              <p className="text-xs italic text-slate-400">
                Для этого слайда заметки суфлёра не заполнены.
              </p>
            )}

            <div className="pt-2.5 border-t border-white/10 space-y-1">
              {nextSlide ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="uppercase tracking-wider font-semibold text-slate-400">
                      Далее:
                    </span>
                    <span className="font-bold text-white truncate">{slideLabel(nextSlide)}</span>
                  </div>
                  {nextSlide.speakerNotes?.trim() && (
                    <p className="text-xs text-slate-300 line-clamp-2">{nextSlide.speakerNotes}</p>
                  )}
                </>
              ) : (
                <div className="text-xs text-slate-400">Это заключительный слайд презентации.</div>
              )}
            </div>
          </div>

          {/* Floor Control & 12 Speakers Roster */}
          <div className="aurora-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-300">
                <Users className="w-4 h-4" />
                <span>Управление пультом (Floor Control)</span>
              </div>
              <div className="flex items-center gap-1 bg-white/5 p-1 rounded-lg border border-white/10">
                {(
                  [
                    ["auto", "Авто по продукту"],
                    ["manual", "Ручной"],
                    ["open", "Открыт всем"]
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setFloorMode(mode)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                      snapshot.floorMode === mode
                        ? "aurora-accent-gradient text-slate-950 font-bold"
                        : "text-slate-300 hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[260px] overflow-y-auto pr-1">
              {deck.speakers.map((sp) => {
                const isOnline = connectedIds.has(sp.id);
                const hasFloor = snapshot.activeSpeakerIds.includes(sp.id);
                return (
                  <div
                    key={sp.id}
                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                      hasFloor
                        ? "bg-emerald-500/15 border-emerald-400/50"
                        : "aurora-card-subtle"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            isOnline ? "bg-emerald-400" : "bg-slate-600"
                          }`}
                        />
                        <span className="text-xs font-semibold text-white truncate">{sp.name}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 truncate pl-3.5">{sp.role}</div>
                    </div>

                    <button
                      type="button"
                      onClick={() => getSocket()?.emit("floor:assignSpeaker", { speakerId: sp.id })}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold border shrink-0 transition inline-flex items-center gap-1 ${
                        hasFloor
                          ? "bg-emerald-400 text-slate-950 border-emerald-300"
                          : "bg-white/5 border-white/15 text-slate-200 hover:bg-white/15"
                      }`}
                    >
                      <Radio className="w-3 h-3" />
                      {hasFloor ? "В эфире" : "Дать пульт"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* RIGHT: Interactive Engine + Q&A Moderation */}
        <aside className="lg:col-span-4 aurora-card p-4 space-y-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
            Интерактивные модули
          </div>

          <ReactionsDirectorToggle enabled={snapshot.interactive.reactionsEnabled} />

          {renderDirectorInteractiveControls(currentSlide, deck, snapshot.interactive)}

          <div className="pt-2 border-t border-white/10">
            <QaDirectorControls questions={snapshot.interactive.qa} products={deck.products} />
          </div>
        </aside>
      </div>
    </div>
  );
}

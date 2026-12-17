import { useEffect, useRef, useState } from "react";
import { Navigate, useParams } from "react-router-dom";
import { Clock, Keyboard, Maximize2, Minimize2, ShieldAlert } from "lucide-react";
import { connectPresentationSocket, getSocket } from "../app/socketClient";
import { StageCanvas } from "../design-system/StageCanvas";
import { QaStageOverlay } from "../interactive/modules/qa/QaStageOverlay";
import { ReactionsOverlay } from "../interactive/modules/reactions/ReactionsOverlay";
import { AssetPreloader } from "../slides/AssetPreloader";
import { SlideRenderer } from "../slides/SlideRenderer";
import { loadDeckConfig, usePresentationStore } from "../store/presentationStore";

const DIRECTOR_PIN_STORAGE = "annual_director_pin";

export function StageView() {
  const { deckId } = useParams<{ deckId?: string }>();
  const deck = usePresentationStore((s) => s.deck);
  const snapshot = usePresentationStore((s) => s.snapshot);
  const connected = usePresentationStore((s) => s.connected);

  const [showZoomSafe, setShowZoomSafe] = useState(false);
  const [showTimer, setShowTimer] = useState(false);
  const [failsafeEnabled, setFailsafeEnabled] = useState(false);
  const [cursorIdle, setCursorIdle] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [slotRemainingSec, setSlotRemainingSec] = useState(480);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!deckId) return;
    loadDeckConfig(deckId).catch(() => {});
  }, [deckId]);

  useEffect(() => {
    if (!deckId) return;
    let savedPin: string | undefined;
    if (failsafeEnabled) {
      try {
        savedPin = sessionStorage.getItem(DIRECTOR_PIN_STORAGE) || undefined;
      } catch {
        savedPin = undefined;
      }
      if (!savedPin) {
        const entered = window.prompt("Введите PIN режиссёра для локального управления с клавиатуры (по умолчанию 2026):");
        if (entered) {
          savedPin = entered.trim();
          try {
            sessionStorage.setItem(DIRECTOR_PIN_STORAGE, savedPin);
          } catch {
            // ignore
          }
        } else {
          setFailsafeEnabled(false);
          return;
        }
      }
    }
    const disconnect = connectPresentationSocket({ role: "stage", deckId, pin: savedPin });
    return disconnect;
  }, [deckId, failsafeEnabled]);

  if (!deckId) {
    return <Navigate to="/studio" replace />;
  }

  const currentSlide = deck && snapshot ? deck.slides[snapshot.currentSlideIndex] : undefined;
  const currentProductId = currentSlide?.productId ?? null;
  const currentProduct = currentProductId && deck
    ? deck.products.find((p) => p.id === currentProductId)
    : undefined;
  const slotTotalSec = currentProduct?.slotDurationSec ?? 480;

  useEffect(() => {
    setSlotRemainingSec(slotTotalSec);
  }, [currentProductId, slotTotalSec]);

  useEffect(() => {
    if (!showTimer) return;
    const id = window.setInterval(() => setSlotRemainingSec((s) => s - 1), 1000);
    return () => window.clearInterval(id);
  }, [showTimer]);

  useEffect(() => {
    let timer: number | null = null;
    const wake = () => {
      setCursorIdle(false);
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => setCursorIdle(true), 2800);
    };
    wake();
    window.addEventListener("mousemove", wake);
    return () => {
      window.removeEventListener("mousemove", wake);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "z" || e.key === "Z" || e.key === "я" || e.key === "Я") {
        setShowZoomSafe((v) => !v);
      } else if (e.key === "f" || e.key === "F" || e.key === "а" || e.key === "А") {
        toggleFullscreen();
      } else if (e.key === "t" || e.key === "T" || e.key === "е" || e.key === "Е") {
        setShowTimer((v) => !v);
      } else if (failsafeEnabled) {
        if (e.key === "ArrowRight" || e.key === " ") {
          e.preventDefault();
          getSocket()?.emit("step:next");
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          getSocket()?.emit("step:prev");
        }
      }
    };
    document.addEventListener("fullscreenchange", onFs);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", onFs);
      window.removeEventListener("keydown", onKey);
    };
  }, [failsafeEnabled]);

  if (!deck || !snapshot) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center text-slate-300 text-sm">
        Подключение экрана показа к эфиру...
      </div>
    );
  }

  const featuredQuestion = snapshot.interactive.featuredQaId
    ? snapshot.interactive.qa.find((q) => q.id === snapshot.interactive.featuredQaId && !q.hidden)
    : undefined;

  return (
    <div
      ref={containerRef}
      className={`min-h-screen w-full bg-black flex items-center justify-center relative overflow-hidden ${
        cursorIdle ? "cursor-none" : ""
      }`}
    >
      <div className="w-full max-w-[177.78vh] mx-auto relative">
        <StageCanvas
          deck={deck}
          snapshot={snapshot}
          showZoomSafe={showZoomSafe}
          slotRemainingSec={showTimer ? slotRemainingSec : null}
          qaOverlay={
            featuredQuestion ? (
              <QaStageOverlay question={featuredQuestion} products={deck.products} />
            ) : undefined
          }
        >
          <SlideRenderer deck={deck} snapshot={snapshot} />
          <ReactionsOverlay />
        </StageCanvas>
        <AssetPreloader slides={deck.slides} currentIndex={snapshot.currentSlideIndex} />
      </div>

      {/* Discrete hover controls for Zoom operator */}
      <div
        className={`fixed bottom-4 left-4 z-50 flex flex-wrap items-center gap-2 transition-opacity duration-300 ${
          cursorIdle ? "opacity-0 pointer-events-none" : "opacity-90 hover:opacity-100"
        }`}
      >
        <span
          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border backdrop-blur-md ${
            connected
              ? "bg-black/75 border-emerald-500/40 text-emerald-300"
              : "bg-black/75 border-rose-500/40 text-rose-300"
          }`}
        >
          {connected ? "● Эфир подключён" : "○ Переподключение..."}
        </span>

        <button
          type="button"
          onClick={() => setShowZoomSafe((v) => !v)}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border backdrop-blur-md inline-flex items-center gap-1.5 transition ${
            showZoomSafe
              ? "bg-amber-500/25 border-amber-400 text-amber-200"
              : "bg-black/75 border-white/15 text-slate-200 hover:bg-white/10"
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5" />
          Zoom Safe Area (Z)
        </button>

        <button
          type="button"
          onClick={() => setShowTimer((v) => !v)}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border backdrop-blur-md inline-flex items-center gap-1.5 transition ${
            showTimer
              ? "bg-amber-500/25 border-amber-400 text-amber-200"
              : "bg-black/75 border-white/15 text-slate-200 hover:bg-white/10"
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          Таймер (T)
        </button>

        <button
          type="button"
          onClick={() => setFailsafeEnabled((v) => !v)}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border backdrop-blur-md inline-flex items-center gap-1.5 transition ${
            failsafeEnabled
              ? "bg-emerald-500/25 border-emerald-400 text-emerald-200"
              : "bg-black/75 border-white/15 text-slate-200 hover:bg-white/10"
          }`}
        >
          <Keyboard className="w-3.5 h-3.5" />
          {failsafeEnabled ? "Клавиатура активна" : "Резерв с клавиатуры"}
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          className="px-3 py-1.5 rounded-lg text-xs font-medium border border-white/15 bg-black/75 text-slate-200 hover:bg-white/10 backdrop-blur-md inline-flex items-center gap-1.5 transition"
        >
          {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          {isFullscreen ? "Выйти (F)" : "Полный экран (F)"}
        </button>
      </div>
    </div>
  );
}

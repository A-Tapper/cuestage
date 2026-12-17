import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { getSlideMaxStep } from "@annual/shared";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Lock,
  MessageSquareQuote,
  Monitor,
  Pause,
  PencilLine,
  Play,
  Radio,
  RotateCcw,
  Type,
  Users
} from "lucide-react";
import { connectPresentationSocket, getSocket } from "../app/socketClient";
import { StageCanvas } from "../design-system/StageCanvas";
import { QaStageOverlay } from "../interactive/modules/qa/QaStageOverlay";
import { ReactionsOverlay } from "../interactive/modules/reactions/ReactionsOverlay";
import { SlideRenderer } from "../slides/SlideRenderer";
import { loadDeckConfig, usePresentationStore } from "../store/presentationStore";

export function SpeakerRemoteView() {
  const { token } = useParams<{ token: string }>();
  const deck = usePresentationStore((s) => s.deck);
  const snapshot = usePresentationStore((s) => s.snapshot);
  const connected = usePresentationStore((s) => s.connected);
  const connectionError = usePresentationStore((s) => s.connectionError);
  const lastNotice = usePresentationStore((s) => s.lastNotice);

  const [notesLarge, setNotesLarge] = useState(false);
  const [timerRunning, setTimerRunning] = useState(true);
  const [remainingSec, setRemainingSec] = useState(480);

  useEffect(() => {
    loadDeckConfig().catch(() => {});
    if (!token) return;
    const disconnect = connectPresentationSocket({ role: "speaker", token });
    return disconnect;
  }, [token]);

  const speaker = deck?.speakers.find((s) => s.token === token);
  const currentSlide = deck && snapshot ? deck.slides[snapshot.currentSlideIndex] : undefined;
  const currentProductId = currentSlide?.productId ?? null;
  const currentProduct =
    currentProductId && deck ? deck.products.find((p) => p.id === currentProductId) : undefined;
  const slotTotalSec = currentProduct?.slotDurationSec ?? 480;

  useEffect(() => {
    setRemainingSec(slotTotalSec);
  }, [currentProductId, slotTotalSec]);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => setRemainingSec((s) => s - 1), 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const hasFloor = Boolean(speaker && snapshot && snapshot.activeSpeakerIds.includes(speaker.id));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!hasFloor) return;
      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        getSocket()?.emit("step:next");
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        getSocket()?.emit("step:prev");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasFloor]);

  if (connectionError) {
    return (
      <div className="min-h-screen aurora-bg flex items-center justify-center p-6">
        <div className="aurora-card p-6 max-w-md text-center space-y-2">
          <h1 className="text-lg font-bold text-rose-300">Доступ ограничен</h1>
          <p className="text-sm text-slate-300">{connectionError}</p>
        </div>
      </div>
    );
  }

  if (!deck || !snapshot || !speaker || !currentSlide) {
    return (
      <div className="min-h-screen aurora-bg flex items-center justify-center text-slate-300 text-sm">
        Подключение пульта спикера...
      </div>
    );
  }

  const nextSlide = deck.slides[snapshot.currentSlideIndex + 1];
  const activeSpeakers = deck.speakers.filter((s) => snapshot.activeSpeakerIds.includes(s.id));
  const maxStep = getSlideMaxStep(currentSlide);

  const featuredQuestion = snapshot.interactive.featuredQaId
    ? snapshot.interactive.qa.find((q) => q.id === snapshot.interactive.featuredQaId && !q.hidden)
    : undefined;
  const featuredProduct = featuredQuestion?.productId
    ? deck.products.find((p) => p.id === featuredQuestion.productId)
    : undefined;

  const absSec = Math.abs(remainingSec);
  const mins = String(Math.floor(absSec / 60)).padStart(2, "0");
  const secs = String(absSec % 60).padStart(2, "0");
  const timerStr = `${remainingSec < 0 ? "-" : ""}${mins}:${secs}`;

  const interactivePoll =
    currentSlide.layout === "interactive" && currentSlide.data.interactiveType === "poll"
      ? snapshot.interactive.polls[currentSlide.data.interactiveId]
      : null;

  const interactiveQuiz =
    currentSlide.layout === "interactive" && currentSlide.data.interactiveType === "quiz"
      ? snapshot.interactive.quizzes[currentSlide.data.interactiveId]
      : null;

  const isAtStart = snapshot.currentSlideIndex === 0 && snapshot.currentStepIndex === 0;
  const isAtEnd =
    snapshot.currentSlideIndex >= deck.slides.length - 1 && snapshot.currentStepIndex >= maxStep;

  return (
    <div className="min-h-screen aurora-bg text-slate-50 p-4 sm:p-5">
      <div className="max-w-[1360px] mx-auto space-y-4">
        {/* Top Bar */}
        <header className="aurora-card p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full aurora-accent-gradient flex items-center justify-center text-sm font-extrabold text-slate-950 shrink-0">
              {speaker.initials}
            </div>
            <div>
              <div className="text-sm font-bold text-white">{speaker.name}</div>
              <div className="text-xs text-slate-400">{speaker.role}</div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-white/5 border border-white/10 rounded-xl p-1">
              <Link
                to={`/speaker/${token}/studio`}
                className="px-2.5 py-1 rounded-lg text-xs font-medium text-slate-300 hover:text-white inline-flex items-center gap-1"
              >
                <PencilLine className="w-3.5 h-3.5" /> Конструктор
              </Link>
              <span className="px-2.5 py-1 rounded-lg text-xs font-bold aurora-accent-gradient text-slate-950">
                Пульт
              </span>
            </div>

            <div
              className={`aurora-card-subtle px-2.5 py-1.5 flex items-center gap-1.5 text-xs font-mono font-bold tabular ${
                remainingSec < 0
                  ? "text-rose-300 border-rose-400/50"
                  : remainingSec < 120
                    ? "text-amber-300 border-amber-400/50"
                    : "text-slate-100"
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{timerStr}</span>
              <button
                type="button"
                onClick={() => setTimerRunning((v) => !v)}
                className="p-0.5 text-slate-300 hover:text-white"
                title={timerRunning ? "Пауза" : "Старт"}
              >
                {timerRunning ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </button>
              <button
                type="button"
                onClick={() => setRemainingSec(slotTotalSec)}
                className="p-0.5 text-slate-400 hover:text-white"
                title="Сбросить таймер"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            </div>

            <span
              className={`text-xs px-2.5 py-1.5 rounded-lg border ${
                connected
                  ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-300"
                  : "bg-rose-500/15 border-rose-400/40 text-rose-300"
              }`}
            >
              {connected ? "● Онлайн" : "○ Офлайн"}
            </span>
          </div>
        </header>

        {lastNotice && (
          <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/50 text-xs text-rose-200">
            {lastNotice.message}
          </div>
        )}

        {/* Main 2-Column Cockpit */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT: Large Live Zoom Screen Mirror + Controls */}
          <section className="lg:col-span-8 space-y-3.5">
            <div className="aurora-card overflow-hidden">
              <div className="px-4 py-2.5 border-b border-white/10 flex flex-wrap items-center justify-between gap-2 bg-white/[0.02]">
                <div className="flex items-center gap-2.5">
                  <Monitor className="w-4 h-4 text-amber-300" />
                  <span className="text-xs font-bold uppercase tracking-wider text-white">
                    Сейчас на экране в Zoom
                  </span>
                  <span
                    className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${
                      snapshot.curtainOpen
                        ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/35"
                        : "bg-amber-500/20 text-amber-200 border border-amber-400/35"
                    }`}
                  >
                    {snapshot.curtainOpen ? "LIVE · Эфир открыт" : "Шторки закрыты"}
                  </span>
                  {featuredQuestion && (
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-bold">
                      На экране вопрос Q&A
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-300">
                  <span className="inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-amber-300" />
                    Зрителей: <strong className="text-white tabular">{snapshot.audienceCount}</strong>
                  </span>
                  <span className="font-mono tabular text-slate-400">
                    {snapshot.currentSlideIndex + 1} / {deck.slides.length}
                  </span>
                </div>
              </div>

              <StageCanvas
                deck={deck}
                snapshot={snapshot}
                enableCurtain={true}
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

            {/* Tactile Step / Slide Prev & Next Controls */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={!hasFloor || isAtStart}
                onClick={() => getSocket()?.emit("step:prev")}
                className="h-16 rounded-2xl border border-white/15 bg-white/8 hover:bg-white/15 active:scale-[0.98] disabled:opacity-35 flex items-center justify-center gap-2 text-base font-bold text-white transition"
              >
                <ChevronLeft className="w-5 h-5" />
                Назад
              </button>
              <button
                type="button"
                disabled={!hasFloor || isAtEnd}
                onClick={() => getSocket()?.emit("step:next")}
                className="h-16 rounded-2xl aurora-accent-gradient active:scale-[0.98] disabled:opacity-35 flex items-center justify-center gap-2 text-base font-extrabold text-slate-950 shadow-lg transition"
              >
                {maxStep > 0 && snapshot.currentStepIndex < maxStep
                  ? `Следующий шаг (${snapshot.currentStepIndex + 1}/${maxStep})`
                  : "Следующий слайд"}
                <ChevronRight className="w-5 h-5" />
              </button>
            </div>

            {hasFloor && interactivePoll && (
              <div className="aurora-card p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-amber-300 uppercase">
                    Опрос на этом слайде
                  </div>
                  <div className="text-xs text-slate-300 mt-0.5">
                    Ответов получено: {interactivePoll.totalVotes}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      getSocket()?.emit("poll:setPhase", { pollId: interactivePoll.id, phase: "open" })
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/25 border border-emerald-400 text-emerald-200 inline-flex items-center gap-1"
                  >
                    <Play className="w-3.5 h-3.5" /> Открыть опрос
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      getSocket()?.emit("poll:setPhase", {
                        pollId: interactivePoll.id,
                        phase: "revealed"
                      })
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/10 border border-white/15 text-white"
                  >
                    Показать итоги
                  </button>
                </div>
              </div>
            )}

            {hasFloor && interactiveQuiz && (
              <div className="aurora-card p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-semibold text-amber-300 uppercase">
                    Викторина на этом слайде
                  </div>
                  <div className="text-xs text-slate-300 mt-0.5">
                    Ответили: {interactiveQuiz.totalAnswers}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      getSocket()?.emit("quiz:setPhase", { quizId: interactiveQuiz.id, phase: "open" })
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/25 border border-emerald-400 text-emerald-200 inline-flex items-center gap-1"
                  >
                    <Play className="w-3.5 h-3.5" /> Старт раунда
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      getSocket()?.emit("quiz:setPhase", {
                        quizId: interactiveQuiz.id,
                        phase: "revealed"
                      })
                    }
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/10 border border-white/15 text-white"
                  >
                    Ответ + Топ
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* RIGHT: Floor Status, Live Featured Q&A, Teleprompter Notes, Next Slide */}
          <aside className="lg:col-span-4 space-y-3.5">
            {/* Floor Control Banner */}
            <div
              className={`p-4 rounded-2xl border flex items-center justify-between gap-3 transition-all ${
                hasFloor
                  ? "bg-emerald-500/15 border-emerald-400/60 shadow-[0_0_28px_rgba(16,185,129,0.18)]"
                  : "aurora-card-subtle border-white/15"
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                {hasFloor ? (
                  <Radio className="w-5 h-5 text-emerald-300 shrink-0" />
                ) : (
                  <Lock className="w-5 h-5 text-slate-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <div
                    className={`text-sm font-bold ${hasFloor ? "text-emerald-200" : "text-slate-200"}`}
                  >
                    {hasFloor ? "Ваш выход — пульт активен" : "Ожидание очереди"}
                  </div>
                  <div className="text-xs text-slate-300 mt-0.5 leading-snug">
                    {hasFloor
                      ? "Кнопки и клавиши ← / → / Пробел переключают шаги и слайды"
                      : activeSpeakers.length > 0
                        ? `Сейчас управляет: ${activeSpeakers.map((s) => s.name).join(", ")}`
                        : "Сейчас эфиром управляет ведущий / режиссёр"}
                  </div>
                </div>
              </div>
              {maxStep > 0 && (
                <span className="text-[11px] font-semibold text-amber-300 tabular shrink-0">
                  Шаг {snapshot.currentStepIndex}/{maxStep}
                </span>
              )}
            </div>

            {/* Featured Question Callout (when Director puts Q&A on Stage) */}
            {featuredQuestion && (
              <div className="aurora-card p-4 border-amber-400/60 bg-amber-500/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
                    <MessageSquareQuote className="w-4 h-4" />
                    <span>Вопрос на экране</span>
                  </div>
                  <span className="text-xs font-bold text-amber-300 tabular">
                    ▲ {featuredQuestion.upvotes}
                  </span>
                </div>
                <p className="text-sm font-semibold text-white leading-snug">
                  «{featuredQuestion.text}»
                </p>
                <div className="text-[11px] text-slate-300">
                  От: {featuredQuestion.author}
                  {featuredProduct ? ` · ${featuredProduct.code} ${featuredProduct.name}` : ""}
                </div>
              </div>
            )}

            {/* Teleprompter Notes */}
            <div className="aurora-card p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                  Заметки · {currentProduct ? `${currentProduct.code} ${currentProduct.name}` : "Общий слайд"}
                </span>
                <button
                  type="button"
                  onClick={() => setNotesLarge((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white px-2 py-1 rounded bg-white/5 shrink-0"
                >
                  <Type className="w-3.5 h-3.5" />
                  {notesLarge ? "Обычный" : "Крупнее"}
                </button>
              </div>
              <p className={`text-slate-100 leading-relaxed ${notesLarge ? "text-lg" : "text-sm"}`}>
                {currentSlide.speakerNotes}
              </p>
            </div>

            {/* Next Slide Summary */}
            <div className="aurora-card p-4 space-y-2">
              <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold text-slate-400">
                <span>Следующий слайд</span>
                <span>
                  {snapshot.floorMode === "auto"
                    ? "Авто"
                    : snapshot.floorMode === "manual"
                      ? "Ручной"
                      : "Открытый"}
                </span>
              </div>
              {nextSlide ? (
                <div className="space-y-1">
                  <div className="text-sm font-bold text-white">
                    {"headline" in nextSlide.data && nextSlide.data.headline
                      ? nextSlide.data.headline
                      : nextSlide.layout === "chapter"
                        ? `Заставка: ${deck.products.find((p) => p.id === nextSlide.productId)?.name ?? ""}`
                        : nextSlide.layout}
                  </div>
                  <p className="text-xs text-slate-300 line-clamp-4">{nextSlide.speakerNotes}</p>
                </div>
              ) : (
                <div className="text-sm text-slate-400">Это заключительный слайд презентации.</div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}

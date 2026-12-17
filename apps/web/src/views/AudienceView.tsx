import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useParams } from "react-router-dom";
import { MessageSquare, Sparkles, UserCheck } from "lucide-react";
import { connectPresentationSocket } from "../app/socketClient";
import { QaAudienceWidget } from "../interactive/modules/qa/QaAudienceWidget";
import { ReactionsAudienceBar } from "../interactive/modules/reactions/ReactionsAudienceBar";
import { renderActiveAudienceInteractive } from "../interactive/registry";
import { loadDeckConfig, usePresentationStore } from "../store/presentationStore";

export function AudienceView() {
  const { deckId } = useParams<{ deckId?: string }>();
  const deck = usePresentationStore((s) => s.deck);
  const snapshot = usePresentationStore((s) => s.snapshot);
  const connected = usePresentationStore((s) => s.connected);
  const connectionError = usePresentationStore((s) => s.connectionError);
  const audienceName = usePresentationStore((s) => s.audienceName);
  const setAudienceName = usePresentationStore((s) => s.setAudienceName);
  const lastNotice = usePresentationStore((s) => s.lastNotice);

  const [tab, setTab] = useState<"interactive" | "qa">("interactive");
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(audienceName);
  const [gateInput, setGateInput] = useState(audienceName);
  const [gateError, setGateError] = useState<string | null>(null);

  const normalizedName = audienceName.trim();
  const hasValidName = normalizedName.length >= 2;

  useEffect(() => {
    if (!deckId) return;
    loadDeckConfig(deckId).catch(() => {});
  }, [deckId]);

  useEffect(() => {
    if (!deckId || !hasValidName) return;
    const disconnect = connectPresentationSocket({
      role: "audience",
      deckId,
      name: normalizedName
    });
    return disconnect;
  }, [deckId, hasValidName, normalizedName]);

  if (!deckId) {
    return <Navigate to="/studio" replace />;
  }

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clean = gateInput.replace(/\s+/g, " ").trim().slice(0, 40);
    if (clean.length < 2) {
      setGateError("Введите имя (минимум 2 символа)");
      return;
    }
    setGateError(null);
    setAudienceName(clean);
  };

  if (!hasValidName) {
    return (
      <div className="min-h-screen aurora-bg text-slate-50 flex items-center justify-center p-5">
        <form onSubmit={handleJoinSubmit} className="aurora-card p-6 w-full max-w-sm space-y-4">
          <div className="space-y-1.5">
            <span className="aurora-pill px-3 py-1 text-[11px] font-semibold uppercase tracking-wider inline-block">
              {deck?.title || "Интерактив"}
            </span>
            <h1 className="text-xl font-extrabold text-white">Представьтесь для участия</h1>
            <p className="text-xs text-slate-300 leading-relaxed">
              Имя обязательно — оно отобразится в ваших вопросах к спикерам (Q&A) и в таблице лидеров викторины.
            </p>
          </div>

          {(gateError || connectionError) && (
            <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-400/40 text-xs text-rose-200">
              {gateError || connectionError}
            </div>
          )}

          <div>
            <label className="text-xs text-slate-300 block mb-1">Имя и фамилия</label>
            <input
              type="text"
              maxLength={40}
              autoFocus
              value={gateInput}
              onChange={(e) => {
                setGateInput(e.target.value);
                if (gateError) setGateError(null);
              }}
              placeholder="Например, Анна Соколова"
              className="w-full rounded-xl bg-white/5 border border-white/15 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
            />
          </div>

          <button
            type="submit"
            disabled={gateInput.trim().length < 2}
            className="w-full py-2.5 rounded-xl text-sm font-bold aurora-accent-gradient text-slate-950 disabled:opacity-40 transition"
          >
            Войти и участвовать
          </button>
        </form>
      </div>
    );
  }

  if (!deck || !snapshot) {
    return (
      <div className="min-h-screen aurora-bg flex items-center justify-center text-slate-300 text-sm p-6">
        Подключение к интерактивной комнате...
      </div>
    );
  }

  const currentSlide = deck.slides[snapshot.currentSlideIndex];
  const currentProduct = currentSlide?.productId
    ? deck.products.find((p) => p.id === currentSlide.productId)
    : undefined;

  const hasOpenInteractive =
    Object.values(snapshot.interactive.polls).some((p) => p.phase === "open") ||
    Object.values(snapshot.interactive.quizzes).some((q) => q.phase === "open");

  const activeWidget = renderActiveAudienceInteractive(deck, snapshot.interactive);

  const saveName = () => {
    const clean = nameDraft.replace(/\s+/g, " ").trim().slice(0, 40);
    if (clean.length < 2) return;
    setAudienceName(clean);
    setEditingName(false);
  };

  return (
    <div className="min-h-screen aurora-bg text-slate-50 flex flex-col">
      <div className="max-w-lg w-full mx-auto flex-1 flex flex-col px-4 pt-4 pb-24 space-y-4">
        {/* Compact Header */}
        <header className="aurora-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  connected ? "bg-emerald-400 live-dot" : "bg-rose-400"
                }`}
              />
              <span className="text-xs font-bold uppercase tracking-wider text-amber-300 truncate">
                {deck.title}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setNameDraft(audienceName);
                setEditingName((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-white/8 border border-white/15 text-slate-200"
            >
              <UserCheck className="w-3.5 h-3.5 text-amber-300" />
              <span>{normalizedName}</span>
            </button>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>
              Сейчас на экране:{" "}
              <strong className="text-white">
                {currentProduct ? `${currentProduct.code} · ${currentProduct.name}` : "Общий блок"}
              </strong>
            </span>
            <span className="tabular text-slate-400">
              {snapshot.currentSlideIndex + 1}/{deck.slides.length}
            </span>
          </div>

          {editingName && (
            <div className="pt-2 border-t border-white/10 space-y-1.5">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={40}
                  value={nameDraft}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="Ваше имя (минимум 2 символа)"
                  className="flex-1 rounded-xl bg-white/5 border border-white/15 px-3 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  disabled={nameDraft.trim().length < 2}
                  onClick={saveName}
                  className="px-3 py-1.5 rounded-xl aurora-accent-gradient text-slate-950 text-xs font-bold disabled:opacity-40"
                >
                  OK
                </button>
              </div>
              {nameDraft.trim().length < 2 && (
                <div className="text-[11px] text-amber-300">Имя должно содержать минимум 2 символа</div>
              )}
            </div>
          )}
        </header>

        {lastNotice && (
          <div className="p-3 rounded-xl bg-rose-500/20 border border-rose-400/50 text-xs text-rose-200">
            {lastNotice.message}
          </div>
        )}

        {/* Tabs */}
        <div className="grid grid-cols-2 gap-2 aurora-card p-1.5">
          <button
            type="button"
            onClick={() => setTab("interactive")}
            className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              tab === "interactive"
                ? "aurora-accent-gradient text-slate-950 font-bold"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Интерактив</span>
            {hasOpenInteractive && (
              <span className="w-2 h-2 rounded-full bg-emerald-400 border border-black/30" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab("qa")}
            className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              tab === "qa"
                ? "aurora-accent-gradient text-slate-950 font-bold"
                : "text-slate-300 hover:text-white"
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Вопросы ({snapshot.interactive.qa.filter((q) => !q.hidden).length})</span>
          </button>
        </div>

        {/* Active Tab Content */}
        {tab === "interactive" ? (
          activeWidget ?? (
            <div className="aurora-card p-6 text-center space-y-2">
              <div className="text-sm font-semibold text-white">Ожидание следующего интерактива</div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Как только спикер или ведущий откроет опрос или раунд квиза, карточки для ответа появятся здесь автоматически. А пока можно задать вопрос во вкладке «Вопросы» или отправить реакцию!
              </p>
            </div>
          )
        ) : (
          <QaAudienceWidget
            questions={snapshot.interactive.qa}
            products={deck.products}
            currentProductId={currentSlide?.productId ?? null}
          />
        )}
      </div>

      {/* Persistent Bottom Reactions Bar */}
      <div className="fixed bottom-0 inset-x-0 p-3 bg-gradient-to-t from-[#070B16] via-[#070B16]/95 to-transparent z-30">
        <div className="max-w-lg mx-auto">
          <ReactionsAudienceBar enabled={snapshot.interactive.reactionsEnabled} />
        </div>
      </div>
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ExternalLink, Monitor, PencilLine, ShieldCheck, Smartphone } from "lucide-react";
import { loadDeckConfig, usePresentationStore } from "../store/presentationStore";
import { QrCard } from "../design-system/QrCard";

export function HubView() {
  const deck = usePresentationStore((s) => s.deck);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!deck) {
      loadDeckConfig().catch((e) => setError(e.message));
    }
  }, [deck]);

  if (error) {
    return (
      <div className="min-h-screen aurora-bg flex items-center justify-center p-6">
        <div className="aurora-card p-6 max-w-md text-center space-y-2">
          <h1 className="text-lg font-bold text-rose-300">Ошибка загрузки</h1>
          <p className="text-sm text-slate-300">{error}</p>
        </div>
      </div>
    );
  }

  if (!deck) {
    return (
      <div className="min-h-screen aurora-bg flex items-center justify-center text-slate-300 text-sm">
        Загрузка конфигурации презентации...
      </div>
    );
  }

  return (
    <div className="min-h-screen aurora-bg text-slate-50 relative">
      <div className="aurora-dots absolute inset-0 pointer-events-none" />
      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        <header className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-white/10">
          <div>
            <span className="aurora-pill px-3 py-1 text-xs font-semibold uppercase tracking-wider">
              CueStage · {deck.year}
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight text-white mt-2">
              {deck.title} — Центр управления
            </h1>
            <p className="text-sm text-slate-300 mt-1">{deck.subtitle}</p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-300 aurora-card-subtle px-4 py-2.5">
            <span>Продуктов: <strong className="text-white">{deck.products.length}</strong></span>
            <span>·</span>
            <span>Слайдов: <strong className="text-white">{deck.slides.length}</strong></span>
          </div>
        </header>

        {/* Primary Role Cards */}
        <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          <Link
            to="/studio"
            className="aurora-card p-6 hover:border-amber-400/50 transition group flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="w-11 h-11 rounded-xl aurora-accent-gradient flex items-center justify-center text-slate-950">
                <PencilLine className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white group-hover:text-amber-300 transition">
                  Конструктор презентаций
                </h2>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Вход по логину без пароля, совместное редактирование в реальном времени, выдача доступа коллегам, ИИ-помощник, импорт PowerPoint (.pptx / .pdf) и 18 шаблонов слайдов.
                </p>
              </div>
            </div>
            <div className="text-xs font-semibold text-amber-300 inline-flex items-center gap-1.5">
              Открыть /studio <ExternalLink className="w-3.5 h-3.5" />
            </div>
          </Link>

          <Link
            to="/stage"
            className="aurora-card p-6 hover:border-amber-400/50 transition group flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="w-11 h-11 rounded-xl aurora-accent-gradient flex items-center justify-center text-slate-950">
                <Monitor className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white group-hover:text-amber-300 transition">
                  Экран показа (Zoom)
                </h2>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Открывается с театральных шторок и прожекторов. Горячие клавиши: <code className="text-amber-300">F</code> (полный экран), <code className="text-amber-300">Z</code> (зона Zoom).
                </p>
              </div>
            </div>
            <div className="text-xs font-semibold text-amber-300 inline-flex items-center gap-1.5">
              Открыть /stage <ExternalLink className="w-3.5 h-3.5" />
            </div>
          </Link>

          <Link
            to="/director"
            className="aurora-card p-6 hover:border-amber-400/50 transition group flex flex-col justify-between gap-4"
          >
            <div className="space-y-3">
              <div className="w-11 h-11 rounded-xl bg-indigo-500/25 border border-indigo-400/40 flex items-center justify-center text-indigo-200">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-white group-hover:text-amber-300 transition">
                  Пульт режиссёра
                </h2>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Единый пульт управления для всех выступающих: переключение слайдов, суфлёр, шторки, опросы/квизы и модерация Q&A. PIN: <code className="text-amber-300 font-bold">2026</code>.
                </p>
              </div>
            </div>
            <div className="text-xs font-semibold text-amber-300 inline-flex items-center gap-1.5">
              Открыть /director <ExternalLink className="w-3.5 h-3.5" />
            </div>
          </Link>

          <div className="aurora-card p-5 flex items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-200">
                <Smartphone className="w-5 h-5" />
              </div>
              <h2 className="text-lg font-bold text-white">Экран зрителей</h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Опросы, вопросы, квиз и живые реакции со смартфона.
              </p>
              <Link
                to="/join"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:underline pt-1"
              >
                Открыть /join <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
            <div className="shrink-0 scale-90 origin-right">
              <QrCard size={108} compact />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

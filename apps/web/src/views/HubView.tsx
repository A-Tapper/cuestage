import { useEffect } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FolderKanban,
  GitMerge,
  Layers,
  MessageSquare,
  Mic2,
  Monitor,
  QrCode,
  Radio,
  Sliders,
  Sparkles,
  Users
} from "lucide-react";
import { loadDeckConfig, usePresentationStore } from "../store/presentationStore";

export function HubView() {
  const deck = usePresentationStore((s) => s.deck);

  useEffect(() => {
    void loadDeckConfig().catch(() => {});
  }, []);

  return (
    <div className="aurora-bg min-h-screen text-white relative overflow-x-hidden">
      <div className="aurora-dots absolute inset-0 pointer-events-none opacity-65" />
      <div className="reflect-orbit absolute inset-x-0 top-0 h-[560px] pointer-events-none" />

      {/* Top Glass Navigation */}
      <header className="reflect-glass-nav sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 rounded-xl reflect-btn-primary flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <span className="text-base font-bold tracking-tight text-white">CueStage</span>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm text-slate-300">
            <a href="#features" className="hover:text-white transition">
              Возможности
            </a>
            <a href="#workflow" className="hover:text-white transition">
              Как работает
            </a>
            <a href="#live" className="hover:text-white transition">
              Эфир
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <Link
              to="/stage"
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium text-slate-200 hover:text-white bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 transition"
            >
              <Monitor className="w-3.5 h-3.5 text-violet-300" />
              Открыть эфир
            </Link>
            <Link
              to="/studio"
              className="reflect-btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold"
            >
              Приступить
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* Hero */}
        <section className="max-w-6xl mx-auto px-5 pt-16 pb-16 md:pt-24 md:pb-20 text-center">
          <div className="inline-flex items-center gap-2 aurora-pill px-3.5 py-1.5 text-xs font-medium mb-6">
            <Sparkles className="w-3.5 h-3.5 text-violet-300" />
            Студия презентаций и управляемый живой эфир
          </div>

          <h1 className="reflect-heading text-4xl sm:text-6xl font-extrabold tracking-tight leading-[1.06] max-w-4xl mx-auto">
            Собирайте презентации командой.
            <br />
            Выходите в эфир без сбоев.
          </h1>

          <p className="mt-5 text-base sm:text-lg text-slate-300/90 max-w-2xl mx-auto leading-relaxed">
            Асинхронная студия для нескольких авторов, AI-генерация и импорт PPTX/PDF, а также независимые
            комнаты вещания со сценой для Zoom, пультом режиссёра и интерактивом для зрителей.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              to="/studio"
              className="reflect-btn-primary inline-flex items-center gap-2 px-6 py-3.5 rounded-2xl text-sm font-semibold"
            >
              Приступить
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/stage"
              className="inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl text-sm font-medium text-slate-200 hover:text-white bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 transition"
            >
              <Monitor className="w-4 h-4 text-violet-300" />
              Открыть эфир
            </Link>
          </div>

          {/* Reflect-style dark floating application showcase */}
          <div className="mt-14 relative max-w-5xl mx-auto text-left">
            <div className="absolute -inset-6 bg-violet-600/20 blur-3xl rounded-full pointer-events-none" />
            <div className="aurora-card p-3 sm:p-5 relative overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 mb-4 border-b border-white/10">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-400/70" />
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-300/70" />
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400/70" />
                  <span className="ml-2 text-xs text-slate-400 font-mono">
                    cuestage / studio / {deck?.id || "annual-2026"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 bg-white/[0.04] border border-white/10 px-2.5 py-1 rounded-full">
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    Сохранено · 3 коллеги
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-300 bg-emerald-500/15 border border-emerald-400/30 px-2.5 py-1 rounded-full">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    Вещание: В эфире
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Left structure sidebar */}
                <div className="lg:col-span-3 aurora-card-subtle p-3 space-y-2">
                  <div className="text-[11px] uppercase tracking-wider text-slate-400 px-1">Структура</div>
                  {[
                    { title: "Итоги платформы", count: "4 слайда", active: true },
                    { title: "AI-ассистент и импорт", count: "3 слайда", active: false },
                    { title: "Q&A и голосование", count: "2 слайда", active: false }
                  ].map((item) => (
                    <div
                      key={item.title}
                      className={`px-3 py-2 rounded-xl border text-xs transition ${
                        item.active
                          ? "bg-violet-500/15 border-violet-400/40 text-white"
                          : "bg-white/[0.02] border-white/5 text-slate-400"
                      }`}
                    >
                      <div className="font-medium truncate">{item.title}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{item.count}</div>
                    </div>
                  ))}
                </div>

                {/* Center Stage Canvas preview */}
                <div className="lg:col-span-6 rounded-2xl border border-white/10 bg-gradient-to-br from-[#120b2e] via-[#09051d] to-[#040212] p-5 flex flex-col justify-between min-h-[220px]">
                  <div className="flex items-center justify-between text-[11px] text-violet-200/80">
                    <span className="px-2 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/30">
                      Bento · Слайд 04
                    </span>
                    <span className="text-slate-400 font-mono">16:9 Stage</span>
                  </div>
                  <div className="my-4">
                    <div className="text-xl sm:text-2xl font-bold text-white leading-snug">
                      {deck?.title || "Годовая презентация продуктов"}
                    </div>
                    <p className="text-xs text-slate-300 mt-1.5">
                      Управляйте слайдами, суфлёром и интерактивом в реальном времени — для каждой презентации своя комната.
                    </p>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { k: "Слайд", v: "04 / 18" },
                      { k: "Зрители", v: "142 онлайн" },
                      { k: "Режим", v: "Эфир Zoom" }
                    ].map((stat) => (
                      <div key={stat.k} className="rounded-xl bg-white/[0.04] border border-white/10 px-3 py-2">
                        <div className="text-[10px] text-slate-400">{stat.k}</div>
                        <div className="text-xs font-semibold text-white mt-0.5">{stat.v}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Right Broadcast & Director panel */}
                <div className="lg:col-span-3 aurora-card-subtle p-3 flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-2">Ссылки вещания</div>
                    <div className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-white/[0.03] border border-white/10">
                        <span className="flex items-center gap-1.5 text-slate-200">
                          <Monitor className="w-3.5 h-3.5 text-violet-300" />
                          Экран
                        </span>
                        <span className="text-[10px] font-mono text-violet-300">/stage/:id</span>
                      </div>
                      <div className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-white/[0.03] border border-white/10">
                        <span className="flex items-center gap-1.5 text-slate-200">
                          <Sliders className="w-3.5 h-3.5 text-violet-300" />
                          Пульт
                        </span>
                        <span className="text-[10px] font-mono text-violet-300">/director/:id</span>
                      </div>
                      <div className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-white/[0.03] border border-white/10">
                        <span className="flex items-center gap-1.5 text-slate-200">
                          <QrCode className="w-3.5 h-3.5 text-violet-300" />
                          Зрители
                        </span>
                        <span className="text-[10px] font-mono text-violet-300">/join/:id</span>
                      </div>
                    </div>
                  </div>
                  <Link
                    to="/studio"
                    className="w-full text-center py-2 rounded-xl text-xs font-semibold bg-violet-500/20 hover:bg-violet-500/30 border border-violet-400/30 text-violet-100 transition"
                  >
                    Перейти в Студию →
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features Bento Grid */}
        <section id="features" className="max-w-6xl mx-auto px-5 py-16">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <div className="text-xs uppercase tracking-widest text-violet-300 font-semibold mb-2">Возможности</div>
            <h2 className="reflect-heading text-3xl sm:text-4xl font-bold">
              Всё для подготовки и живого выступления
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="aurora-card p-6 flex flex-col gap-3">
              <div className="w-10 h-10 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center text-violet-300">
                <GitMerge className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-semibold">Асинхронная совместная работа команды</h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Редактируйте свои разделы в Студии без прыгающего курсора коллег и неожиданных перезаписей.
                По нажатию «Сохранить» сервер бережно объединит изменения разных авторов на уровне слайдов.
              </p>
            </div>

            <div className="aurora-card p-6 flex flex-col gap-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
                <Radio className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-semibold">Отдельное вещание на каждую презентацию</h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                У каждой презентации — собственный эфир и изолированные комнаты. Нажмите «Вещание», чтобы получить
                уникальные ссылки на экран, пульт режиссёра и QR-вход для зрителей.
              </p>
            </div>

            <div className="aurora-card p-6 flex flex-col gap-3">
              <div className="w-10 h-10 rounded-xl bg-fuchsia-500/15 border border-fuchsia-400/30 flex items-center justify-center text-fuchsia-300">
                <Sparkles className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-semibold">AI-дизайнер и умный импорт PPTX / PDF</h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Подключайте любую модель, пересобирайте загруженные PPTX и PDF с изображениями в стильные Bento,
                KPI и Hero-слайды или генерируйте новые блоки по описанию.
              </p>
            </div>

            <div className="aurora-card p-6 flex flex-col gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
                <BarChart3 className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-semibold">Опросы, квизы, Q&A и суфлёр спикера</h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Зрители подключаются по QR-коду с именем, голосуют, задают вопросы и отправляют реакции. Режиссёр
                и спикеры управляют эфиром с таймером и суфлёром в одном пульте.
              </p>
            </div>
          </div>
        </section>

        {/* 3-Step Workflow */}
        <section id="workflow" className="max-w-6xl mx-auto px-5 py-14">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <div className="text-xs uppercase tracking-widest text-violet-300 font-semibold mb-2">Как работает</div>
            <h2 className="reflect-heading text-3xl sm:text-4xl font-bold">От черновика до эфира за три шага</h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              {
                step: "01",
                icon: FolderKanban,
                title: "Соберите в студии",
                desc: "Войдите по логину, создайте презентацию или импортируйте PPTX/PDF, распределите разделы по спикерам."
              },
              {
                step: "02",
                icon: Users,
                title: "Сохраните и объедините",
                desc: "Каждый автор правит свой блок спокойно. Кнопка «Сохранить» и версия-чек объединяют работу команды без конфликтов."
              },
              {
                step: "03",
                icon: Mic2,
                title: "Запустите вещание",
                desc: "Откройте «Вещание», скопируйте ссылку на экран для Zoom, пульт с ключом для команды и QR-вход для зрителей."
              }
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.step} className="aurora-card p-6 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-violet-300 bg-violet-500/15 border border-violet-400/30 px-2.5 py-1 rounded-full">
                      Шаг {item.step}
                    </span>
                    <Icon className="w-5 h-5 text-slate-400" />
                  </div>
                  <h3 className="text-base font-semibold mt-1">{item.title}</h3>
                  <p className="text-sm text-slate-300 leading-relaxed">{item.desc}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Closing Live CTA */}
        <section id="live" className="max-w-5xl mx-auto px-5 pt-8 pb-20">
          <div className="aurora-card p-8 sm:p-10 text-center relative overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-b from-violet-600/15 via-transparent to-transparent pointer-events-none" />
            <div className="relative z-10 max-w-2xl mx-auto">
              <div className="inline-flex items-center gap-2 text-xs text-violet-200 bg-violet-500/15 border border-violet-400/30 px-3 py-1 rounded-full mb-4">
                <Layers className="w-3.5 h-3.5" />
                Готово для команд любого размера
              </div>
              <h2 className="reflect-heading text-3xl sm:text-4xl font-bold">
                Запустите свою следующую презентацию в CueStage
              </h2>
              <p className="mt-3 text-sm sm:text-base text-slate-300">
                Создайте проект в Студии или сразу проверьте активный эфир, пульт режиссёра и экран зрителя.
              </p>

              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <Link
                  to="/studio"
                  className="reflect-btn-primary inline-flex items-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold"
                >
                  Приступить
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  to="/director"
                  className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl text-sm font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-slate-200 transition"
                >
                  <Sliders className="w-4 h-4 text-violet-300" />
                  Пульт режиссёра
                </Link>
                <Link
                  to="/join"
                  className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl text-sm font-medium bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-slate-200 transition"
                >
                  <MessageSquare className="w-4 h-4 text-violet-300" />
                  Вход зрителя
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

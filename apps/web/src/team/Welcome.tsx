import { artworkUrl } from "../handoff/artwork";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { designArt } from "../handoff/coverArt";
import {
  NotebookPen,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Eye,
  EyeOff,
  FileSpreadsheet,
  FileUp,
  Laptop,
  Layers,
  LogOut,
  Maximize2,
  MessageSquare,
  MonitorOff,
  MousePointer2,
  QrCode,
  RotateCcw,
  Sparkles,
  Wand2,
  X
} from "lucide-react";
import { DESIGN_IDS, DESIGN_PACKS, type DesignId, type MediaTreatment } from "@annual/shared";
import { QRCodeSVG } from "qrcode.react";
import { api, message, useTeam, type Session, type TeamUser } from "./api";
import { Logo } from "./Logo";
import { Preview } from "../local/Preview";
import { demo } from "../local/project";
import { StyledMedia } from "../slides/layouts/StyledMedia";
import "./welcome.css";

type WelcomeProps = {
  session: Session;
  invite: string;
  bootstrap: string;
  onUser(user: TeamUser, allowed?:DesignId[]): Promise<DesignId[]>;
  replay: boolean;
  onFinish(style?:DesignId | "classic", unavailable?:boolean, mode?:"studio" | "home"): void | Promise<void>;
};

const chart = demo.slides.find(s => s.kind === "chart")!;
const quiz = demo.slides.find(s => s.kind === "question")!;
const quizIndex = demo.slides.indexOf(quiz);
const count = demo.slides.length;

function AuthArt() {
  return <aside className="cw-poster" aria-hidden="true">
    <div className="cw-art">
      <div className="cw-sun"/>
      <svg viewBox="0 0 600 490" fill="none">
        <ellipse cx="300" cy="240" rx="303" ry="129" transform="rotate(-29 300 240)" stroke="white" strokeOpacity=".53" strokeWidth="1.5"/>
        <path d="M512 154q0 28-28 28 28 0 28 28 0-28 28-28-28 0-28-28M115 275q0 16-16 16 16 0 16 16 0-16 16-16-16 0-16-16" fill="#ffdf4d"/>
        <path d="M192 18q0 20-20 20 20 0 20 20 0-20 20-20-20 0-20-20M487 360q0 14-14 14 14 0 14 14 0-14 14-14-14 0-14-14" fill="white"/>
      </svg>
      <img src={artworkUrl("illus/skill")} alt=""/>
      <div className="cw-art-chart">
        <b>Конверсия</b>
        <div>{chart.points.map(p => <i key={p.label} style={{height:(p.value-14)*9+"%"}}/>)}</div>
      </div>
      <div className="cw-art-number">25%<span>за 6 недель</span></div>
    </div>
    <p>От первой цифры<br/>до <em>живого эфира</em></p>
  </aside>;
}

function SignIn({session, invite, bootstrap, onUser}: WelcomeProps) {
  const creating = session.bootstrapAvailable && !invite;
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const title = invite ? "Вас пригласили" : creating ? "Первый запуск" : "Вход в CueStage";
  useEffect(() => { document.title = title.includes("CueStage") ? title : title + " · CueStage"; }, [title]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const data = new FormData(e.currentTarget);
    const login = String(data.get("login")).trim().toLowerCase();
    const password = data.get("password");
    const displayName = String(data.get("displayName")).trim();
    if (!invite && !/^[a-z0-9][a-z0-9._-]{1,31}$/.test(login)) {
      setError("Логин должен начинаться с латинской буквы или цифры. Можно добавить точку, дефис или подчёркивание.");
      return;
    }
    if (creating && !displayName) { setError("Укажите имя."); return; }
    const endpoint = invite ? "accept" : creating ? "bootstrap" : "login";
    const body = invite ? {token: invite, password} : creating
      ? {login, displayName, password, token: bootstrap || data.get("token")}
      : {login, password};
    setPending(true);
    setError("");
    try {
      const next = await api<Session>("/api/auth/" + endpoint, "POST", body);
      if (!next.user) throw new Error("Попробуйте войти ещё раз.");
      await onUser(next.user,next.enabledPackIds);
    } catch (e) {
      setError(e instanceof TypeError ? "Не удалось связаться с сервером. Проверьте соединение." : message(e));
    } finally { setPending(false); }
  }

  return <main className="cw cw-login">
    <div className="cw-login-main">
      <Logo/>
      <form onSubmit={submit}>
        <img className="cw-mascot" alt="" src={artworkUrl("illus/skill")}/>
        <h1>{title}</h1>
        <p>{invite ? "Придумайте пароль, чтобы присоединиться к команде." : creating
          ? "Создайте профиль администратора. Позже вы сможете пригласить коллег."
          : "Используйте логин и пароль вашей команды."}</p>
        {invite && session.user && <div className="cw-switch-user">
          Сейчас вы вошли как <strong>@{session.user.login}</strong>. После принятия приглашения откроется новый профиль.
        </div>}
        {creating && !bootstrap && <label>Ключ настройки
          <input type="password" autoComplete="off" name="token" placeholder="Ключ из терминала" required/>
        </label>}
        {creating && <label>Ваше имя
          <input autoComplete="name" name="displayName" maxLength={80} placeholder="Анна Смирнова" required/>
        </label>}
        {!invite && <label>Логин
          <input autoComplete="username" autoCapitalize="none" spellCheck={false} name="login" minLength={2} maxLength={32}
            placeholder={creating ? "anna" : "Ваш логин"} required/>
        </label>}
        <div className="cw-password">
          <label htmlFor="cw-pass">{invite || creating ? "Новый пароль" : "Пароль"}</label>
          <div>
            <input autoComplete={invite || creating ? "new-password" : "current-password"} name="password"
              id="cw-pass" type={visible ? "text" : "password"} minLength={12} maxLength={256} required
              placeholder={invite || creating ? "От 12 символов" : "Ваш пароль"}/>
            <button type="button" aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
              onClick={() => setVisible(!visible)}>{visible ? <EyeOff size={20}/> : <Eye size={20}/>}</button>
          </div>
        </div>
        {error && <div role="alert">{error}</div>}
        <button className="cw-primary" disabled={pending}>{pending ? "Открываем…" : invite ?
          "Принять приглашение" : creating ? "Создать профиль" : "Войти"}<ArrowRight size={19}/></button>
        {invite ? <a className="cw-login-link" href="/">{session.user ? "Остаться в своём профиле" : "Вернуться ко входу"}</a> :
          !creating && <small>Нет доступа? Попросите администратора прислать приглашение.</small>}
      </form>
    </div>
    <AuthArt/>
  </main>;
}

const titles = [
  "Собирайте слайды как удобно",
  "Один стиль — онлайн и локально",
  "Живой эфир, пульт и зал"
];
const labels = ["Сборка и холсты", "Стили и команда", "Живой эфир и зал"];

// Sample dark-framed SVG visual so users immediately see backdrop blur, screen blend, and soft feather edges.
const DEMO_MEDIA_SVG =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 800 600'>
      <defs>
        <linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>
          <stop offset='0%' stop-color='#4f46e5'/>
          <stop offset='50%' stop-color='#9333ea'/>
          <stop offset='100%' stop-color='#ec4899'/>
        </linearGradient>
      </defs>
      <rect width='800' height='600' fill='#090b16'/>
      <rect x='110' y='80' width='580' height='440' rx='36' fill='url(#g)'/>
      <circle cx='280' cy='240' r='78' fill='#fde047' opacity='.92'/>
      <rect x='390' y='190' width='220' height='26' rx='13' fill='#ffffff' opacity='.9'/>
      <rect x='390' y='236' width='165' height='18' rx='9' fill='#ffffff' opacity='.62'/>
      <rect x='176' y='362' width='80' height='108' rx='14' fill='#ffffff' opacity='.42'/>
      <rect x='278' y='318' width='80' height='152' rx='14' fill='#ffffff' opacity='.65'/>
      <rect x='380' y='286' width='80' height='184' rx='14' fill='#fde047' opacity='.92'/>
      <rect x='482' y='340' width='132' height='130' rx='20' fill='#0f172a' opacity='.35'/>
      <text x='548' y='420' text-anchor='middle' fill='#ffffff' font-family='system-ui,sans-serif' font-size='44' font-weight='800'>+42%</text>
    </svg>`
  );

const MEDIA_PRESETS: Array<{ id: string; label: string; hint: string; style: MediaTreatment }> = [
  { id: "none", label: "Как есть", hint: "По бокам видны тёмные полосы исходника.", style: { backdrop: "none", blendMode: "normal", edgeFeather: 0, cropZoom: 1, radius: 0 } },
  { id: "blur", label: "Размыть полосы", hint: "Размытая подложка из самой картинки убирает грубые границы.", style: { backdrop: "blur", blendMode: "normal", edgeFeather: 4, cropZoom: 1, radius: 14 } },
  { id: "screen", label: "Убрать чёрный", hint: "Режим Screen делает тёмный фон прозрачным на тёмной сцене.", style: { backdrop: "none", blendMode: "screen", edgeFeather: 6, cropZoom: 1.04, radius: 0 } },
  { id: "feather", label: "Мягкие края", hint: "Плавное затухание по всем 4 сторонам растворяет рамку.", style: { backdrop: "dark", blendMode: "normal", edgeFeather: 18, cropZoom: 1.08, radius: 24 } }
];

const QUICK_WORDS = ["Удобно", "Дизайн", "ИИ", "Быстро", "Команда", "Интерактив"];
const REACTIONS = ["👏", "🔥", "🚀", "❤️"];

function ChartData() {
  return <div className="cw-sheet">
    <div><FileSpreadsheet size={23}/>Регистрация в приложении</div>
    <table>
      <caption>Доля пользователей, завершивших регистрацию</caption>
      <thead><tr>{chart.points.map((p) => <th key={p.label}>{p.label}</th>)}</tr></thead>
      <tbody><tr>{chart.points.map((p) => <td key={p.label}>{p.value}{chart.unit}</td>)}</tr></tbody>
    </table>
  </div>;
}

function Lesson({session, onUser, replay, onFinish, user}: WelcomeProps & {user:TeamUser}) {
  const {logout} = useTeam();
  const [repeatStep, setRepeatStep] = useState(0);
  const step = replay ? repeatStep : user.onboarding.completedSteps.length;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [built, setBuilt] = useState(0);
  const [index, setIndex] = useState(0);

  // Stage 1 interactive example tabs
  const [stage1Tab, setStage1Tab] = useState<"table" | "media" | "import">("table");
  const [mediaPreset, setMediaPreset] = useState<string>("blur");
  const [mediaFullBleed, setMediaFullBleed] = useState(false);
  const [importMode, setImportMode] = useState<"ai" | "exact">("ai");

  // Stage 2 interactive example tabs
  const [stage2Tab, setStage2Tab] = useState<"styles" | "workflow">("styles");

  // Stage 3 live show mini-sandbox
  const [laserOn, setLaserOn] = useState(false);
  const [laserPos, setLaserPos] = useState<{ x: number; y: number; active: boolean }>({ x: 50, y: 50, active: false });
  const [qrOn, setQrOn] = useState(false);
  const [blackoutOn, setBlackoutOn] = useState(false);
  const [bubbles, setBubbles] = useState<Array<{ id: number; emoji: string; left: number }>>([]);
  const [liveTab, setLiveTab] = useState<"quiz" | "rating" | "words">("quiz");
  const [answer, setAnswer] = useState<number>();
  const [ratings, setRatings] = useState<number[]>([5, 4, 5, 5, 4]);
  const [myRating, setMyRating] = useState<number>();
  const [words, setWords] = useState<Record<string, number>>({ Удобно: 3, Дизайн: 2, Интерактив: 2, Быстро: 1 });
  const [wordDraft, setWordDraft] = useState("");
  const [stageDone, setStageDone] = useState(false);
  const bubbleId = useRef(0);

  const choiceKey = "cuestage:demo:" + user.login;
  const allowed = session.enabledPackIds ?? [...DESIGN_IDS];
  const styles = allowed.length ? DESIGN_PACKS.filter(p => allowed.includes(p.id)) :
    [{id:"classic" as const, name:"Стандартный"}];
  const [selection, setDesign] = useState<DesignId | "classic" | undefined>(() => {
    try {
      const saved = sessionStorage.getItem(choiceKey);
      return styles.find(s => s.id === saved)?.id ?? styles[0]?.id;
    } catch { return styles[0]?.id; }
  });
  const style = styles.find(s => s.id === selection) ?? styles[0];
  const heading = useRef<HTMLHeadingElement>(null);
  const project = {...demo, design:style.id === "classic" ? undefined : style.id};
  const building = step === 0 && stage1Tab === "table" && built > 0 && built < count;
  const stage = step === 2;
  const activeMediaPreset = MEDIA_PRESETS.find((p) => p.id === mediaPreset) ?? MEDIA_PRESETS[0];

  const ratingAvg = ratings.length
    ? (ratings.reduce((sum, n) => sum + n, 0) / ratings.length).toFixed(1)
    : "—";

  useEffect(() => {
    document.title = "Гид по возможностям · CueStage";
    heading.current?.focus({preventScroll:true});
    window.scrollTo(0,0);
  }, [step]);

  useEffect(() => {
    if (!building) return;
    const id = window.setTimeout(() => { setIndex(built); setBuilt(built+1); }, 360);
    return () => window.clearTimeout(id);
  }, [building, built]);

  function startBuildDemo() {
    setStage1Tab("table");
    setIndex(0);
    setBuilt(matchMedia("(prefers-reduced-motion: reduce)").matches ? count : 1);
  }

  function spawnReaction(emoji: string) {
    const id = ++bubbleId.current;
    const left = 18 + Math.random() * 64;
    setBubbles((prev) => [...prev.slice(-12), { id, emoji, left }]);
    window.setTimeout(() => {
      setBubbles((prev) => prev.filter((b) => b.id !== id));
    }, 1500);
  }

  function addWord(raw: string) {
    const clean = raw.trim().slice(0, 24);
    if (!clean) return;
    setWords((prev) => ({ ...prev, [clean]: (prev[clean] || 0) + 1 }));
    setWordDraft("");
  }

  async function advance(openCopy=false, finishMode:"studio" | "home" = "home") {
    if (busy || building) return;
    setBusy(true);
    setError("");
    try {
      let currentPacks = allowed;
      if (!replay) {
        if (step === 1 && style.id) {
          try { sessionStorage.setItem(choiceKey, style.id); } catch { /* Optional storage */ }
        }
        if (step < 3) {
          const result = await api<{user:TeamUser}>("/api/onboarding/progress","POST",{step:step + 1});
          currentPacks = await onUser(result.user);
        }
      }
      if (step === 2) {
        const available = style.id === "classic" || currentPacks.includes(style.id);
        await onFinish(
          openCopy && available ? style.id : undefined,
          openCopy && !available,
          finishMode
        );
      } else {
        if (replay) setRepeatStep(step + 1);
        setIndex(0);
        if (step === 1) setIndex(quizIndex);
      }
    } catch (e) {
      setError(e instanceof TypeError ? "Не удалось сохранить шаг. Проверьте соединение и повторите." : message(e));
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (!stage) return;
    const key = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || busy) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      if (e.key === "ArrowRight") setIndex(i => Math.min(count - 1, i + 1));
      if (e.key === "ArrowLeft") setIndex(i => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [stage, busy]);

  const preview = (
    <div className="cw-stage" key={style.id + "-" + index}>
      <Preview project={project} index={index} small={!stage} step={stage && index === quizIndex && answer !== undefined ? 1 : 0}/>
    </div>
  );

  return <main className="cw cw-demo">
    <header>
      <Logo/>
      <ol aria-label="Этапы гида">
        {labels.map((label, i) => {
          const canJump = replay || i < step;
          return (
            <li key={label} aria-current={step === i ? "step" : undefined}>
              {canJump ? (
                <button
                  type="button"
                  className="cw-step-btn"
                  onClick={() => {
                    if (replay) setRepeatStep(i);
                    setIndex(0);
                  }}
                >
                  <span>{i < step ? <Check size={15}/> : i + 1}</span>{label}
                </button>
              ) : (
                <><span>{i < step ? <Check size={15}/> : i + 1}</span>{label}</>
              )}
            </li>
          );
        })}
      </ol>
      <button disabled={busy} className="cw-leave" onClick={() => replay ? onFinish(undefined, false, "home") :
        void logout().catch(e => setError(message(e)))}>
        {replay ? <X size={19}/> : <LogOut size={18}/>} {replay ? "Закрыть гид" : "Выйти"}
      </button>
    </header>

    {step === 0 && (
      <section className="cw-tutorial cw-tutorial-wide">
        <div className="cw-description">
          <span>Шаг 1 из 3 · Сборка слайдов</span>
          <h1 ref={heading} tabIndex={-1}>{titles[0]}</h1>
          <p>Не нужно верстать вручную. В CueStage есть четыре способа быстро получить аккуратную презентацию:</p>
          <ul className="cw-feature-list">
            <li><Layers size={17}/><span><strong>18 готовых макетов</strong> — цифры, сетка блоков, таймлайн, графики и интерактивы.</span></li>
            <li><Maximize2 size={17}/><span><strong>Холст и медиа без полос</strong> — фото, видео и HTML во весь экран с мягким фоном.</span></li>
            <li><FileUp size={17}/><span><strong>Импорт PPTX/PDF</strong> — проверка шрифтов и точные снимки высокого качества.</span></li>
            <li><Sparkles size={17}/><span><strong>ИИ-помощник</strong> — сам разобьёт плотные слайды на понятные экраны в вашем стиле.</span></li>
          </ul>
          <div className="cw-actions">
            {error && <div role="alert">{error}</div>}
            <button className="cw-primary" disabled={busy || building} onClick={() => void advance()}>
              {busy ? "Сохраняем…" : building ? "Собираем слайды…" : "Дальше: стили и команда"}
              <ArrowRight size={19}/>
            </button>
          </div>
        </div>

        <div className="cw-board cw-board-interactive">
          <div className="cw-tabs" role="tablist" aria-label="Примеры сборки">
            <button type="button" role="tab" aria-selected={stage1Tab === "table"} onClick={() => setStage1Tab("table")}>
              <FileSpreadsheet size={15}/>Из таблицы
            </button>
            <button type="button" role="tab" aria-selected={stage1Tab === "media"} onClick={() => setStage1Tab("media")}>
              <Wand2 size={15}/>Фон без полос
            </button>
            <button type="button" role="tab" aria-selected={stage1Tab === "import"} onClick={() => setStage1Tab("import")}>
              <FileUp size={15}/>PPTX и ИИ
            </button>
          </div>

          {stage1Tab === "table" && (
            <>
              {!built ? (
                <div className="cw-stack-center">
                  <ChartData/>
                  <button type="button" className="cw-inline-cta" onClick={startBuildDemo}>
                    <Sparkles size={16}/>Посмотреть, как соберутся 6 слайдов
                  </button>
                </div>
              ) : (
                <>
                  {preview}
                  <div className="cw-strip">
                    {demo.slides.map((s,i) => built <= i ? <span key={s.id}/> :
                      <button key={s.id} aria-label={"Слайд " + (i+1) + ". " + s.title} disabled={building}
                        aria-pressed={index === i} onClick={() => setIndex(i)}>
                        <div aria-hidden="true"><Preview project={project} index={i} small/></div>
                      </button>)}
                  </div>
                  <div className="cw-board-foot">
                    <span>Кликайте миниатюры — это живые слайды из таблицы.</span>
                    <button type="button" onClick={startBuildDemo}><RotateCcw size={14}/>Собрать заново</button>
                  </div>
                </>
              )}
            </>
          )}

          {stage1Tab === "media" && (
            <div className="cw-media-lab">
              <div className="cw-media-frame" data-full={mediaFullBleed}>
                {!mediaFullBleed && (
                  <div className="cw-fake-chrome" aria-hidden="true">
                    <span>Итоги года · Слайд 4</span>
                    <i>16:9</i>
                  </div>
                )}
                <div className="cw-media-inner">
                  <StyledMedia
                    kind="image"
                    src={DEMO_MEDIA_SVG}
                    alt="Пример слайда с боковыми полосами"
                    fit={mediaFullBleed ? "cover" : "contain"}
                    mediaStyle={activeMediaPreset.style}
                  />
                </div>
              </div>
              <div className="cw-preset-row" role="group" aria-label="Обработка фона картинки и видео">
                {MEDIA_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    aria-pressed={mediaPreset === preset.id}
                    onClick={() => setMediaPreset(preset.id)}
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  data-full-toggle
                  aria-pressed={mediaFullBleed}
                  onClick={() => setMediaFullBleed((v) => !v)}
                >
                  <Maximize2 size={14}/>Во весь экран
                </button>
              </div>
              <p className="cw-board-hint">{activeMediaPreset.hint} Работает и для видео, и для картинок, и в Bento-карточках.</p>
            </div>
          )}

          {stage1Tab === "import" && (
            <div className="cw-import-lab">
              <div className="cw-mode-switch" role="group" aria-label="Режим импорта">
                <button type="button" aria-pressed={importMode === "ai"} onClick={() => setImportMode("ai")}>
                  <Sparkles size={15}/>Пересборка через ИИ
                </button>
                <button type="button" aria-pressed={importMode === "exact"} onClick={() => setImportMode("exact")}>
                  <FileUp size={15}/>Точные снимки 1-в-1
                </button>
              </div>
              <div className="cw-before-after">
                <div className="cw-ba-card">
                  <small>Было · файл .pptx (12 МБ)</small>
                  <div className="cw-raw-slide">
                    <strong>Отчёт по продуктам</strong>
                    <p>• Продажи выросли на 42% за год<br/>• 3 крупных запуска в Q3<br/>• Время ответа снижено вдвое<br/>• 1200 новых команд в октябре</p>
                    <span className="cw-font-warn">⚠ Шрифт Corporate Sans не найден — можно догрузить .ttf/.otf</span>
                  </div>
                </div>
                <ArrowRight className="cw-ba-arrow" size={22}/>
                <div className="cw-ba-card" data-after="true">
                  <small>{importMode === "ai" ? "Стало · 2 лёгких слайда в стиле" : "Стало · точный кадр 1920×1080"}</small>
                  <div className="cw-after-preview">
                    {importMode === "ai" ? (
                      <Preview project={project} index={1} small/>
                    ) : (
                      <div className="cw-exact-frame">
                        <b>1-в-1</b>
                        <span>Каждый слайд рендерится в высоком разрешении без смещения вёрстки</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <p className="cw-board-hint">
                {importMode === "ai"
                  ? "ИИ сохранит смысл, картинки и видео, уберёт «стену текста» и сам решит, сколько слайдов нужно."
                  : "Если шрифт отличается, сервис заранее предупредит и предложит загрузить файл шрифта до начала импорта."}
              </p>
            </div>
          )}
        </div>
      </section>
    )}

    {step === 1 && (
      <section className="cw-tutorial cw-tutorial-wide">
        <div className="cw-description">
          <span>Шаг 2 из 3 · Стили и команда</span>
          <h1 ref={heading} tabIndex={-1}>{titles[1]}</h1>
          <p>Выберите стиль для всей презентации или отдельного раздела. Команда работает вместе и не мешает друг другу.</p>
          <div role="group" aria-label="Выберите стиль" className="cw-designs cw-designs-compact">
            {styles.map(pack => (
              <button aria-pressed={style.id === pack.id} key={pack.id} disabled={busy} onClick={() => setDesign(pack.id)}>
                <img src={artworkUrl((pack.id === "classic" ? "illus/prep" : designArt[pack.id]))} alt=""/>
                <span>{pack.name}</span>
                {style.id === pack.id ? <Check size={18}/> : <ChevronRight size={16}/>}
              </button>
            ))}
          </div>
          <div className="cw-actions">
            {error && <div role="alert">{error}</div>}
            <button className="cw-primary" disabled={busy} onClick={() => void advance()}>
              {busy ? "Сохраняем…" : "Дальше: попробовать живой эфир"}
              <ArrowRight size={19}/>
            </button>
          </div>
        </div>

        <div className="cw-board cw-board-interactive">
          <div className="cw-tabs" role="tablist" aria-label="Примеры оформления и командной работы">
            <button type="button" role="tab" aria-selected={stage2Tab === "styles"} onClick={() => setStage2Tab("styles")}>
              <Sparkles size={15}/>Примерить стили
            </button>
            <button type="button" role="tab" aria-selected={stage2Tab === "workflow"} onClick={() => setStage2Tab("workflow")}>
              <Cloud size={15}/>Онлайн и локально
            </button>
          </div>

          {stage2Tab === "styles" ? (
            <>
              {preview}
              <div className="cw-strip">
                {demo.slides.map((s,i) => (
                  <button key={s.id} aria-label={"Слайд " + (i+1) + ". " + s.title}
                    aria-pressed={index === i} onClick={() => setIndex(i)}>
                    <div aria-hidden="true"><Preview project={project} index={i} small/></div>
                  </button>
                ))}
              </div>
              <p className="cw-board-hint">Стиль «{style.name}» можно применить сразу ко всей презентации или только к одному разделу спикера.</p>
            </>
          ) : (
            <div className="cw-workflow-grid">
              <article className="cw-flow-card" data-tone="cloud">
                <div className="cw-flow-head"><Cloud size={20}/><strong>В облаке (Studio)</strong></div>
                <p>Основное место для сборки, совместной работы и эфира.</p>
                <ul>
                  <li>10–12 спикеров правят свои разделы без конфликтов</li>
                  <li>Доступ коллегам по логину + автосохранение</li>
                  <li>У каждой презентации — своя ссылка на эфир и пульт</li>
                </ul>
              </article>
              <article className="cw-flow-card" data-tone="local">
                <div className="cw-flow-head"><Laptop size={20}/><strong>Локально (Агент + .zip)</strong></div>
                <p>Когда нужны приватные файлы на компьютере или работа без интернета.</p>
                <ul>
                  <li>Собираете презентацию с ИИ-агентом офлайн</li>
                  <li>Переносите одним архивом <code>.cuestage.zip</code></li>
                  <li>Обновление без дубликатов: ссылки на эфир сохраняются</li>
                </ul>
              </article>
              <div className="cw-flow-note">
                <strong>Простая связка:</strong> начали в Studio → при желании скачали пакет <code>.cuestage.zip</code> → доработали с агентом → загрузили обратно через «Ещё → Обновить из .cuestage.zip».
              </div>
            </div>
          )}
        </div>
      </section>
    )}

    {step === 2 && (
      <section className="cw-player cw-live-sandbox">
        <div className="cw-live-head">
          <div>
            <span className="cw-kicker">Шаг 3 из 3 · Интерактивная песочница эфира</span>
            <h1 ref={heading} tabIndex={-1}>{titles[2]}</h1>
            <p>Один эфир — три экрана: <strong>Сцена</strong> (для Zoom), <strong>Пульт</strong> (у ведущего) и <strong>Зал</strong> (у зрителей с телефона без регистрации). Попробуйте кнопки ниже:</p>
          </div>
          <div className="cw-director-bar" role="toolbar" aria-label="Попробовать инструменты ведущего">
            <button type="button" aria-pressed={laserOn} onClick={() => { setLaserOn(v => !v); setLaserPos(p => ({ ...p, active: false })); }}>
              <MousePointer2 size={15}/>Указка
            </button>
            <button type="button" aria-pressed={qrOn} onClick={() => setQrOn(v => !v)}>
              <QrCode size={15}/>QR-код
            </button>
            <button type="button" aria-pressed={blackoutOn} onClick={() => setBlackoutOn(v => !v)}>
              <MonitorOff size={15}/>{blackoutOn ? "Вернуть" : "Пауза"}
            </button>
            <div className="cw-reactions" aria-label="Реакции зрителей">
              {REACTIONS.map((emoji) => (
                <button key={emoji} type="button" onClick={() => spawnReaction(emoji)} title="Отправить реакцию">
                  {emoji}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div
          className="cw-live-screen"
          style={laserOn ? { cursor: "crosshair" } : undefined}
          onPointerMove={(e) => {
            if (!laserOn) return;
            const rect = e.currentTarget.getBoundingClientRect();
            setLaserPos({
              x: ((e.clientX - rect.left) / rect.width) * 100,
              y: ((e.clientY - rect.top) / rect.height) * 100,
              active: true
            });
          }}
          onPointerLeave={() => setLaserPos((p) => ({ ...p, active: false }))}
        >
          {preview}
          {laserOn && laserPos.active && (
            <span className="cw-laser-dot" style={{ left: `${laserPos.x}%`, top: `${laserPos.y}%` }} aria-hidden="true"/>
          )}
          {qrOn && !blackoutOn && (
            <div className="cw-qr-overlay" aria-label="Пример QR-кода для зрителей">
              <QRCodeSVG value="https://cuestage.app/demo" size={88} level="M" fgColor="#211d31"/>
              <span>Вход с телефона<br/>без регистрации</span>
            </div>
          )}
          {blackoutOn && (
            <div className="cw-blackout-overlay">
              <MonitorOff size={28}/>
              <strong>Экран на паузе</strong>
              <span>Зрители видят спокойную заставку, пока вы меняете слайд</span>
            </div>
          )}
          <div className="cw-bubbles" aria-hidden="true">
            {bubbles.map((b) => (
              <span key={b.id} style={{ left: `${b.left}%` }}>{b.emoji}</span>
            ))}
          </div>
        </div>

        <div className="cw-controls">
          <button aria-label="Назад" disabled={!index || busy} onClick={() => setIndex(index - 1)}><ChevronLeft/></button>
          <span aria-live="polite">Слайд {index + 1} из {count}{laserOn ? " · Двигайте мышью по слайду" : ""}</span>
          <button aria-label="Вперёд" className="cw-nav-next" disabled={index >= count - 1 || busy} onClick={() => setIndex(index + 1)}>
            Далее<ChevronRight size={18}/>
          </button>
        </div>

        <div className="cw-notes cw-notes-visible">
          <strong><NotebookPen size={17}/>Суфлёр (видит только ведущий)</strong>
          <span>{project.slides[index].notes || "Здесь появляются ваши подсказки и таймер выступления."}</span>
        </div>

        <div className="cw-audience-lab">
          <div className="cw-tabs cw-tabs-dark" role="tablist" aria-label="Попробовать интерактивы">
            <button type="button" role="tab" aria-selected={liveTab === "quiz"} onClick={() => setLiveTab("quiz")}>
              <Check size={15}/>Квиз
            </button>
            <button type="button" role="tab" aria-selected={liveTab === "rating"} onClick={() => setLiveTab("rating")}>
              <Sparkles size={15}/>Шкала 1–5
            </button>
            <button type="button" role="tab" aria-selected={liveTab === "words"} onClick={() => setLiveTab("words")}>
              <MessageSquare size={15}/>Облако слов
            </button>
          </div>

          {liveTab === "quiz" && (
            <div className="cw-quiz">
              <h2>{quiz.title}</h2>
              <div>{quiz.choices.map((choice, i) => <button key={choice} aria-pressed={answer === i}
                data-right={answer !== undefined && i === quiz.correct} disabled={answer !== undefined}
                onClick={() => setAnswer(i)}>{choice}</button>)}</div>
              {answer !== undefined && (
                <p role="status">
                  <strong>{answer === quiz.correct ? "Верно!" : "Правильный ответ — " + quiz.choices[quiz.correct!].toLowerCase() + "."}</strong>{" "}
                  {quiz.notes}
                </p>
              )}
            </div>
          )}

          {liveTab === "rating" && (
            <div className="cw-rating-lab">
              <h2>Насколько удобно начинать работу в CueStage?</h2>
              <div className="cw-rating-buttons">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    aria-pressed={myRating === n}
                    onClick={() => {
                      setMyRating(n);
                      setRatings((prev) => [...prev, n]);
                    }}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <p role="status">Средняя оценка зала: <strong>{ratingAvg}</strong> из 5 · голосов: {ratings.length}</p>
            </div>
          )}

          {liveTab === "words" && (
            <div className="cw-words-lab">
              <h2>Одним словом: что вам важно в презентациях?</h2>
              <div className="cw-word-cloud" aria-live="polite">
                {Object.entries(words).map(([word, countVal]) => (
                  <span key={word} style={{ fontSize: `${Math.min(30, 14 + countVal * 4)}px`, opacity: Math.min(1, 0.6 + countVal * 0.12) }}>
                    {word}
                  </span>
                ))}
              </div>
              <div className="cw-word-input">
                <input
                  type="text"
                  value={wordDraft}
                  placeholder="Напишите своё слово и нажмите Enter"
                  onChange={(e) => setWordDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addWord(wordDraft); } }}
                />
                <button type="button" onClick={() => addWord(wordDraft)}>Добавить</button>
              </div>
              <div className="cw-word-chips">
                {QUICK_WORDS.map((w) => (
                  <button key={w} type="button" onClick={() => addWord(w)}>+ {w}</button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="cw-finish cw-finish-ready">
          <div>
            <h2>{stageDone || replay ? "Готово — можно создавать!" : "Всё самое главное вы уже попробовали"}</h2>
            <p>Создадим копию примера в стиле «{style.name}» прямо в Studio, чтобы вы могли заменить данные своими — или вернёмся на главную.</p>
          </div>
          <div className="cw-finish-actions">
            <button type="button" className="cw-secondary" disabled={busy} onClick={() => { setStageDone(true); void advance(false, "home"); }}>
              На главную
            </button>
            <button type="button" className="cw-primary" disabled={busy} onClick={() => { setStageDone(true); void advance(true, "studio"); }}>
              {busy ? "Создаём…" : "Создать презентацию в Studio"}
              <ArrowRight size={18}/>
            </button>
          </div>
        </div>
        {error && <div role="alert">{error}</div>}
      </section>
    )}
  </main>;
}

export function Welcome(props: WelcomeProps) {
  const user = props.session.user;
  if (!user || props.invite) return <SignIn {...props}/>;
  return <Lesson key={user.login} {...props} user={user}/>;
}

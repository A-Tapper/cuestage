import { artworkUrl } from "../handoff/artwork";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { designArt } from "../handoff/coverArt";
import { NotebookPen, ArrowRight, Check, ChevronLeft, ChevronRight, Eye, EyeOff, FileSpreadsheet, LogOut, Play, X } from "lucide-react";
import { DESIGN_IDS, DESIGN_PACKS, type DesignId } from "@annual/shared";
import { api, message, useTeam, type Session, type TeamUser } from "./api";
import { Logo } from "./Logo";
import { Preview } from "../local/Preview";
import { demo } from "../local/project";
import "./welcome.css";

type WelcomeProps = {
  session: Session;
  invite: string;
  bootstrap: string;
  onUser(user: TeamUser, allowed?:DesignId[]): Promise<DesignId[]>;
  replay: boolean;
  onFinish(style?:DesignId | "classic", unavailable?:boolean): void;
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

const titles = ["Соберите презентацию", "Выберите оформление", "Попробуйте показ"];
const labels = ["Данные", "Оформление", "Показ"];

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
  const [playing, setPlaying] = useState(false);
  const [answer, setAnswer] = useState<number>();
  const choiceKey = "cuestage:demo:" + user.login;
  const allowed = session.enabledPackIds ?? [...DESIGN_IDS];
  const styles = allowed.length ? DESIGN_PACKS.filter(p => allowed.includes(p.id)) :
    [{id:"classic" as const, name:"Стандартный"}];
  const [selection, setDesign] = useState<DesignId | "classic" | undefined>(() => {
    if (step !== 2) return;
    try { return styles.find(s => s.id === sessionStorage.getItem(choiceKey))?.id; }
    catch { return undefined; }
  });
  const design = styles.find(s => s.id === selection)?.id;
  const style = styles.find(s => s.id === design) ?? styles[0];
  const heading = useRef<HTMLHeadingElement>(null);
  const project = {...demo, design:style.id === "classic" ? undefined : style.id};
  const building = step === 0 && built > 0 && built < count;
  const stage = step === 2 && playing;
  const question = stage && index === quizIndex;
  const finalSlide = index === count - 1;
  const disabled = busy || building || (step === 1 && !design) || (question && answer === undefined);

  useEffect(() => {
    document.title = "Знакомство с CueStage";
    heading.current?.focus({preventScroll:true});
    window.scrollTo(0,0);
  }, [step, playing]);

  useEffect(() => {
    if (!building) return;
    const id = window.setTimeout(() => { setIndex(built); setBuilt(built+1); }, 420);
    return () => window.clearTimeout(id);
  }, [building, built]);

  async function advance(openCopy=false) {
    if (disabled) return;
    if (step === 0 && !built) {
      setBuilt(matchMedia("(prefers-reduced-motion: reduce)").matches ? count : 1);
      return;
    }
    if (step === 2 && !playing) { setPlaying(true); setIndex(0); return; }
    if (stage && !finalSlide) { setIndex(index + 1); return; }
    setBusy(true);
    setError("");
    try {
      let currentPacks = allowed;
      if (!replay) {
        if (step === 1 && design) {
          try { sessionStorage.setItem(choiceKey,design); } catch { /* The demo also works without browser storage. */ }
        }
        const result = await api<{user:TeamUser}>("/api/onboarding/progress","POST",{step:step + 1});
        currentPacks = await onUser(result.user);
      }
      if (step === 2) {
        const available = style.id === "classic" || currentPacks.includes(style.id);
        onFinish(openCopy && available ? style.id : undefined, openCopy && !available);
      }
      else {
        if (replay) setRepeatStep(step + 1);
        setIndex(0);
      }
    } catch (e) {
      setError(e instanceof TypeError ? "Не удалось сохранить шаг. Проверьте соединение и повторите." : message(e));
    } finally { setBusy(false); }
  }

  useEffect(() => {
    if (!stage) return;
    const key = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || busy) return;
      if (e.key === "ArrowRight" && !finalSlide) void advance();
      if (e.key === "ArrowLeft") setIndex(i => Math.max(0, i - 1));
      if (e.key === "Escape") setPlaying(false);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const action = busy ? "Сохраняем…" : step === 0 ? !built ? "Собрать слайды" : building ? "Собираем…" : "Выбрать оформление" :
    step === 1 ? "К показу" : !playing ? "Начать показ" : finalSlide ? "На главную" : "Далее";
  const intro = step === 0 ? built === count ?
    "Шесть слайдов готовы. Откройте миниатюру, чтобы проверить результат." :
    "Возьмём учебные данные о регистрации. Посмотрим, как из них получатся график, выводы и квиз." :
    step === 1 ? styles.length < 2 ? "Примените доступный стиль ко всем шести слайдам." :
    "Выберите стиль и сравните, как выглядят те же шесть слайдов." :
    "Переключайте слайды кнопками или стрелками на клавиатуре. Цифры на графике пригодятся для квиза.";

  const preview = <div className="cw-stage" key={design + "-" + index}>
    <Preview project={project} index={index} small={!stage} step={question && answer !== undefined ? 1 : 0}/>
  </div>;
  const button = <button className={stage && finalSlide ? "cw-return" : "cw-primary"} disabled={disabled} onClick={() => void advance()}>
    {step === 2 && !playing && <Play size={18} fill="currentColor"/>}{action}
    {!(step === 2 && !playing) && <ArrowRight size={19}/>}
  </button>;

  return <main className="cw cw-demo">
    <header>
      <Logo/>
      <ol aria-label="Этапы демо">{labels.map((label, i) => <li key={label} aria-current={step === i ? "step" : undefined}>
        <span>{i < step ? <Check size={16}/> : i + 1}</span>{label}</li>)}</ol>
      <button disabled={busy} className="cw-leave" onClick={() => stage ? setPlaying(false) : replay ? onFinish() :
        void logout().catch(e => setError(message(e)))}>
        {stage || replay ? <X size={19}/> : <LogOut size={18}/>} {stage ? "Свернуть" : replay ? "Закрыть" : "Выйти"}
      </button>
    </header>
    {stage ? <section className="cw-player">
      <h1 ref={heading} tabIndex={-1} className="sr-only">Показ презентации</h1>
      {preview}
      {finalSlide && <div className="cw-finish">
        <div><h2>Демо пройдено</h2><p>Откройте копию в стиле «{style.name}», чтобы заменить учебные данные своими.</p></div>
        <button className="cw-primary" disabled={busy} onClick={() => void advance(true)}>Открыть в редакторе<ArrowRight size={18}/></button>
      </div>}
      {!question && !finalSlide && <div className="cw-notes"><strong><NotebookPen size={17}/>Заметки спикера</strong>{project.slides[index].notes}</div>}
      {question && <div className="cw-quiz">
        <h2>{quiz.title}</h2>
        <div>{quiz.choices.map((choice, i) => <button key={choice} aria-pressed={answer === i}
          data-right={answer !== undefined && i === quiz.correct} disabled={answer !== undefined}
          onClick={() => setAnswer(i)}>{choice}</button>)}</div>
        {answer !== undefined && <p role="status"><strong>{answer === quiz.correct ? "Верно!" : "Правильный ответ — " + quiz.choices[quiz.correct!].toLowerCase() + "."}</strong> {quiz.notes}</p>}
      </div>}
      <div className="cw-controls">
        <button aria-label="Назад" disabled={!index || busy} onClick={() => setIndex(index - 1)}><ChevronLeft/></button>
        <span aria-live="polite">Слайд {index + 1} из {count}</span>
        {button}
      </div>
      {error && <div role="alert">{error}</div>}
    </section> : <section className="cw-tutorial">
      <div className="cw-description">
        <span>Шаг {step + 1} из 3{building && " · Слайд " + built + " из " + count}</span>
        <h1 ref={heading} tabIndex={-1}>{titles[step]}</h1>
        <p aria-live="polite">{intro}</p>
      </div>
      <div className="cw-board">
        {step === 0 && !built ? <ChartData/> : <>
          {preview}
          <div className="cw-strip">
            {demo.slides.map((s,i) => built <= i && step === 0 ? <span key={s.id}/> :
              <button key={s.id} aria-label={"Слайд " + (i+1) + ". " + s.title} disabled={building}
                aria-pressed={index === i} onClick={() => setIndex(i)}>
                <div aria-hidden="true"><Preview project={project} index={i} small/></div>
              </button>)}
          </div>
        </>}
      </div>
      <div className="cw-actions">
        {step === 1 && <div role="group" aria-label="Выберите стиль" className="cw-designs">
          {styles.map(pack => <button aria-pressed={design === pack.id} key={pack.id} disabled={busy} onClick={() => setDesign(pack.id)}>
            <img src={artworkUrl((pack.id === "classic" ? "illus/prep" : designArt[pack.id]))} alt=""/>{pack.name}
            {design === pack.id ? <Check size={20}/> : <ChevronRight size={18}/>}
          </button>)}
        </div>}
        {error && <div role="alert">{error}</div>}
        {button}
      </div>
    </section>}
  </main>;
}

export function Welcome(props: WelcomeProps) {
  const user = props.session.user;
  if (!user || props.invite) return <SignIn {...props}/>;
  return <Lesson key={user.login} {...props} user={user}/>;
}

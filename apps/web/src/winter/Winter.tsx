import { useState, useEffect } from "react";
import { Film, Gift, Heart, Snowflake, Sparkles, Star, TreePine, Undo2 } from "lucide-react";
import type { PresentationSnapshot, WinterState } from "@annual/shared";
import { getSocket } from "../app/socketClient";
import { WinterMusicPanel } from "./Music";
import { usePresentationStore } from "../store/presentationStore";
import "./winter.css";

const scenes = [
  ["gift", Gift, "Предсказания", "Каждый открывает свой подарок на телефоне."],
  ["thanks", Heart, "Спасибо команде", "Покажем имена всех, кто подключался к этому эфиру, даже если они уже ушли."],
  ["stars", Sparkles, "Созвездие команды", "Предложите каждому зажечь свою звезду с телефона. Вместе они сложатся в сердце."],
  ["tree", TreePine, "Зажжём ёлку", "Имена полетят к ёлке. Дождитесь последних вспышек и вместе досчитайте до трёх."],
  ["celebrate", Star, "Зажечь звезду", "Поздравление и салют. Можно запустить, даже если никто не подключился."],
  ["credits", Film, "Финальные титры", "Имена всех участников и финальная открытка. Нажмите ещё раз, чтобы запустить сначала."]
] as const;

export function WinterPanel({snapshot:s}:{snapshot:PresentationSnapshot}) {
  const w = s.winter;
  const [reset, setReset] = useState(false);
  const live = !!s.broadcastLive;
  const voting = [...Object.values(s.interactive.polls), ...Object.values(s.interactive.quizzes)].some(r=>r.phase === "open");
  const blocked = !live || s.blackout || voting;
  const send = (patch:Partial<Pick<WinterState,"snow"|"scene">> & {reset?:boolean}) => {
    setReset(false);
    getSocket()?.emit("winter:set",patch);
  };
  return <section className="dc-pane winter-panel" aria-label="Новогодняя программа">
    <div className="dc-row"><h2>Новый год</h2><button className="dc-btn" aria-pressed={!!w?.snow} disabled={!live}
      onClick={()=>send({snow:!w?.snow})}><Snowflake/>Снег</button></div>
    <WinterMusicPanel key={s.activeDeckId} snapshot={s}/>
    <p>{!live ? "Начните вещание, чтобы включить снег или показать сцену." : s.blackout ? "Снимите чёрный экран." : voting ? "Сначала завершите голосование." : "Снег украшает края слайдов. Выбор сцены сразу выводит её в эфир вместо слайда или заставки."}</p>
    {w && w.scene !== "off" && <button className="dc-btn dc-primary" onClick={()=>send({scene:"off"})}><Undo2/>Вернуться к слайду</button>}
    {scenes.map(([scene,Icon,title,text])=><button key={scene} className="winter-cue" aria-pressed={w?.scene===scene} disabled={blocked}
      onClick={()=>send({scene})}><Icon/><span><b>{title}</b><small>{text}</small></span></button>)}
    <div className="dc-row"><strong role="status">Огоньков: {w?.count ?? 0}</strong>
      {!!w?.count && !reset && <button className="dc-btn" onClick={()=>setReset(true)}>Сбросить огоньки</button>}</div>
    {reset && !!w?.count && <div><p>Погасить огоньки? Все смогут зажечь их заново.</p>
      <button className="dc-btn" onClick={()=>setReset(false)}>Отмена</button>
      <button className="dc-btn" onClick={()=>send({reset:true})}>Погасить</button></div>}
  </section>;
}

const fortunes = [
  "В январе ты откроешь старую заметку и поймёшь, что это готовый план нового проекта.",
  "Твоё «а что, если…» на встрече станет любимой функцией пользователей.",
  "В этом году тебе скажут «мы всегда так делали», а потом попросят показать твой способ ещё раз.",
  "Однажды ты закроешь все вкладки браузера. И даже вспомнишь, зачем открывал первую.",
  "Весной тебя позовут на кофе, а к лету у вас уже будет общий проект.",
  "Твой самый короткий созвон подарит команде самую долгожданную идею.",
  "Ты найдёшь способ делать за пять минут то, на что раньше уходил весь понедельник.",
  "Кто-то сохранит твоё сообщение в избранное и перечитает его в трудный день.",
  "В твоём календаре появится целый день без встреч. Береги его, он волшебный.",
  "В этом году ты услышишь: «А помнишь, как всё началось с твоей шутки?»",
  "Твой черновик с названием «просто идея» однажды откроет большую презентацию.",
  "В 2027-м ты научишь коллегу своему любимому приёму, а взамен получишь два новых.",
  "В самый загруженный день кто-то напишет: «Я уже сделал, иди отдыхай». И это будет правда.",
  "Лучшая идея года придёт на прогулке. На всякий случай гуляй почаще.",
  "В этом году твоя фраза станет командным мемом. Стикеры не заставят себя ждать.",
  "Тебя ждёт отпуск, за который ты ни разу не откроешь рабочий чат. Даже из любопытства.",
  "В 2027 году твоя зарплата и твои ожидания наконец-то найдут общий язык.",
  "Тебя ждёт встреча, которая действительно могла быть письмом. И в этот раз она им и станет.",
  "В новом году ты однажды скажешь «сейчас быстренько сделаю» и действительно быстренько сделаешь.",
  "Твоё «доброе утро» в рабочем чате однажды станет началом очень прибыльной истории.",
  "В 2027 году звёзды сулят тебе финансовый рост. Начни с проверки зарплатной карты после премии.",
  "Тебя ждёт повышение. Как минимум — уровня комфорта твоего рабочего места. Но звёзды намекают на большее.",
  "В новом году ты научишься определять по одному слову «Привет», насколько сильно изменятся твои планы на день.",
  "Однажды ты отправишь файл с названием «Финал» — и он действительно окажется финальным.",
  "В этом году твои KPI будут расти быстрее, чем количество непрочитанных сообщений в рабочих чатах.",
  "В 2027 году тебе удастся невозможное — согласовать всё с первого раза. Свидетели будут рассказывать об этом годами.",
  "В новом году твой статус «Не беспокоить» неожиданно начнёт работать.",
  "Тебя ждёт приятный сюрприз от руководства. И нет, это не новая задача со сроком «вчера».",
  "В этом году ты станешь тем самым человеком, про которого говорят: «А давайте у него спросим, он точно знает».",
  "Однажды в пятницу в 17:59 тебе напишут: «Хороших выходных!» И больше ничего.",
  "В новом году твой внутренний перфекционист подружится со словом «достаточно». У вас появится много свободного времени.",
  "В 2027 году корпоративная магия превратит одно твоё «было бы неплохо» в официальный бюджет.",
  "Тебя ждёт настолько удачный рабочий день, что даже Excel не спросит, точно ли ты хочешь сохранить изменения.",
  "В новом году ты проведёшь созвон, после которого у всех станет меньше задач, а не больше.",
  "В 2027 году твой баланс между работой и личной жизнью наконец-то перестанет напоминать акробатический номер.",
  "В конце следующего года, подводя итоги, ты удивишься, сколько всего успел. А потом вспомнишь, какая у тебя команда. 💜"
];

export function WinterPhone({winter:w}:{winter:WinterState}) {
  const lit = usePresentationStore(s=>s.winterLit===w.round);
  const id = usePresentationStore(s=>s.participantId || s.audienceId);
  // Stable per attendee even after reloading or switching away from the gift.
  const index = Array.from(id).reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,0) % fortunes.length;
  const [open,setOpen] = useState(false);
  const name = usePresentationStore(s=>s.audienceName);
  const [shining,shine] = useState(false);
  useEffect(()=>{
    if (!shining) return;
    const timer = window.setTimeout(()=>shine(false),2200);
    return ()=>window.clearTimeout(timer);
  },[shining]);
  const tree = w.scene === "tree";
  const gift = w.scene === "gift";
  const Icon = gift ? open ? Sparkles : Gift : tree ? lit ? Star : TreePine : w.scene==="thanks" ? Heart : Star;
  return <section key={w.scene} className="winter-phone" data-bright={(tree && lit) || w.scene==="celebrate"} aria-live="polite">
    {((gift && open) || (tree && lit) || w.scene==="celebrate") && <div aria-hidden="true" className="winter-rays">
      {Array.from({length:16},(_,i)=><i key={i} style={{transform:`rotate(${i*22.5}deg)`}}>✦</i>)}
    </div>}
    <div className="winter-seal" key={`${open}-${lit}-${w.scene}`}><Icon size={64} strokeWidth={1.6}/></div>
    <strong>CORE · 2027</strong>
    {w.scene==='stars' ? <><h2>{name}, одна из этих звёзд — твоя!</h2><p>Посмотри на большой экран и нажми кнопку.</p>
      <button disabled={shining} onClick={()=>{getSocket()?.emit('winter:shine',{started:w.sceneStartedAt!});shine(true);}}>{shining?'Твоя звезда сияет!':'Зажечь мою звезду'}</button></> :
    w.scene==='credits' ? <><h2>Спасибо, {name}!</h2><p>В этом году ты в главных ролях. Увидимся в 2027-м!</p></> :
    gift ? <><h2>{open ? "Твоё предсказание" : "Подарок для тебя"}</h2>
      {open ? <p>{fortunes[index]}</p> : <button onClick={()=>setOpen(true)}>Открыть подарок</button>}</> :
    tree ? <><h2>{lit ? "Твой огонёк на ёлке!" : "Зажжём ёлку вместе"}</h2>
      {!lit && <p>Когда зажжёшь огонёк, твоё имя появится на общем экране.</p>}
      <p>Огоньков на ёлке: {w.count}</p>
      {!lit && <button onClick={()=>getSocket()?.emit("winter:light",{round:w.round})}>Зажечь огонёк</button>}</> :
    w.scene==="thanks" ? <><h2>Спасибо тебе!</h2><p>За помощь, когда горели сроки. За добрые слова. За то, что мы прошли этот год вместе.</p></> :
    <><h2>С Новым 2027 годом!</h2><p>Пусть рядом будут люди, с которыми хочется делиться и идеями, и мандаринами.</p></>}
  </section>;
}

import { useState } from "react";
import type { InteractiveStyle, Slide, PollConfig, QuizConfig } from "@annual/shared";
import { ImageUploader } from "./ImageUploader";
import { EditorDialog } from "../local/EditorDialog";
import { InteractiveBackground } from "./InteractiveBackground";
import { BackgroundImageEditor } from "./BackgroundImageEditor";

type Activity = Extract<Slide, {layout:"interactive"}>;
function mergeStyle(style: InteractiveStyle | undefined, patch: Partial<InteractiveStyle>) {
  const next = { ...style, ...patch };
  for (const key of Object.keys(next) as (keyof InteractiveStyle)[]) {
    if (next[key] === undefined) delete next[key];
  }
  return Object.keys(next).length ? next : undefined;
}

type Props = {
  slide: Activity;
  allSlides: Slide[];
  polls: Record<string, PollConfig>;
  quizzes: Record<string, QuizConfig>;
  color: string;
  ink: string;
  authHeaders: Record<string,string>;
  change: (update: (slide:Slide)=>Slide)=>void;
  copy: (ids:Set<string>)=>void;
};

export function ActivityStyleEditor({slide, allSlides, polls, quizzes, color, ink, authHeaders, change, copy}:Props) {
  const [targets,setTargets] = useState<Set<string>>();
  const s = slide.data.style ?? {};
  const quiz = slide.data.interactiveType === "quiz";
  const results = slide.data.interactiveType === "quiz-results";
  const mode = polls[slide.data.interactiveId]?.pollMode;
  const cards = quiz || results || !mode || mode === "choice";
  const custom = Boolean(slide.data.backgroundColor || (s.background && s.background !== "color"));
  const update = (patch: Partial<InteractiveStyle>) => change(cur => cur.layout === "interactive" ?
    { ...cur, data:{...cur.data,style:mergeStyle(cur.data.style,patch)} } : cur);
  const background = (backgroundColor?:string) => change(cur => cur.layout === "interactive" ?
    { ...cur, data:{...cur.data, backgroundColor, style:backgroundColor ? cur.data.style :
      mergeStyle(cur.data.style, {background:undefined, gradientColor:undefined, backgroundVideoUrl:undefined,
        backgroundImageUrl:undefined, backgroundImageFit:undefined, backgroundImageTone:undefined})} } : cur);
  const select = (label:string,key:keyof InteractiveStyle,options:Record<string,string>) =>
    <label className="ep-label">{label}<select className="ep-input" value={String(s[key] ?? Object.keys(options)[0])} onChange={e=>update({[key]:e.target.value})}>
      {Object.entries(options).map(([v,t])=><option key={v} value={v}>{t}</option>)}
    </select></label>;
  const range = (label:string,key:keyof InteractiveStyle,initial:number,min:number,max:number,unit:string) =>
    <label className="ep-label">{label} · {Number(s[key] ?? initial)}{unit}
      <input type="range" min={min} max={max} value={Number(s[key] ?? initial)}
        onChange={e=>update({[key]:e.target.valueAsNumber})}/>
    </label>;
  const tint = (label:string,key:keyof InteractiveStyle,initial:string) =>
    <div className="ep-tint"><label className="ep-label">{label}<input type="color" className="ep-color" value={String(s[key] ?? initial)}
      onChange={e=>update({[key]:e.target.value})}/></label>
      {s[key] && <button type="button" className="ep-link ep-quiet" onClick={()=>update({[key]:undefined})} aria-label={"Сбросить " + label}>Сбросить</button>}
    </div>;
  const options = allSlides.flatMap((item,i)=>{
    if (item.id === slide.id || item.layout !== "interactive") return [];
    const { interactiveId:id, interactiveType:kind }=item.data;
    const title = kind === "quiz-results" ? item.data.headline : (kind === "quiz" ? quizzes : polls)[id]?.question;
    return [{id:item.id, title:(i+1)+". "+(title || "Интерактив")}];
  });
  return <div className="ep-fields">
    <div>
      <span className="ep-label">Источник фона</span>
      <div className="cs-segments ep-seg mt-1.5" role="group" aria-label="Источник фона">
        <button aria-pressed={!custom} onClick={()=>background()}>Из темы</button>
        <button aria-pressed={custom && s.background!=="image"} onClick={()=>{
          if (s.background==="image") change(cur=>cur.layout==="interactive" ? {...cur, data:{
            ...cur.data, backgroundColor:cur.data.backgroundColor || color,
            style:mergeStyle(cur.data.style, {background:"color"})
          }} : cur);
          else background(color);
        }}>Свой фон</button>
        <button aria-pressed={s.background==="image"} onClick={()=>update({background:"image"})}>Картинка</button>
      </div>
    </div>
    {custom && s.background!=="image" && <p className="cs-tip">Свой фон сохраняется при смене темы. Чтобы вернуть фон темы, выберите «Из темы».</p>}
    {s.background!=="image" && select("Заливка","background",{color:"Цвет",gradient:"Два цвета",video:"Видео"})}
    {s.background === "image" ?
      <BackgroundImageEditor slide={slide} ink={ink} authHeaders={authHeaders} onChange={image => update({
        background:image ? "image" : undefined, backgroundImageUrl:image?.url,
        backgroundImageFit:image?.fit, backgroundImageTone:image?.tone
      })}/> :
      s.background === "video" ?
      <ImageUploader key={s.background} uploadOnly acceptVideo authHeaders={authHeaders}
        label="Видео без звука" imageUrl={s.backgroundVideoUrl}
        onChangeUrl={backgroundVideoUrl=>update({backgroundVideoUrl})}/> :
      <InteractiveBackground color={color} custom={custom} onChange={background}/>}
    {s.background==="gradient" && tint("Второй цвет","gradientColor","#9677ff")}
    <details className="ep-more"><summary>{results ? "Заголовок" : "Текст вопроса"}</summary><div className="ep-stack">
      {select("Шрифт","font",{default:"Как в теме",system:"Системный",serif:"С засечками",mono:"Как в коде"})}
      {range("Размер","questionSize",100,65,125,"%")}
      {tint("Цвет текста","textColor","#211d31")}
      <label className="ep-check"><input type="checkbox" checked={s.bold ?? (slide.design !== "brand")} onChange={e=>update({bold:e.target.checked})}/> Жирный</label>
    </div></details>
    {cards && <details className="ep-more"><summary>Карточки и результат</summary><div className="ep-stack">
      {tint("Цвет карточек","cardColor","#ffffff")}
      {range("Непрозрачность","cardOpacity",100,20,100,"%")}
      {range("Скругление углов","cardRadius",20,0,60," px")}
      {tint("Обводка","cardBorder","#6741d9")}
      {tint(quiz?"Правильный ответ":results?"Призовые места":"Лидер","winnerColor","#ffdd2d")}
      {select("Выделение","winnerEffect",{fill:"Заливка",outline:"Контур",glow:"Свечение"})}
    </div></details>}
    <details className="ep-more"><summary>{quiz?"Таймер, QR-код и иллюстрация":"QR-код и иллюстрация"}</summary><div className="ep-stack">
      {quiz && <>
        {select("Таймер","timer",{inline:"В строке",right:"Справа",hidden:"Скрыть"})}
        {s.timer!=="hidden" && range("Размер таймера","timerSize",100,80,150,"%")}
      </>}
      {select("Боковой блок","side",{auto:"Авто",qr:"QR-код",image:"Иллюстрация",none:"Скрыть"})}
      {s.side!=="none" && select("Расположение","sidePosition",{right:"Справа",left:"Слева"})}
      {s.side!=="none" && s.side!=="image" && <>
        {range("Размер QR-кода","qrSize",100,60,110,"%")}
        <p className="ep-hint">Код появится, когда эфир открыт для зрителей.</p>
      </>}
      {s.side==="image" && <ImageUploader uploadOnly authHeaders={authHeaders} imageUrl={s.illustrationUrl}
        label="Своя иллюстрация" onChangeUrl={illustrationUrl=>update({illustrationUrl})}/>}
    </div></details>
    <details className="ep-more"><summary>Анимация содержимого</summary><div className="ep-stack">
      {select("Появление","animation",{none:"Без анимации",fade:"Плавно",slide:"Снизу"})}
      {s.animation && s.animation!=="none" && range("Длительность","durationMs",300,100,900," мс")}
    </div></details>
    {options.length>0 && <button type="button" className="ep-btn ep-chip self-start" onClick={()=>setTargets(new Set())}>Копировать оформление…</button>}
    {targets && <EditorDialog title="Копировать оформление" close={()=>setTargets(undefined)} footer={<>
      <button className="le-button" onClick={()=>setTargets(undefined)}>Отмена</button>
      <button className="le-button le-play" disabled={!targets.size} onClick={()=>{copy(targets);setTargets(undefined)}}>Применить · {targets.size}</button>
    </>}>
      <p>Оформление выбранных интерактивов заменится. Вопросы и ответы сохранятся.</p>
      <div className="ep-stack">
        <button type="button" className="ep-btn ep-chip self-start" onClick={()=>setTargets(new Set(targets.size===options.length?[]:options.map(x=>x.id)))}>
          {targets.size===options.length?"Снять выделение":"Выбрать все интерактивы"}
        </button>
        {options.map(o=><label key={o.id} className="ep-check">
          <input type="checkbox" checked={targets.has(o.id)} onChange={e=>{
            const next=new Set(targets); if(e.target.checked)next.add(o.id);else next.delete(o.id);setTargets(next)
          }}/>{o.title}
        </label>)}
      </div>
    </EditorDialog>}
  </div>;
}

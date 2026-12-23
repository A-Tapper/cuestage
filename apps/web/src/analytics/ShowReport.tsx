import type { Sheet } from './workbook';

export type Show = {
  started:number; ended:number|null; until:number; unique:number; engaged:number; peak:number;
  slides:{number:number;visits:number;ms:number;peak:number;actions:number}[];
  timeline:{minute:number;joined:number;left:number;online:number}[];
  actions:{poll:number;quiz:number;vote:number;question:number;reaction:number};
  questions:{text:string;answered:boolean;upvotes:number}[];
  ranking:{correct:number;score:number}[];
  polls:{question:string;total:number;result:string}[];
};
const seconds=(ms:number)=>Math.round(ms/100)/10;
export const date=(ts:number)=>new Date(ts).toLocaleString('ru-RU');
const engagement=(s:Show)=>s.unique ? Math.round(100*s.engaged/s.unique)+'%' : '—';
export function sheets(s:Show,title:string):Sheet[] {
  return [
    {name:'Эфир',rows:[[title,date(s.started)], [s.ended?'Конец':'Срез на',date(s.until)],['Длительность, с',seconds(s.until-s.started)],
      ['Зрителей',s.unique],['Пик',s.peak],['Активных',s.engaged],['Вовлечённость',engagement(s)]]},
    {name:'Слайды',rows:[['№','Показов','Время, с','Пик','Действий'],...s.slides.map(r=>[r.number,r.visits,seconds(r.ms),r.peak,r.actions])]},
    {name:'Аудитория',rows:[['Минута','Пришли','Ушли','В зале'],...s.timeline.map(r=>[r.minute+1,r.joined,r.left,r.online])]},
    {name:'Действия',rows:[['Тип','Количество'],['Опросы и игры',s.actions.poll],['Ответы в квизах',s.actions.quiz],['Вопросы',s.actions.question],['Изменения голосов за вопросы',s.actions.vote],['Реакции',s.actions.reaction]]},
    {name:'Вопросы по популярности',rows:[['Вопрос','Голоса','Статус'],...s.questions.map(q=>[q.text,q.upvotes,q.answered?'Есть ответ':'Без ответа'])]},
    {name:'Рейтинг квиза',rows:[['Место','Верно','Баллы'],...s.ranking.map((r,i)=>[i+1,r.correct,r.score])]},
    {name:'Опросы и игры',rows:[['Вопрос','Ответов','Результат'],...(s.polls??[]).map(r=>[r.question,r.total,r.result])]}
  ];
}
function Table({sheet}:{sheet:Sheet}) {
  const [head,...rows]=sheet.rows;
  return <section><h2>{sheet.name}</h2>
    {!rows.length?<p>Нет данных за этот эфир.</p>:<div className="rep-scroll"><table>
      <thead><tr>{head.map((h,i)=><th key={i}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((row,i)=><tr key={i}>{row.map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody>
    </table></div>}
  </section>;
}
export function ShowReport({show:s}:{show:Show}) {
  const [,slides,audience,actions,questions,ranking,polls]=sheets(s,'');
  return <div className="rep-show">
    <p>{date(s.started)} — {date(s.until)} · {s.ended?'Завершён':'В эфире'} · {seconds(s.until-s.started)} с</p>
    <dl>{[['Зрителей',s.unique],['Пик одновременно',s.peak],['Активных',s.engaged],['Вовлечённость',engagement(s)]].map(([label,n])=><div key={label}><dt>{label}</dt><dd>{n}</dd></div>)}</dl>
    <p>Активные — зрители, совершившие хотя бы одно действие. Несколько вкладок одного зрителя учитываются как одно подключение. Время слайда не включает заставку, затемнение и экран вопросов.</p>
    <div className="rep-grid"><div><Table sheet={slides}/><Table sheet={audience}/><p>Показаны минуты с изменениями подключений и численность после них.</p></div>
      <div><Table sheet={actions}/><Table sheet={ranking}/><p>Топ-10 по сохранённым ответам без имён. Сброс раунда удаляет его баллы, но не число действий.</p></div></div>
    <Table sheet={polls}/>
    <Table sheet={questions}/><p>Без ответа: {s.questions.filter(q=>!q.answered).length}. Скрытые вопросы исключены. Перед передачей файла проверьте текст вопросов.</p>
  </div>;
}

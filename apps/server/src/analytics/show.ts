import { createHmac, randomUUID } from 'node:crypto';
import type { BroadcastRoom } from '../state/broadcastManager.js';
import type { AppDatabase } from '../db/database.js';
import { mergeWords } from '../interactive/plugins/poll.plugin.js';

type Screen = ReturnType<BroadcastRoom['store']['getSnapshot']>;
type SlideStat = { id:string; number:number; ms:number; visits:number; peak:number; actions:number };
type Metric = 'poll'|'quiz'|'question'|'vote'|'reaction';
type Active = {
  started:number; salt:string; seen:Set<string>; engaged:Set<string>; peak:number;
  slides:SlideStat[]; timeline:{minute:number; joined:number; left:number; online:number}[];
  actions:Record<Metric,number>;
};
type Checkpoint = Omit<Active,'seen'|'engaged'> & {seen:string[]; engaged:string[]; broadcast:number|null};
type Tracker = {
  db:AppDatabase; sockets:Map<string,string>; online:Map<string,number>;
  active?:Active; visible?:SlideStat; since:number; written:number;
};
const trackers = new WeakMap<BroadcastRoom,Tracker>();
const liveKey = (id:string) => `report_live:${id}`;
const historyKey = (id:string) => `report_history:${id}`;
const hash = (a:Active,id:string) => createHmac('sha256',a.salt).update(id).digest('hex');

// Keep socket identities in RAM only. A restart is a new connection, not a new viewer.
export function attachReport(db:AppDatabase,room:BroadcastRoom) {
  const t:Tracker = {db,sockets:new Map(),online:new Map(),since:0,written:0};
  trackers.set(room,t);
  if (!room.isLive) return;
  const old = db.getKv<Checkpoint|null>(liveKey(room.deckId),null);
  if (old && old.broadcast===room.startedAt) {
    t.active={...old,seen:new Set(old.seen),engaged:new Set(old.engaged)};
    const last=old.timeline.at(-1);
    if(last?.online) presence(t,0,last.online);
    recordScreen(room,room.store.getSnapshot());
  } else beginReport(room);
}

function advance(t:Tracker,now:number) {
  if(t.visible) t.visible.ms+=Math.max(0,now-t.since);
  t.since=now;
}
function save(room:BroadcastRoom,t:Tracker,force=false) {
  const now=Date.now(), a=t.active;
  if(!a || (!force && now-t.written<1000)) return;
  advance(t,now);
  t.written=now;
  // Statistics must not interrupt the show: the next save repeats everything.
  try { t.db.setKv(liveKey(room.deckId),{...a,broadcast:room.startedAt,seen:[...a.seen],engaged:[...a.engaged]}); }
  catch(error) { console.error('Show report was not saved',error); }
}
export function flushReport(room:BroadcastRoom|null) {
  if(!room) return;
  const t=trackers.get(room);
  if(t?.active) save(room,t,true);
}
export function beginReport(room:BroadcastRoom) {
  const t=trackers.get(room);
  if(!t || t.active || !room.isLive) return;
  const a:Active={started:Date.now(),salt:randomUUID(),seen:new Set(),engaged:new Set(),peak:0,
    slides:[],timeline:[],actions:{poll:0,quiz:0,question:0,vote:0,reaction:0}};
  t.active=a;
  for(const id of t.online.keys()) a.seen.add(hash(a,id));
  presence(t,t.online.size,0);
  recordScreen(room,room.store.getSnapshot());
  save(room,t,true);
}
function presence(t:Tracker,joined:number,left:number) {
  const a=t.active!;
  const minute=Math.max(0,Math.floor((Date.now()-a.started)/60000));
  let row=a.timeline.at(-1);
  if(!row || row.minute!==minute) {
    row={minute,joined:0,left:0,online:0};
    a.timeline.push(row);
  }
  row.joined+=joined; row.left+=left; row.online=t.online.size;
  a.peak=Math.max(a.peak,row.online);
  if(t.visible) t.visible.peak=Math.max(t.visible.peak,row.online);
}
export function recordPresence(room:BroadcastRoom,socket:string,participant:string|null) {
  const t=trackers.get(room);
  if(!t) return;
  const prev=t.sockets.get(socket);
  if(prev===participant) return;
  if(prev) {
    t.sockets.delete(socket);
    const count=t.online.get(prev)!-1;
    if(count) t.online.set(prev,count);
    else { t.online.delete(prev); if(t.active) presence(t,0,1); }
  }
  if(participant) {
    t.sockets.set(socket,participant);
    const count=t.online.get(participant)??0;
    t.online.set(participant,count+1);
    if(t.active && !count) {
      t.active.seen.add(hash(t.active,participant));
      presence(t,1,0);
    }
  }
  save(room,t);
}
export function recordScreen(room:BroadcastRoom,state:Screen) {
  const t=trackers.get(room);
  if(!t?.active) return;
  const index=state.currentSlideIndex;
  const slide=state.curtainOpen && !state.blackout && !state.interactive.qaScreenOpen && room.views.stage.slides[index];
  if((slide ? slide.id : undefined)===t.visible?.id) {save(room,t); return;}
  advance(t,Date.now());
  t.visible=undefined;
  if(slide) {
    let row=t.active.slides.find(s=>s.id===slide.id);
    if(!row) {
      row={id:slide.id,number:index+1,ms:0,visits:0,peak:0,actions:0};
      t.active.slides.push(row);
    }
    row.visits++;
    row.peak=Math.max(row.peak,t.online.size);
    t.visible=row;
  }
  save(room,t,true);
}
export function recordAction(room:BroadcastRoom,id:string,code:string) {
  const t=trackers.get(room);
  if(!t?.active || !t.online.has(id)) return;
  const kind:Metric=code==='REACTION'?'reaction':code==='QA_SUBMIT_ERROR'?'question':
    code==='QA_UPVOTE_ERROR'?'vote':code.startsWith('QUIZ_')?'quiz':'poll';
  t.active.actions[kind]++;
  t.active.engaged.add(hash(t.active,id));
  if(t.visible) t.visible.actions++;
  save(room,t);
}

function pollResults(t:Tracker,room:BroadcastRoom,start:number,end:number) {
  const votes=t.db.db.prepare(`SELECT option_index AS value,COUNT(*) AS n,MAX(is_winner) AS winner
    FROM poll_votes WHERE poll_id=? AND updated_at BETWEEN ? AND ? GROUP BY option_index`);
  const words=t.db.db.prepare(`SELECT word, COUNT(*) AS count FROM poll_words WHERE poll_id=?
    AND created_at BETWEEN ? AND ? GROUP BY word ORDER BY count DESC, word`);
  return (room.interactive.poll?.getExportData()??[]).flatMap(p=>{
    const key=`${room.deckId}::${p.id}`;
    const rows=votes.all(key,start,end) as {value:number;n:number;winner:number}[];
    const labels:string[]=[];
    let total=rows.reduce((sum,r)=>sum+r.n,0);
    if(p.pollMode==='wordcloud') {
      const entries=mergeWords(words.all(key,start,end) as {word:string;count:number}[]);
      total=entries.reduce((sum,r)=>sum+r.count,0);
      labels.push(...entries.map(r=>`${r.word}: ${r.count}`));
    } else if(p.pollMode==='guess'||p.pollMode==='wheel') {
      if(p.targetNumber!==undefined) labels.push(`Загадано: ${p.targetNumber}`);
      if(p.winnerName && rows.some(r=>r.winner)) labels.push(p.winnerGuess!==undefined?`Ответ победителя: ${p.winnerGuess}`:'Победитель выбран');
    } else {
      if(total && (p.pollMode==='rating'||p.pollMode==='scale')) labels.push(`Среднее: ${(rows.reduce((n,r)=>n+(r.value+1)*r.n,0)/total).toFixed(2)}`);
      labels.push(...rows.map(r=>`${p.options[r.value]?.label??'—'}: ${r.n}`));
    }
    return total?[{question:p.question,total,result:labels.join(' · ')}]:[];
  });
}

// The engine's export spans multiple shows. Restrict the ranking and Q&A to
// records created during this show, then archive only anonymous results.
function summary(t:Tracker,room:BroadcastRoom,ended:number|null) {
  const a=t.active!, until=ended??Date.now();
  advance(t,until);
  const quizzes=Object.keys(room.views.config.quizzes??{}).map(id=>`${room.deckId}::${id}`);
  const ranking=quizzes.length ? t.db.db.prepare(`SELECT SUM(points) AS score, SUM(is_correct) AS correct
    FROM quiz_answers WHERE quiz_id IN (${quizzes.map(()=>'?').join(',')}) AND answered_at BETWEEN ? AND ?
    GROUP BY audience_id ORDER BY score DESC, correct DESC, MIN(answered_at) LIMIT 10`)
    .all(...quizzes,a.started,until) as {score:number;correct:number}[] : [];
  const questions=room.interactive.qa.getQuestions().list
    .filter(q=>!q.hidden && q.createdAt>=a.started && q.createdAt<=until)
    .map(({text,answered,upvotes})=>({text,answered,upvotes})).sort((x,y)=>y.upvotes-x.upvotes);
  return {started:a.started,ended,until,unique:a.seen.size,engaged:a.engaged.size,peak:a.peak,
    slides:a.slides.map(({number,visits,ms,peak,actions})=>({number,visits,ms,peak,actions})),
    actions:{...a.actions},timeline:a.timeline.map(row=>({...row})),questions,ranking,polls:pollResults(t,room,a.started,until)};
}
export function readReports(room:BroadcastRoom) {
  const t=trackers.get(room);
  if(!t) return [];
  const history=t.db.getKv<ReturnType<typeof summary>[]>(historyKey(room.deckId),[]);
  if(t.active) history.unshift(summary(t,room,null));
  return history;
}
export function endReport(room:BroadcastRoom) {
  const t=trackers.get(room);
  if(!t?.active) return;
  const history=t.db.getKv<ReturnType<typeof summary>[]>(historyKey(room.deckId),[]);
  t.db.setKv(historyKey(room.deckId),[summary(t,room,Date.now()),...history.slice(0,19)]);
  t.db.db.prepare('DELETE FROM kv_state WHERE key=?').run(liveKey(room.deckId));
  t.active=t.visible=undefined;
}
export function dropReport(db:AppDatabase,id:string,room?:BroadcastRoom) {
  db.db.prepare('DELETE FROM kv_state WHERE key IN (?,?)').run(liveKey(id),historyKey(id));
  if(room) trackers.delete(room);
}
export function resetReport(room:BroadcastRoom) {
  const t=trackers.get(room);
  if(!t) return;
  dropReport(t.db,room.deckId);
  t.active=t.visible=undefined;
  beginReport(room);
}

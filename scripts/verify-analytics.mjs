import assert from 'node:assert/strict';
import { register } from 'tsx/esm/api';
import JSZip from 'jszip';
const unregister=register();
const {createDatabase}=await import('../apps/server/src/db/database.ts');
const {attachReport,beginReport,endReport,dropReport,readReports,resetReport,recordAction,recordScreen,recordPresence}=await import('../apps/server/src/analytics/show.ts');
const {sheets}=await import('../apps/web/src/analytics/ShowReport.tsx');
const {workbook}=await import('../apps/web/src/analytics/workbook.ts');
const db=createDatabase(':memory:');
const realNow=Date.now;
let now=100000;
Date.now=()=>now;
try {
  const state={currentSlideIndex:0,curtainOpen:false,blackout:false,interactive:{qaScreenOpen:false}};
  const room={deckId:'x',isLive:false,startedAt:null,store:{getSnapshot:()=>state},
    views:{config:{quizzes:{round:{}}},stage:{slides:[{id:'one'},{id:'two'}]}},
    interactive:{poll:{getExportData:()=>[
      {id:'p',pollMode:'scale',question:'Оценка',options:[{label:'1'},{label:'2'}]},
      {id:'w',pollMode:'wordcloud',question:'Слова',options:[]},
      {id:'g',pollMode:'guess',question:'Число',targetNumber:10,winnerGuess:8,winnerName:'secret'}]},qa:{getQuestions:()=>({list:[
      {createdAt:100001,author:'secret',text:'=1+1 & <2',upvotes:4,answered:false},
      {createdAt:100001,hidden:true,text:'secret'}, {createdAt:1,text:'too old'}]})}}};
  attachReport(db,room);
  recordPresence(room,'tab','secret-id');
  recordPresence(room,'tab2','secret-id');
  recordAction(room,'secret-id','REACTION');
  assert.deepEqual(readReports(room),[]);
  room.isLive=true;room.startedAt=now;beginReport(room);
  const insert=db.db.prepare('INSERT INTO quiz_answers VALUES (?, ?, ?, 1, 1, ?, ?)');
  insert.run('x::round','secret-id','secret',700,now+1);
  insert.run('other::round','secret-id','secret',800,now+1);
  insert.run('x::round','stale','secret',900,now-1);
  const vote=db.db.prepare('INSERT INTO poll_votes(poll_id,audience_id,option_index,updated_at,is_winner) VALUES (?,?,?,?,?)');
  vote.run('x::p','secret',1,now+1,0);vote.run('x::p','stale',0,now-1,0);vote.run('x::g','secret',8,now+1,1);
  const say=db.db.prepare('INSERT INTO poll_words(poll_id,audience_id,word,created_at) VALUES (?,?,?,?)');
  for(const word of ['Рост','рост','РОСТ']) say.run('x::w',word,word,now+1);
  for(let i=0;i<59;i++) say.run('x::w','v'+i,'Слово '+i,now+1);
  now+=3100;state.curtainOpen=true;recordScreen(room,state);
  recordAction(room,'secret-id','QUIZ_ANSWER_ERROR');
  recordPresence(room,'tab',null);
  now+=1500;state.blackout=true;recordScreen(room,state);
  now+=500;state.blackout=false;recordScreen(room,state);
  recordPresence(room,'tab2',null);
  now+=1000;state.currentSlideIndex=1;recordScreen(room,state);
  now+=60000;recordPresence(room,'newtab','secret-id');recordPresence(room,'third','viewer');
  now+=1000;recordScreen(room,state);
  const recovered={...room};attachReport(db,recovered);
  recordPresence(recovered,'fourth','secret-id');
  endReport(recovered);
  const [s]=readReports(recovered);
  assert.deepEqual(s.slides[0],{number:1,visits:2,ms:2500,peak:1,actions:1});
  assert.equal(s.slides[1].ms,61000);
  assert.equal(s.unique,2);assert.equal(s.peak,2);assert.equal(s.engaged,1);
  assert.equal(s.timeline[0].joined,1);assert.equal(s.timeline[0].left,1);
  assert.equal(s.actions.quiz,1);assert.equal(s.actions.reaction,0);
  assert.deepEqual(s.ranking,[{score:700,correct:1}]);assert.equal(s.questions.length,1);
  assert.equal(s.polls[0].total,1);assert.match(s.polls[0].result,/2\.00/);assert.match(s.polls[2].result,/победителя: 8/);
  assert.equal(s.polls[1].total,62);assert.equal(s.polls[1].result.split(' · ').length,60);assert.match(s.polls[1].result,/^рост: 3 /i);
  assert.doesNotMatch(JSON.stringify(s),/secret|too old|salt/);
  now+=100; recovered.startedAt=now;beginReport(recovered);
  assert.equal(readReports(recovered).length,2);
  assert.deepEqual(readReports(recovered)[0].ranking,[]);
  assert.deepEqual(readReports(recovered)[0].questions,[]);
  const other={...room,deckId:'other'};attachReport(db,other);endReport(other);
  resetReport(recovered);assert.equal(readReports(recovered).length,1);assert.equal(readReports(recovered)[0].engaged,0);
  dropReport(db,'x',recovered);assert.deepEqual(readReports(recovered),[]);assert.equal(readReports(other).length,1);
  const xlsx=await workbook(sheets(s,'Тест'));
  const zip=await JSZip.loadAsync(await xlsx.arrayBuffer());
  const xml=await zip.file('xl/worksheets/s4.xml').async('text');
  assert.match(xml,/inlineStr/);assert.match(xml,/=1\+1 &amp; &lt;2/);assert.doesNotMatch(xml,/secret|<f>/);
  assert.match(await zip.file('xl/worksheets/s1.xml').async('text'),/<v>2.5<\/v>/);
  console.log('Analytics: timing, deduplication, reconnect, isolation, recovery, reset, ranking, privacy, XLSX OK');
} finally { Date.now=realNow;db.close();unregister(); }

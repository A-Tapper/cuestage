// Run after building shared and server: node apps/server/test/winter.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io } from 'socket.io-client';
import { startPresentationServer } from '../dist/index.js';

const dir = mkdtempSync(join(tmpdir(), 'winter-test-'));
const start = () => startPresentationServer({ port:0, host:'127.0.0.1', directorPin:'9981', teamMode:false,
  dbPath:join(dir, 'test.sqlite'), uploadsDir:join(dir, 'uploads') });
let server = await start();
const base = () => `http://127.0.0.1:${server.app.server.address().port}`;
const sockets = [];
async function post(route, data = {}) {
  const res = await fetch(base() + '/api/studio/decks' + route, {method:'POST',
    headers:{'content-type':'application/json','x-user-login':'alice'}, body:JSON.stringify(data)});
  const body = await res.json();
  assert.ok(res.ok, JSON.stringify(body));
  return body;
}
function until(socket, check, event='session:snapshot') {
  return new Promise((resolve,reject) => {
    const timer=setTimeout(()=>reject(new Error(`Missing ${event}: ${check}`)),4000);
    function listen(data) {
      if (!check(data)) return;
      clearTimeout(timer);
      socket.off(event,listen);
      resolve(data);
    }
    socket.on(event,listen);
  });
}
try {
  const deckId = (await post('', {title:'Winter', isPublic:true})).deck.id;
  const broadcast = action => post(`/${deckId}/broadcast/${action}`);
  await broadcast('start');
  const leaks=[];
  function open(role='audience',audienceId='one',name='Tester') {
    const socket=io(base(), {transports:['websocket'],reconnection:false,
      auth:{role,audienceId,deckId,qaPaging:true,pin:role==='director'?'9981':undefined,name}});
    if(role==='audience') socket.onAny((event,data)=>{
      if(event==='winter:names' || event==='winter:spark' || (event==='session:snapshot' && ('names' in data.winter || 'spark' in data.winter))) leaks.push(event);
    });
    sockets.push(socket);
    return socket;
  }
  let director=open('director');
  const a=open(), twin=open(), b=open('audience','two','  Мария   И.  '), stage=open('stage');
  await Promise.all(sockets.map(socket=>until(socket,s=>s.winter.scene==='off' && !s.winter.snow)));
  function update(event, params, check) {
    const next=until(director,check);
    director.emit(event,params);
    return next;
  }
  // Concurrent socket handshakes have no guaranteed ordering.
  const roster = async socket=>{
    const payload=await until(socket,()=>true,'winter:names');
    payload.names.sort();
    return payload;
  };
  const initial=Promise.all([roster(stage),roster(director)]);
  await update('winter:set',{scene:'thanks'},s=>s.winter.scene==='thanks');
  for(const payload of await initial) assert.deepEqual(payload,{names:['Tester','Мария И.']});
  for(const role of ['director','stage']) {
    const late=open(role);
    assert.deepEqual(await roster(late),{names:['Tester','Мария И.']});
    late.disconnect();
  }
  const joined=roster(stage);
  const extra=open('audience','three');
  assert.deepEqual(await joined,{names:['Tester','Tester','Мария И.']});
  const left=until(director,s=>s.audienceCount===2);
  extra.disconnect();
  await left;
  assert.deepEqual(await roster(open('stage')),{names:['Tester','Tester','Мария И.']});
  const renamed=roster(director);
  const returned=open('audience','three','Ирина');
  assert.deepEqual(await renamed,{names:['Tester','Ирина','Мария И.']});
  returned.disconnect();
  const sparks=[[],[]];
  [stage,director].forEach((socket,i)=>socket.on('winter:spark',payload=>sparks[i].push(payload)));
  const tree = await update('winter:set',{scene:'tree',snow:true},s=>s.winter.scene==='tree');
  const {round}=tree.winter;
  assert.ok(tree.curtainOpen);
  const confirmed=Promise.all([a,twin].map(s=>until(s,m=>m.round===round,'winter:lit')));
  a.emit('winter:light',{round});
  await confirmed;
  const phone=await until(b,s=>s.winter.count===1);
  assert.equal(phone.winter.round,round);
  twin.emit('winter:light',{round});
  await until(twin,m=>m.round===round,'winter:lit');
  const closed=await update('step:next',undefined,s=>s.winter.scene==='off');
  assert.equal(closed.currentSlideIndex,tree.currentSlideIndex);
  assert.equal(closed.winter.count,1);
  const reopened=roster(stage);
  await update('winter:set',{scene:'thanks'},s=>s.winter.scene==='thanks');
  assert.deepEqual(await reopened,{names:['Tester','Ирина','Мария И.']});
  await update('step:next',undefined,s=>s.winter.scene==='off');
  await update('qa:screen',{open:true},s=>s.interactive.qaScreenOpen);
  await update('winter:set',{scene:'tree'},s=>s.winter.scene==='tree' && !s.interactive.qaScreenOpen);
  await update('stage:setBlackout',{enabled:true},s=>s.blackout);
  b.emit('winter:light',{round});
  b.emit('winter:set',{reset:true});
  b.emit('qa:page',{page:0});
  await until(b,s=>s.blackout && s.winter.round===round && s.winter.count===1 && s.interactive.qaPage===0);
  await update('stage:setBlackout',{enabled:false},s=>!s.blackout);
  b.emit('winter:light',{round});
  await until(director,s=>s.winter.count===2);
  for(const events of sparks) assert.deepEqual(events,[{name:'Tester',count:1,round},{name:'Мария И.',count:2,round}]);
  assert.deepEqual(leaks,[]);
  for(const socket of sockets) socket.disconnect();
  await server.close();
  server=await start();
  director=open('director');
  const again=open();
  await Promise.all([until(director,s=>s.winter.count===2 && s.winter.scene==='tree'),until(again,m=>m.round===round,'winter:lit')]);
  const reset=await update('winter:set',{reset:true},s=>s.winter.round!==round);
  assert.equal(reset.winter.count,0);
  again.emit('winter:light',{round});
  const finished=await update('curtain:setOpen',{open:false},s=>!s.curtainOpen && s.winter.scene==='off');
  assert.equal(finished.winter.count,0);
  const stopping=until(director,s=>!s.broadcastLive && !s.winter.snow && !s.winter.count);
  await broadcast('stop');
  await stopping;
  again.disconnect();
  await broadcast('start');
  const nextShow=roster(director);
  await update('winter:set',{scene:'thanks'},s=>s.winter.scene==='thanks');
  assert.deepEqual(await nextShow,{names:[]});
  console.log('PASS winter: private names, joins/leaves, sparks, paged phones, shared identity, navigation, QA, blackout, live recovery, reset, curtain and stop');
} finally {
  for(const socket of sockets) socket.disconnect();
  await server.close();
  rmSync(dir,{recursive:true,force:true});
}

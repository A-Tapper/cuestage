import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { io } from "socket.io-client";
import { startPresentationServer } from "../apps/server/dist/index.js";
import { createDatabase } from "../apps/server/dist/db/database.js";
import { PollPlugin } from "../apps/server/dist/interactive/plugins/poll.plugin.js";
import { viewerDeck } from "../apps/server/dist/state/audience.js";
import { deleteParticipation } from "../apps/server/dist/interactive/participation.js";
import { gameConfigError } from "@annual/shared";

const db = createDatabase(":memory:");
const config = (id, fields = {}) => ({id, productId:null, question:"Вопрос", pollMode:id, options:[], ...fields});
const polls = {
  scale:config("scale", {options:Array.from({length:10},(_,i)=>String(i+1))}),
  guess:config("guess", {targetNumber:-2}), wheel:config("wheel")
};
const deck = {polls, quizzes:{}, slides:[], speakers:[], curtain:{}};
const create = scope => {
  const plugin = new PollPlugin(db, polls, scope);
  plugin.hydrate();
  return plugin;
};
try {
  for (const screen of ["stage","phone"]) assert.ok(!("targetNumber" in viewerDeck(deck,screen).polls.guess));
  assert.equal(polls.guess.targetNumber,-2);
  for (const targetNumber of [null, "42", 0.1, 1000000, -1000000, undefined]) {
    assert.ok(gameConfigError({...polls.guess, targetNumber}));
  }
  assert.ok(gameConfigError({...polls.scale, options:["1","2"]}));
  assert.ok(gameConfigError({...polls.wheel, question:"  "}));
  const p = create("room");
  for (const id of Object.keys(polls)) {
    assert.equal(p.vote(id,0,"first","Анна").ok,false);
    assert.ok(p.setPhase(id,"open").ok);
  }
  for (const invalid of [-1,10,2.4,"1",NaN]) assert.equal(p.vote("scale",invalid,"first").ok,false);
  assert.ok(p.vote("scale",4,"first").ok);
  assert.ok(p.vote("scale",9,"first").ok);
  assert.ok(p.vote("scale",0,"second").ok);
  assert.equal(p.getStates().scale.averageRating,5.5);
  assert.equal(p.getExportData()[0].options[9].votes,1);
  for (const invalid of [0.2,1000000,-1000000,null,"42",NaN]) assert.equal(p.vote("guess",invalid,"first","Анна").ok,false);
  assert.ok(p.vote("guess",0,"first","Анна").ok);
  assert.ok(p.vote("guess",-4,"second","Игорь").ok);
  assert.ok(p.vote("guess",-500,"third","Ирина").ok);
  assert.equal(p.vote("wheel",1,"first","Анна").ok,false);
  assert.ok(p.vote("wheel",0,"first","Анна").ok);
  assert.ok(p.vote("wheel",0,"second","Игорь").ok);
  const restored = create("room");
  assert.deepEqual(restored.choicesFor("first"),{guess:0,wheel:0,scale:9});
  assert.equal(restored.vote("guess",-2,"first","Иное имя").ok,false);
  assert.equal(restored.vote("wheel",0,"first","Иное имя").ok,false);
  for (const id of ["guess","wheel"]) {
    assert.ok(restored.setPhase(id,"locked").ok);
    assert.equal(restored.vote(id,0,"late","Опоздал").ok,false);
    assert.doesNotMatch(JSON.stringify([restored.getStates(),restored.getExportData()]), /targetNumber|winnerName|winnerGuess|Анна/);
  }
  for (const id of ["guess","wheel"]) {
    assert.ok(restored.setPhase(id,"revealed").ok);
    assert.equal(restored.setPhase(id,"open").ok,false);
  }
  const {guess,wheel} = restored.getStates();
  assert.equal(guess.targetNumber,-2);
  assert.equal(guess.winnerGuess,0);
  assert.equal(guess.winnerName,"Анна");
  assert.equal(wheel.totalVotes,2);
  assert.ok(["Анна","Игорь"].includes(wheel.winnerName));
  const reload = create("room");
  assert.ok(reload.setPhase("wheel","revealed").ok);
  assert.deepEqual(reload.getStates(),restored.getStates());
  assert.equal(reload.getExportData().find(x=>x.id==="wheel").winnerName,wheel.winnerName);
  const other = create("other");
  assert.ok(other.setPhase("wheel","open").ok);
  assert.ok(other.vote("wheel",0,"first","Анна").ok);
  assert.ok(reload.setPhase("wheel","idle").ok);
  assert.equal(reload.getStates().wheel.totalVotes,0);
  assert.equal(reload.choicesFor("first").wheel,undefined);
  deleteParticipation(db,"room");
  assert.deepEqual(create("room").choicesFor("first"),{});
  assert.equal(other.getStates().wheel.totalVotes,1);
  const cloud = new PollPlugin(db, {cloud:config("cloud",{pollMode:"wordcloud"})}, "cloud-room");
  cloud.hydrate();
  assert.ok(cloud.setPhase("cloud","open").ok);
  for (const [i,word] of ["Команда","КОМАНДА","команда"].entries()) assert.ok(cloud.submitWord("cloud",word,`w${i}`).ok);
  assert.equal(cloud.getStates().cloud.words.length,1);
  assert.equal(cloud.getStates().cloud.words[0].count,3);
  assert.ok(cloud.submitWord("cloud","команда","w3").ok);
  assert.deepEqual(cloud.getStates().cloud.words,[{word:"команда",count:4}]);
  for (let i=0;i<59;i++) assert.ok(cloud.submitWord("cloud",`Слово ${i}`,`w${i}`).ok);
  assert.equal(cloud.getStates().cloud.words.length,40);
  assert.equal(cloud.getStates().cloud.totalVotes,63);
  assert.equal(cloud.getExportData()[0].words.length,60);
  console.log("PASS: scale, guess, wheel, privacy, reconnect, persisted draw, reset and isolation");
} finally { db.close(); }

const dir = mkdtempSync(join(tmpdir(), "games-test-"));
const server = await startPresentationServer({host:"127.0.0.1",port:0,teamMode:true,
  dbPath:join(dir,"test.db"),uploadsDir:join(dir,"uploads"),bootstrapToken:"test-only-bootstrap-token-1234567890",directorPin:"1234"});
const clients = [];
try {
  const config = { title:"Test", products:[], polls, quizzes:{}, slides:Object.keys(polls).map(id=>({
    id,layout:"interactive",productId:null,speakerNotes:"",data:{interactiveType:"poll",interactiveId:id}
  })) };
  const store = server.deckStore;
  assert.throws(()=>store.importDeckForUser({...config,polls:{guess:{...polls.guess,targetNumber:0.1}}},"owner"));
  const {id:deckId} = store.importDeckForUser(config,"owner");
  assert.deepEqual(store.getDeckForStudio(deckId,"owner").payload.deck.polls,polls);
  const {interactive} = server.broadcastManager.startBroadcast(deckId);
  const connect = async () => {
    const socket = io(`http://127.0.0.1:${server.app.server.address().port}`,{transports:["websocket"],reconnection:false,
      auth:{role:"audience",name:"Анна",audienceId:"same-browser",deckId}});
    clients.push(socket);
    const [[deck],[choices]] = await Promise.all(["deck:updated","audience:choices"].map(event=>once(socket,event,{signal:AbortSignal.timeout(5000)})));
    assert.ok(!("targetNumber" in deck.polls.guess));
    return {socket,choices};
  };
  const first = await connect();
  const votes = {scale:9,guess:-3,wheel:0};
  for (const [pollId,optionIndex] of Object.entries(votes)) {
    assert.ok(interactive.poll.setPhase(pollId,"open").ok);
    assert.ok((await first.socket.timeout(3000).emitWithAck("poll:vote",{pollId,optionIndex})).ok);
  }
  first.socket.disconnect();
  const second = await connect();
  assert.deepEqual(second.choices.polls,votes);
  assert.equal((await second.socket.timeout(3000).emitWithAck("poll:vote",{pollId:"wheel",optionIndex:0,audienceId:"different"})).ok,false);
  assert.ok(interactive.poll.setPhase("wheel","revealed").ok);
  const state = interactive.getSnapshot().polls.wheel;
  assert.equal(state.totalVotes,1);
  assert.equal(state.winnerName,"Анна");
  console.log("PASS: studio persistence and live Socket.IO reconnect with server-side identity");
} finally {
  clients.forEach(s=>s.disconnect());
  await server.close();
  rmSync(dir,{recursive:true,force:true});
}

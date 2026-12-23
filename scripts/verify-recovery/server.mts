// node --import tsx scripts/verify-recovery/server.mts
import assert from "node:assert/strict";
import { createDatabase } from "../../apps/server/src/db/database.ts";
import { DeckStore } from "../../apps/server/src/state/deckStore.ts";
import { BroadcastManager } from "../../apps/server/src/state/broadcastManager.ts";

const db = createDatabase(":memory:");
try {
  const decks = new DeckStore(db);
  const {id} = decks.importDeckForUser({
    title:"Recovery", products:[], slides:["one","two","three"].map(id=>({
      id, productId:null, layout:"hero", speakerNotes:"",
      data:{headline:id, subtitle:"", highlights:["Step"], progressiveSteps:true}
    }))
  },"owner");
  const sessions = new BroadcastManager(db,decks);
  const room = sessions.startBroadcast(id)!;
  const {store} = room;
  store.setCurtainOpen(true);
  store.gotoSlide(1);
  store.nextStep();
  store.setPhoneFollow(true);
  store.setQrOverlay(true);
  store.registerAudienceSocket("test","test");
  store.setVideoCommand("two","play");
  store.setBlackout(true); // Last write before interruption.

  // Simulate process exit between a Studio save and syncDeckIfLoaded.
  const deck = decks.getRawConfigById(id)!;
  deck.slides.unshift(deck.slides.pop()!);
  db.db.prepare("UPDATE decks SET config_json=? WHERE id=?").run(JSON.stringify(deck),id);
  const resume = () => new BroadcastManager(db,new DeckStore(db));
  const manager = resume();
  const recovered = manager.getRoomIfLoaded(id)!;
  assert(recovered?.isLive);
  assert.equal(recovered.startedAt,room.startedAt);
  assert.equal(recovered.directorKey,room.directorKey);
  const state = recovered.store.getSnapshot();
  assert.equal(state.currentSlideIndex,2);
  assert.equal(state.currentStepIndex,1);
  assert.equal(state.audienceCount,0);
  assert.equal(state.videoPlayback,null);
  assert(state.curtainOpen && state.blackout && state.qrOverlayOpen && state.phoneFollowEnabled);
  recovered.store.setBlackout(false);
  assert.equal(resume().getRoomIfLoaded(id)!.store.getSnapshot().blackout,false);
  manager.stopBroadcast(id);
  assert.equal(resume().getRoomIfLoaded(id),null);
  db.setKv(`session_nav:${id}`,{currentSlideIndex:1,currentStepIndex:200});
  const legacy = resume().getOrCreateRoom(id)!.store.getSnapshot();
  assert.equal(legacy.currentSlideIndex,1);
  assert.equal(legacy.currentStepIndex,1);
  assert.equal(legacy.blackout,false);
  console.log("PASS restart: stable slide, step, blackout, overlay, follow, room identity, stop, legacy state");
} finally {
  db.close();
}

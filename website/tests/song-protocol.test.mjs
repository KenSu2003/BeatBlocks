import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,seed} from './helpers/session.mjs';
import {MELODY_INSTRUMENTS} from '../lib/sound-catalog.mjs';
import {SONGS} from '../lib/song-catalog.mjs';

const stream='ab'.repeat(8), reboot='cd'.repeat(8);
const board={type:'board',clientId:'a'.repeat(32),stream,manual:1,active:0,elapsed:0,lost:0,events:[],
 top:0,bottom:0,bpm:96,captureVersion:2,topSound:0,bottomSound:1,soundRevision:0};
const ready={rev:0,seq:0,phase:'ready',cue:0,total:36,bar:0,slot:0,next:-1,lives:3,hits:0,last:'none',dueAt:0};
const count={...ready,rev:1,seq:1,phase:'count',cue:1,bar:36,slot:4,next:2,dueAt:1700000003000};
const play={...count,seq:2,phase:'play',dueAt:1700000006000};
const won={...play,seq:38,phase:'won',cue:36,bar:71,next:-1,hits:35,lives:2,last:'ok',dueAt:0};

async function setup(){
 const {request,sql}=fixture();
 const path='/'+(await request('','POST',seed)).data.id;
 return {sql,path,request,
  board:(song=ready,fields={})=>request(path,'POST',{...board,song,...fields}),
  cmd:(run,expectedRevision,device=stream)=>request(path+'?recorder=song','POST',{stream:device,run,expectedRevision}),
  start:(track,expectedRevision,device=stream)=>request(path+'?recorder=song','POST',{stream:device,run:1,track,expectedRevision}),
  instrument:(instrument,expectedRevision,device=stream)=>request(path+'?recorder=song-instrument','POST',{stream:device,instrument,expectedRevision}),
  record:enabled=>request(path+'?recorder=control','POST',{stream,enabled}),
  live:async(params='')=>(await request(path+'?recorder=live'+params)).data.board,
  room:async()=>(await request(path)).data.state
 };
}

test('game commands and leases are offered only to a compatible current board',async()=>{
 const io=await setup();
 assert.equal((await io.cmd(1,0)).status,409);
 const old=await io.board(undefined,{song:undefined});
 assert.equal(old.data.songCommand,undefined);
 assert.equal((await io.live('&watchSong=1')).song,undefined);
 assert.equal((await io.cmd(1,0)).status,409);
 assert.equal((await io.board(null)).status,400);
 for(const bad of [{phase:'game'},{slot:9},{next:-2},{hits:37},{bar:5},{seq:-1},{dueAt:9},
  {phase:'play',bar:36,cue:1,dueAt:0},{cue:1},{last:'maybe'},{lives:-1},{rev:2**32}]){
  assert.equal((await io.board({...ready,...bad})).status,400);
 }
 assert.equal((await io.board(ready,{stream:undefined})).status,400);
 assert.equal((await io.board(ready,{manual:undefined})).status,400);
 for(const args of [[true,0],[2,0],[1,undefined],[1,-1],[1,0.5]])assert.equal((await io.cmd(...args)).status,400);
 const first=await io.board();
 assert.deepEqual(first.data.songCommand,{rev:0,run:0});
 assert.equal(first.data.songWatched,0);
 assert.deepEqual((await io.live()).song,ready);
 assert.equal((await io.cmd(1,0,reboot)).status,409);
 const foreign='/'+(await io.request('','POST',seed)).data.id;
 assert.equal((await io.request(foreign+'?recorder=song','POST',{stream,run:1,expectedRevision:0})).status,409);
 io.sql.exec('UPDATE capture_boards SET seen=0');
 assert.equal((await io.cmd(1,0)).status,409);
});

test('a revised command survives retries before and after application; a fresh terminal Start replays',async()=>{
 const io=await setup();await io.board();
 for(const duplicate of await Promise.all([io.cmd(1,0),io.cmd(1,0)]))assert.equal(duplicate.data.revision,1);
 let state=await io.live('&after=0');
 assert.deepEqual([state.desiredSongRevision,state.desiredSongRun,state.song.rev],[1,1,0]);
 for(let i=0;i<2;i++)assert.deepEqual((await io.board()).data.songCommand,{rev:1,run:1});
 assert.equal((await io.board(count)).data.songWatched,1);
 assert.equal((await io.cmd(1,0)).data.revision,1);
 assert.equal((await io.cmd(1,1)).data.revision,1);
 await io.board(play);
 assert.equal((await io.live()).desiredSongRevision,undefined);
 assert.deepEqual((await io.board(won)).data.songCommand,{rev:1,run:1});
 assert.equal((await io.cmd(1,0)).data.revision,1);
 assert.equal((await io.cmd(1,1)).data.revision,2);
 assert.equal((await io.cmd(1,1)).data.revision,2);
 assert.equal((await io.cmd(0,1)).status,409);
 assert.deepEqual((await io.board(won)).data.songCommand,{rev:2,run:1});
 // A stop can supersede an as-yet-undelivered new run.
 assert.equal((await io.cmd(0,2)).data.revision,3);
 assert.equal((await io.cmd(1,1)).status,409);
 await io.board({...ready,rev:3,seq:39});
 state=await io.live();
 assert.equal(state.song.phase,'ready');
 assert.equal(state.desiredSongRun,undefined);
 assert.equal((await io.cmd(0,2)).data.revision,3);
 assert.equal((await io.cmd(0,3)).data.revision,3);
});

test('recording and game starts cannot win the same race, including pending start/stop',async()=>{
 for(const songFirst of [false,true]){
  const io=await setup();await io.board();
  const [first,second]=await Promise.all(songFirst?[io.cmd(1,0),io.record(true)]:[io.record(true),io.cmd(1,0)]);
  assert.equal(first.status,200);assert.equal(second.status,409);
  if(songFirst){
   assert.equal((await io.board(count)).data.rec,0);
   assert.equal((await io.record(true)).status,409);
   await io.cmd(0,1);
   assert.equal((await io.record(true)).status,409);
   await io.board({...ready,rev:2,seq:2});
   assert.equal((await io.record(true)).status,200);
  }else{
   assert.equal((await io.board(ready,{active:42})).data.rec,1);
   assert.equal((await io.cmd(1,0)).status,409);
   assert.equal((await io.record(false)).status,200);
   assert.equal((await io.cmd(1,0)).status,409);
   await io.board();
   assert.equal((await io.cmd(1,0)).status,200);
  }
 }
});

test('recording after the last cue returns the speaker to free play atomically',async()=>{
 for(const phase of ['won','lost']){
  const io=await setup();await io.board();await io.cmd(1,0);await io.board({...won,phase});
  assert.equal((await io.record(true)).status,200);
  const reply=(await io.board({...won,phase})).data;
  assert.equal(reply.rec,1);assert.deepEqual(reply.songCommand,{rev:2,run:0});
  assert.equal((await io.cmd(1,1)).status,409);
  assert.equal((await io.record(true)).status,200);
  assert.deepEqual((await io.board({...ready,rev:2,seq:39},{active:42})).data.songCommand,{rev:2,run:0});
 }
});

test('in-order telemetry wins including same-cue pause/resume, reboot, and delayed record uploads',async()=>{
 const io=await setup();await io.board();await io.cmd(1,0);
 const paused={...play,seq:3,phase:'paused',dueAt:0};
 const resumed={...play,seq:4,dueAt:1700000018000};
 await io.board(count);await io.board(play);await io.board(paused);
 await Promise.all([io.board(resumed,{top:4}),io.board(play,{top:8})]);
 assert.deepEqual((await io.live()).song,resumed);
 assert.deepEqual((await io.room()).pattern[0],[0,0,1,0,0,0,0,0]);
 assert.deepEqual((await io.board(ready,{stream:reboot})).data.songCommand,{rev:0,run:0});
 assert.equal((await io.cmd(1,0,reboot)).status,200);
 const events=[[1,1,0,0,0,96,0,0,0,0,0,1],[2,1,600,8,0,96,0,2,0,1,0,1]];
 const late=(await io.board(won,{top:8,events})).data;
 assert.equal(late.ack,2);assert.equal(late.rec,undefined);assert.equal(late.songCommand,undefined);
 const live=await io.live();
 assert.deepEqual([live.stream,live.top,live.song,live.desiredSongRevision],[reboot,0,ready,1]);
 assert.deepEqual((await io.room()).pattern[0],Array(8).fill(0));
 assert.equal((await io.request(io.path+'?recorder=list')).data.takes.length,1);
 const legacy=await io.board(ready,{stream:'ef'.repeat(8),song:undefined});
 assert.equal(legacy.data.songCommand,undefined);assert.equal((await io.live()).song,undefined);
});

test('a hidden or disconnected viewer expires; foreground reads renew once per interval',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1700000000000});
 const io=await setup();await io.board();
 const writes=()=>io.sql.prepare('SELECT total_changes() AS n').get().n;
 const before=writes();await io.live('&watchSong=1');await io.board();assert.equal(writes(),before);
 await io.cmd(1,0);await io.board(count);
 const same=writes();
 for(let i=0;i<4;i++){await io.live('&watchSong=1');await io.board({...count,dueAt:count.dueAt+i});}
 assert.equal(writes(),same);
 t.mock.timers.tick(1050);await io.live('&watchSong=1&after=0');
 assert.equal(writes(),same+1);
 t.mock.timers.tick(2500);
 assert.equal((await io.board(play)).data.songWatched,1);
 t.mock.timers.tick(501);await io.live('&after=0');
 assert.equal((await io.board(play)).data.songWatched,0);
 await io.board({...play,seq:3,phase:'paused',dueAt:0});
 await io.live('&watchSong=1');
 assert.equal((await io.board({...play,seq:4})).data.songWatched,1);
 await io.board(won);
 t.mock.timers.tick(1050);const finished=writes();await io.live('&watchSong=1');
 assert.equal(writes(),finished);
});

test('delayed placements cannot replace a newer physical reading of the same cue',async()=>{
 const io=await setup();await io.board({...ready,sample:0});
 await io.cmd(1,0);
 await io.board({...play,sample:0});
 // The magnet was placed then removed between polls. The latest row is still empty.
 await io.board({...play,sample:2});
 const delayed={...play,sample:1};
 await io.board(delayed,{top:128});
 assert.equal((await io.live()).top,0);
 assert.deepEqual((await io.room()).pattern[0],Array(8).fill(0));
 assert.deepEqual((await io.live()).song,{...play,sample:2});
});

test('an older worker replacing a song board clears its command and viewer lease during rollout',async()=>{
 const io=await setup();await io.board();await io.cmd(1,0);await io.board(play);
 io.sql.prepare('UPDATE capture_boards SET stream=? WHERE room=?').run(reboot,io.path.slice(1));
 assert.equal((await io.live()).song,undefined);
 assert.equal((await io.cmd(1,0,reboot)).status,409);
 const reply=(await io.board(ready,{stream:reboot})).data;
 assert.deepEqual(reply.songCommand,{rev:0,run:0});
 assert.equal(reply.songWatched,0);
});

test('unsequenced song snapshots still respect command, cue and terminal ordering',async()=>{
 const io=await setup();
 const send=(s,fields)=>io.board({...s,seq:undefined},fields);
 await send(ready);await io.cmd(1,0);await send(count);await send(play);
 await send(count);assert.equal((await io.live()).song.phase,'play');
 await send({...play,cue:3});await send(play);assert.equal((await io.live()).song.cue,3);
 await send(won);await send({...play,cue:36});assert.equal((await io.live()).song.phase,'won');
 await send(ready);assert.equal((await io.live()).song.rev,1);
});

test('a strike requires a game viewer after the deadline, independent of heartbeat debounce',async t=>{
 const epoch=1700000000000;
 t.mock.timers.enable({apis:['Date'],now:epoch});
 const io=await setup();
 assert.equal((await io.board()).data.songWatchAt,0);
 await io.cmd(1,0);
 const cue={...play,dueAt:epoch+500};
 assert.equal((await io.board(cue)).data.songWatchAt,0);
 t.mock.timers.tick(510);
 // A recorder poll cannot confirm an unseen strike, even while the lease is fresh.
 await io.live('&after=0');
 const hidden=(await io.board(cue)).data;
 assert.equal(hidden.songWatched,1);
 assert.ok(hidden.songWatchAt<cue.dueAt);
 for(const token of ['','&watchCue='+stream+'.1.1','&watchCue='+reboot+'.1.2','&watchCue='+stream+'.2.2']){
  await io.live('&after=0&watchSong=1'+token);
  assert.equal((await io.board(cue)).data.songWatchAt,0);
 }
 await io.live('&after=0&watchSong=1&watchCue='+stream+'.1.2');
 assert.equal((await io.board(cue)).data.songWatchAt,epoch+510);
 t.mock.timers.tick(90);await io.live('&after=0&watchSong=1');
 assert.equal((await io.board(cue)).data.songWatchAt,epoch+510);
});

test('a late first display cannot inherit another cue’s confirmation or keep an expired cue running',async t=>{
 const epoch=1700000000000;
 t.mock.timers.enable({apis:['Date'],now:epoch});
 const io=await setup();await io.board();await io.cmd(1,0);
 const first={...play,dueAt:epoch+100};
 await io.board(first);await io.live('&watchSong=1');
 t.mock.timers.tick(110);
 const oldToken='&watchSong=1&watchCue='+stream+'.1.2';
 await io.live(oldToken);
 assert.equal((await io.board(first)).data.songWatchAt,epoch+110);
 // The next board upload arrives late, with a deadline even earlier than the
 // previous foreground poll. That timestamp cannot certify this different cue.
 const unseen={...play,seq:3,cue:2,dueAt:epoch+105};
 assert.equal((await io.board(unseen)).data.songWatchAt,0);
 for(let i=0;i<4;i++){
  t.mock.timers.tick(800);
  await io.live('&watchSong=1');
  await io.live(oldToken);
 }
 const unconfirmed=(await io.board(unseen)).data;
 assert.equal(unconfirmed.songWatchAt,0);assert.equal(unconfirmed.songWatched,0);
 const paused={...unseen,seq:4,phase:'paused',dueAt:0};
 await io.board(paused);await io.live('&watchSong=1');
 assert.equal((await io.board(paused)).data.songWatched,1);
});

const patternReady={...ready,total:0,targetTop:0,targetBottom:0,windowMs:0,sample:0,musicPlaying:0,musicSeq:0};
const patternCount={...count,total:0,next:-1,targetTop:0x81,targetBottom:0x80,slot:1,windowMs:3000,sample:0,musicPlaying:0,musicSeq:0};
const patternPlay={...patternCount,seq:2,phase:'play',windowMs:5000,musicPlaying:1,musicSeq:1};

test('two-row targets require three or four real blocks, complete fields, and a supported sweep window',async()=>{
 const io=await setup();
 await io.board();
 assert.equal((await io.board(patternReady)).status,200);
 assert.deepEqual((await io.live()).song,patternReady);
 // A late packet from an earlier worker cannot remove support in the same boot.
 await io.board(ready);assert.deepEqual((await io.live()).song,patternReady);
 for(const invalid of [
  {...ready,targetTop:0},{...ready,targetBottom:0},{...ready,windowMs:0},{...ready,total:0},
  {...patternReady,targetTop:1},{...patternReady,slot:1},{...patternReady,windowMs:'3000'},
  {...patternCount,targetTop:-1},{...patternCount,targetBottom:256},{...patternCount,targetBottom:'128'},
  {...patternCount,targetTop:undefined},{...patternCount,targetBottom:null},{...patternCount,windowMs:undefined},
  {...patternCount,targetTop:3,targetBottom:0},{...patternCount,targetTop:1,targetBottom:1},
  {...patternCount,targetTop:15,targetBottom:1},{...patternCount,windowMs:5000},{...patternCount,next:7},
  {...patternPlay,windowMs:3001},{...patternPlay,windowMs:12000},{...patternPlay,slot:0},
  {...patternPlay,musicPlaying:true},{...patternPlay,musicSeq:-1},{...patternPlay,musicPlaying:undefined},
  {...patternPlay,bar:72}
 ])assert.equal((await io.board(invalid)).status,400);
 assert.deepEqual((await io.live()).song,patternReady);
 for(const [index,windowMs] of [2816,5000,9600].entries()){
  // The fourth block may share a column with a block in the other row.
  assert.equal((await io.board({...patternPlay,seq:3+index,windowMs,targetTop:0x81,targetBottom:0x81})).status,200);
 }
 for(const [index,phase] of ['paused','lost','won'].entries()){
  assert.equal((await io.board({...patternPlay,phase,seq:6+index,dueAt:0,slot:0,windowMs:index?0:5000})).status,200);
 }
 assert.equal((await io.board(play,{stream:reboot})).status,200);
 assert.deepEqual((await io.live()).song,play);
});

test('a board can immediately advance a matched two-row target while the physical snapshot stays unchanged',async t=>{
 const epoch=1700000000000;
 t.mock.timers.enable({apis:['Date'],now:epoch});
 const io=await setup();await io.board(patternReady);await io.cmd(1,0);
 const first={...patternPlay,dueAt:epoch+5000};
 await io.board(first);await io.live('&watchSong=1');
 t.mock.timers.tick(800);
 const exact={top:first.targetTop,bottom:first.targetBottom};
 const match=(await io.board({...first,sample:1},exact)).data;
 assert.equal(match.songWatched,1);assert.equal(match.songWatchAt,0);
 const next={...first,seq:3,sample:1,cue:2,hits:1,last:'ok',targetTop:2,targetBottom:65,dueAt:epoch+5800};
 await io.board(next,exact);
 await io.board({...first,sample:1},exact);
 const live=await io.live();
 assert.deepEqual([live.top,live.bottom,live.song],[exact.top,exact.bottom,next]);
 const later={...next,sample:3};
 await io.board(later,{top:2,bottom:1});
 await io.board({...next,sample:2},{top:3,bottom:0});
 const state=await io.live();assert.deepEqual([state.top,state.bottom],[2,1]);
 assert.deepEqual((await io.room()).pattern,[[0,1,0,0,0,0,0,0],[1,0,0,0,0,0,0,0]]);
 // Pattern count is independent of the length and repeat order of the music.
 const far={...later,seq:130,cue:97,hits:95,bar:36};
 assert.equal((await io.board(far,{top:2,bottom:1})).status,200);
 assert.equal((await io.live()).song.cue,97);
});

test('a timed sweep follows its latched BPM without writing each LED edge; deadlines still require the displayed cue',async t=>{
 const epoch=1700000000000;
 t.mock.timers.enable({apis:['Date'],now:epoch});
 const io=await setup();await io.board(patternReady);await io.cmd(1,0);
 const start={...patternCount,dueAt:epoch+3000};
 await io.board(start);assert.equal((await io.live()).song.slot,1);
 const writes=()=>io.sql.prepare('SELECT total_changes() AS n').get().n;
 const before=writes();t.mock.timers.tick(375);await io.board({...start,slot:2});
 assert.equal((await io.live()).song.slot,2);assert.equal(writes(),before);
 t.mock.timers.tick(2625);
 const run={...patternPlay,dueAt:epoch+8000};
 await io.board(run);await io.live('&watchSong=1');
 const playing=writes();
 // The LED can point at an empty column for most of the sweep.
 t.mock.timers.tick(625);await io.board({...run,slot:2});assert.equal((await io.live()).song.slot,2);
 t.mock.timers.tick(625);await io.board({...run,slot:3});assert.equal((await io.live()).song.slot,3);
 assert.equal(writes(),playing);
 // The knob now reads 170, but the current 96-BPM window finishes unchanged.
 t.mock.timers.tick(3749);await io.board({...run,slot:8},{bpm:170});
 const end=await io.live('&watchSong=1');assert.equal(end.song.slot,8);assert.equal(end.song.windowMs,5000);
 t.mock.timers.tick(5);
 await io.live('&watchSong=1&watchCue='+stream+'.1.1');assert.equal((await io.board(run)).data.songWatchAt,0);
 await io.live('&watchSong=1&watchCue='+stream+'.1.2');assert.ok((await io.board(run)).data.songWatchAt>=run.dueAt);
});

test('soundtrack runs across pause and loss, orders repeated bars, and holds recording until it stops',async()=>{
 const io=await setup();await io.board(patternReady);await io.cmd(1,0);
 const paused={...patternPlay,seq:3,phase:'paused',slot:0,dueAt:0,bar:49,musicSeq:14};
 await io.board(paused);
 await io.board({...paused,musicSeq:15,bar:45}); // The performance repeats a section.
 await io.board(paused);
 assert.equal((await io.live()).song.bar,45);
 const lost={...paused,phase:'lost',seq:4,lives:0,musicSeq:16,bar:46};
 await io.board(lost);
 assert.equal((await io.record(true)).status,409);
 assert.equal((await io.cmd(1,1)).status,409);
 assert.deepEqual((await io.board(lost)).data.songCommand,{rev:1,run:1});
 const finished={...lost,musicPlaying:0,musicSeq:58,bar:71};
 await io.board(finished);
 await io.board(lost);assert.deepEqual((await io.live()).song,finished);
 assert.equal((await io.record(true)).status,200);
 const stop=(await io.board(finished)).data;
 assert.equal(stop.rec,1);assert.deepEqual(stop.songCommand,{rev:2,run:0});
});

test('a board that acknowledged Start but stayed ready can retry after the sensor layout changes',async()=>{
 const io=await setup();await io.board(patternReady);
 assert.equal((await io.cmd(1,0)).data.revision,1);
 await io.board({...patternReady,rev:1,seq:1,musicSeq:1});
 assert.equal((await io.cmd(1,0)).data.revision,1);
 assert.equal((await io.cmd(1,1)).data.revision,2);
 assert.deepEqual((await io.board({...patternReady,rev:1,seq:1,musicSeq:1})).data.songCommand,{rev:2,run:1});
});

test('only a connected board reporting a melody instrument accepts soundtrack selections',async()=>{
 const io=await setup();
 const ids=MELODY_INSTRUMENTS.map(i=>i.id);
 assert.deepEqual(ids,[6,7,8,10,11,12,13,14,15]);
 assert.equal((await io.instrument(6)).status,409);
 await io.board(patternReady);
 assert.equal((await io.instrument(10)).status,409);
 assert.equal((await io.live()).songInstrumentRevision,undefined);
 const capable={...patternReady,instrument:6,endsAt:0};
 assert.equal((await io.board(capable)).data.songCommand.instrument,6);
 const state=await io.live();
 assert.equal(state.song.instrument,6);assert.equal(state.songInstrumentRevision,0);
 for(const bad of [-1,0,3,5,9,16,'6',null,6.2]){
  assert.equal((await io.instrument(bad,0)).status,400);
  assert.equal((await io.board({...capable,instrument:bad})).status,400);
 }
 for(const bad of [-1,2**32,'0'])assert.equal((await io.instrument(10,bad)).status,400);
 assert.equal((await io.instrument(10,0,reboot)).status,409);
 const foreign='/'+(await io.request('','POST',seed)).data.id;
 assert.equal((await io.request(foreign+'?recorder=song-instrument','POST',{stream,instrument:6})).status,409);
 io.sql.exec('UPDATE capture_boards SET seen=0');
 assert.equal((await io.instrument(10)).status,409);
});

test('melody selections are retry-safe across pending commands, physical acknowledgement, and active play',async()=>{
 const io=await setup(), idle={...patternReady,instrument:6,endsAt:0};
 await io.board(idle);
 const [a,b]=await Promise.all([io.instrument(11,0),io.instrument(15,0)]);
 assert.deepEqual([a.status,b.status].sort(),[200,409]);
 const winner=a.status===200?11:15, loser=winner===11?15:11;
 const accepted=(a.status===200?a:b).data;
 assert.equal(accepted.instrument,winner);assert.equal(accepted.revision,1);
 const pending=await io.live();
 assert.equal(pending.song.instrument,6);assert.equal(pending.songInstrumentRevision,1);assert.equal(pending.desiredSongInstrument,winner);
 assert.equal((await io.instrument(winner,0)).data.revision,1);
 assert.equal((await io.instrument(loser)).status,409);
 assert.deepEqual((await io.board(idle)).data.songCommand,{rev:0,run:0,instrument:winner});
 const applied={...idle,instrument:winner,musicSeq:1};
 await io.board(applied);await io.board(idle);
 const ack=await io.live();
 assert.equal(ack.song.instrument,winner);assert.equal(ack.desiredSongInstrument,undefined);
 assert.equal((await io.instrument(winner,0)).data.revision,1);
 await io.cmd(1,0);
 const playing={...patternPlay,instrument:winner,endsAt:1700000120000,musicSeq:3};
 await io.board(playing);
 const res=await io.instrument(loser,1);
 assert.equal(res.data.instrument,loser);assert.equal(res.data.revision,2);
 const commanded=(await io.board(playing)).data;
 assert.deepEqual(commanded.songCommand,{rev:1,run:1,instrument:loser});
 assert.equal(commanded.rec,0);assert.equal(commanded.sounds,undefined);
 const changed={...playing,instrument:loser,musicSeq:4};
 await io.board(changed);await io.board(playing);
 const state=await io.live();
 assert.deepEqual([state.song.instrument,state.song.musicSeq,state.song.rev,state.song.seq,state.song.sample],
  [loser,4,1,playing.seq,playing.sample]);
 assert.deepEqual([state.topSound,state.bottomSound,state.song.endsAt,state.song.dueAt],[0,1,playing.endsAt,playing.dueAt]);
 assert.equal((await io.instrument(winner,0)).status,409);
 const bare=await io.instrument(6);
 assert.equal(bare.data.revision,3);assert.equal(bare.data.instrument,6);
});

test('soundtrack selection and revision reset on a new boot including old-worker stream replacement',async()=>{
 const io=await setup(), idle={...patternReady,instrument:6};
 await io.board(idle);await io.instrument(10);
 const newBoot=(await io.board(idle,{stream:reboot})).data;
 assert.deepEqual(newBoot.songCommand,{rev:0,run:0,instrument:6});
 assert.equal((await io.live()).songInstrumentRevision,0);
 assert.equal((await io.board(idle)).data.songCommand,undefined);
 await io.instrument(12,0,reboot);
 // A worker deployed before this instrument was added will not mention the columns.
 const standby='ef'.repeat(8);
 io.sql.prepare('UPDATE capture_boards SET stream=? WHERE room=?').run(standby,io.path.slice(1));
 await io.board({...idle,instrument:8},{stream:standby});
 const state=await io.live();
 assert.equal(state.song.instrument,8);assert.equal(state.songInstrumentRevision,0);assert.equal(state.desiredSongInstrument,undefined);
});

test('two-minute game deadline persists through a network pause and clears at terminal without heartbeat write churn',async t=>{
 const epoch=1700000000000;
 t.mock.timers.enable({apis:['Date'],now:epoch});
 const io=await setup();
 await io.board({...patternReady,endsAt:0});await io.cmd(1,0);
 const endsAt=epoch+120000;
 const started={...patternCount,endsAt};
 await io.board(started);
 const writes=()=>io.sql.prepare('SELECT total_changes() AS n').get().n;
 const before=writes();
 await io.board({...started,endsAt:endsAt+1,dueAt:started.dueAt-1});
 assert.equal(writes(),before);
 assert.equal((await io.live()).song.endsAt,endsAt);
 const play={...patternPlay,endsAt};
 await io.board(play);
 const pause={...play,seq:3,phase:'paused',dueAt:0,slot:0};
 await io.board(pause);
 assert.deepEqual([(await io.live()).song.endsAt,(await io.live()).song.dueAt],[endsAt,0]);
 const end={...pause,seq:4,phase:'lost',endsAt:0};
 await io.board(end);assert.equal((await io.live()).song.endsAt,0);
 for(const invalid of [
  {...patternReady,endsAt:1},{...started,endsAt:0},{...play,endsAt:-1},{...pause,endsAt:0},
  {...end,endsAt},{...play,endsAt:Infinity},{...play,endsAt:'120000'}
 ])assert.equal((await io.board(invalid)).status,400);
 const old=await io.board(patternCount,{stream:reboot});
 assert.equal(old.status,200);assert.equal((await io.live()).song.endsAt,undefined);
});

test('the songs use their own measure ranges and earlier boards still play Golden Hour',async()=>{
 const io=await setup();
 assert.deepEqual(SONGS.map(s=>[s.id,s.title,s.firstBar,s.lastBar]),[
  [0,'Golden Hour',36,71],[1,'茉莉花 · Jasmine Flower',1,16],[2,'We Will Rock You',1,20],
  [3,'Theme from Ant-Man',17,34],[4,'Wakanda',1,17],[5,'Avengers: Endgame Main Theme',1,27]
 ]);
 assert.match(SONGS[1].credit,/Orson Yang/);
 await io.board(patternReady);
 assert.equal((await io.start(1,0)).status,409);
 assert.equal((await io.start(0,0)).data.revision,1);
 assert.equal((await io.board(patternCount)).data.songCommand.track,undefined);
 assert.equal((await io.live()).song.track,undefined);
 for(const track of [-1,6,'1',null,false,1.5]){
  assert.equal((await io.start(track,1)).status,400);
  assert.equal((await io.board({...patternCount,track})).status,400);
 }
 for(const [track,bar] of [[0,16],[0,35],[0,72],[1,0],[1,17],[1,36],[1,71]]) {
  assert.equal((await io.board({...patternPlay,track,bar})).status,400);
 }
 const first=await io.board({...patternReady,track:0},{stream:reboot});
 assert.equal(first.data.songCommand.track,0);
 assert.equal((await io.live()).song.track,0);
 assert.equal((await io.start(1,0,reboot)).data.revision,1);
 for(const [i,bar] of [1,16,1].entries()){
  const jasmine={...patternPlay,track:1,bar,musicSeq:i+1};
  assert.equal((await io.board(jasmine,{stream:reboot})).status,200);
  assert.deepEqual([(await io.live()).song.track,(await io.live()).song.bar],[1,bar]);
 }
});

test('the drum track requires an advertised capability on Start and on the board receiving the reply',async()=>{
 const io=await setup();
 const legacy={...patternReady,track:0};
 await io.board(legacy);
 const rejected=await io.start(2,0);
 assert.equal(rejected.status,409);
 assert.match(rejected.data.error,/firmware/i);
 assert.equal((await io.board(legacy)).data.songCommand.run,0);
 const ready={...legacy,maxTrack:2};
 await io.board(ready);
 assert.equal((await io.live()).song.maxTrack,2);
 assert.equal((await io.start(2,0)).data.revision,1);
 assert.equal((await io.start(2,0)).data.revision,1);
 for(const old of [legacy,patternReady]){
  assert.equal((await io.board(old)).data.songCommand,undefined);
  assert.equal((await io.live()).song.maxTrack,2);
 }
 assert.deepEqual((await io.board(ready)).data.songCommand,{rev:1,run:1,track:2});
 for(const [i,bar] of [1,20,1].entries()){
  const playing={...patternPlay,maxTrack:2,track:2,bar,musicSeq:i+1};
  assert.equal((await io.board(playing)).status,200);
  const live=await io.live();
  assert.deepEqual([live.song.track,live.song.bar],[2,bar]);
 }
 for(const bar of [0,21])assert.equal((await io.board({...patternPlay,maxTrack:2,track:2,bar})).status,400);
 for(const invalid of [{track:2},{track:2,maxTrack:1},{maxTrack:2},{track:0,maxTrack:-1},{track:0,maxTrack:'2'}]){
  assert.equal((await io.board({...patternReady,...invalid})).status,400);
 }
 await io.board(legacy,{stream:reboot});
 assert.equal((await io.start(2,0,reboot)).status,409);
 assert.equal((await io.start(1,0,reboot)).status,200);
});

for(const [track,title,first,last] of [[3,'Theme from Ant-Man',17,34],[4,'Wakanda',1,17],[5,'Avengers: Endgame Main Theme',1,27]])
test(title+' requires capable firmware and accepts the written measure range across a repeat',async()=>{
 const io=await setup(),older={...patternReady,track:0,maxTrack:track-1,instrument:6};
 await io.board(older);
 const rejected=await io.start(track,0);
 assert.equal(rejected.status,409);
 assert.match(rejected.data.error,/firmware/i);
 assert.ok(rejected.data.error.includes(title));
 assert.equal((await io.board({...patternPlay,track,maxTrack:track-1,bar:first})).status,400);
 const capable={...older,maxTrack:track};
 await io.board(capable,{stream:reboot});
 assert.equal((await io.start(track,0,reboot)).data.revision,1);
 assert.equal((await io.board(older,{stream:reboot})).data.songCommand,undefined);
 assert.deepEqual((await io.board(capable,{stream:reboot})).data.songCommand,{rev:1,run:1,track,instrument:6});
 for(const [i,bar] of [first,last,first].entries()){
  const playing={...patternPlay,track,maxTrack:track,instrument:6,bar,musicSeq:i+1};
  assert.equal((await io.board(playing,{stream:reboot})).status,200);
  const {song}=await io.live();
  assert.deepEqual([song.track,song.bar],[track,bar]);
 }
 for(const bar of [first-1,last+1]){
  assert.equal((await io.board({...patternPlay,track,maxTrack:track,bar},{stream:reboot})).status,400);
 }
});

test('competing song choices create one Start and a retry can only acknowledge the same selection',async()=>{
 for(const tracks of [[0,1],[1,0]]){
  const io=await setup();const idle={...patternReady,track:0};
  await io.board(idle);
  const responses=await Promise.all(tracks.map(track=>io.start(track,0)));
  const i=responses.findIndex(r=>r.status===200);
  assert.notEqual(i,-1);assert.equal(responses[1-i].status,409);
  const winner=tracks[i],other=tracks[1-i];
  const pending=await io.live();
  assert.deepEqual([pending.song.track,pending.desiredSongTrack,pending.desiredSongRevision],[0,winner,1]);
  assert.deepEqual((await io.board(idle)).data.songCommand,{rev:1,run:1,track:winner});
  assert.equal((await io.start(winner,0)).data.revision,1);
  assert.equal((await io.start(other,1)).status,409);
  const count={...patternCount,track:winner,bar:SONGS[winner].firstBar};
  await io.board(count);
  const live=await io.live();
  assert.equal(live.song.track,winner);assert.equal(live.desiredSongTrack,undefined);
  assert.equal((await io.start(winner,0)).data.revision,1);
  assert.equal((await io.start(other,0)).status,409);
  assert.equal((await io.start(other,1)).status,409);
  assert.equal((await io.cmd(0,1)).data.revision,2);
  assert.deepEqual((await io.board(count)).data.songCommand,{rev:2,run:0,track:winner});
  await io.board({...idle,rev:2,seq:3,track:winner});
  assert.equal((await io.start(other,2)).data.revision,3);
  assert.deepEqual((await io.board({...idle,rev:2,seq:3,track:winner})).data.songCommand,{rev:3,run:1,track:other});
 }
});

test('wrong-track snapshots cannot acknowledge Start or replace the current game and board rows',async()=>{
 const io=await setup();const idle={...patternReady,track:0};
 await io.board(idle);await io.start(1,0);
 const wrong={...patternCount,track:0,sample:10};
 const rejected=(await io.board(wrong,{top:255,bottom:255})).data;
 assert.deepEqual(rejected.songCommand,{rev:1,run:1,track:1});assert.equal(rejected.songWatched,0);
 const pending=await io.live();
 assert.deepEqual([pending.song.rev,pending.song.track,pending.desiredSongTrack,pending.top],[0,0,1,0]);
 const right={...patternPlay,track:1,bar:4,sample:3};
 assert.equal((await io.board(right,{top:1})).data.songWatched,1);
 await io.board({...wrong,seq:99,musicSeq:99},{top:255,bottom:255});
 await io.board({...right,track:undefined,bar:36,seq:100},{top:2,bottom:2});
 const current=await io.live();
 assert.deepEqual([current.song.track,current.song.bar,current.song.seq,current.top,current.bottom],[1,4,right.seq,1,0]);
 assert.deepEqual((await io.room()).pattern[0],[1,0,0,0,0,0,0,0]);
});

test('song selection survives reconnect, resets on reboot, and stays bound to its Start during rollout',async()=>{
 const io=await setup();const idle={...patternReady,track:0};
 await io.board(idle);await io.start(1,0);
 io.sql.exec('UPDATE capture_boards SET seen=0');
 assert.equal((await io.start(1,0)).status,409);
 assert.deepEqual((await io.board(idle)).data.songCommand,{rev:1,run:1,track:1});
 await io.board({...patternCount,bar:1,track:1});
 // A worker from the single-track release can write another Start without updating the new column.
 io.sql.exec('UPDATE capture_boards SET song_command_revision=2,song_command_run=1');
 assert.deepEqual((await io.board({...patternCount,bar:1,track:1})).data.songCommand,{rev:2,run:1,track:0});
 const rebooted=(await io.board(idle,{stream:reboot})).data;
 assert.deepEqual(rebooted.songCommand,{rev:0,run:0,track:0});
 assert.equal((await io.board(idle)).data.songCommand,undefined);
 assert.equal((await io.start(1,0)).status,409);
 assert.equal((await io.cmd(1,0,reboot)).data.revision,1);
 assert.equal((await io.board(idle,{stream:reboot})).data.songCommand.track,0);
});

test('deadline miss masks round-trip independently of live sensors and stay attached to their verdict',async()=>{
 const io=await setup();await io.board(patternReady);
 const capable={...patternReady,missMissing:0,missExtra:0};
 await io.board(capable);
 assert.deepEqual((await io.live()).song,capable);
 const initial={...patternPlay,missMissing:0,missExtra:0};
 await io.board(initial);
 const verdict={...initial,cue:2,seq:3,lives:2,last:'miss',missMissing:1<<10,missExtra:1<<4};
 await io.board(verdict,{top:0,bottom:0});
 await io.board({...verdict,sample:1,musicSeq:2},{top:255,bottom:255});
 const saved=await io.live();
 assert.equal(saved.top,255);assert.equal(saved.bottom,255);
 assert.deepEqual([saved.song.missMissing,saved.song.missExtra],[1<<10,1<<4]);
 // A corrupted retry or earlier worker cannot replace an already-published verdict.
 await io.board({...verdict,sample:2,musicSeq:2,missMissing:1<<2});
 await io.board({...verdict,sample:3,musicSeq:2,missMissing:undefined,missExtra:undefined});
 assert.deepEqual((await io.live()).song,saved.song);
 const recovered={...verdict,sample:2,musicSeq:2,cue:3,seq:4,last:'ok',missMissing:0,missExtra:0};
 await io.board(recovered);await io.board(verdict);
 assert.deepEqual([(await io.live()).song.missMissing,(await io.live()).song.missExtra],[0,0]);
 const final={...recovered,seq:6,phase:'lost',lives:0,last:'miss',missMissing:0x8001,missExtra:0x0210,dueAt:0,slot:0};
 await io.board(final);
 assert.deepEqual((await io.live()).song,final);
 for(const fields of [
  {missMissing:undefined,missExtra:0},{missMissing:null,missExtra:0},{missMissing:1.5,missExtra:0},
  {missMissing:65536,missExtra:0},{missMissing:0,missExtra:-1},{missMissing:8,missExtra:8},
  {last:'ok',missMissing:16,missExtra:0}
 ])assert.equal((await io.board({...final,...fields})).status,400);
 await io.board({...patternPlay,last:'miss'},{stream:reboot});
 assert.equal((await io.live()).song.missMissing,undefined);
});

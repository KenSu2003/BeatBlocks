import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,seed} from './helpers/session.mjs';
import {INSTRUMENTS} from '../lib/sound-catalog.mjs';

const stream='ab'.repeat(8);
const highestId=Math.max(...INSTRUMENTS.map(instrument=>instrument.id));
const unknownId=highestId+1;
const capable={type:'board',clientId:'c'.repeat(32),stream,bpm:96,top:3,bottom:64,lost:0,
 manual:1,active:0,elapsed:0,events:[],captureVersion:2,kit:0,topSound:0,bottomSound:1,soundRevision:0};
const legacy={...capable};
for(const field of ['captureVersion','topSound','bottomSound','soundRevision'])delete legacy[field];

async function setup(){
 const {request,sql}=fixture();
 const path='/'+(await request('','POST',seed)).data.id;
 return {
  board:(overrides={})=>request(path,'POST',{...capable,...overrides}),
  post:body=>request(path,'POST',body),
  sounds:(topSound,bottomSound,expectedRevision,device=stream)=>
   request(path+'?recorder=sounds','POST',{stream:device,topSound,bottomSound,expectedRevision}),
  live:async()=>(await request(path+'?recorder=live&after=0')).data,
  room:async()=>(await request(path)).data.state,
  take:async()=>(await request(path+'?recorder=take&stream='+stream+'&take=1')).data,
  sql
 };
}

test('a worker rolling over from the previous release can still retry a retired stream',()=>{
 const {sql}=fixture();
 // Previous workers update the board on every stream change, including late retries.
 const oldHeartbeat=sql.prepare(`INSERT INTO capture_boards(room,stream,top,bottom,bpm,lost,seen)
  VALUES(?,?,0,0,96,0,1) ON CONFLICT(room) DO UPDATE SET stream=excluded.stream WHERE stream!=excluded.stream`);
 for(const boot of ['ab'.repeat(8),'de'.repeat(8),'ab'.repeat(8),'de'.repeat(8)])oldHeartbeat.run('room',boot);
 assert.equal(sql.prepare('SELECT stream FROM capture_boards').get().stream,'de'.repeat(8));
 assert.deepEqual(sql.prepare('SELECT stream FROM retired_capture_streams').all().map(row=>row.stream),['ab'.repeat(8)]);
});

test('pending and applied row pairs are distinct until acknowledged, including USB changes',async()=>{
 const {board,sounds,live}=await setup();
 assert.equal((await board()).status,200);
 assert.equal((await sounds(10,10,0)).data.revision,1);
 let state=(await live()).board;
 assert.deepEqual([state.topSound,state.bottomSound,state.soundRevision],[0,1,0]);
 assert.deepEqual([state.desiredTopSound,state.desiredBottomSound,state.desiredSoundRevision],[10,10,1]);
 const target={topSound:10,bottomSound:10,revision:1};
 for(let i=0;i<2;i++)assert.deepEqual((await board()).data.sounds,target);
 assert.equal((await board({topSound:10,bottomSound:10,soundRevision:1})).data.sounds,undefined);
 state=(await live()).board;
 assert.deepEqual([state.topSound,state.bottomSound,state.soundRevision,state.desiredSoundRevision],[10,10,1,null]);
 assert.equal((await sounds(10,10,0)).data.revision,1);
 // The USB selector can change the applied sounds between browser commands.
 assert.equal((await board({kit:2,topSound:4,bottomSound:5,soundRevision:1})).data.sounds,undefined);
 assert.equal((await sounds(10,10,0)).status,409);
 assert.deepEqual([(await live()).board.topSound,(await live()).board.bottomSound],[4,5]);
 // A delayed snapshot cannot roll back an applied revision.
 await board();
 assert.equal((await live()).board.soundRevision,1);
});

test('competing edits, superseded requests and retries are scoped to a connected board',async()=>{
 const {board,sounds,live,room,sql}=await setup();
 assert.equal((await sounds(3,4,0)).status,409);
 await board();
 const a=[3,4],b=[6,7];
 const results=await Promise.all([sounds(...a,0),sounds(...b,0)]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const [winner,loser]=results[0].status===200?[a,b]:[b,a];
 assert.equal((await sounds(...winner,0)).data.revision,1);
 assert.equal((await sounds(...loser,1)).data.revision,2);
 assert.equal((await sounds(...winner,0)).status,409);
 // If the previous command reached the board, continue delivering the newest pair.
 assert.deepEqual((await board({topSound:winner[0],bottomSound:winner[1],soundRevision:1})).data.sounds,
  {topSound:loser[0],bottomSound:loser[1],revision:2});
 const reboot='de'.repeat(8);
 assert.equal((await board({stream:reboot,top:32})).data.sounds,undefined);
 assert.equal((await sounds(2,7,1)).status,409);
 assert.equal((await sounds(5,8,0,reboot)).data.revision,1);
 // A retry from the previous boot cannot take over the room or see its command.
 assert.equal((await board()).data.sounds,undefined);
 const state=(await live()).board;
 assert.deepEqual([state.stream,state.top,state.soundRevision,state.desiredSoundRevision],[reboot,32,0,1]);
 assert.deepEqual((await room()).pattern[0],[0,0,0,0,0,1,0,0]);
 sql.exec('UPDATE capture_boards SET seen=0');
 assert.equal((await sounds(7,3,1,reboot)).status,409);
});

test('both formats retain the instruments of each frame; partial and unknown formats fail validation',async()=>{
 const {post,live,take,sounds}=await setup();
 const opening=[1,1,0,4,8,96,0,1,0,0],middle=[2,1,400,4,8,96,1,2,3,0],end=[3,1,599,4,8,96,1,2,0,1];
 const events=[[...opening,8,9],[...middle,highestId,0],[...end,highestId,0]];
 for(const invalid of [
  {...capable,topSound:unknownId},{...capable,bottomSound:'3'},{...capable,soundRevision:-1},
  {...legacy,topSound:1},{...legacy,captureVersion:2},{...capable,captureVersion:3},
  {...capable,events:[[...opening,unknownId,4]]},{...capable,events:[[...opening,1]]}
 ])assert.equal((await post(invalid)).status,400);
 assert.equal((await post({...capable,events})).data.ack,3);
 assert.equal((await post({...capable,events})).data.ack,3);
 for(const view of [await take(),await live()]){
  assert.deepEqual(view.events.map(e=>[e.topSound,e.bottomSound]),[[8,9],[highestId,0],[highestId,0]]);
 }
 assert.equal((await sounds(highestId,highestId,0)).data.revision,1);
 for(const args of [[-1,0,0],[1,unknownId,0],[1,1,-1],[1,3,0x100000000]]){
  assert.equal((await sounds(...args)).status,400);
 }
 const legacyStream='ef'.repeat(8);
 assert.equal((await post({...legacy,stream:legacyStream,events:[opening,middle,end]})).data.ack,3);
 assert.equal((await sounds(1,3,0,legacyStream)).status,409);
 const old=await live();
 assert.equal(old.board.soundRevision,null);
 assert.deepEqual(old.events.slice(-3).map(e=>[e.kit,e.topSound,e.bottomSound]),[[0,null,null],[1,null,null],[1,null,null]]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,seed} from './helpers/session.mjs';
import {handleSessionRequest} from '../lib/sessions.mjs';

const cid='a'.repeat(32),other='b'.repeat(32);
const edit=(seq,changes,clientId=cid)=>({type:'edit',clientId,seq,changes});

test('all clients receive the same playback epoch and future change timestamp',async()=>{
 const {request}=fixture();const {data:a}=await request('','POST',seed);
 assert.equal(a.playback.frames.length,1);const epoch=a.playback.frames[0].at;
 assert.equal((await request('/'+a.id)).data.playback.frames[0].at,epoch);
 const before=Date.now();const changed=await request('/'+a.id,'POST',edit(1,[{bpm:120},{row:2,step:0,value:1}]));
 assert.ok(changed.data.playback.frames.at(-1).at>=before+1800);
 assert.equal(changed.data.playback.frames.at(-1).step%8,0);
 assert.deepEqual((await request('/'+a.id)).data.playback,changed.data.playback);
 assert.equal(changed.data.playback.frames[0].bpm,96);
 assert.equal(changed.data.playback.frames.at(-1).bpm,120);
});
test('clock sampling works without reading a room or database',async()=>{
 const r=await handleSessionRequest(new Request('https://beatblocks-playground.homerclare.chatgpt.site/api/sessions?clock=1'),null);
 assert.equal(r.status,200);const data=await r.json();assert.ok(data.serverTime>=data.serverReceived);
});
test('existing invitation links gain a stable clock without losing their beat',async()=>{
 const {request,sql}=fixture();const id='d'.repeat(64);
 sql.prepare('INSERT INTO rooms VALUES(?,?,?,?)').run(id,JSON.stringify({...seed,seen:{}}),7,100000);
 const first=await request('/'+id);assert.equal(first.data.playback.frames[0].at,100000);
 await request('/'+id,'POST',edit(1,[{row:0,step:1,value:1}]));
 const after=await request('/'+id);assert.equal(after.data.playback.frames[0].at,100000);assert.equal(after.data.state.pattern[0][1],1);
});

test('create, join from another client, and recover saved state',async()=>{
 const {request}=fixture();const a=await request('','POST',seed);
 assert.equal(a.status,201);assert.match(a.data.id,/^[a-f0-9]{64}$/);
 const b=await request('/'+a.data.id);assert.deepEqual(b.data.state.pattern,seed.pattern);
 assert.equal((await request('/'+a.data.id,'POST',{type:'presence',clientId:cid})).data.connected,1);
 assert.equal((await request('/'+a.data.id,'POST',{type:'presence',clientId:other})).data.connected,2);
});
test('simultaneous edits to different cells both survive',async()=>{
 const {request}=fixture();const {data:{id}}=await request('','POST',seed);
 await Promise.all([request('/'+id,'POST',edit(1,[{row:0,step:1,value:1}])),request('/'+id,'POST',edit(1,[{row:1,step:3,value:1}],other))]);
 const {data}=await request('/'+id);assert.equal(data.state.pattern[0][1],1);assert.equal(data.state.pattern[1][3],1);assert.equal(data.revision,2);
});
test('retrying an acknowledged edit never overwrites a later edit',async()=>{
 const {request}=fixture();const {data:{id}}=await request('','POST',seed);
 const one=edit(1,[{row:0,step:1,value:1}]);
 await request('/'+id,'POST',one);await request('/'+id,'POST',edit(1,[{row:0,step:1,value:0}],other));
 const {data}=await request('/'+id,'POST',one);assert.equal(data.state.pattern[0][1],0);assert.equal(data.revision,2);
});
test('hi-hat and tempo edits persist, and room data stays isolated',async()=>{
 const {request}=fixture();const {data:{id}}=await request('','POST',seed);const second=await request('','POST',seed);
 await request('/'+id,'POST',edit(1,[{row:2,step:7,value:1},{bpm:125}]));
 const a=await request('/'+id);assert.equal(a.data.state.partner[7],1);assert.equal(a.data.state.bpm,125);
 assert.deepEqual((await request('/'+second.data.id)).data.state,{...seed,soundSet:'drums'});
});
test('invalid payloads and unknown rooms fail without altering the beat',async()=>{
 const {request}=fixture();const {data:{id}}=await request('','POST',seed);
 for(const changes of [[{row:3,step:0,value:1}],[{bpm:999}],[{row:0,step:8,value:0}],[{row:0,step:1,value:'1'}]])assert.equal((await request('/'+id,'POST',edit(1,changes))).status,400);
 assert.equal((await request('/'+'0'.repeat(64))).status,404);
 assert.equal((await request('/'+id)).data.revision,0);
});
test('CORS permits the demo and rejects unrelated origins',async()=>{
 const {request}=fixture();const r=await request('','OPTIONS');assert.equal(r.status,204);assert.equal(r.headers.get('Access-Control-Allow-Origin'),'https://hitianji.github.io');
 const netlify='https://beatblocks-studio.netlify.app';
 const preflight=await request('','OPTIONS',undefined,netlify);
 assert.equal(preflight.status,204);assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),netlify);
 assert.equal((await request('','POST',seed,netlify)).status,201);
 assert.equal((await request('','POST',seed,'https://other.netlify.app')).status,403);
 assert.equal((await request('','POST',seed,'https://unrelated.example')).status,403);
});

test('sound sets save, rejoin, and switch only in a future playback frame',async()=>{
 const {request}=fixture();const {data:a}=await request('','POST',{...seed,soundSet:'wood'});
 assert.equal(a.state.soundSet,'wood');assert.equal(a.playback.frames[0].soundSet,'wood');
 const result=await request('/'+a.id,'POST',edit(1,[{soundSet:'percussion'}]));
 assert.equal(result.status,200);assert.equal(result.data.playback.frames[0].soundSet,'wood');
 assert.equal(result.data.playback.frames.at(-1).soundSet,'percussion');
 const rejoined=await request('/'+a.id);assert.equal(rejoined.data.state.soundSet,'percussion');
 assert.deepEqual(rejoined.data.state.pattern,seed.pattern);
});
test('legacy rooms default to drums and reject unknown sound sets',async()=>{
 const {request,sql}=fixture();const id='e'.repeat(64);
 sql.prepare('INSERT INTO rooms VALUES(?,?,?,?)').run(id,JSON.stringify({...seed,seen:{}}),0,100000);
 const legacy=await request('/'+id);assert.equal(legacy.data.state.soundSet,'drums');
 assert.equal(legacy.data.playback.frames[0].soundSet,'drums');
 for(const soundSet of ['unknown','',null,{},1]){
  assert.equal((await request('','POST',{...seed,soundSet})).status,400);
  assert.equal((await request('/'+id,'POST',edit(1,[{soundSet}]))).status,400);
 }
 assert.equal((await request('/'+id)).data.revision,0);
});
test('concurrent instrument and note changes survive and retries cannot undo a newer set',async()=>{
 const {request}=fixture();const {data:{id}}=await request('','POST',seed);
 const op=edit(1,[{soundSet:'wood'}]);
 await Promise.all([request('/'+id,'POST',op),request('/'+id,'POST',edit(1,[{row:0,step:1,value:1}],other))]);
 const a=(await request('/'+id)).data;assert.equal(a.state.soundSet,'wood');assert.equal(a.state.pattern[0][1],1);
 await request('/'+id,'POST',edit(2,[{soundSet:'percussion'}],other));
 assert.equal((await request('/'+id,'POST',op)).data.state.soundSet,'percussion');
});
test('restoring all 24 cells plus tempo and sound set is one accepted edit',async()=>{
 const {request}=fixture();const {data:{id}}=await request('','POST',seed);
 const changes=Array.from({length:3},(_,row)=>Array.from({length:8},(_,step)=>({row,step,value:1}))).flat();
 changes.push({bpm:170},{soundSet:'wood'});
 const a=await request('/'+id,'POST',edit(1,changes));assert.equal(a.status,200);assert.equal(a.data.state.soundSet,'wood');assert.equal(a.data.state.partner[7],1);
});

test('a paired board owns its two rows and tempo while a partner controls the hi-hat', async () => {
 const {request}=fixture(), {data:{id}}=await request('', 'POST', seed);
 const path='/'+id, frame={type:'board',clientId:cid,top:68,bottom:16,bpm:50};
 const sync=await request(path,'POST',frame);
 assert.equal(sync.status,200); assert.equal(sync.data.hat,0);
 const {data:room}=await request(path);
 assert.equal(room.state.boardManaged,true);
 assert.deepEqual(room.state.pattern,[[0,0,1,0,0,0,1,0],[0,0,0,0,1,0,0,0]]);
 assert.equal(room.state.bpm,50);
 const {data:same}=await request(path,'POST',frame);assert.equal(same.revision,room.revision);
 const {data:after}=await request(path,'POST',edit(1,[{row:0,step:0,value:1},{bpm:130},{row:2,step:7,value:1}],other));
 assert.equal(after.state.bpm,50);assert.equal(after.state.pattern[0][0],0);
 assert.equal((await request(path,'POST',frame)).data.hat,128);
 assert.equal((await request(path,'POST',{...frame,top:256})).status,400);
 assert.equal((await request(path,'POST',{...frame,clientId:other})).status,409);
});

test('recorder persists complete takes across retries, rapid transitions, silence and separate room reads',async()=>{
 const {request}=fixture(),{data:{id}}=await request('','POST',seed);
 const path='/'+id,stream='1234567890abcdef';
 const submit=(events,top=0,bottom=0)=>request(path,'POST',{type:'board',clientId:cid,stream,top,bottom,bpm:96,lost:0,events});
 const list=()=>request(path+'?recorder=list');
 await submit([]);assert.deepEqual((await list()).data.takes,[]);
 const first=[[1,1,0,4,0,96,0,0,0],[2,1,190,4,16,96,0,1,0],[3,1,315,4,16,96,0,2,5]];
 assert.equal((await submit(first,4,16)).data.ack,3);
 assert.deepEqual((await list()).data.takes,[]);
 const last=[[4,1,530,0,16,120,1,3,0],[5,1,630,0,16,120,1,4,2],[6,1,770,0,0,120,1,4,0]];
 for(let i=0;i<2;i++)assert.equal((await submit(last)).data.ack,6);
 // A second performance can start and finish inside the same network batch.
 await submit([[7,7,0,2,0,96,0,0,0],[8,7,48,0,0,96,0,0,0]]);
 const library=(await list()).data.takes;
 assert.deepEqual(library.map(t=>[t.take,t.ms]),[[7,48],[1,770]]);
 const recording=(await request(path+'?recorder=take&stream='+stream+'&take=1')).data;
 assert.equal(recording.end,6);
 assert.deepEqual(recording.events.map(f=>[f.seq,f.take,f.ms,f.top,f.bottom,f.bpm,f.kit,f.step,f.hits]),[...first,...last]);
 const live=(await request(path+'?recorder=live&after=0')).data;
 assert.equal(live.events.length,8);assert.equal(live.board.top,0);
 assert.deepEqual((await request(path+'?recorder=live&after='+live.cursor)).data.events,[]);
 // A dropped device frame must never become an apparently complete take.
 await submit([[9,9,0,1,0,96,0,0,0],[11,9,500,0,0,96,0,1,0]]);
 assert.equal((await list()).data.takes.length,2);
 const otherRoom=(await request('','POST',seed)).data.id;
 assert.equal((await request('/'+otherRoom+'?recorder=take&stream='+stream+'&take=1')).status,404);
 assert.equal((await submit([[12,12,0,0,0,96,0,0,0]])).status,400);
});

test('the empty board sends its physical LED phase without starting a recording', async () => {
 const {request}=fixture(), {data:{id}}=await request('','POST',seed);
 const path='/'+id, frame={type:'board',clientId:cid,stream:'abcdef1234567890',lost:0,events:[],top:0,bottom:0,bpm:50};
 for(const kit of [0,1,2]){
  assert.equal((await request(path,'POST',{...frame,kit})).status,200);
  assert.equal((await request(path+'?recorder=live')).data.board.kit,kit);
 }
 assert.equal((await request(path,'POST',{...frame,kit:3})).status,400);
 const at=Date.now()-80;
 await request(path,'POST',{...frame,step:7,stepAt:at});
 const live=async()=>(await request(path+'?recorder=live')).data.board;
 assert.equal((await live()).step,7);assert.equal((await live()).stepAt,at);
 await request(path,'POST',{...frame,bpm:170,step:0,stepAt:at+600});
 assert.deepEqual([(await live()).step,(await live()).bpm],[0,170]);
 assert.deepEqual((await request(path+'?recorder=list')).data.takes,[]);
 assert.deepEqual((await request(path+'?recorder=live&after=0')).data.events,[]);
 for(const invalid of [{step:8,stepAt:at},{step:0},{stepAt:at},{step:0,stepAt:-1}]){
  assert.equal((await request(path,'POST',{...frame,...invalid})).status,400);
 }
});

test('manual recording spans silence, stops while occupied, survives retries, and can be deleted',async()=>{
 const {request}=fixture();
 const id=(await request('','POST',seed)).data.id, path='/'+id,stream='1234567890abcdef';
 const board=(active,events,top=0)=>request(path,'POST',{type:'board',clientId:cid,manual:1,stream,active,elapsed:active?600:0,bpm:96,lost:0,events,top,bottom:0});
 const control=enabled=>request(path+'?recorder=control','POST',{stream,enabled});
 const list=async()=>(await request(path+'?recorder=list')).data.takes;
 assert.equal((await board(0,[],8)).data.rec,0);
 assert.deepEqual(await list(),[]);
 assert.equal((await control(true)).status,200);
 assert.equal((await board(0,[])).data.rec,1);
 const start=[[1,1,0,0,0,96,0,1,0,0],[2,1,300,0,0,96,0,2,0,0]];
 assert.equal((await board(1,start)).data.ack,2);
 assert.deepEqual(await list(),[]);
 assert.equal((await request(path+'?recorder=live')).data.board.active,1);
 assert.equal((await control(false)).status,200);
 const end=[[3,1,650,8,0,96,0,3,1,0],[4,1,800,8,0,96,0,3,0,1]];
 assert.equal((await board(0,end,8)).data.ack,4);
 assert.deepEqual((await list()).map(t=>[t.take,t.ms]),[[1,800]]);
 const view=path+'?recorder=take&stream='+stream+'&take=1';
 assert.deepEqual((await request(view)).data.events.map(f=>f.top),[0,0,8,8]);
 assert.equal((await request(path+'?recorder=delete','POST',{stream,take:1})).status,200);
 assert.equal((await board(0,[...start,...end],8)).data.ack,4);
 assert.deepEqual(await list(),[]);assert.equal((await request(view)).status,404);
 assert.equal((await request(path+'?recorder=control','POST',{stream:'0'.repeat(16),enabled:true})).status,409);
});

test('saved takes retain names and independent, retry-safe comments across room visits', async () => {
 const {request,sql}=fixture();
 const path='/'+(await request('','POST',seed)).data.id;
 const foreign='/'+(await request('','POST',seed)).data.id;
 const stream='1234567890abcdef';
 const board={type:'board',clientId:cid,stream,top:0,bottom:0,bpm:96,lost:0,
  events:[[1,1,0,4,0,96,0,0,1],[2,1,600,0,0,96,0,1,0],[3,3,0,2,0,96,0,0,1]]};
 await request(path,'POST',board);
 const list=async()=>(await request(path+'?recorder=list')).data.takes;
 const [take]=await list();
 const act=(action,body,where=path)=>request(where+'?recorder='+action,'POST',{stream,take:1,...body});
 const details=(where=path)=>request(where+'?recorder=details&stream='+stream+'&take=1');
 const comment={text:'  Keep the pause.  ',requestId:crypto.randomUUID()};
 assert.equal((await act('rename',{name:'  Late Night  ',previousName:''})).status,200);
 assert.equal((await list())[0].name,'Late Night');
 assert.equal((await act('rename',{name:'Oops',previousName:''})).status,409);
 assert.equal((await act('rename',{name:'changed',previousName:'Late Night'},foreign)).status,404);
 assert.equal((await act('comment',comment,foreign)).status,404);
 assert.equal((await act('comment',{...comment,take:3})).status,404);
 assert.equal((await act('comment',{...comment,text:'  '})).status,400);
 assert.equal((await act('rename',{name:'a'.repeat(81),previousName:'Late Night'})).status,400);
 for(const c of [comment,{text:'Try claves next.',requestId:crypto.randomUUID()},comment]){
  assert.equal((await act('comment',c)).status,200);
 }
 const saved=(await details()).data;
 assert.equal(saved.name,'Late Night');
 assert.deepEqual(saved.comments.map(c=>c.text),['Try claves next.','Keep the pause.']);
 assert.equal((await list())[0].commentCount,2);
 assert.equal((await details(foreign)).status,404);
 assert.equal((await act('rename',{name:'',previousName:'Late Night'})).status,200);
 assert.equal((await list())[0].name,'');
 assert.equal((await request(path+'?recorder=take&stream='+stream+'&take=1')).data.events.length,2);
 assert.equal((await act('delete',{})).status,200);
 assert.equal((await details()).status,404);
 assert.equal((await act('comment',comment)).status,404);
 assert.equal(sql.prepare('SELECT count(*) AS n FROM take_comments').get().n,0);
 assert.ok(take.id>0);
});

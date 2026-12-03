import test from 'node:test';
import assert from 'node:assert/strict';
import {songView,songBusy,arrangement,countdown,gameClock,missReason} from '../web/game/song-view.mjs';
import {setupSongPanel} from '../web/game/song-panel.mjs';
import {patternSweep} from '../web/recorder/physical-clock.mjs';

const song={phase:'play',rev:1,cue:2,total:0,bar:37,slot:3,next:-1,lives:2,hits:0,last:'miss',dueAt:5000,
 targetTop:5,targetBottom:128,windowMs:4800,musicPlaying:1};
const board={stream:'a',top:4,bottom:128,active:0,wanted:0,song};

test('the full two-row target distinguishes correct blocks, gaps and extras',()=>{
 const target=arrangement({...board,top:6},song);
 assert.deepEqual([target.needed,target.correct,target.extra],[3,2,1]);
 assert.equal(target.label,'Top 1, 3  ·  Bottom 8');
 assert.deepEqual(target.slots.slice(0,3),['target','extra','match']);
 assert.equal(target.slots[15],'match');
 assert.equal(arrangement({...board,bottom:160},song).extra,0);
 const partial=songView(board,true,null);
 assert.equal(partial.goal,'Place 1 more block');
 assert.equal(partial.cue,'Pattern 2');assert.equal(partial.lives,2);
 assert.equal(songView({...board,top:7},true,null).goal,'Lift 1 extra block');
 assert.equal(songView({...board,top:5},true,null).goal,'All blocks in place');
 assert.equal(songView({...board,top:5},true,null).hits,0);
});
test('the third miss shows the final score and offers a fresh run on the silent board',()=>{
 const lost={...board,song:{...song,lives:0,phase:'lost',musicPlaying:0}};
 assert.equal(songView(lost,true,null).goal,'Game over');
 assert.equal(songView(lost,true,null).button,'Play again');assert.equal(songBusy(lost),false);
 assert.match(songView(lost,true,null).feedback,/Three hearts lost/);
 assert.equal(songView({...board,song:{...song,phase:'won',musicPlaying:0}},true,null).goal,'Song complete');
 assert.equal(songView({...board,song:{...song,phase:'paused'}},true,null).command,0);
 assert.ok(songView(board,false,null).disabled);
 assert.ok(songView({...board,song:{}},true,null).disabled);
 assert.ok(songView({...board,wanted:1},true,null).disabled);
});
test('each timed pattern projects precisely one LED sweep from its board deadline',()=>{
 for(let i=0;i<8;i++)assert.equal(patternSweep(song,200+600*i).step,i);
 assert.equal(patternSweep(song,8000).step,7);assert.equal(patternSweep(song,8000).next,Infinity);
 assert.equal(patternSweep({...song,phase:'paused'},5000),null);
 assert.equal(patternSweep({...song,phase:'count',windowMs:3000},2375).step,1);
 assert.equal(countdown(5000,3500),'1.5 s');assert.equal(countdown(5000,5800),'Checking…');
});
test('the game clock uses the same deadline throughout count-in, play and pause',()=>{
 const timed={...song,endsAt:121000};
 assert.equal(gameClock({...timed,phase:'count'},1000),'Game 2:00');
 assert.equal(gameClock(timed,4000),'Game 1:57');
 assert.equal(gameClock({...timed,phase:'paused'},120010),'Game 0:01');
 assert.equal(gameClock({...timed,phase:'won',endsAt:0},140000),'Game 0:00');
 assert.equal(songView({...board,song:{...timed,phase:'won',endsAt:0}},true,null).goal,'Time’s up');
 assert.equal(gameClock({...timed,phase:'lost',endsAt:0},40000),'');
 assert.equal(gameClock(song,40000),'');
});

test('the panel confirms a visible cue and recovers feedback after a lost command response',async t=>{
 const nodes=new Map(),listeners=new Map();
 function node(){return {dataset:{},style:{setProperty(){}},append(){},firstElementChild:{},setAttribute(){},querySelectorAll(){return [];}};}
 const doc={hidden:false,createElement:node,addEventListener:(event,fn)=>listeners.set(event,fn),
  getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);}};
 globalThis.document=doc;
 let now=1000;
 const panel=setupSongPanel({now:()=>now,modeChanged(){},post:async()=>{throw Error('Response lost');}});
 nodes.get('show-song').onclick();
 t.after(()=>{try{nodes.get('show-recorder').onclick();}finally{delete globalThis.document;}});
 panel.update({...board,song:{...song,phase:'ready',cue:0,rev:0}},true,'room');
 await nodes.get('song-start').onclick();
 assert.equal(nodes.get('song-feedback').textContent,'Response lost');
 panel.update({...board,song:{...song,seq:5}},true,'room');
 assert.match(nodes.get('song-feedback').textContent,/One heart lost/);
 assert.equal(panel.shownCue,'a.1.5');
 now=5100;
 panel.update({...board,song:{...song,seq:5}},true,'room');
 assert.equal(panel.shownCue,'a.1.5');
 doc.hidden=true;listeners.get('visibilitychange')();
 doc.hidden=false;listeners.get('visibilitychange')();
 assert.equal(panel.shownCue,null);
 panel.update({...board,song:{...song,seq:6}},true,'room');
 assert.equal(panel.shownCue,null);
});

test('a song choice survives idle heartbeats, follows an active board and is sent only on Start',async t=>{
 const nodes=new Map();
 const node=()=>({dataset:{},append(){},setAttribute(){},querySelectorAll(){return [];}});
 globalThis.document={hidden:false,createElement:node,addEventListener(){},getElementById(id){
  if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);
 }};
 const requests=[];
 const panel=setupSongPanel({initialTrack:'1',now:()=>1000,modeChanged(){},post:async request=>{
  requests.push({...request});return {revision:request.expectedRevision+1};
 }});
 panel.show();
 t.after(()=>{nodes.get('show-recorder').onclick();delete globalThis.document;});
 const ready={...song,phase:'ready',rev:0,track:0,musicPlaying:0};
 const update=s=>panel.update({...board,song:s},true,'room');
 const picker=nodes.get('song-track'),start=nodes.get('song-start');
 update(ready);update(ready);
 assert.equal(picker.value,'1');assert.match(nodes.get('song-credit').textContent,/Orson Yang/);
 await start.onclick();assert.equal(requests[0].track,1);
 update({...song,track:1});assert.equal(picker.disabled,true);
 await start.onclick();assert.deepEqual(requests[1],{stream:'a',run:0,expectedRevision:1});
 update({...ready,rev:2,track:1});
 picker.value='0';picker.onchange();update({...ready,rev:2,track:1});
 assert.equal(picker.value,'0');assert.equal(picker.disabled,false);
 update({...song,rev:3,track:1});assert.equal(picker.value,'1');
 const legacy={...ready,rev:4};delete legacy.track;
 update(legacy);assert.equal(picker.disabled,true);assert.equal(picker.value,'0');
 await start.onclick();assert.equal(Object.hasOwn(requests.at(-1),'track'),false);
});

test('miss feedback names the saved row and slot for every missing and extra block',()=>{
 assert.equal(missReason({...song,missMissing:1<<10,missExtra:0}),'Missed bottom 3.');
 assert.equal(missReason({...song,missMissing:0,missExtra:1<<4}),'Extra block at top 5.');
 assert.equal(missReason({...song,missMissing:0x8501,missExtra:0x0210}),
  'Missed top 1 and bottom 1, 3, 8. Extra blocks at top 5 and bottom 2.');
 assert.equal(missReason({...song,last:'ok',missMissing:4,missExtra:8}),'');
 assert.equal(missReason(song),'');
 assert.match(songView(board,true,null).feedback,/incomplete pattern/);
 const lost={...board,top:0,bottom:0,song:{...song,phase:'lost',hits:4,lives:0,missMissing:1<<10,missExtra:16}};
 assert.equal(songView(lost,true,null).feedback,'Three hearts lost. You matched 4 patterns. Missed bottom 3. Extra block at top 5.');
 assert.doesNotMatch(songView(lost,false,null).feedback,/bottom 3/);
 assert.doesNotMatch(songView({...lost,song:{...lost.song,phase:'won'}},true,null).feedback,/top 5/);
});

test('the picker shows the drum kit or Ant-Man melody controls and checks each board’s track limit',async t=>{
 const nodes=new Map();
 const node=()=>({dataset:{},children:[],append(child){this.children.push(child);},setAttribute(){},querySelectorAll(){return [];}});
 globalThis.document={hidden:false,createElement:node,addEventListener(){},getElementById(id){
  if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);
 }};
 const requests=[];
 const panel=setupSongPanel({initialTrack:'2',now:()=>1000,modeChanged(){},post:async request=>{
  requests.push({...request});return {revision:request.expectedRevision+1};
 }});
 panel.show();t.after(()=>{nodes.get('show-recorder').onclick();delete globalThis.document;});
 const picker=nodes.get('song-track'),start=nodes.get('song-start');
 const ready={...song,phase:'ready',rev:0,track:0,musicPlaying:0};
 const update=s=>panel.update({...board,song:s},true,'room');
 update(ready);
 assert.equal(picker.value,'2');assert.equal(picker.children[2].disabled,true);
 assert.equal(start.disabled,true);await start.onclick();assert.deepEqual(requests,[]);
 assert.match(nodes.get('song-feedback').textContent,/firmware/i);
 update({...ready,maxTrack:2});
 assert.equal(picker.children[2].disabled,false);assert.equal(start.disabled,false);
 assert.match(nodes.get('song-credit').textContent,/Queen.*Drum Exercise/i);
 assert.match(nodes.get('song-arrangement').textContent,/kick, snare.{1,10}hi-hat/i);
 assert.match(nodes.get('song-arrangement').textContent,/82 BPM/);
 assert.equal(nodes.get('song-instrument-label').hidden,true);
 assert.equal(nodes.get('song-instrument-status').hidden,true);
 await start.onclick();assert.equal(requests[0].track,2);
 update({...song,rev:1,track:2,maxTrack:2});assert.equal(picker.value,'2');
 await start.onclick();assert.equal(requests[1].run,0);
 update({...ready,rev:2,track:2,maxTrack:2});
 for(const track of ['0','1']){
  picker.value=track;picker.onchange();
  assert.equal(nodes.get('song-instrument-label').hidden,false);
  assert.equal(nodes.get('song-instrument-status').hidden,false);
  assert.doesNotMatch(nodes.get('song-arrangement').textContent,/kick|hi-hat|82 BPM/i);
 }
 const newer={...ready,rev:2,track:2,maxTrack:3};
 update(newer);
 assert.equal(picker.children[3].textContent,'Theme from Ant-Man');
 assert.equal(picker.children[3].disabled,false);
 picker.value='3';picker.onchange();
 assert.match(nodes.get('song-credit').textContent,/Christopher Beck · Arr\. Michael Brown · Oboe · Measures 17–34/);
 assert.match(nodes.get('song-arrangement').textContent,/4\/4 and 3\/4.*129 BPM/);
 assert.equal(nodes.get('song-instrument-label').hidden,false);
 assert.equal(nodes.get('song-instrument-status').hidden,false);
 update({...newer,maxTrack:2});
 assert.equal(picker.children[3].disabled,true);
 assert.match(nodes.get('song-feedback').textContent,/firmware.*Ant-Man/i);
 assert.equal(start.disabled,true);await start.onclick();assert.equal(requests.length,2);
 update(newer);
 assert.equal(start.disabled,false);await start.onclick();assert.equal(requests[2].track,3);
});

test('the panel flashes a witnessed miss once, persists the final miss, and clears stale feedback',async t=>{
 t.mock.timers.enable({apis:['setInterval']});
 const nodes=new Map(),listeners=new Map();
 const node=()=>({dataset:{},append(){},setAttribute(){},querySelectorAll(){return [];}});
 globalThis.document={hidden:false,createElement:node,addEventListener:(event,fn)=>listeners.set(event,fn),
  getElementById(id){if(!nodes.has(id))nodes.set(id,node());return nodes.get(id);}};
 let now=1000;
 const panel=setupSongPanel({now:()=>now,modeChanged(){},post:async r=>({revision:r.expectedRevision+1})});
 panel.show();
 t.after(()=>{nodes.get('show-recorder').onclick();delete globalThis.document;});
 const first={...song,seq:3,cue:1,lives:3,last:'none',windowMs:5000,dueAt:5000,missMissing:0,missExtra:0};
 const next={...first,seq:4,cue:2,lives:2,last:'miss',dueAt:10000,missMissing:1024,missExtra:16};
 const update=(s,fresh=true)=>panel.update({...board,song:s},fresh,'room');
 const status=()=>nodes.get('song-feedback').textContent;
 const expectLives=(count,label)=>{
  assert.equal(nodes.get('song-hearts').dataset.lives,String(count));
  assert.equal(nodes.get('song-lives').textContent,label);
 };
 update(first);assert.equal(panel.shownCue,'a.1.3');
 expectLives(3,'3 hearts');
 now=5100;update(next);assert.equal(status(),'Missed bottom 3. Extra block at top 5.');
 expectLives(2,'2 hearts');
 now=7200;update({...next,sample:99});assert.match(status(),/bottom 3/);
 now=7501;t.mock.timers.tick(100);assert.doesNotMatch(status(),/bottom 3/);
 update(next);assert.doesNotMatch(status(),/bottom 3/);
 now=10100;
 const later={...next,seq:5,cue:3,lives:1,dueAt:15000,missMissing:128,missExtra:0};
 update(later);assert.equal(status(),'Missed top 8.');
 expectLives(1,'1 heart');
 // Reconnect during the same round must not announce its result again.
 update(later,false);update(later);assert.doesNotMatch(status(),/Missed top 8/);
 globalThis.document.hidden=true;listeners.get('visibilitychange')();
 globalThis.document.hidden=false;listeners.get('visibilitychange')();
 assert.doesNotMatch(status(),/Missed top 8/);
 now=15001;
 const final={...later,phase:'lost',seq:6,slot:0,lives:0,hits:3,dueAt:0,musicPlaying:0,missMissing:0,missExtra:16};
 update(final);assert.match(status(),/3 patterns\. Extra block at top 5\./);
 expectLives(0,'0 hearts');
 now+=15000;t.mock.timers.tick(100);update(final);assert.match(status(),/Extra block at top 5/);
 await nodes.get('song-start').onclick();assert.doesNotMatch(status(),/Extra block/);
 update({...first,rev:2,seq:7,dueAt:now+5000});assert.doesNotMatch(status(),/Extra block/);
 expectLives(3,'3 hearts');
 // Joining a different boot midway through a round does not replay its prior verdict.
 panel.update({...board,stream:'b',song:next},true,'another-room');assert.doesNotMatch(status(),/bottom 3/);
});

import {createBoard} from './recorder/board.mjs';
import {createPlayer} from './recorder/player.mjs';
import {ServerClock} from '../lib/timing.mjs';
import {boardTime, liveBoardFrame, physicalPhase, patternSweep, offlineAfterMs} from './recorder/physical-clock.mjs';
import {setupConnection} from './recorder/connection.mjs';
import {setupRowSounds} from './recorder/row-sounds.mjs';
import {setupTakeDetails} from './recorder/take-details.mjs';
import {setupSongPanel} from './game/song-panel.mjs';
import {setupMelodySelector} from './game/melody-selector.mjs';
import {songBusy} from './game/song-view.mjs';
import {viewFromUrl,urlForView} from './navigation.mjs';

const el=id=>document.getElementById(id);
const hosted='https://beatblocks-playground.homerclare.chatgpt.site';
const base=(location.protocol==='file:' || location.hostname==='hitianji.github.io' || location.origin==='https://beatblocks-studio.netlify.app' ||
 (['127.0.0.1','localhost'].includes(location.hostname)&&['8765','8766'].includes(location.port)))?hosted:'';
const draw = createBoard(el('grid'), el('dial'), el('board-tempo'), el('playhead'));
const rowSounds = setupRowSounds(el('row-sounds'), body => post('sounds', body));
function clock(ms){const s=Math.floor(ms/1000);return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');}
const token=value=>/^[a-f0-9]{64}$/.test(value||'')?value:'';
function fromUrl(){
 const hash=new URLSearchParams(location.hash.slice(1));
 let last='';try{last=localStorage.getItem('beatblocks-recorder-room');}catch{/* storage unavailable */}
 return hash.has('room')?token(hash.get('room')):token(last);
}
let room='',generation=0,lastBoard=null,cursor=null,pollTimer,library=[],older=false,refreshNeeded=true,listing=false;
const serverClock = new ServerClock();
const serverNow = () => boardTime(serverClock);
const melodySelector=setupMelodySelector(el('song-instrument'),el('song-instrument-status'),
 body=>post('song-instrument',body));
const songPanel=setupSongPanel({post:body=>post('song',body),now:serverNow,
 initialTrack:new URL(location.href).searchParams.get('track'),
 trackChanged:track=>{
  const url=new URL(location.href);url.searchParams.set('track',String(track));
  history.replaceState(null,'',url);
 },modeChanged:game=>{
 if(game && replay)stopReplay();
 if(location.protocol==='http:' || location.protocol==='https:'){
  history.replaceState(null,'',urlForView(location.href,game?'game':'studio'));
 }
 liveStatus();
}});
let boardChangedAt = -Infinity;
let ledTimer;
let replay=null,replayGeneration=0,requestSerial=0,lastEvent=null,liveFrame=null;
let command=null, replayFrame=null;
const drawReplay=createBoard(el('replay-grid'),el('replay-dial'),el('replay-tempo'),el('replay-step'));
const seek=el('seek');
const player=createPlayer((frame,elapsed,duration)=>{
 if(frame!==replayFrame){drawReplay(frame);replayFrame=frame;}
 const at=Math.min(duration,Math.round(elapsed));
 seek.value=String(at);
 const progress=clock(at)+' / '+clock(duration);
 if(el('replay-time').textContent!==progress){
  el('replay-time').textContent=progress;
  seek.setAttribute('aria-valuetext',progress);
 }
},()=>stopReplay());
seek.oninput=()=>player.seek(Number(seek.value));
el('replay-stop').onclick=()=>stopReplay();
async function api(id,query,options={}){
 const result=await fetch(base+'/api/sessions/'+id+'?'+new URLSearchParams(query),{...options,cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000)});
 const data=await result.json();
 if(!result.ok)throw Object.assign(new Error(data.error||'Could not reach the recorder.'),{status:result.status});
 return data;
}
function status(text,kind=''){el('status').dataset.state=kind;el('status').textContent=text;}
function liveStatus(pollStartedAt){
 const button=el('record'),board=lastBoard;
 const online=board && serverNow()-board.seen<offlineAfterMs;
 updateRoomStatus(board ? Boolean(online) : null);
 songPanel.update(board,online,room);
 melodySelector.update(board,online,room);
 const inGame=songBusy(board)||songPanel.starting;
 el('row-sounds').hidden=inGame;
 rowSounds.update(liveFrame ?? board,online,pollStartedAt);
 const active=Boolean(board?.active);
 const wanted=command?.enabled ?? Boolean(board?.wanted);
 const pending=Boolean(command) || wanted!==active;
 button.textContent=pending?(wanted?'Starting…':'Saving…'):active?'Stop & save':'Start recording';
 button.dataset.recording=String(active);
 button.disabled=!online || !board.manual || pending || inGame;
 if(!online)status(board?'Board offline':'Waiting for board');
 else if(['lost','won'].includes(board.song?.phase))status('Challenge ended · Choose Recorder to resume free play');
 else if(inGame)status('Song Challenge in progress');
 else if(!board.manual)status('Live · update firmware to record');
 else if(active)status(wanted?'Recording':'Saving recording','recording');
 else status(wanted?'Starting recording':'Ready');
 el('elapsed').textContent=online && active?clock(board.elapsed+Math.max(0,serverNow()-board.seen)):'';
}
function post(action,body){
 return api(room,{recorder:action},{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
}
const takeDetails=setupTakeDetails({read:query=>api(room,query),post,updated:(key,fields)=>{
 const take=library.find(item=>item.stream===key.stream && item.take===key.take);
 if(take){Object.assign(take,fields);renderLibrary();}
}});
el('record').onclick=async()=>{
 if(el('record').disabled)return;
 const current={enabled:!lastBoard.active,sending:true,stream:lastBoard.stream},version=generation;
 command=current;liveStatus();
 try{
  await post('control',{stream:lastBoard.stream,enabled:current.enabled});
  current.sending=false;current.confirmAfter=performance.now();
 }catch(error){
  if(version===generation){command=null;el('notice').textContent=error.message;}
 }
 if(version===generation)liveStatus();
};
// The live grid and LED follow the board snapshot. Saved takes have their own player.
function drawLive() {
 clearTimeout(ledTimer);
 const frame=liveFrame ?? lastBoard;
 if(!lastBoard){draw(null);return;}
 const now=serverNow();
 if(now-lastBoard.seen>=offlineAfterMs){
  draw(null);liveStatus();return;
 }
 if(songBusy(lastBoard) || ['lost','won'].includes(lastBoard.song?.phase)){
  const song=lastBoard.song;
  const sweep=patternSweep(song,now);
  const step=sweep?.step??((song?.phase==='play'||song?.phase==='count') && song.slot>0 ? song.slot-1 : -1);
  draw({...lastBoard,step,hits:0});
  const next=Math.min(sweep?.next??Infinity,lastBoard.seen+offlineAfterMs);
  ledTimer=setTimeout(drawLive,Math.max(1,Math.ceil(next-now)));
  return;
 }
 const phase=physicalPhase(lastBoard,now);
 const step=phase?.step ?? ((frame.top||frame.bottom)?frame.step:-1);
 draw({...frame,step,bpm:lastBoard.bpm,kit:lastBoard.kit ?? frame.kit,hits:frame.hitStep===step?frame.hits:0});
 const next=Math.min(phase?.next ?? Infinity,lastBoard.seen+offlineAfterMs);
 ledTimer=setTimeout(drawLive,Math.max(1,Math.ceil(next-now)));
}
function renderLibrary(){
 const list=el('takes');list.replaceChildren();el('empty').hidden=library.length>0;
 for(const take of library){
  const key=take.stream+'-'+take.take;
  const li=document.createElement('li'),info=document.createElement('div'),name=document.createElement('strong'),detail=document.createElement('small'),button=document.createElement('button');
  const date=new Date(take.received), fallbackName='Take · '+date.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit',second:'2-digit'});
  name.textContent=take.name||fallbackName;info.className='take-info';
  detail.textContent=date.toLocaleDateString(undefined,{month:'short',day:'numeric'})+' · '+(take.ms/1000).toFixed(1)+' s';
  if(take.commentCount)detail.textContent+=' · '+take.commentCount+(take.commentCount===1?' comment':' comments');
  button.textContent=replay===key?'Stop replay':'Replay';button.setAttribute('aria-label',button.textContent+' '+name.textContent);
  button.onclick=()=>{if(replay===key)stopReplay();else void playTake(take);};
  const remove=document.createElement('button'),actions=document.createElement('div');
  actions.className='take-actions';remove.type='button';remove.className='delete-take';
  remove.textContent='Delete';remove.setAttribute('aria-label','Delete '+name.textContent);
  remove.onclick=async()=>{
   if(!window.confirm('Delete '+name.textContent+'?'))return;
   const version=generation;remove.disabled=true;
   try{
    await post('delete',{stream:take.stream,take:take.take});
    if(version!==generation)return;
    requestSerial++;library=library.filter(t=>t.id!==take.id);
    if(replay===key)stopReplay();else renderLibrary();
    refreshNeeded=true;
   }catch(error){if(version===generation){remove.disabled=false;el('notice').textContent=error.message;}}
  };
  const edit=document.createElement('button');edit.type='button';edit.className='edit-take';edit.textContent='Rename & comment';
  edit.setAttribute('aria-label','Rename or comment on '+name.textContent);edit.onclick=()=>takeDetails.open(take,fallbackName);
  actions.append(edit,button,remove);info.append(name,detail);li.append(info,actions);list.append(li);
 }
 el('older').hidden=!older;
}
async function listTakes(append=false){
 const id=room,version=++requestSerial,after=append?library.at(-1)?.id:0;
 const data=await api(id,{recorder:'list',after:after||0});
 if(id!==room||version!==requestSerial)return;
 if(append){library.push(...data.takes);older=data.takes.length===30;}
 else{
  const byId=new Map([...library,...data.takes].map(t=>[t.id,t]));
  library=[...byId.values()].sort((a,b)=>b.id-a.id);
  if(library.length<=30)older=data.takes.length===30;
 }
 renderLibrary();
}
async function refreshLibrary(version) {
 if(listing || !refreshNeeded)return;
 listing=true;refreshNeeded=false;
 try{await listTakes();}
 catch(error){
  if(version===generation){
   refreshNeeded=true;
   el('notice').textContent=error.message;el('notice').dataset.network='1';
  }
 }finally{if(version===generation)listing=false;}
}
el('older').onclick=()=>listTakes(true).catch(error=>{el('notice').textContent=error.message;});
function stopReplay(){
 replayGeneration++;player.stop();replay=null;replayFrame=null;
 el('replay-panel').hidden=true;seek.disabled=true;renderLibrary();
}
async function playTake(take){
 stopReplay();const attempt=replayGeneration,roomId=room;
 replay=take.stream+'-'+take.take;renderLibrary();el('replay-panel').hidden=false;
 seek.disabled=true;seek.max=String(take.ms);seek.value='0';
 el('replay-time').textContent='Loading…';drawReplay(null);
 try{
  await player.prepare();let after=0;const frames=[];
  for(;;){
   if(attempt!==replayGeneration)return;
   const data=await api(roomId,{recorder:'take',stream:take.stream,take:take.take,after});
   if(attempt!==replayGeneration)return;
   if(!data.events.length)throw new Error('This recording is incomplete.');
   for(const frame of data.events){
    if(frame.seq!==take.take+frames.length || frame.ms<(frames.at(-1)?.ms??0))throw new Error('This recording is incomplete.');
    frames.push(frame);
   }
   after=frames.at(-1).seq;if(after===data.end)break;
  }
  el('notice').textContent='';seek.disabled=false;player.play(frames);
 }catch(error){if(attempt===replayGeneration){stopReplay();el('notice').textContent=error.message;}}
}
async function poll(id,version){
 try{
  const query={recorder:'live'};if(cursor!==null)query.after=cursor;
  if(songPanel.watching){
   query.watchSong=1;
   if(songPanel.shownCue)query.watchCue=songPanel.shownCue;
  }
  const sent=performance.now();
  const data=await api(id,query);if(version!==generation)return;
  serverClock.observe(data,sent,performance.now());
  cursor=data.cursor;
  if(lastBoard && data.board && (lastBoard.top!==data.board.top ||
     lastBoard.bottom!==data.board.bottom || lastBoard.bpm!==data.board.bpm))boardChangedAt=performance.now();
  if(lastBoard && data.board && lastBoard.libraryRevision!==data.board.libraryRevision){
   requestSerial++;library=[];older=false;refreshNeeded=true;
  }
  lastBoard=data.board;
  if(command && !command.sending && (sent>=command.confirmAfter || Number(command.enabled)===lastBoard?.wanted))command=null;
  if(data.events.length)lastEvent=data.events.at(-1);
  liveFrame=liveBoardFrame(lastBoard,lastEvent);
  if(data.events.some(f=>f.finished===1 || (f.finished==null && !(f.top||f.bottom))))refreshNeeded=true;
  drawLive();liveStatus(sent);
  const warning=lastBoard?.lost?'Board buffer filled during a connection loss. Incomplete takes are excluded.':'';
  if(el('notice').dataset.network==='1'||warning){el('notice').textContent=warning;el('notice').dataset.network='';}
  void refreshLibrary(version);
 }catch(error){if(version===generation){songPanel.update(lastBoard,false,room);status('Reconnecting');el('notice').textContent=error.message;el('notice').dataset.network='1';}}
 finally{
  const delay=performance.now()-boardChangedAt<2000 ? 90 : 300;
  if(version===generation)pollTimer=setTimeout(()=>poll(id,version),delay);
 }
}
function openRoom(id){
 if(!token(id))return;
 if(location.protocol!=='file:')history.replaceState(null,'',location.pathname+location.search+'#room='+id);
 try{localStorage.setItem('beatblocks-recorder-room',id);}catch{/* optional */}
 if(id===room)return;
 takeDetails.close();
 clearTimeout(pollTimer);generation++;room=id;command=null;cursor=null;lastBoard=null;lastEvent=null;liveFrame=null;library=[];older=false;refreshNeeded=true;listing=false;boardChangedAt=-Infinity;
 stopReplay();drawLive();liveStatus();el('notice').textContent='';void poll(id,generation);
}
const updateRoomStatus=setupConnection({activeRoom:()=>room,openRoom,createRoom:async()=>{
 const row=Array(8).fill(0);
 const res=await fetch(base+'/api/sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pattern:[row,row],partner:row,bpm:96})});
 if(!res.ok)throw new Error('Could not create a board room.');return (await res.json()).id;
}});
window.addEventListener('hashchange',()=>{const id=fromUrl();if(id)openRoom(id);});
document.addEventListener('visibilitychange',()=>{if(document.hidden && replay)stopReplay();});
const gameOnLoad=viewFromUrl(new URL(location.href))==='game';
draw(null);const initial=fromUrl();if(initial)openRoom(initial);
if(gameOnLoad)songPanel.show();

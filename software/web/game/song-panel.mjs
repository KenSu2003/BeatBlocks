import {SONGS,boardTrackLimit} from '../../lib/song-catalog.mjs';
import {countdown,gameClock,songBusy,songView} from './song-view.mjs';

export function setupSongPanel({post,now,modeChanged,initialTrack=null,trackChanged=()=>{}}) {
 const get=id=>document.getElementById(id);
 const panel=get('song-panel'),toggle=get('song-start'),instrument=get('live-instrument');
 const cells=get('grid').querySelectorAll('.slot');
 const track=get('song-track');
 const options=SONGS.map(song=>{
  const option=document.createElement('option');
  option.value=String(song.id);option.textContent=song.title;track.append(option);
  return option;
 });
 let chosenTrack=SONGS.find(song=>String(song.id)===initialTrack)?.id??null;
 track.onchange=()=>{
  chosenTrack=Number(track.value);
  trackChanged(chosenTrack);paint();
 };
 const set=(id,value)=>{const el=get(id);if(el.textContent!==value)el.textContent=value;};
 let board=null,online=false,pending=null,failed=null,dueAt=0,visible=false,roomKey=null,clock;
 let shownCue=null, flashUntil=0, feedback='', miss='';
 function tick(){
  if(visible){
   const time=now();
   const flash=Boolean(miss && time<flashUntil);
   const status=get('song-feedback');
   set('song-feedback',failed?.message||(flash?miss:feedback));
   const highlight=String(!failed && Boolean(miss) && (flash || board?.song?.phase==='lost'));
   if(status.dataset.miss!==highlight)status.dataset.miss=highlight;
   set('song-time',dueAt?(board.song.phase==='count'?'Count-in ':'Sweep ')+countdown(dueAt,time):'');
   set('song-run-time',online?gameClock(board?.song,time):'');
  }
 }
 function paint(){
  if(!visible)return;
  const view=songView(board,online,pending);
  feedback=view.feedback;miss=view.miss;
  set('song-goal',view.goal);set('song-cue',view.cue);
  set('song-targets',view.target?.label??'');
  set('song-lives',view.lives+' '+(view.lives===1?'heart':'hearts'));
  const hearts=get('song-hearts'), lives=String(view.lives);
  if(hearts.dataset.lives!==lives)hearts.dataset.lives=lives;
  set('song-hits',view.hits+' matched');set('song-start',view.button);
  const song=board?.song;
  const selected=SONGS.find(entry=>entry.id===(chosenTrack??song?.track))??SONGS[0];
  const limit=song?boardTrackLimit(song):Infinity;
  for(const [index,entry] of SONGS.entries()){
   const option=options[index],unavailable=entry.id>limit;
   option.disabled=unavailable;
   const label=unavailable?entry.title+' (firmware update required)':entry.title;
   if(option.textContent!==label)option.textContent=label;
  }
  const unavailable=selected.id>limit;
  track.value=String(selected.id);
  track.disabled=Boolean(pending || songBusy(board) || (limit===0 && !unavailable));
  set('song-credit',selected.credit);
  set('song-arrangement',selected.arrangement??'');
  get('song-instrument-label').hidden=Boolean(selected.fixedKit);
  get('song-instrument-status').hidden=Boolean(selected.fixedKit);
  if(online && unavailable && view.command===1)feedback='Update the board firmware to play '+selected.title+'.';
  toggle.disabled=view.disabled || (view.command===1 && unavailable);dueAt=view.dueAt;
  panel.dataset.timed=String(Boolean(view.target));
  get('song-legend').hidden=!view.target;
  cells.forEach((cell,i)=>{cell.dataset.cue=view.target?.slots[i]??'';});
  tick();
  const key=online && !document.hidden && song?.phase==='play' && Number.isInteger(song.seq)
   ? [board.stream,song.rev,song.seq].join('.') : null;
  if(key!==shownCue)shownCue=key && now()<song.dueAt ? key : null;
 }
 function select(game){
  if(game===visible)return;
  visible=game;panel.hidden=!game;
  get(game?'song-board-mount':'recorder-board-mount').append(instrument);
  get('recorder-panel').hidden=game;get('recordings-panel').hidden=game;
  get('show-song').setAttribute('aria-pressed',String(game));get('show-recorder').setAttribute('aria-pressed',String(!game));
  shownCue=null;flashUntil=0;clearInterval(clock);if(game){paint();clock=setInterval(()=>{if(!document.hidden)tick();},100);}
  modeChanged(game);
 }
 get('show-song').onclick=()=>select(true);
 get('show-recorder').onclick=()=>{
  if(online && ['lost','won'].includes(board?.song?.phase) && !pending)void send(0);
  select(false);
 };
 document.addEventListener('visibilitychange',()=>{if(document.hidden){shownCue=null;flashUntil=0;}else paint();});
 async function send(run){
  const request={stream:board.stream,run,expectedRevision:board.song.rev};
  if(run && board.song.track!==undefined)request.track=Number(track.value);
  pending=request;failed=null;flashUntil=0;paint();
  try{
   const {revision}=await post(request);
   if(pending===request){request.revision=revision;if(board?.song?.rev>=revision)pending=null;}
  }catch(e){if(pending===request){pending=null;failed={request,message:e.message};if(!visible)set('notice',e.message);}}
  paint();
 }
 toggle.onclick=async()=>{
  const view=songView(board,online,pending);
  if(!toggle.disabled && !view.disabled)await send(view.command);
 };
 return {
  show:()=>select(true),
  get watching(){return visible && !document.hidden;},
  get shownCue(){return shownCue;},
  get starting(){return pending?.run===1;},
  update(snapshot,fresh,room){
   if(roomKey!==null && roomKey!==room)chosenTrack=null;
   const incoming=snapshot?.song;
   const previous=board?.song;
   const observing=visible && !document.hidden && online && fresh && room===roomKey && snapshot?.stream===board?.stream &&
    incoming?.phase==='play' && previous?.phase==='play' && incoming.rev===previous.rev && incoming.last==='miss' && !pending;
   if(!observing)flashUntil=0;
   else if(incoming.cue!==previous.cue || incoming.seq!==previous.seq){
    const witnessed=!Number.isInteger(previous.seq) || shownCue===[board.stream,previous.rev,previous.seq].join('.');
    const newMiss=witnessed && incoming.cue===previous.cue+1 && incoming.lives===previous.lives-1;
    // Anchor to the new sweep's physical start, including delivery latency.
    flashUntil=newMiss ? Math.min(now(),incoming.dueAt-incoming.windowMs)+2500 : 0;
   }
   if(snapshot?.desiredSongRun===1 && snapshot.desiredSongTrack!=null)chosenTrack=snapshot.desiredSongTrack;
   else if(incoming && (songBusy(snapshot) || (board?.stream===snapshot.stream && incoming.rev!==board.song?.rev)))chosenTrack=incoming.track??0;
   if(room!==roomKey || board?.stream!==snapshot?.stream){pending=null;failed=null;shownCue=null;}
   roomKey=room;board=snapshot;online=Boolean(fresh);
   if(pending && board?.song?.rev>pending.expectedRevision)pending=null;
   if(fresh && failed && board?.song?.rev>failed.request.expectedRevision)failed=null;
   paint();
  }
 };
}

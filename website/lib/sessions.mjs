import { hasRowSounds, validateCapture, storeCapture, readPerformances, recorderAction } from './performances.mjs';
import {isSoundSet,soundSetOrDefault} from './sound-catalog.mjs';
import {commandTrack,songReply} from './song-challenge.mjs';
import {initialPlayback,schedulePlayback} from './timing.mjs';
const ROW=v=>Array.isArray(v)&&v.length===8&&v.every(x=>x===0||x===1);
const TEMPO=v=>Number.isInteger(v)&&v>=50&&v<=170;
const TOKEN=/^[a-f0-9]{64}$/;
const CLIENT=/^[a-f0-9]{32}$/;
const validState=s=>s&&Array.isArray(s.pattern)&&s.pattern.length===2&&s.pattern.every(ROW)&&ROW(s.partner)&&TEMPO(s.bpm)&&(s.soundSet===undefined||isSoundSet(s.soundSet));
const validChange=c=>c&&typeof c==='object'&&(Object.keys(c).length===1&&(TEMPO(c.bpm)||isSoundSet(c.soundSet))||Object.keys(c).length===3&&Number.isInteger(c.row)&&c.row>=0&&c.row<=2&&Number.isInteger(c.step)&&c.step>=0&&c.step<8&&(c.value===0||c.value===1));
const publicState=s=>({pattern:s.pattern,partner:s.partner,bpm:s.bpm,soundSet:soundSetOrDefault(s.soundSet)});
const fail=(message,status=400)=>Object.assign(new Error(message),{status});
async function bodyOf(request){
 if(!request.headers.get('Content-Type')?.startsWith('application/json'))throw fail('Send JSON.');
 const reader=request.body?.getReader();if(!reader)throw fail('Missing beat.');let bytes=0,chunks=[];
 while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>10000){await reader.cancel();throw fail('Request too large.',413);}chunks.push(value);}
 const combined=new Uint8Array(bytes);let at=0;for(const c of chunks){combined.set(c,at);at+=c.length;}
 try{return JSON.parse(new TextDecoder().decode(combined));}catch{throw fail('Invalid JSON.');}
}
async function rate(db,key,max){
 const r=await db.prepare('INSERT INTO limits(key,count) VALUES(?,1) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count').bind(key).first();
 if(r.count>max)throw fail('Too many changes. Try again in a minute.',429);
}
async function responseState(db,room){
 const state=JSON.parse(room.state);
 const count=await db.prepare('SELECT COUNT(*) AS count FROM participants WHERE room_id=? AND seen_at>?').bind(room.id,Date.now()-35000).first();
 return {id:room.id,revision:room.revision,state:{...publicState(state),...(state.boardOwner && {boardManaged:true})},playback:state.playback?{frames:state.playback.frames.map(f=>({...f,soundSet:soundSetOrDefault(f.soundSet)}))}:initialPlayback(state,room.updated_at,room.revision),connected:count.count};
}
export async function handleSessionRequest(request,binding){
 const serverReceived=Date.now();
 const origin=request.headers.get('Origin'),url=new URL(request.url);
 const allowed=!origin||origin===url.origin||origin==='https://hitianji.github.io'||origin==='https://beatblocks-studio.netlify.app'||/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Content-Type','Access-Control-Max-Age':'600'};
 if(origin&&allowed)headers['Access-Control-Allow-Origin']=origin;
 const json=(data,status=200)=>new Response(JSON.stringify({...data,serverReceived,serverTime:Date.now()}),{status,headers});
 if(!allowed)return json({error:'Origin not allowed.'},403);
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 try{
  if(request.method==='GET'&&url.pathname==='/api/sessions'&&url.searchParams.get('clock')==='1')return json({clock:true});
  if(!binding)throw fail('Session service is starting. Try again shortly.',503);
  const db=binding.withSession('first-primary');
  const id=url.pathname.replace(/^\/api\/sessions\/?/,'');
  if(!id&&request.method==='POST'){
   const input=await bodyOf(request);if(!validState(input))throw fail('Invalid beat.');
   const ip=request.headers.get('CF-Connecting-IP')||'unknown';
   const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ip)))).map(x=>x.toString(16).padStart(2,'0')).join('');
   await rate(db,'create:'+hash+':'+Math.floor(Date.now()/86400000),50);
   const token=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
   const state={...publicState(input),seen:{},playback:initialPlayback(input,Date.now(),0)};
   const room={id:token,state:JSON.stringify(state),revision:0,updated_at:Date.now()};
   await db.prepare('INSERT INTO rooms(id,state,revision,updated_at) VALUES(?,?,?,?)').bind(token,room.state,0,room.updated_at).run();
   return json(await responseState(db,room),201);
  }
  if(!TOKEN.test(id))throw fail('Session not found. Check the invitation link.',404);
  let room=await db.prepare('SELECT * FROM rooms WHERE id=?').bind(id).first();
  if(!room)throw fail('Session not found. Check the invitation link.',404);
  if(request.method==='GET' && url.searchParams.has('recorder'))return json(await readPerformances(db,id,url.searchParams));
  if(request.method==='GET')return json(await responseState(db,room));
  if(request.method!=='POST')throw fail('Method not allowed.',405);
  const input=await bodyOf(request);
  if(url.searchParams.has('recorder'))return json(await recorderAction(db,id,url.searchParams.get('recorder'),input));
  if(!input||!CLIENT.test(input.clientId))throw fail('Invalid connection. Reload the page.');
  if(input.type==='presence'){
   await rate(db,'presence:'+id+':'+Math.floor(Date.now()/60000),240);
   await db.prepare('INSERT INTO participants(room_id,client_id,seen_at) VALUES(?,?,?) ON CONFLICT(room_id,client_id) DO UPDATE SET seen_at=excluded.seen_at').bind(id,input.clientId,Date.now()).run();
   return json(await responseState(db,room));
  }
  if(input.type==='board'){
   if(![input.top,input.bottom].every(mask=>Number.isInteger(mask)&&mask>=0&&mask<=255)||!TEMPO(input.bpm))
    throw fail('Invalid physical board snapshot.');
   if(input.stream!==undefined || hasRowSounds(input) || input.captureVersion!==undefined || input.song!==undefined)validateCapture(input);
   // Claim before accepting events. Two devices racing to become the first
   // owner must never be able to install each other's live capture stream.
   if(input.stream!==undefined && !JSON.parse(room.state).boardOwner){
    await db.prepare(`UPDATE rooms SET state=json_set(state,'$.boardOwner',?),revision=revision+1
     WHERE id=? AND (state->>'$.boardOwner') IS NULL`).bind(input.clientId,id).run();
    room=await db.prepare('SELECT * FROM rooms WHERE id=?').bind(id).first();
   }
   const owner=JSON.parse(room.state).boardOwner;
   if(owner && owner!==input.clientId)throw fail('This room is paired to another board.',409);
   const ack=input.stream===undefined?{}:{ack:await storeCapture(db,id,input)};
   const boardReply=async(hat,revision)=>{
    if(input.manual===1){
     const state=await db.prepare(`SELECT wanted,desired_top_sound AS topSound,desired_bottom_sound AS bottomSound,
      desired_sound_revision AS revision,song,song_command_revision AS songCommandRevision,
      song_command_run AS songCommandRun,song_watched_at AS songWatchedAt,song_confirmed_cue AS songConfirmedCue,
      desired_song_instrument AS desiredSongInstrument,${commandTrack} AS desiredSongTrack
      FROM capture_boards WHERE room=? AND stream=?`).bind(id,input.stream).first();
     if(state){
      const sounds=hasRowSounds(input) && state.revision!==null ?
       {sounds:{topSound:state.topSound,bottomSound:state.bottomSound,revision:state.revision}} : {};
      return json({hat,revision,...ack,rec:state.wanted,...sounds,...(input.song && songReply(state,input.stream,input.song))});
     }
    }
    return json({hat,revision,...ack});
   };
   const rows=[input.top,input.bottom].map(mask=>Array.from({length:8},(_,step)=>(mask>>step)&1));
   for(let attempt=0;attempt<8;attempt++){
    const state=JSON.parse(room.state);
    if(state.boardOwner && state.boardOwner!==input.clientId)throw fail('This room is paired to another board.',409);
    const hat=state.partner.reduce((mask,value,step)=>mask|(value<<step),0);
    if(state.boardOwner && state.bpm===input.bpm && state.pattern.every((row,r)=>row.every((value,i)=>value===rows[r][i])))
     return await boardReply(hat,room.revision);
    const previous=state.playback||initialPlayback(state,room.updated_at,room.revision);
    state.pattern=rows;state.bpm=input.bpm;state.boardOwner=input.clientId;
    const now=Date.now(),revision=room.revision+1;
    state.playback=schedulePlayback(previous,state,now,revision);
    // Delayed uploads may still finish an old take, but only a current snapshot owns the live pattern.
    if(attempt===0)await rate(db,'edit:'+id+':'+Math.floor(Date.now()/60000),600);
    const result=await db.prepare(`UPDATE rooms SET state=?,revision=?,updated_at=? WHERE id=? AND revision=?
      AND ((? IS NULL AND NOT EXISTS (SELECT 1 FROM capture_boards WHERE room=rooms.id AND song IS NOT NULL))
       OR EXISTS (SELECT 1 FROM capture_boards WHERE room=rooms.id AND stream=? AND top=? AND bottom=? AND bpm=?))`)
     .bind(JSON.stringify(state),revision,now,id,room.revision,input.stream??null,input.stream??null,input.top,input.bottom,input.bpm).run();
    if(Number(result.meta.changes)===1)return await boardReply(hat,revision);
    const attemptedRevision=room.revision;
    room=await db.prepare('SELECT * FROM rooms WHERE id=?').bind(id).first();
    if(room.revision===attemptedRevision)return await boardReply(hat,room.revision);
   }
   throw fail('Session busy. Retrying shortly.',503);
  }
  if(input.type!=='edit'||!Number.isSafeInteger(input.seq)||input.seq<1||!Array.isArray(input.changes)||!input.changes.length||input.changes.length>26||!input.changes.every(validChange))throw fail('Invalid change.');
  await rate(db,'edit:'+id+':'+Math.floor(Date.now()/60000),600);
  for(let attempt=0;attempt<8;attempt++){
   const state=JSON.parse(room.state);
   if((state.seen[input.clientId]||0)>=input.seq)return json(await responseState(db,room));
   if(Object.keys(state.seen).length>=256&&!state.seen[input.clientId])throw fail('This session is full. Create a new session.',409);
   const previousPlayback=state.playback||initialPlayback(state,room.updated_at,room.revision);
   for(const change of input.changes){if(state.boardOwner && ('bpm' in change || change.row<2))continue;if('bpm' in change)state.bpm=change.bpm;else if('soundSet' in change)state.soundSet=change.soundSet;else (change.row===2?state.partner:state.pattern[change.row])[change.step]=change.value;}
   state.seen[input.clientId]=input.seq;
   state.playback=schedulePlayback(previousPlayback,state,Date.now(),room.revision+1);
   const next={id,state:JSON.stringify(state),revision:room.revision+1,updated_at:Date.now()};
   const result=await db.prepare('UPDATE rooms SET state=?,revision=?,updated_at=? WHERE id=? AND revision=?').bind(next.state,next.revision,next.updated_at,id,room.revision).run();
   if(Number(result.meta.changes)===1)return json(await responseState(db,next));
   room=await db.prepare('SELECT * FROM rooms WHERE id=?').bind(id).first();
  }
  throw fail('Session busy. Retrying shortly.',503);
 }catch(error){return json({error:error.status?error.message:'Connection interrupted. Retrying shortly.'},error.status||503);}
}

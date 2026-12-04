import {completeTake,readTakeDetails,updateTakeDetails} from './take-notes.mjs';
import {INSTRUMENTS} from './sound-catalog.mjs';
import {encodeSong,orderedSong,newerSong,changedSong,commandTrack,requestSong,requestSongInstrument,requestRecording,liveSongBoard} from './song-challenge.mjs';
// Wire frame: sequence, take's first sequence, elapsed milliseconds, top mask,
// bottom mask, BPM, sound bank, zero-based playhead and audible-hit bits (top/bottom/hat).
// Manual capture appends an end flag. Version 2 also appends the two active instrument IDs.
const streamId = /^[a-f0-9]{16}$/;
const uint = (n,max) => Number.isSafeInteger(n) && n>=0 && n<=max;
const bad = (message,status=400) => Object.assign(new Error(message),{status});
const isInstrument = id => INSTRUMENTS.some(instrument => instrument.id===id);
const maxRevision = 0xffffffff;

export function hasRowSounds(input) {
 return input.captureVersion===2 || input.topSound!==undefined || input.bottomSound!==undefined || input.soundRevision!==undefined;
}

export function validateCapture(input) {
 if (typeof input.stream!=='string' || !streamId.test(input.stream) || !uint(input.lost,0xffffffff) || !Array.isArray(input.events) || input.events.length>32)
  throw bad('Invalid capture batch.');
 if ((input.step !== undefined || input.stepAt !== undefined) &&
     (!uint(input.step,7) || !uint(input.stepAt,Number.MAX_SAFE_INTEGER) || !input.stepAt))
  throw bad('Invalid LED clock.');
 if(input.kit!==undefined && !uint(input.kit,2))throw bad('Invalid board sound set.');
 const manual=input.manual===1;
 if(input.manual!==undefined && (!manual || !uint(input.active,0xffffffff) || !uint(input.elapsed,0xffffffff)))
  throw bad('Invalid recorder state.');
 if(input.song!==undefined){
  if(!manual)throw bad('Song challenges require a manual recorder stream.');
  encodeSong(input.song);
 }
 const modern=hasRowSounds(input);
 if(input.captureVersion!==undefined && input.captureVersion!==(modern?2:1))throw bad('Unknown capture version.');
 if(modern && (!manual || !isInstrument(input.topSound) || !isInstrument(input.bottomSound) || !uint(input.soundRevision,maxRevision)))
  throw bad('Invalid board row sounds.');
 const frameLength=modern?12:manual?10:9;
 let last=0;
 for(const frame of input.events){
  if(!Array.isArray(frame)||frame.length!==frameLength)throw bad('Invalid capture frame.');
  if(modern && (!isInstrument(frame[10]) || !isInstrument(frame[11])))throw bad('Invalid frame row sounds.');
  const [seq,take,ms,top,bottom,bpm,kit,step,hits,end]=frame;
  if(!uint(seq,0xffffffff)||seq<=last||!uint(take,seq)||!take||!uint(ms,0xffffffff)||
    !uint(top,255)||!uint(bottom,255)||!uint(bpm,170)||bpm<50||!uint(kit,2)||!uint(step,7)||!uint(hits,7)||
    (manual && (!uint(end,1) || (end && hits) || (seq===take && (end || hits)))) ||
    (seq===take && (ms!==0 || (!manual && !(top||bottom)))) || (!manual && !(top||bottom)&&hits!==0))
   throw bad('Invalid capture frame.');
  last=seq;
 }
}

export async function storeCapture(db,room,input,now=Date.now()) {
 const writes=[];
 if(input.events.length){
  writes.push(db.prepare(`INSERT INTO capture_events(room,stream,seq,take,ms,top,bottom,bpm,kit,step,hits,received,finished,top_sound,bottom_sound)
   SELECT ?,?,value->>0,value->>1,value->>2,value->>3,value->>4,value->>5,value->>6,value->>7,value->>8,?,value->>9,value->>10,value->>11
   FROM json_each(?) WHERE NOT EXISTS (SELECT 1 FROM deleted_takes AS d WHERE d.room=? AND d.stream=? AND d.take=value->>1) ON CONFLICT(room,stream,seq) DO NOTHING`)
   .bind(room,input.stream,now,JSON.stringify(input.events),room,input.stream));
 }
 const keepPending='stream=excluded.stream AND desired_sound_revision>excluded.sound_revision';
 const keepSongCommand="stream=excluded.stream AND song_command_revision>=(excluded.song->>'$.rev')";
 writes.push(db.prepare(`INSERT INTO capture_boards(room,stream,top,bottom,bpm,lost,seen,step,step_at,kit,manual,active,elapsed,top_sound,bottom_sound,sound_revision,song_stream,song) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
  ON CONFLICT(room) DO UPDATE SET stream=excluded.stream,top=excluded.top,bottom=excluded.bottom,bpm=excluded.bpm,lost=excluded.lost,seen=excluded.seen,step=excluded.step,step_at=excluded.step_at,kit=excluded.kit,manual=excluded.manual,active=excluded.active,elapsed=excluded.elapsed,
  wanted=CASE WHEN stream=excluded.stream THEN wanted ELSE 0 END,
  top_sound=excluded.top_sound,bottom_sound=excluded.bottom_sound,sound_revision=excluded.sound_revision,
  song_stream=excluded.song_stream,song=CASE WHEN stream!=excluded.stream OR ${changedSong} THEN excluded.song ELSE song END,
  song_command_revision=CASE WHEN ${keepSongCommand} THEN song_command_revision END,
  song_command_run=CASE WHEN ${keepSongCommand} THEN song_command_run END,
  song_selection=CASE WHEN ${keepSongCommand} THEN song_selection END,
  song_watched_at=CASE WHEN stream=excluded.stream THEN song_watched_at END,
  song_confirmed_cue=CASE WHEN stream=excluded.stream THEN song_confirmed_cue END,
  desired_sound_revision=CASE WHEN ${keepPending} THEN desired_sound_revision END,
  desired_top_sound=CASE WHEN ${keepPending} THEN desired_top_sound END,
  desired_bottom_sound=CASE WHEN ${keepPending} THEN desired_bottom_sound END
  WHERE (stream=excluded.stream OR NOT EXISTS (SELECT 1 FROM retired_capture_streams WHERE room=excluded.room AND stream=excluded.stream))
   AND (stream!=excluded.stream OR ${orderedSong})
   AND (stream!=excluded.stream OR sound_revision IS NULL OR excluded.sound_revision>sound_revision
     OR (excluded.sound_revision=sound_revision AND (step_at IS NULL OR excluded.step_at>=step_at OR ${newerSong})))
   AND (manual!=excluded.manual OR active!=excluded.active OR stream!=excluded.stream OR top!=excluded.top OR bottom!=excluded.bottom
    OR bpm!=excluded.bpm OR lost!=excluded.lost OR kit IS NOT excluded.kit OR (step_at IS NULL)!=(excluded.step_at IS NULL)
    OR top_sound IS NOT excluded.top_sound OR bottom_sound IS NOT excluded.bottom_sound OR sound_revision IS NOT excluded.sound_revision
    OR ${changedSong} OR seen<=excluded.seen-2500)`)
  .bind(room,input.stream,input.top,input.bottom,input.bpm,input.lost,now,input.step??null,input.stepAt??null,input.kit??null,
   input.manual??0,input.active??0,input.elapsed??0,input.topSound??null,input.bottomSound??null,input.soundRevision??null,
   input.song?input.stream:null,input.song?encodeSong(input.song):null));
 if(writes.length===1)await writes[0].run();else await db.batch(writes);
 return input.events.at(-1)?.[0]??0;
}

const rowSoundColumns='top_sound AS topSound,bottom_sound AS bottomSound';
const columns='id,stream,seq,take,ms,top,bottom,bpm,kit,step,hits,finished,'+rowSoundColumns;
const boardColumns=`stream,top,bottom,bpm,lost,seen,step,step_at AS stepAt,kit,manual,active,elapsed,wanted,
 library_revision AS libraryRevision,${rowSoundColumns},sound_revision AS soundRevision,
 desired_top_sound AS desiredTopSound,desired_bottom_sound AS desiredBottomSound,desired_sound_revision AS desiredSoundRevision,
 song,song_command_revision AS desiredSongRevision,song_command_run AS desiredSongRun,song_watched_at AS songWatchedAt,
 song_confirmed_cue AS songConfirmedCue,desired_song_instrument AS desiredSongInstrument,
 song_instrument_revision AS songInstrumentRevision,${commandTrack} AS desiredSongTrack`;
// A NULL finish flag identifies a recording made with the original automatic recorder.
const finished='(finished=1 OR (finished IS NULL AND top=0 AND bottom=0))';

async function requestRowSounds(db,room,{stream,topSound,bottomSound,expectedRevision}) {
 if(!isInstrument(topSound) || !isInstrument(bottomSound) ||
   (expectedRevision!==undefined && !uint(expectedRevision,maxRevision)))throw bad('Invalid row sound request.');
 const online='room=? AND stream=? AND manual=1 AND sound_revision IS NOT NULL AND seen>?';
 const matches='COALESCE(desired_top_sound,top_sound)=? AND COALESCE(desired_bottom_sound,bottom_sound)=?';
 const revision='COALESCE(desired_sound_revision,sound_revision)';
 const board=[room,stream,Date.now()-9000];
 const base=expectedRevision??null;
 const changed=await db.prepare(`UPDATE capture_boards SET desired_top_sound=?,desired_bottom_sound=?,desired_sound_revision=${revision}+1
  WHERE ${online} AND ((? IS NULL AND desired_sound_revision IS NULL) OR ${revision}=?) AND ${revision}<? AND NOT (${matches})
  RETURNING desired_sound_revision AS revision`)
  .bind(topSound,bottomSound,...board,base,base,maxRevision,topSound,bottomSound).first();
 if(changed)return changed;
 // A duplicated request may arrive before or after the board's acknowledgement.
 const same=await db.prepare(`SELECT ${revision} AS revision FROM capture_boards WHERE ${online} AND ${matches}`)
  .bind(...board,topSound,bottomSound).first();
 if(same && (base===null || base===same.revision || base+1===same.revision))return same;
 throw bad('The board or its sounds changed. Refresh the live board and try again.',409);
}

export async function recorderAction(db,room,action,input) {
 if(!input || typeof input.stream!=='string' || !streamId.test(input.stream))throw bad('Invalid recorder stream.');
 if(action==='sounds')return requestRowSounds(db,room,input);
 if(action==='song')return requestSong(db,room,input);
 if(action==='song-instrument')return requestSongInstrument(db,room,input);
 if(action==='rename'||action==='comment')return updateTakeDetails(db,room,action,input);
 if(action==='control'){
  if(typeof input.enabled!=='boolean')throw bad('Invalid recording command.');
  return requestRecording(db,room,input.stream,Number(input.enabled));
 }
 if(action!=='delete' || !uint(input.take,0xffffffff) || !input.take)throw bad('Invalid recording.');
 const key=[room,input.stream,input.take];
 await db.batch([
  db.prepare(`INSERT INTO deleted_takes(room,stream,take)
   SELECT DISTINCT room,stream,take FROM capture_events WHERE room=? AND stream=? AND take=? AND ${finished}
   ON CONFLICT DO NOTHING`).bind(...key),
  db.prepare(`DELETE FROM capture_events WHERE room=? AND stream=? AND take=? AND EXISTS (
   SELECT 1 FROM deleted_takes WHERE room=? AND stream=? AND take=?)`).bind(...key,...key),
  db.prepare('UPDATE capture_boards SET library_revision=library_revision+1 WHERE room=? AND changes()>0').bind(room)
 ]);
 const deleted=await db.prepare('SELECT 1 AS removed FROM deleted_takes WHERE room=? AND stream=? AND take=?').bind(...key).first();
 if(!deleted)throw bad('Recording is still open or unavailable.',404);
 return {deleted:true};
}
export async function readPerformances(db,room,params) {
 const view=params.get('recorder');
 if(view==='details')return readTakeDetails(db,room,params);
 const after=Number(params.get('after')||0);
 if(!uint(after,Number.MAX_SAFE_INTEGER))throw bad('Invalid recording cursor.');
 if(view==='live'){
  // Read the cursor before the board state on first connect to avoid skipping an arriving transition.
  const initial=!params.has('after');
  const latest=initial?await db.prepare('SELECT MAX(id) AS id FROM capture_events WHERE room=?').bind(room).first():null;
  const current=await db.prepare(`SELECT ${boardColumns} FROM capture_boards WHERE room=?`).bind(room).first();
  const board=await liveSongBoard(db,room,current,params.get('watchSong')==='1',params.get('watchCue'));
  if(initial)return {board,cursor:latest?.id||0,events:[]};
  const {results:events}=await db.prepare('SELECT '+columns+' FROM capture_events WHERE room=? AND id>? ORDER BY id LIMIT 256').bind(room,after).all();
  return {board,events,cursor:events.at(-1)?.id??after};
 }
 if(view==='list'){
  const {results:takes}=await db.prepare(`SELECT e.id,e.stream,e.take,e.ms,e.received,COALESCE(e.name,'') AS name,
    (SELECT count(*) FROM take_comments c WHERE c.event_id=e.id) AS commentCount FROM capture_events e
    WHERE e.room=? AND e.id<? AND ${completeTake} ORDER BY e.id DESC LIMIT 30`).bind(room,after||Number.MAX_SAFE_INTEGER).all();
  return {takes};
 }
 if(view==='take'){
  const stream=params.get('stream'),take=Number(params.get('take'));
  if(!streamId.test(stream)||!uint(take,0xffffffff)||!take)throw bad('Invalid take.');
  const end=await db.prepare(`SELECT seq,ms FROM capture_events WHERE room=? AND stream=? AND take=? AND ${finished} LIMIT 1`).bind(room,stream,take).first();
  if(!end)throw bad('This recording is still open or unavailable.',404);
  const {results:events}=await db.prepare('SELECT '+columns+' FROM capture_events WHERE room=? AND stream=? AND take=? AND seq>? AND seq<=? ORDER BY seq LIMIT 512')
   .bind(room,stream,take,after,end.seq).all();
  return {events,end:end.seq,duration:end.ms};
 }
 throw bad('Unknown recorder view.');
}

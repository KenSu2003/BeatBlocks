import {MELODY_INSTRUMENTS} from './sound-catalog.mjs';
import {SONGS,boardTrackLimit} from './song-catalog.mjs';

// A command revision identifies a run or stop. The board's sequence advances on
// visible game transitions within that revision, including pause and resume.
// sample advances on physical row changes even when a cue stays on screen.
const maxRevision=0xffffffff;
const uint=(n,max)=>Number.isSafeInteger(n) && n>=0 && n<=max;
const error=(message,status=400)=>Object.assign(new Error(message),{status});
const phases=new Set(['ready','count','play','paused','won','lost']);
const results=new Set(['none','ok','wrong','miss','extra']);
const busyPhases=new Set(['count','play','paused']);
const melodyIds=new Set(MELODY_INSTRUMENTS.map(instrument=>instrument.id));
const scores=new Map(SONGS.map(score=>[score.id,score]));
const watchTtl=3000, watchInterval=1000;
// A board latches its physical tempo (50..170 BPM) when each sweep starts.
const sweepWindows=new Set(Array.from({length:121},(_,i)=>8*Math.floor(60000/(i+50))));

function validPattern({targetTop,targetBottom,windowMs,phase,slot,next}) {
 if(targetTop===undefined && targetBottom===undefined && windowMs===undefined)return true;
 if(!uint(targetTop,255) || !uint(targetBottom,255) || next!==-1)return false;
 if(windowMs!==0 && windowMs!==3000 && !sweepWindows.has(windowMs))return false;
 if(phase==='ready')return targetTop===0 && targetBottom===0 && slot===0;
 if(!targetTop || !targetBottom || (phase==='count' && windowMs!==3000) || (phase==='play' && !sweepWindows.has(windowMs)))return false;
 if((phase==='count' || phase==='play') !== (slot>0))return false;
 let blocks=0;
 for(let mask=(targetTop<<8)|targetBottom;mask;mask&=mask-1)++blocks;
 return blocks===3 || blocks===4;
}

export function encodeSong(s) {
 const score=scores.get(s?.track===undefined?0:s.track);
 if(s && (s.missMissing!==undefined || s.missExtra!==undefined)){
  if(!uint(s.missMissing,65535) || !uint(s.missExtra,65535) || (s.missMissing & s.missExtra) ||
     (s.last!=='miss' && (s.missMissing || s.missExtra)))throw error('Invalid song miss positions.');
 }
 if(!s || !score || (s.maxTrack!==undefined && (!uint(s.maxTrack,255) || s.track===undefined)) ||
    score.id>boardTrackLimit(s) || !phases.has(s.phase) || !results.has(s.last) || !uint(s.rev,maxRevision) ||
    (s.seq!==undefined && !uint(s.seq,maxRevision)) || (s.sample!==undefined && !uint(s.sample,maxRevision)) ||
    (s.musicPlaying!==undefined && !uint(s.musicPlaying,1)) ||
    (s.musicSeq!==undefined && (!uint(s.musicSeq,maxRevision) || s.musicPlaying===undefined)) ||
    (s.instrument!==undefined && !melodyIds.has(s.instrument)) ||
    (s.endsAt!==undefined && (!uint(s.endsAt,Number.MAX_SAFE_INTEGER) || busyPhases.has(s.phase)!==(s.endsAt>0))) ||
    !uint(s.total,65535) || (s.total===0 && s.targetTop===undefined) ||
    !uint(s.cue,s.total||maxRevision) || (s.phase==='ready')!==(s.cue===0) ||
    !uint(s.slot,8) || !(s.next===-1 || uint(s.next,8)) ||
    !(s.phase==='ready' ? s.bar===0 : uint(s.bar,score.lastBar) && s.bar>=score.firstBar) ||
    !uint(s.lives,3) || !uint(s.hits,s.total||s.cue) || !uint(s.dueAt,Number.MAX_SAFE_INTEGER) ||
    ((s.phase==='count' || s.phase==='play') !== (s.dueAt>0)) || !validPattern(s))
  throw error('Invalid song challenge snapshot.');
 const {rev,seq,sample,phase,cue,total,bar,slot,next,lives,hits,last,dueAt,targetTop,targetBottom,windowMs,musicPlaying,musicSeq,endsAt,instrument,track,maxTrack,missMissing,missExtra}=s;
 return JSON.stringify({rev,seq,sample,phase,cue,total,bar,slot,next,lives,hits,last,dueAt,targetTop,targetBottom,windowMs,musicPlaying,musicSeq,endsAt,instrument,track,maxTrack,missMissing,missExtra});
}

const rev="(song->>'$.rev')", seq="(song->>'$.seq')", phase="(song->>'$.phase')";
const newRev="(excluded.song->>'$.rev')", newSeq="(excluded.song->>'$.seq')";
const sample="(song->>'$.sample')", newSample="(excluded.song->>'$.sample')";
const newPhase="(excluded.song->>'$.phase')";
const target="(song->>'$.targetTop')", newTarget="(excluded.song->>'$.targetTop')";
const musicSeq="(song->>'$.musicSeq')", newMusicSeq="(excluded.song->>'$.musicSeq')";
const musicPlaying="(song->>'$.musicPlaying')", newMusicPlaying="(excluded.song->>'$.musicPlaying')";
const appliedInstrument="(song->>'$.instrument')", newInstrument="(excluded.song->>'$.instrument')";
const endsAt="(song->>'$.endsAt')", newEndsAt="(excluded.song->>'$.endsAt')";
const appliedTrack="(song->>'$.track')", newTrack="(excluded.song->>'$.track')";
const maxTrack="(song->>'$.maxTrack')", newMaxTrack="(excluded.song->>'$.maxTrack')";
const availableTrack=`COALESCE(${maxTrack},(${appliedTrack} IS NOT NULL))`;
const missing="(song->>'$.missMissing')", newMissing="(excluded.song->>'$.missMissing')";
const extra="(song->>'$.missExtra')", newExtra="(excluded.song->>'$.missExtra')";
// Older workers may write a new revision without touching song_selection.
// Only a selection issued for this boot and this exact Start belongs to it.
const startTrack=`CASE WHEN (song_selection->>'$.stream')=stream AND (song_selection->>'$.rev')=song_command_revision
 THEN song_selection->>'$.track' ELSE 0 END`;
export const commandTrack=`CASE WHEN song_command_run IS 1 THEN ${startTrack} ELSE COALESCE(${appliedTrack},0) END`;
const terminal=phase+" IN ('lost','won')";
const timedOrPaused=phase+" IN ('count','play','paused')";
// Firmware supplies seq. Early song clients without it can still be ordered
// by command, cue, and terminal state. LED edges additionally order physical rows.
const orderedCue=`(excluded.song->>'$.cue')>=(song->>'$.cue')
 AND (NOT (${terminal}) OR ${newPhase}=${phase}) AND (${phase}!='play' OR ${newPhase}!='count')`;
const orderedTransition=`(${newSeq}>=${seq} OR (${seq} IS NULL AND ${orderedCue}))`;
export const orderedSong=`(song IS NULL OR ((${target} IS NULL OR ${newTarget} IS NOT NULL) AND
 (${missing} IS NULL OR (${newMissing} IS NOT NULL AND (${seq} IS NULL OR ${newRev}!=${rev} OR ${newSeq}!=${seq}
  OR (${newMissing}=${missing} AND ${newExtra}=${extra})))) AND
 (${appliedTrack} IS NULL OR (${newTrack} IS NOT NULL AND (${newRev}!=${rev} OR ${newTrack}=${appliedTrack}))) AND
 (${maxTrack} IS NULL OR ${newMaxTrack}=${maxTrack}) AND
 (song_command_run IS NOT 1 OR song_command_revision IS NOT ${newRev} OR COALESCE(${newTrack},0)=(${startTrack})) AND
 (${appliedInstrument} IS NULL OR ${newInstrument} IS NOT NULL) AND (${endsAt} IS NULL OR ${newEndsAt} IS NOT NULL) AND
 (${musicSeq} IS NULL OR (${newMusicSeq} IS NOT NULL AND (${newMusicSeq}>=${musicSeq} OR ${newRev}>${rev}))) AND
 (${sample} IS NULL OR ${newSample}>=${sample}) AND
 (${newRev}>${rev} OR (${newRev}=${rev} AND ${orderedTransition}))))`;
export const newerSong=`(${newRev}>${rev} OR ${newSeq}>${seq} OR ${newSample}>${sample} OR ${newMusicSeq}>${musicSeq})`;
// Epoch conversion on the board can move a deadline by a few milliseconds on
// every heartbeat. Store the edge once per transition.
export const changedSong=`(song IS NOT excluded.song AND (song IS NULL OR excluded.song IS NULL OR (${target} IS NULL AND ${newTarget} IS NOT NULL)
 OR (${missing} IS NULL AND ${newMissing} IS NOT NULL)
 OR ${newMusicSeq} IS NOT ${musicSeq} OR ${newMusicPlaying} IS NOT ${musicPlaying}
 OR ${newTrack} IS NOT ${appliedTrack} OR ${newMaxTrack} IS NOT ${maxTrack} OR ${newInstrument} IS NOT ${appliedInstrument}
 OR (${endsAt} IS NULL AND ${newEndsAt} IS NOT NULL) OR abs(${newEndsAt}-${endsAt})>100
 OR ${newRev} IS NOT ${rev} OR ${newSeq} IS NOT ${seq} OR ${newSample} IS NOT ${sample} OR (${seq} IS NULL AND
 (json_remove(excluded.song,'$.dueAt','$.endsAt')!=json_remove(song,'$.dueAt','$.endsAt')
 OR abs((excluded.song->>'$.dueAt')-(song->>'$.dueAt'))>100))))`;

const commandRevision=`COALESCE(song_command_revision,${rev})`;
const commandRun=`COALESCE(song_command_run,${phase}!='ready')`;
const restartable=`${phase} IN ('ready','won','lost')`;
const pendingStart=`(song_command_run IS 1 AND song_command_revision>${rev})`;
const online='room=? AND stream=? AND song_stream=stream AND seen>?';

export async function requestSongInstrument(db,room,{stream,instrument,expectedRevision}) {
 if(!melodyIds.has(instrument) || (expectedRevision!==undefined && !uint(expectedRevision,maxRevision)))
  throw error('Invalid song instrument request.');
 const revision='COALESCE(song_instrument_revision,0)';
 const selected=`COALESCE(desired_song_instrument,${appliedInstrument})`;
 const capable=`${online} AND ${appliedInstrument} IS NOT NULL`;
 const board=[room,stream,Date.now()-9000], base=expectedRevision??null;
 const changed=await db.prepare(`UPDATE capture_boards SET desired_song_instrument=?,song_instrument_revision=${revision}+1
  WHERE ${capable} AND ${revision}<? AND ${selected}!=?
   AND (${revision}=? OR (? IS NULL AND ${selected}=${appliedInstrument}))
  RETURNING desired_song_instrument AS instrument,song_instrument_revision AS revision`)
  .bind(instrument,...board,maxRevision,instrument,base,base).first();
 if(changed)return changed;
 const duplicate=await db.prepare(`SELECT ${selected} AS instrument,${revision} AS revision FROM capture_boards
  WHERE ${capable} AND ${selected}=? AND (? IS NULL OR ${revision}=? OR ${revision}=?+1)`)
  .bind(...board,instrument,base,base,base).first();
 if(duplicate)return duplicate;
 throw error('The board or its song instrument changed. Refresh the live board and try again.',409);
}

export async function requestSong(db,room,{stream,run,expectedRevision,track}) {
 if(!uint(run,1) || !uint(expectedRevision,maxRevision) || (track!==undefined && (!run || !scores.has(track))))
  throw error('Invalid song challenge command.');
 const selected=track??0;
 const now=Date.now(), scope=[room,stream,now-9000];
 // A fresh Start can replay a result or retry a board that stayed ready
 // because its calibrated sensor set could not supply a playable pattern.
 const changed=await db.prepare(`UPDATE capture_boards SET song_command_revision=${commandRevision}+1,
  song_command_run=?,song_selection=CASE WHEN ?=1 THEN json_object('stream',stream,'rev',${commandRevision}+1,'track',?) END,
  song_watched_at=CASE WHEN ?=1 THEN ? ELSE song_watched_at END
  WHERE ${online} AND ${commandRevision}=? AND ${commandRevision}<? AND (?=0 OR (active=0 AND wanted=0))
  AND (${commandRun}!=? OR (?=1 AND ${restartable} AND ${commandRevision}=${rev}))
  AND NOT (?=1 AND ${terminal} AND ${musicPlaying} IS 1)
  AND ?<=${availableTrack}
  RETURNING song_command_revision AS revision`)
  .bind(run,run,selected,run,now,...scope,expectedRevision,maxRevision,run,run,run,run,selected).first();
 if(changed)return changed;
 const same=await db.prepare(`SELECT ${commandRevision} AS revision FROM capture_boards WHERE ${online}
  AND ${commandRun}=? AND (?=0 OR (active=0 AND wanted=0))
  AND (?=0 OR (?<=${availableTrack} AND (${commandTrack})=?))
  AND (${commandRevision}=?+1 OR (${commandRevision}=? AND NOT (?=1 AND ${restartable})))`)
  .bind(...scope,run,run,run,selected,selected,expectedRevision,expectedRevision,run).first();
 if(same)return same;
 if(run && selected>0){
  const unsupported=await db.prepare(`SELECT 1 FROM capture_boards WHERE ${online} AND ?>${availableTrack}`)
   .bind(...scope,selected).first();
  if(unsupported)throw error('Update the board firmware to play '+scores.get(selected).title+'.',409);
 }
 throw error('The board or challenge changed. Check the live board and try again.',409);
}

export async function requestRecording(db,room,stream,wanted) {
 // After a game ends the speaker may still be finishing its last phrase.
 // A recorder start returns the firmware to free play in the same command reply.
 const stopSong=`(?=1 AND ${terminal} AND ${commandRun}=1)`;
 const row=await db.prepare(`UPDATE capture_boards SET wanted=?,
  song_command_revision=CASE WHEN ${stopSong} THEN ${commandRevision}+1 ELSE song_command_revision END,
  song_command_run=CASE WHEN ${stopSong} THEN 0 ELSE song_command_run END
  WHERE room=? AND stream=? AND manual=1 AND seen>? AND (wanted=? OR wanted=(active!=0))
  AND (?=0 OR song IS NULL OR (${musicPlaying} IS NOT 1 AND NOT (${timedOrPaused}) AND NOT ${pendingStart}
   AND (NOT (${terminal}) OR ${commandRun}=0 OR ${commandRevision}<?)))
  RETURNING wanted`)
  .bind(wanted,wanted,wanted,room,stream,Date.now()-9000,wanted,wanted,maxRevision).first();
 if(!row)throw error('Wait for the board to reconnect or finish its previous command.',409);
 return row;
}

function cueKey(stream,song) {
 return song.phase==='play' && song.seq!==undefined ? `${stream}.${song.rev}.${song.seq}` : null;
}

export async function liveSongBoard(db,room,row,watch,watchCue) {
 if(!row)return null;
 const {song,desiredSongRevision,desiredSongRun,desiredSongTrack,songWatchedAt,songConfirmedCue,desiredSongInstrument,songInstrumentRevision,...board}=row;
 if(!song)return board;
 board.song=JSON.parse(song);
 if(board.song.instrument!==undefined){
  board.songInstrumentRevision=songInstrumentRevision??0;
  if(desiredSongInstrument!=null && desiredSongInstrument!==board.song.instrument)
   board.desiredSongInstrument=desiredSongInstrument;
 }
 const pending=desiredSongRevision>board.song.rev;
 if(pending)Object.assign(board,{desiredSongRevision,desiredSongRun});
 if(pending && desiredSongRun===1 && board.song.track!==undefined)board.desiredSongTrack=desiredSongTrack;
 const now=Date.now();
 // Count and play LEDs sweep at a fixed rate within this board-timed window.
 // Project the edge locally; a moving LED alone need not produce a D1 write.
 if(board.song.windowMs && (board.song.phase==='count' || board.song.phase==='play')){
  const elapsed=now-(board.song.dueAt-board.song.windowMs);
  board.song.slot=1+Math.min(7,Math.max(0,Math.floor(8*elapsed/board.song.windowMs)));
 }
 if(!watch || board.seen<=now-9000 || !(busyPhases.has(board.song.phase) || (pending && desiredSongRun===1)))return board;
 // The browser echoes only a cue it painted while that window was open. A
 // late first read must allow the lease to expire so the board can pause.
 const expired=board.song.phase==='play' && board.song.dueAt<=now;
 const key=expired?cueKey(board.stream,board.song):null;
 if(expired && (!key || watchCue!==key))return board;
 const confirm=expired && key!==songConfirmedCue;
 if(!confirm && songWatchedAt>now-watchInterval)return board;
 // Match the snapshot and prior timestamp so an overlapping board transition
 // or another viewer's later heartbeat cannot receive this confirmation.
 await db.prepare(`UPDATE capture_boards SET song_watched_at=?,song_confirmed_cue=COALESCE(?,song_confirmed_cue)
  WHERE room=? AND stream=? AND song_stream=stream AND song=? AND song_watched_at IS ?
  AND (${timedOrPaused} OR ${pendingStart})`).bind(now,key,room,board.stream,song,songWatchedAt).run();
 return board;
}

export function songReply(state,stream,sentSong) {
 if(!state.song)return {};
 const song=JSON.parse(state.song);
 const key=cueKey(stream,sentSong);
 const confirmed=sentSong.phase!=='play' || (key!==null && key===state.songConfirmedCue && key===cueKey(stream,song));
 const command={rev:state.songCommandRevision??song.rev,run:state.songCommandRun??Number(song.phase!=='ready')};
 // The posted snapshot can predate the stored capability during an upgrade.
 // Withhold the whole Start so older boards cannot default to the wrong song.
 if(command.run && state.desiredSongTrack>boardTrackLimit(sentSong))return {};
 if(sentSong.instrument!==undefined && song.instrument!==undefined)command.instrument=state.desiredSongInstrument??song.instrument;
 if(sentSong.track!==undefined && song.track!==undefined && state.desiredSongTrack<=boardTrackLimit(sentSong))command.track=state.desiredSongTrack;
 const wrongTrack=command.run===1 && command.rev===sentSong.rev && command.track!==undefined && command.track!==sentSong.track;
 return {songCommand:command,
  songWatched:Number(!wrongTrack && state.songWatchedAt>Date.now()-watchTtl),songWatchAt:confirmed && !wrongTrack?(state.songWatchedAt??0):0};
}

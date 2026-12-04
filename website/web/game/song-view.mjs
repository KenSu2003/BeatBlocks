const running = new Set(['count','play','paused']);

export function songBusy(board) {
 const song=board?.song;
 return running.has(song?.phase) || Boolean(song?.musicPlaying) ||
  Boolean(board?.desiredSongRun && board.desiredSongRevision>song?.rev);
}

export function countdown(dueAt,now) {
 if(!dueAt)return '';
 const seconds=(dueAt-now)/1000;
 return seconds<=0?'Checking…':seconds.toFixed(1)+' s';
}

export function gameClock(song,now) {
 if(!Number.isFinite(song?.endsAt))return '';
 if(song.phase==='won')return 'Game 0:00';
 if(!running.has(song.phase) || !song.endsAt)return '';
 const seconds=Math.max(0,Math.ceil((song.endsAt-now)/1000));
 return 'Game '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}

// Only a sensor reading draws a physical block. The target overlay belongs to the round.
export function arrangement(board,song) {
 const slots=[], targetLabels=[];
 let needed=0, correct=0, extra=0;
 for(const [row,field] of [['top','targetTop'],['bottom','targetBottom']]){
  const positions=[];
  for(let i=0;i<8;i++){
   const bit=1<<i, target=Boolean(song[field]&bit), occupied=Boolean(board[row]&bit);
   // The sealed board's bottom 6 can still be displayed, but it isn't scored.
   const ignored=row==='bottom' && i===5;
   slots.push(target?(occupied?'match':'target'):(occupied && !ignored?'extra':''));
   if(target){positions.push(i+1);needed++;if(occupied)correct++;}
   else if(occupied && !ignored)extra++;
  }
  if(positions.length)targetLabels.push((row==='top'?'Top ':'Bottom ')+positions.join(', '));
 }
 return {slots,needed,correct,extra,label:targetLabels.join('  ·  ')};
}

function positions(mask) {
 const groups=[];
 for(const [row,offset] of [['top',0],['bottom',8]]){
  const slots=[];
  for(let i=0;i<8;i++)if(mask & (1<<(offset+i)))slots.push(i+1);
  if(slots.length)groups.push(row+' '+slots.join(', '));
 }
 return groups.join(' and ');
}

export function missReason(song) {
 if(song?.last!=='miss' || !Number.isInteger(song.missMissing) || !Number.isInteger(song.missExtra))return '';
 const {missMissing,missExtra}=song, parts=[];
 if(missMissing)parts.push('Missed '+positions(missMissing)+'.');
 if(missExtra){
  const plural=Boolean(missExtra & (missExtra-1));
  parts.push((plural?'Extra blocks at ':'Extra block at ')+positions(missExtra)+'.');
 }
 return parts.join(' ');
}

export function songView(board,online,pending) {
 const song=board?.song,phase=song?.phase??'ready';
 const supported=Number.isInteger(song?.targetTop) && Number.isInteger(song?.targetBottom);
 const active=running.has(phase), timed=Boolean(online && supported && (phase==='play'||phase==='count'));
 const target=timed?arrangement(board,song):null;
 const miss=online && supported?missReason(song):'';
 let goal='Get ready',feedback='',button='Start challenge',command=1;
 if(!board)feedback='Open your board’s room to play.';
 else if(!online){goal='Waiting for board';feedback='Waiting for a fresh board reading.';}
 else if(!supported)feedback='This board needs the pattern challenge firmware.';
 else if(board.active || board.wanted)feedback='Stop and save your recording to start a challenge.';
 else if(active){
  command=0;button='End challenge';
  if(phase==='paused'){goal='Patterns paused';feedback='Return to the game for a fresh LED sweep.';}
  else{
   const remaining=target.needed-target.correct;
   goal=remaining?'Place '+remaining+' more '+(remaining===1?'block':'blocks'):
    target.extra?'Lift '+target.extra+' extra '+(target.extra===1?'block':'blocks'):'All blocks in place';
   if(phase==='count'){goal='Get your blocks ready';feedback='The first pattern starts with LED 1.';}
   else if(song.last==='ok')feedback='Pattern matched. Follow the new outlines.';
   else if(song.last && song.last!=='none' && !miss)feedback='The last sweep ended with an incomplete pattern. One heart lost.';
   else feedback='Match all the outlines before LED 8 goes out.';
  }
 }else if(phase==='lost' || phase==='won'){
  goal=phase==='lost'?'Game over':song.endsAt===undefined?'Song complete':'Time’s up';
  feedback=(phase==='lost'?'Three hearts lost. ':'')+'You matched '+song.hits+' '+(song.hits===1?'pattern.':'patterns.');
  if(phase==='lost' && miss)feedback+=' '+miss;
  if(song.musicPlaying){button='Stop music';command=0;}else button='Play again';
 }else feedback='Have four blocks handy. The first pattern appears during the count-in.';
 const waiting=pending??(board?.desiredSongRevision>song?.rev?{run:board.desiredSongRun}:null);
 if(waiting)button=waiting.run?'Starting…':'Ending…';
 if(waiting?.run && phase==='lost')feedback='Waiting for the next challenge to start.';
 return {phase,goal,feedback,miss:waiting?'':miss,button,command,target,lives:song?.lives??3,hits:song?.hits??0,
  cue:song?.cue?'Pattern '+song.cue:'',dueAt:timed?song.dueAt:0,
  disabled:!online||!supported||Boolean(board?.active||board?.wanted||waiting)};
}

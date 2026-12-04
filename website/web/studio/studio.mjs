import { DEFAULT_SOUND_SET, SOUND_SETS, isSoundSet, soundSetOrDefault } from '../../lib/sound-catalog.mjs';
import { SOUND_PCM, SOUND_SAMPLE_RATE } from '../../lib/sound-samples.mjs';
import { SharedSessionClient } from '../../lib/session-client.mjs';
import { nextTick, outputMapping, positionAt } from '../../lib/timing.mjs';

export function createStudio() {
  let visible = true;
  let boardManaged = false;
  const $ = id => document.getElementById(id);
  let session=null,sharedLastStep=-1,sharedOffset=null,syncWaiting=false,heardRevision=-1,startGeneration=0;
  const N=8, STORE='beatblocks-demo-v1';
  const presets={starter:[[1,0,0,0,1,0,0,0],[0,0,1,0,0,0,1,0]],bounce:[[1,0,0,1,1,0,0,0],[0,0,1,0,0,0,1,1]],busy:[[1,0,1,0,1,1,0,0],[0,0,0,1,0,0,1,0]],empty:[Array(N).fill(0),Array(N).fill(0)]};
  const clone=p=>p.map(row=>row.slice());
  let pattern=clone(presets.starter),draft=[1,1,1,1,1,1,1,1],partner=Array(N).fill(0),pending=null,bpm=96;
  let playing=false,starting=false,audio=null,master=null,noise=null,ticker=null,raf=null,nextTime=0,nextStep=0,queue=[],current=-1,loop=0;
  let activeSources=new Set();
  let soundSet=DEFAULT_SOUND_SET,activeSoundSet=DEFAULT_SOUND_SET;
  const sampleBuffers={};
  const stepHeads=[],localButtons=[[],[]],hatButtons=[];
  function add(tag,cls,text,parent){const e=document.createElement(tag);e.className=cls;if(text!==undefined)e.textContent=text;parent.appendChild(e);return e;}
  add('span','step-title','STEP',$('sequence'));
  for(let i=0;i<N;i++){const h=add('div','step-number',undefined,$('sequence'));add('span','led','',h);add('span','',String(i+1),h);stepHeads.push(h);}
  ['Kick','Snare'].forEach((name,row)=>{
   const label=add('div','track-label '+(row?'snare-label':'kick-label'),undefined,$('sequence'));add('span','',name,label).id='track-name-'+row;add('small','',row?'Sharp snap':'Low thump',label).id='track-hint-'+row;
   for(let i=0;i<N;i++){
    const b=add('button','slot '+(row?'snare':'kick'),undefined,$('sequence'));b.type='button';b.dataset.row=row;b.dataset.step=i;
    const token=add('span','token',undefined,b);token.setAttribute('aria-hidden','true');add('span','token-mark','',token);
    b.addEventListener('click',()=>{if(session){session.edit([{row,step:i,value:pattern[row][i]?0:1}]);}else{pattern[row][i]=pattern[row][i]?0:1;drawBoard();}$('announcement').textContent=(pattern[row][i]?'Placed ':'Removed ')+SOUND_SETS[soundSet].names[row]+' block at position '+(i+1)+'.';});
    localButtons[row].push(b);
   }
  });
  for(let i=0;i<N;i++){
   const b=add('button','hat-slot',String(i+1),$('partner-steps'));b.type='button';b.addEventListener('click',()=>{if(session){session.edit([{row:2,step:i,value:draft[i]?0:1}]);}else{draft[i]=draft[i]?0:1;drawPartner();$('partner-status').textContent='Edited. Send to update the board.';}});hatButtons.push(b);
  }
  function drawBoard(){const match=Object.entries(presets).find(([,p])=>JSON.stringify(p)===JSON.stringify(pattern));$('preset').value=match?match[0]:'custom';localButtons.forEach((row,r)=>row.forEach((b,i)=>{b.setAttribute('aria-pressed',String(!!pattern[r][i]));b.setAttribute('aria-label',(pattern[r][i]?'Remove ':'Place ')+SOUND_SETS[soundSet].names[r]+' block at position '+(i+1));}));}
  function drawSoundSet(){
   const set=SOUND_SETS[soundSet];$('sound-set').value=soundSet;
   set.names.forEach((name,row)=>{$('track-name-'+row).textContent=name;$('track-hint-'+row).textContent=set.hints[row];});
   $('sequence').setAttribute('aria-label','Place or remove blocks. First row '+set.names[0]+', second row '+set.names[1]+'.');
   $('sound-description').textContent=set.names.map((name,i)=>name+' = '+set.hints[i].toLowerCase()).join(' · ');
   $('sound-set-status').textContent=playing&&activeSoundSet!==soundSet?'Selected '+set.label+' · joins at a loop boundary':set.names.join(' + ');
   drawBoard();
  }
  $('sound-set').addEventListener('change',()=>{
   const chosen=$('sound-set').value;if(!isSoundSet(chosen))return;
   if(session){if(!session.edit([{soundSet:chosen}]))drawSoundSet();}
   else{soundSet=chosen;if(!playing)activeSoundSet=chosen;drawSoundSet();}
  });
  function playInstrument(id,time){
   if(id==='kick'){kick(time);return;}if(id==='snare'){snare(time);return;}
   if(!sampleBuffers[id]){
    const binary=atob(SOUND_PCM[id]);const buffer=audio.createBuffer(1,binary.length/2,SOUND_SAMPLE_RATE),data=buffer.getChannelData(0);
    for(let i=0;i<data.length;i++){let v=binary.charCodeAt(i*2)|(binary.charCodeAt(i*2+1)<<8);if(v>=32768)v-=65536;data[i]=v/32768;}
    sampleBuffers[id]=buffer;
   }
   const node=audio.createBufferSource();node.buffer=sampleBuffers[id];const gain=audio.createGain();gain.gain.value=.5;node.connect(gain);gain.connect(master);
   source(node,time,(SOUND_PCM[id].length*3/4-(SOUND_PCM[id].endsWith('==')?2:SOUND_PCM[id].endsWith('=')?1:0))/2/SOUND_SAMPLE_RATE);
   node.addEventListener('ended',()=>gain.disconnect());
  }
  function drawPartner(){hatButtons.forEach((b,i)=>{b.setAttribute('aria-pressed',String(!!draft[i]));b.setAttribute('aria-label',(draft[i]?'Remove':'Add')+' hi-hat at position '+(i+1));});}
  function updateTempo(){bpm=Number($('tempo').value);$('tempo-value').textContent=bpm;$('dial').style.setProperty('--angle',(-130+(bpm-50)/120*260)+'deg');}
  function showError(text){$('error').textContent=text;$('error').hidden=false;}
  async function initAudio(){
   const Audio=window.AudioContext||window.webkitAudioContext;
   if(!Audio)throw new Error('This browser does not support audio. Try Chrome, Safari, or Firefox.');
   if(!audio){audio=new Audio({latencyHint:"interactive"});master=audio.createGain();master.gain.value=Number($('volume').value)/100*.65;master.connect(audio.destination);noise=audio.createBuffer(1,audio.sampleRate*.3,audio.sampleRate);const d=noise.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;}
   await audio.resume();if(audio.state!=='running')throw new Error('Audio is paused by your browser. Press Play again to enable sound.');
  }
  function source(node,time,duration){activeSources.add(node);node.onended=()=>{activeSources.delete(node);node.disconnect();};node.start(time);node.stop(time+duration);}
  function envelope(time,peak,duration){const g=audio.createGain();g.gain.setValueAtTime(.0001,time);g.gain.exponentialRampToValueAtTime(peak,time+.003);g.gain.exponentialRampToValueAtTime(.0001,time+duration);g.connect(master);return g;}
  function kick(t){const o=audio.createOscillator();o.frequency.setValueAtTime(150,t);o.frequency.exponentialRampToValueAtTime(45,t+.16);const g=envelope(t,.8,.23);o.connect(g);source(o,t,.25);o.addEventListener('ended',()=>g.disconnect());}
  function snare(t){const n=audio.createBufferSource();n.buffer=noise;const f=audio.createBiquadFilter();f.type='highpass';f.frequency.value=1000;const g=envelope(t,.42,.15);n.connect(f);f.connect(g);source(n,t,.17);n.addEventListener('ended',()=>{f.disconnect();g.disconnect();});const o=audio.createOscillator();o.type='triangle';o.frequency.value=180;const body=envelope(t,.15,.075);o.connect(body);source(o,t,.09);o.addEventListener('ended',()=>body.disconnect());}
  function hat(t){const n=audio.createBufferSource();n.buffer=noise;const f=audio.createBiquadFilter();f.type='highpass';f.frequency.value=7500;const g=envelope(t,.16,.045);n.connect(f);f.connect(g);source(n,t,.06);n.addEventListener('ended',()=>{f.disconnect();g.disconnect();});}
  function clearPlayhead(){stepHeads.forEach(h=>h.classList.remove('current'));localButtons.flat().forEach(b=>b.classList.remove('current','hit'));hatButtons.forEach(b=>b.classList.remove('current'));current=-1;}
  function scheduler(){
   if(!playing||audio.state!=='running')return;
   if(session){scheduleShared();return;}
   const now=audio.currentTime,stepDuration=30/bpm,barDuration=N*stepDuration;
   // Keep one missed bar to apply any pending kit or hi-hat change at step zero.
   const skippedBars=Math.floor((now-nextTime)/barDuration)-1;
   if(skippedBars>0){loop+=skippedBars;nextTime+=skippedBars*barDuration;}
   while(nextTime<now+.085){
    let applied=false;
    if(nextStep===0){loop++;activeSoundSet=soundSet;drawSoundSet();if(pending){partner=pending.slice();pending=null;applied=true;}}
    const hits=[!!pattern[0][nextStep],!!pattern[1][nextStep]];
    if(nextTime>=now){
     const instruments=SOUND_SETS[activeSoundSet].instruments;
     if(hits[0])playInstrument(instruments[0],nextTime);
     if(hits[1])playInstrument(instruments[1],nextTime);
     if(partner[nextStep]&&!$('mute-partner').checked)hat(nextTime);
    }
    queue.push({time:nextTime,step:nextStep,hits,loop,applied,partnerSnapshot:applied?partner.slice():null});
    nextTime+=stepDuration;nextStep=(nextStep+1)%N;
   }
  }
  function animate(){
   if(!playing)return;
   if(session){animateShared();raf=requestAnimationFrame(animate);return;}
   let event=null,appliedPartner=null;
   while(queue.length&&queue[0].time<=audio.currentTime){event=queue.shift();if(event.applied)appliedPartner=event.partnerSnapshot;}
   if(event){clearPlayhead();current=event.step;stepHeads[current].classList.add('current');localButtons.forEach((r,index)=>{r[current].classList.add('current');if(event.hits[index])r[current].classList.add('hit');});hatButtons[current].classList.add('current');$('play-state').textContent='Loop '+event.loop+' · position '+(current+1)+' / 8';
   if(appliedPartner){$('partner-status').textContent='Applied at a loop boundary.';$('listen-status').textContent=appliedPartner.some(Boolean)?'On the board: '+appliedPartner.map((v,i)=>v?i+1:null).filter(Boolean).join(', ')+' (hi-hat positions).':'On the board: no hi-hats.';}}
   raf=requestAnimationFrame(animate);
  }
  function cancelScheduled(){activeSources.forEach(s=>{try{s.stop();}catch{}});activeSources.clear();queue=[];sharedLastStep=-1;clearPlayhead();}
  function scheduleShared(){
   const c=session;
   if(!c.clock.ready||!c.playback||c.monotonic()-c.lastContact>4000){
    if(!syncWaiting)cancelScheduled();syncWaiting=true;$('play-state').textContent='Reconnecting to the beat…';return;
   }
   if(syncWaiting||(sharedOffset!==null&&Math.abs(c.clock.offset-sharedOffset)>35))cancelScheduled();
   syncWaiting=false;sharedOffset=c.clock.offset;
   const perf=c.monotonic(),map=outputMapping(audio,perf);
   const outputNow=map.perfBase+(audio.currentTime-map.audioBase)*1000;
   const earliest=c.clock.toServer(outputNow+45),horizon=c.clock.toServer(outputNow+220);
   let tick=nextTick(c.playback,earliest,sharedLastStep);
   while(tick.at<=horizon){
    const audioTime=map.audioBase+(c.clock.toPerformance(tick.at)-map.perfBase)/1000;
    const step=tick.step%N,frame=tick.frame,hits=[!!frame.pattern[0][step],!!frame.pattern[1][step]];
    const instruments=SOUND_SETS[soundSetOrDefault(frame.soundSet)].instruments;
    if(hits[0])playInstrument(instruments[0],audioTime);if(hits[1])playInstrument(instruments[1],audioTime);if(frame.partner[step]&&!$('mute-partner').checked)hat(audioTime);
    queue.push({time:audioTime,serverAt:tick.at,absoluteStep:tick.step,step,hits,frameRevision:frame.revision});
    $('play-state').dataset.nextSoundAt=String(tick.at);$('play-state').dataset.nextSoundStep=String(tick.step);
    sharedLastStep=tick.step;tick=nextTick(c.playback,tick.at+.01,sharedLastStep);
   }
  }
  function animateShared(){
   queue=queue.filter(e=>e.time>audio.currentTime);
   if(syncWaiting||!session.clock.ready||!session.playback)return;
   const now=session.clock.now(),pos=positionAt(session.playback,now),step=pos.step%N;
   const display=$('play-state');display.dataset.serverTime=String(now);display.dataset.absoluteStep=String(pos.step);display.dataset.clockErrorMs=String(session.clock.errorMs);
   if(current!==step||heardRevision!==pos.frame.revision){
    clearPlayhead();current=step;stepHeads[step].classList.add('current');
    localButtons.forEach((r,index)=>{r[step].classList.add('current');if(pos.frame.pattern[index][step])r[step].classList.add('hit');});hatButtons[step].classList.add('current');
    display.textContent='In sync · position '+(step+1)+' / 8';
    if(heardRevision!==pos.frame.revision){
     heardRevision=pos.frame.revision;activeSoundSet=soundSetOrDefault(pos.frame.soundSet);drawSoundSet();partner=pos.frame.partner.slice();
     $('listen-status').textContent=partner.some(Boolean)?'Playing: '+partner.map((v,i)=>v?i+1:null).filter(Boolean).join(', ')+' (hi-hat positions).':'Playing: no hi-hats.';
    }
   }
   $('partner-status').textContent=session.queue.length||session.playback.frames.at(-1).at>now?'Changes join at a shared loop boundary.':'Playing the shared beat.';
  }
  async function start(){
   if(playing||starting)return;starting=true;const generation=++startGeneration,joined=session;$('play-label').textContent=session?'Syncing…':'Starting';$('play').disabled=true;
   try{
    await initAudio();
    if(joined){
     await joined.syncClock(3);
     if(!joined.playback){await joined.poll();}
     if(!joined.clock.ready||!joined.playback)throw new Error('Connect to the session, then press Play.');
    }
    if(generation!==startGeneration||joined!==session)return;
    $('error').hidden=true;playing=true;loop=0;nextStep=0;nextTime=audio.currentTime+.05;queue=[];sharedLastStep=-1;sharedOffset=null;syncWaiting=false;heardRevision=-1;
    $('play-label').textContent='Stop';$('play').setAttribute('aria-label','Stop rhythm');$('play-icon').setAttribute('d','M3 3H13V13H3Z');$('announcement').textContent=joined?'Listening to the shared beat.':'Playing. Move blocks to change the beat.';
    scheduler();ticker=setInterval(scheduler,25);animate();
   }catch(err){if(generation===startGeneration){showError(err.message);$('play-label').textContent='Play';}}
   finally{if(generation===startGeneration){starting=false;$('play').disabled=false;}}
  }
  function stop(reason){startGeneration++;starting=false;playing=false;$('play').disabled=false;clearInterval(ticker);cancelAnimationFrame(raf);cancelScheduled();$('play-label').textContent='Play';$('play').setAttribute('aria-label','Play rhythm');$('play-icon').setAttribute('d','M4 2 14 8 4 14Z');$('play-state').textContent=reason||(session?'Shared beat ready':'Ready to play');$('announcement').textContent='Stopped.';
   activeSoundSet=soundSet;drawSoundSet();
   if(session){$('partner-status').textContent='Shared hi-hat ready. Press Play to listen.';$('listen-status').textContent=draft.some(Boolean)?'Ready: '+draft.map((v,i)=>v?i+1:null).filter(Boolean).join(', ')+' (hi-hat positions).':'Ready: no hi-hats.';}
  }
  $('play').addEventListener('click',()=>playing?stop():start());
  $('tempo').addEventListener('input',()=>{updateTempo();if(session){const chosen=bpm;clearTimeout(tempoSendTimer);tempoSendTimer=setTimeout(()=>{tempoSendTimer=null;if(session)session.edit([{bpm:chosen}]);},120);}});
  $('volume').addEventListener('input',()=>{if(master)master.gain.setTargetAtTime(Number($('volume').value)/100*.65,audio.currentTime,.02);});
  $('preset').addEventListener('change',()=>{const chosen=presets[$('preset').value];if(session){shareBoard(chosen);}else{pattern=clone(chosen);drawBoard();}$('save-status').textContent=session?'Session saves automatically.':'Rhythm changed. Save it to keep your edits.';});
  $('clear').addEventListener('click',()=>{if(session){shareBoard(presets.empty);}else{pattern=clone(presets.empty);drawBoard();$('preset').value='empty';}$('announcement').textContent='All blocks removed. Place new blocks to build a beat.';});
  $('send').addEventListener('click',()=>{pending=draft.slice();$('partner-status').textContent=playing?'Sent. Queued for a loop boundary.':'Sent. Joins when you press Play.';});
  function valid(saved){return saved&&(saved.soundSet===undefined||isSoundSet(saved.soundSet))&&Array.isArray(saved.pattern)&&saved.pattern.length===2&&saved.pattern.every(row=>Array.isArray(row)&&row.length===N&&row.every(v=>v===0||v===1))&&Number.isFinite(saved.bpm)&&saved.bpm>=50&&saved.bpm<=170&&Array.isArray(saved.partner)&&saved.partner.length===N&&saved.partner.every(v=>v===0||v===1);}
  function readSaved(){try{const s=JSON.parse(localStorage.getItem(STORE));return valid(s)?s:null;}catch{return null;}}
  $('save').addEventListener('click',()=>{try{localStorage.setItem(STORE,JSON.stringify({pattern,bpm,soundSet,partner:session?draft:(pending||partner)}));$('restore').disabled=false;$('save-status').textContent='Beat saved in this browser.';}catch{$('save-status').textContent='Saving is blocked in this browser. Your beat still plays.';}});
  $('restore').addEventListener('click',()=>{const s=readSaved();if(!s){$('save-status').textContent='No saved beat found.';return;}if(session){const changes=boardChanges(s.pattern);changes.push({bpm:s.bpm},{soundSet:soundSetOrDefault(s.soundSet)});s.partner.forEach((value,step)=>changes.push({row:2,step,value}));session.edit(changes);$('save-status').textContent='Saved beat shared with the session.';return;}soundSet=soundSetOrDefault(s.soundSet);if(!playing)activeSoundSet=soundSet;drawSoundSet();pattern=clone(s.pattern);$('tempo').value=s.bpm;updateTempo();draft=s.partner.slice();pending=s.partner.slice();drawBoard();drawPartner();$('save-status').textContent='Saved beat loaded.';$('announcement').textContent='Saved beat restored.';$('partner-status').textContent=playing?'Saved partner track queued for a loop boundary.':'Saved partner track joins on Play.';});
  document.addEventListener('keydown',e=>{if(visible&&e.code==='Space'&&!['INPUT','SELECT','TEXTAREA','BUTTON','SUMMARY','A'].includes(e.target.tagName)){e.preventDefault();if (playing) stop(); else start();}});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&(playing||starting))stop('Paused while away');});
  window.addEventListener('pagehide',()=>{if(playing||starting)stop();});

  let tempoSendTimer=null;
  const hostedSite = 'https://beatblocks-playground.homerclare.chatgpt.site';
  const staticBench = typeof location !== 'undefined' && ['localhost','127.0.0.1'].includes(location.hostname) && location.port === '8765';
  const staticMirror = typeof location !== 'undefined' && location.hostname === 'hitianji.github.io';
  const API_BASE = (staticBench || staticMirror) ? hostedSite : '';
  function boardChanges(p){const changes=[];p.forEach((row,r)=>row.forEach((value,step)=>{if(pattern[r][step]!==value)changes.push({row:r,step,value});}));return changes;}
  function shareBoard(p){const changes=boardChanges(p);if(changes.length)session.edit(changes);}
  function lockEditing(locked){localButtons.flat().concat(hatButtons,[$('tempo'),$('sound-set'),$('preset'),$('clear'),$('restore'),$('send')]).forEach(b=>b.disabled=locked);if(!locked){
   $('restore').disabled=!readSaved()||boardManaged;
   if(boardManaged)localButtons.flat().concat([$('tempo'),$('preset'),$('clear')]).forEach(b=>b.disabled=true);
  }}
  function receiveShared(s){
   boardManaged=Boolean(s.boardManaged);
   if(boardManaged)$('session-help').textContent='The ESP32 supplies both magnet rows and tempo over Wi-Fi. Edit the hi-hat below to play it on the board.';
   soundSet=soundSetOrDefault(s.soundSet);if(!playing)activeSoundSet=soundSet;drawSoundSet();
   pattern=clone(s.pattern);if(tempoSendTimer===null){$('tempo').value=s.bpm;updateTempo();}
   if(JSON.stringify(draft)!==JSON.stringify(s.partner)||JSON.stringify(pending||partner)!==JSON.stringify(s.partner)){
    draft=s.partner.slice();pending=s.partner.slice();drawPartner();
    $('partner-status').textContent=playing?'Changes join at a shared loop boundary.':'Shared hi-hat ready. Press Play to listen.';
    if(!playing)$('listen-status').textContent=s.partner.some(Boolean)?'Ready: '+s.partner.map((v,i)=>v?i+1:null).filter(Boolean).join(', ')+' (hi-hat positions).':'Ready: no hi-hats.';
   }
   drawBoard();lockEditing(false);
  }
  function joinSession(id,initial){
   if(session)session.close();clearTimeout(tempoSendTimer);tempoSendTimer=null;
   stop();lockEditing(true);$('create-session').hidden=true;$('copy-session').hidden=false;$('leave-session').hidden=false;$('session-link-row').hidden=false;
   $('session-link').value=(staticBench ? hostedSite+'/' : location.origin+location.pathname)+'#room='+id;
   $('session-help').textContent='Press Play to join the shared beat. Stop and volume affect your device.';
   $('save').textContent='Save local copy';$('restore').textContent='Load local copy';$('save-status').textContent='Session saves automatically. Local copies stay in this browser.';
   $('track-mode').textContent='Shared track';$('send').hidden=true;$('partner').open=true;
   session=new SharedSessionClient({baseUrl:API_BASE,roomId:id,onState:receiveShared,onStatus:text=>{$('session-status').textContent=text;}});
   if(initial)session.accept(initial);session.start();
  }
  function leaveSession(){
   stop();
   if(session)session.close();session=null;boardManaged=false;clearTimeout(tempoSendTimer);tempoSendTimer=null;lockEditing(false);
   history.replaceState(null,'',location.pathname+location.search);window.dispatchEvent(new Event('beatblocks:room-changed'));$('create-session').hidden=false;$('copy-session').hidden=true;$('leave-session').hidden=true;$('session-link-row').hidden=true;
   $('save').textContent='Save my beat';$('restore').textContent='Load saved beat';$('save-status').textContent='Saved beats stay in this browser.';
   $('session-help').textContent='Share a link. Edit the same beat on both devices.';$('session-status').textContent='Playing solo';$('track-mode').textContent='Solo track';$('send').hidden=false;
  }
  function setupSharing(){
   $('create-session').addEventListener('click',async()=>{
    $('create-session').disabled=true;lockEditing(true);$('session-status').textContent='Creating session…';
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),10000);
    try{
     const res=await fetch(API_BASE+'/api/sessions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pattern,bpm,soundSet,partner:pending||partner}),signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer'});
     const data=await res.json();if(!res.ok)throw new Error(data.error||'Could not create a session.');
     history.replaceState(null,'','#room='+data.id);window.dispatchEvent(new Event('beatblocks:room-changed'));joinSession(data.id,data);
    }catch{$('session-status').textContent='Could not create a session. Try again.';lockEditing(false);}
    finally{clearTimeout(timeout);$('create-session').disabled=false;}
   });
   $('copy-session').addEventListener('click',async()=>{
    try{await navigator.clipboard.writeText($('session-link').value);$('copy-session').textContent='Link copied';setTimeout(()=>{$('copy-session').textContent='Copy invite link';},1800);}
    catch{$('session-link').focus();$('session-link').select();$('session-status').textContent='Copy the selected invite link.';}
   });
   $('session-link').addEventListener('click',()=>$('session-link').select());
   $('leave-session').addEventListener('click',leaveSession);
   window.addEventListener('beforeunload',e=>{if(session?.queue.length){e.preventDefault();e.returnValue='';}});
   const fromLink=()=>{const id=new URLSearchParams(location.hash.slice(1)).get('room');if(id&&/^[a-f0-9]{64}$/.test(id)){if(session?.roomId!==id)joinSession(id);}else if(id){$('session-status').textContent='Invalid invite link. Ask for a new one.';}else if(session)leaveSession();};
   window.addEventListener('hashchange',fromLink);fromLink();
  }

  if(readSaved())$('restore').disabled=false;
  drawSoundSet();drawBoard();drawPartner();updateTempo();
  if(typeof location!=='undefined') {
   if(location.protocol === 'file:') {
    $('create-session').hidden = true;
    $('session-help').textContent = 'Open the online Studio to start or join a shared session.';
    $('online-studio').hidden = false;
   } else setupSharing();
  }
  function setVisible(next) {
   visible = next;
   if (!next && (playing || starting)) stop();
  }
  return { setVisible };
}

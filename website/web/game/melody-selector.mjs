import {MELODY_INSTRUMENTS} from '../../lib/sound-catalog.mjs';

export function setupMelodySelector(select,status,post) {
 for(const instrument of MELODY_INSTRUMENTS)select.add(new Option(instrument.name,String(instrument.id)));
 let board=null,room=null,online=false,request=null,error='';
 function render(){
  const supported=Number.isInteger(board?.song?.instrument) && Number.isInteger(board.songInstrumentRevision);
  select.disabled=!online || !supported || Boolean(request);
  select.value=String(request?.instrument??board?.desiredSongInstrument??board?.song?.instrument??6);
  const applying=request || board?.desiredSongInstrument!=null;
  const message=error || (online && applying?'Applying on board…':'');
  if(status.textContent!==message)status.textContent=message;
 }
 select.onchange=async()=>{
  if(select.disabled)return;
  const change={stream:board.stream,instrument:Number(select.value),expectedRevision:board.songInstrumentRevision};
  request=change;error='';render();
  try{
   const {revision}=await post(change);
   if(request===change){change.revision=revision;if(board.songInstrumentRevision>=revision)request=null;}
  }catch(e){if(request===change){request=null;error=e.message;}}
  render();
 };
 return {update(snapshot,fresh,nextRoom){
  if(nextRoom!==room || board?.stream!==snapshot?.stream){request=null;error='';}
  if(snapshot?.songInstrumentRevision>board?.songInstrumentRevision)error='';
  board=snapshot;room=nextRoom;online=Boolean(fresh);
  if(request && (board.songInstrumentRevision>request.expectedRevision ||
    (request.revision!=null && board.songInstrumentRevision>=request.revision)))request=null;
  render();
 }};
}

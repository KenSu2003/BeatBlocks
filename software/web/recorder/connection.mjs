import {companionOrigin, observeCompanion, observeSerial} from './usb-presence.mjs';

// USB is used only for local provisioning. The room URL and the Wi-Fi credentials never share a request.
export function setupConnection({activeRoom,openRoom,createRoom}){
 const el=id=>document.getElementById(id),dialog=el('setup');
 const connect=el('connect'),choose=el('choose');
 const local=location.origin===companionOrigin;
 const mac=/Mac/.test(navigator.platform) && navigator.maxTouchPoints<=1;
 const hosted=['https://beatblocks-playground.homerclare.chatgpt.site','https://hitianji.github.io',
   'https://beatblocks-studio.netlify.app',
   'http://127.0.0.1:8765','http://localhost:8765'].includes(location.origin);
 const onlineHost=location.origin==='https://beatblocks-studio.netlify.app';
 const serial=navigator.serial;
 let usbState='unknown',roomOnline=null;
 function showUsb(state){
  usbState=state;
  if(onlineHost && state==='unknown' && roomOnline!==null){
   connect.dataset.usb=roomOnline?'connected':'disconnected';
   connect.textContent=roomOnline?'Board online':'Board offline';
   connect.title='Board status is based on recent updates to this room. Open connection settings.';
   return;
  }
  connect.dataset.usb=state;
  connect.textContent=state==='connected'?'Board connected':state==='disconnected'?'Board disconnected':
    serial?'Connect board':'Check board connection';
  connect.title=state==='unknown'?'Open board connection settings':'Open connection settings for the USB board';
 }
 showUsb('unknown');
 let observer;
 if(local || (!onlineHost && !serial && mac && hosted && window.EventSource)){
  observeCompanion(showUsb);
 }else if(serial){
  let storage;
  try{storage=localStorage;}catch{/* storage unavailable */}
  observer=observeSerial(serial,storage,showUsb);
  window.addEventListener('pageshow',observer.refresh);
 }
 if(!serial){
  choose.hidden=local || !mac || !hosted;
  if(!choose.hidden)choose.textContent='Open recorder on this Mac';
 }
 let port,reader,writer,hardwareRoom='',generation=0,lineHandler;
 const send=line=>writer.write(new TextEncoder().encode(line+'\n'));
 function request(line,match){
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{lineHandler=null;reject(new Error('Board did not reply. Check that recorder firmware is installed.'));},5000);
   lineHandler=value=>{if(match(value)){clearTimeout(timer);lineHandler=null;resolve(value);}};
   send(line).catch(error=>{clearTimeout(timer);lineHandler=null;reject(error);});
  });
 }
 async function release(){
  generation++;const r=reader,w=writer,p=port;reader=writer=port=null;
  if(r)try{await r.cancel();}catch{/* unplugged */}
  if(w)w.releaseLock();
  if(p)try{await p.close();}catch{/* unplugged */}
 }
 connect.onclick=()=>{
  const note=el('setup-note');
  if(serial)note.textContent='Choose the ESP32 to open its room or update its Wi-Fi.';
  else if(local)note.textContent='This Mac tracks the paired board’s USB cable. Use desktop Chrome or Edge to set up board Wi-Fi.';
  else if(mac && hosted)note.textContent='Open the recorder on this Mac to track its USB cable in Safari. Use desktop Chrome or Edge for Wi-Fi setup.';
  else note.textContent='Use desktop Chrome or Edge to check the board’s USB cable or set up Wi-Fi.';
  dialog.showModal();
 };
 dialog.addEventListener('close',()=>{el('network').hidden=true;el('password').value='';void release();});
 choose.onclick=async()=>{
  if(!serial){
   const url=new URL('/'+location.search,companionOrigin),room=activeRoom();
   if(room)url.hash=new URLSearchParams({room}).toString();
   location.assign(url.href);
   return;
  }
  choose.disabled=true;
  try{
   await release();const id=generation;
   const device=await serial.requestPort();if(id!==generation)return;
   await device.open({baudRate:115200});if(id!==generation){await device.close();return;}
   port=device;reader=device.readable.getReader();writer=device.writable.getWriter();
   const r=reader;
   void (async()=>{const decoder=new TextDecoder();let buffer='';
    try{for(;;){const chunk=await r.read();if(chunk.done)break;
     buffer+=decoder.decode(chunk.value,{stream:true});const lines=buffer.split('\n');buffer=lines.pop();
     if(id===generation)for(const line of lines)lineHandler?.(line.trim());
    }}catch{if(id===generation)el('setup-note').textContent='USB board disconnected.';}finally{r.releaseLock();}
   })();
   const reply=await request('ROOM?',line=>/^ROOM:([a-f0-9]{64})?$/.test(line));
   if(id!==generation)return;
   observer?.select(device);
   hardwareRoom=reply.slice(5);
   if(hardwareRoom){openRoom(hardwareRoom);el('setup-note').textContent='Board room open. Close setup to watch it, or update its Wi-Fi below.';}
   else el('setup-note').textContent='Enter a network or leave both fields empty to reuse the board’s saved Wi-Fi.';
   el('network').hidden=false;
  }catch(error){el('setup-note').textContent=error.message;}finally{choose.disabled=false;}
 };
 el('network').onsubmit=async event=>{
  event.preventDefault();const button=el('network').querySelector('button');button.disabled=true;
  try{
   const ssid=el('ssid').value,password=el('password').value;
   if(password&&!ssid)throw new Error('Enter the network name as well.');
   const room=hardwareRoom||activeRoom()||await createRoom();
   const reply=await request('WIFI:'+JSON.stringify(ssid?{room,ssid,password}:{room}),line=>line==='NET setup queued'||line==='NET invalid setup');
   if(reply!=='NET setup queued')throw new Error('Board rejected the settings.');
   el('password').value='';openRoom(room);dialog.close();
  }catch(error){el('setup-note').textContent=error.message;}finally{button.disabled=false;}
 };
 return function updateRoomStatus(online){
  if(!onlineHost || roomOnline===online)return;
  roomOnline=online;showUsb(usbState);
 };
}

export function setupTakeDetails({read,post,updated}) {
 const byId=id=>document.getElementById(id);
 const dialog=byId('take-details'), name=byId('take-name'), draft=byId('take-comment');
 const rename=byId('rename-take'), add=byId('comment-take'), list=byId('take-comments');
 const status=byId('details-status'), earlier=byId('earlier-comments');
 const save=rename.querySelector('button'), send=add.querySelector('button');
 let current=null;

 function controls() {
  const ready=Boolean(current?.ready);
  save.disabled=!ready || current.saving || name.value.trim()===current.name;
  send.disabled=!ready || current.posting || !draft.value.trim();
 }
 function drawComments(comments,append) {
  if(!append)list.replaceChildren();
  for(const comment of comments) {
   const item=document.createElement('li'), time=document.createElement('time'), body=document.createElement('p');
   const when=new Date(comment.createdAt);
   time.dateTime=when.toISOString();
   time.textContent=when.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
   body.textContent=comment.text;item.append(body,time);list.append(item);
  }
 }
 async function load(state,append=false,refreshName=false) {
  const version=++state.readVersion;
  earlier.disabled=true;
  const query={recorder:'details',...state.key};
  if(append)query.before=state.before;
  try {
   const result=await read(query);
   if(current!==state || state.readVersion!==version)return;
   if(!state.ready){name.value=result.name;name.readOnly=false;}
   if(!state.ready || refreshName)state.name=result.name;
   state.ready=true;
   drawComments(result.comments,append);
   state.before=result.comments.at(-1)?.id;
   earlier.hidden=!result.more;
  } catch(error){if(current===state)status.textContent=error.message;}
  finally{if(current===state && state.readVersion===version){earlier.disabled=false;controls();}}
 }
 function close() {
  current=null;
  if(dialog.open)dialog.close();
 }
 dialog.addEventListener('cancel',()=>{current=null;});
 byId('details-close').onclick=close;
 earlier.onclick=()=>{if(current)void load(current,true);};
 name.oninput=controls;draft.oninput=controls;

 rename.onsubmit=async event=>{
  event.preventDefault();if(save.disabled)return;
  const state=current,newName=name.value.trim();
  state.saving=true;name.readOnly=true;controls();status.textContent='';
  try {
   const result=await post('rename',{...state.key,name:newName,previousName:state.name});
   if(current!==state)return;
   state.name=result.name;name.value=result.name;
   updated(state.key,{name:result.name});
   status.textContent='Recording name saved.';
  }catch(error){
   if(current!==state)return;
   if(error.status===409)await load(state,false,true);
   if(current===state)status.textContent=error.status===409?'The saved name changed to “'+(state.name||name.placeholder)+'”. Save again to use your name.':error.message;
  }finally{if(current===state){state.saving=false;name.readOnly=false;controls();}}
 };
 add.onsubmit=async event=>{
  event.preventDefault();if(send.disabled)return;
  const state=current,text=draft.value.trim();
  if(state.retry?.text!==text)state.retry={text,requestId:crypto.randomUUID()};
  state.posting=true;draft.readOnly=true;controls();status.textContent='';
  try {
   const result=await post('comment',{...state.key,...state.retry});
   if(current!==state)return;
   state.retry=null;draft.value='';
   updated(state.key,{commentCount:result.commentCount});
   status.textContent='Comment added.';await load(state);
  }catch(error){if(current===state)status.textContent=error.message;}
  finally{if(current===state){state.posting=false;draft.readOnly=false;controls();}}
 };
 return {
  open(take,fallbackName) {
   const state={key:{stream:take.stream,take:take.take},name:take.name||'',ready:false,readVersion:0};
   current=state;name.placeholder=fallbackName;name.value=state.name;draft.value='';
   name.readOnly=true;draft.readOnly=false;list.replaceChildren();earlier.hidden=true;status.textContent='';
   controls();dialog.showModal();void load(state);
  },
  close
 };
}

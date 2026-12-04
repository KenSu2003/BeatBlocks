// A saved recording is identified by its final frame. Older boards ended a take
// by clearing both rows. The sequence count excludes incomplete uploads.
export const completeTake = `(e.finished=1 OR (e.finished IS NULL AND e.top=0 AND e.bottom=0))
 AND e.seq-e.take+1=(SELECT count(*) FROM capture_events f WHERE f.room=e.room
 AND f.stream=e.stream AND f.take=e.take AND f.seq BETWEEN e.take AND e.seq)`;
const unavailable = () => Object.assign(new Error('This recording is unavailable.'), {status:404});
const invalid = message => Object.assign(new Error(message), {status:400});

async function savedTake(db,room,stream,take) {
 if (!/^[a-f0-9]{16}$/.test(stream) || !Number.isSafeInteger(take) || take<1) throw invalid('Invalid recording.');
 const row=await db.prepare(`SELECT e.id,COALESCE(e.name,'') AS name FROM capture_events e
   WHERE e.room=? AND e.stream=? AND e.take=? AND ${completeTake}`).bind(room,stream,take).first();
 if (!row) throw unavailable();
 return row;
}

export async function readTakeDetails(db,room,params) {
 const take=await savedTake(db,room,params.get('stream'),Number(params.get('take')));
 const before=Number(params.get('before')||Number.MAX_SAFE_INTEGER);
 if (!Number.isSafeInteger(before) || before<1) throw invalid('Invalid comment cursor.');
 const {results}=await db.prepare(`SELECT id,body AS text,created_at AS createdAt FROM take_comments
   WHERE event_id=? AND id<? ORDER BY id DESC LIMIT 26`).bind(take.id,before).all();
 return {name:take.name,comments:results.slice(0,25),more:results.length>25};
}

export async function updateTakeDetails(db,room,action,input) {
 const take=await savedTake(db,room,input.stream,input.take);
 const refresh=db.prepare('UPDATE capture_boards SET library_revision=library_revision+1 WHERE room=? AND changes()>0').bind(room);
 if (action==='rename') {
  if (typeof input.name!=='string' || input.name.length>80 || typeof input.previousName!=='string')
   throw invalid('Use up to 80 characters for the recording name.');
  const name=input.name.trim();
  await db.batch([
   db.prepare(`UPDATE capture_events SET name=NULLIF(?,'') WHERE id=?
     AND COALESCE(name,'')=? AND COALESCE(name,'')!=?`).bind(name,take.id,input.previousName,name),refresh
  ]);
  const current=await savedTake(db,room,input.stream,input.take);
  if (current.name!==name) throw Object.assign(new Error('The recording was renamed in another window. Review the current name and save again.'),{status:409});
  return {name};
 }
 if (typeof input.text!=='string' || !input.text.trim() || input.text.length>1000) throw invalid('Enter a comment of up to 1,000 characters.');
 if (typeof input.requestId!=='string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.requestId))
  throw invalid('Invalid comment request.');
 const text=input.text.trim();
 await db.batch([
  db.prepare(`INSERT INTO take_comments(event_id,request_id,body,created_at)
    SELECT id,?,?,? FROM capture_events WHERE id=?
    ON CONFLICT(event_id,request_id) DO NOTHING`).bind(input.requestId,text,Date.now(),take.id),refresh
 ]);
 const comment=await db.prepare('SELECT id,body AS text,created_at AS createdAt FROM take_comments WHERE event_id=? AND request_id=?')
  .bind(take.id,input.requestId).first();
 if (!comment) throw unavailable();
 if (comment.text!==text) throw Object.assign(new Error('This comment request was already used.'),{status:409});
 const {commentCount}=await db.prepare('SELECT COUNT(*) AS commentCount FROM take_comments WHERE event_id=?').bind(take.id).first();
 return {comment,commentCount};
}

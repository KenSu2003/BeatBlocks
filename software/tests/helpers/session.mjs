import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {handleSessionRequest} from '../../lib/sessions.mjs';

export function fixture(){
 const sql=new DatabaseSync(':memory:');
 const migrations=new URL('../../drizzle/',import.meta.url);
 const journal=JSON.parse(readFileSync(new URL('meta/_journal.json',migrations),'utf8'));
 for(const {tag} of journal.entries){
  sql.exec(readFileSync(new URL(tag+'.sql',migrations),'utf8'));
 }
 const db={withSession(){return this;},async batch(statements){
  sql.exec('BEGIN');try{for(const statement of statements)await statement.run();sql.exec('COMMIT');}catch(error){sql.exec('ROLLBACK');throw error;}
 },prepare(query){let args=[];return {bind(...v){args=v;return this;},async first(){return sql.prepare(query).get(...args)||null;},async all(){return {results:sql.prepare(query).all(...args)};},async run(){return {meta:sql.prepare(query).run(...args)};}};}};
 const request=async(path='',method='GET',body,origin='https://hitianji.github.io')=>{
  const r=await handleSessionRequest(new Request('https://beatblocks-playground.homerclare.chatgpt.site/api/sessions'+path,{method,headers:{origin,'Content-Type':'application/json','CF-Connecting-IP':'127.0.0.1'},body:body===undefined?undefined:JSON.stringify(body)}),db);
  return {status:r.status,data:r.status===204?null:await r.json(),headers:r.headers};
 };
 return {request,sql};
}
export const seed={pattern:[[1,0,0,0,1,0,0,0],[0,0,1,0,0,0,1,0]],partner:[0,0,0,0,0,0,0,0],bpm:96};

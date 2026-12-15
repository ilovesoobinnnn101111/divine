import { fileURLToPath } from 'node:url';

const parts=['left','fill','bow','empty','right'];
const cached=new WeakMap();
const markup=e=>e?.animated&&e.id&&e.available!==false?`<a:${e.name}:${e.id}>`:'';

// Application emojis do not consume the server's emoji slots. Reuse them on restart.
export async function ensurePinkProgress(client){
 if(!client?.application?.emojis)return null;
 const old=cached.get(client);
 if(old&&Date.now()<old.retryAt)return old.promise;
 const record={retryAt:Date.now()+300000};
 record.promise=(async()=>{
  const manager=client.application.emojis;
  const existing=await manager.fetch();
  const result={};
  for(const part of parts){
   const name='divine_farm_pink_'+part;
   let emoji=[...existing.values()].find(e=>e.name===name&&markup(e));
   if(!emoji)emoji=await manager.create({name,attachment:fileURLToPath(new URL('./assets/farm-progress-'+part+'.gif',import.meta.url))});
   if(!markup(emoji))throw Error('Expected animated progress emoji '+name);
   result[part]=markup(emoji);
  }
  record.retryAt=Infinity;
  return result;
 })().catch(error=>{console.warn('[farm progress emoji]',error.message);return null;});
 cached.set(client,record);
 return record.promise;
}
export function pinkProgress(percent,emojis){
 const filled=Math.max(0,Math.min(10,Math.floor(Number(percent||0)/10)));
 if(!emojis||!parts.every(p=>emojis[p]))return '🎀'+ '🩷'.repeat(filled)+'▫️'.repeat(10-filled);
 const middle=Array.from({length:10},(_,i)=>i===Math.max(0,filled-1)?emojis.bow:i<filled?emojis.fill:emojis.empty);
 return emojis.left+middle.join('')+emojis.right;
}

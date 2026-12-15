import {test} from 'node:test';
import assert from 'node:assert/strict';
process.env.GUILD_ID='123456789012345670';
process.env.HOST_ROLE_ID='123456789012345671';
const {panels,roleForSlot,freeRoleSlot,readyToStart,handleCustomSetup,getRunningCustomFarms,CUSTOM_FARM_GIF}=await import('../src/services/farm/customSetup.js');
const {heroEmoji,heroLabel}=await import('../src/services/farm/farmBalance.js');
const {heroRoster}=await import('../src/services/farm/heroRoster.js');
const {farmSlots}=await import('../src/services/farm/sessionService.js');
const g=process.env.GUILD_ID,owner='123456789012345672',id='123456789012345673',channel='123456789012345674';
const key='farm:v1:'+g+':custom:'+id,index='farm:v1:'+g+':customRoomIndex';
const roles=['Vanguard','Duelist','Strategist'];
const session=(type='222')=>({id,owner,cohost:null,channel,vc:'123456789012345675',created:Date.now(),slots:Array(12).fill(null),priority:0,messages:['123456789012345676','123456789012345677','123456789012345678'],type});
const player=(j,role,hero)=>({user:String(123456789012345680n+BigInt(j)),ign:'Player '+j,role,hero});
function full(s){s.slots=s.slots.map((_,j)=>{const r=roles[Math.floor((j%6)/2)];return player(j,r,heroRoster[r][0]);});return s;}
function harness(s){
 const store=new Map([[key,s],[index,[{id}]]]),sent=[],edited=[],replies=[];
 const chan={guildId:g,isSendable:()=>true,send:async p=>{sent.push(p);return {id:'123456789012345699',delete:async()=>{}};},messages:{fetch:async()=>({attachments:new Map(),edit:async p=>{edited.push(p);}})}};
 const guild={channels:{fetch:async()=>chan}};
 const c={db:{isAvailable:()=>true,get:async(k,d)=>structuredClone(store.get(k)??d),set:async(k,v)=>store.set(k,structuredClone(v))}};
 const i=(a,user=owner,fields={},values=[])=>({customId:'customfarm:'+id+':'+a,user:{id:user},member:{roles:{cache:new Map()}},guildId:g,guild,inGuild:()=>true,fields:{getTextInputValue:k=>fields[k]},values,reply:async p=>replies.push(p),deferReply:async()=>{},editReply:async p=>replies.push(p),update:async p=>replies.push(p)});
 return {c,i,store,sent,edited,replies};
}
test('all released heroes have the provided emojis, including Dracula and Nightcrawler',()=>{
 const heroes=[...new Set(Object.values(heroRoster).flat())];assert.equal(heroes.length,56);
 assert.ok(heroes.every(h=>heroEmoji(h)?.id));
 assert.equal(heroEmoji('Dracula').id,'1581019724861411509');
 assert.match(heroLabel({role:'Vanguard',hero:'Dracula'}),/<:dracula:1581019724861411509> Dracula \[600 HP\]/);
});
test('both 222 and Hybrid enforce 2-2-2 per team; Arcade stays unrestricted',()=>{
 for(const type of ['222','Hybrid']){const s=session(type);assert.deepEqual(s.slots.map((_,j)=>roleForSlot(s,j)),['Vanguard','Vanguard','Duelist','Duelist','Strategist','Strategist','Vanguard','Vanguard','Duelist','Duelist','Strategist','Strategist']);assert.equal(freeRoleSlot(s,'Strategist'),4);}
 const s=session('336 Arcade');assert.equal(roleForSlot(s,0),null);assert.equal(freeRoleSlot(s,'Strategist'),0);
});
test('picker and recruitment show the GIF and hero emojis; full enables Start',async()=>{
 const s=session();const h=harness(s);let p=panels(s);
 assert.equal(p[0].embeds[0].data.image.url,CUSTOM_FARM_GIF);assert.equal(p[0].components[1].components[0].data.disabled,true);
 await handleCustomSetup(h.i('rolepick',owner,{},['Vanguard']),h.c);
 const menu=h.replies[0].components[0].toJSON().components[0];
 assert.equal(menu.options.find(o=>o.label==='Dracula').emoji.id,'1581019724861411509');
 const dracula=heroRoster.Vanguard.indexOf('Dracula');
 await handleCustomSetup(h.i('pickjoin:0:'+dracula,owner,{ign:'Vlad'}),h.c);
 const joined=h.store.get(key);assert.equal(joined.slots[0].hero,'Dracula');assert.match(h.replies.at(-1),/<:dracula:1581019724861411509>/);
 assert.match(panels(joined)[1].embeds[0].data.description,/<:dracula:1581019724861411509>/);
 p=panels(full(session()));assert.equal(p[0].components[1].components[0].data.disabled,false);
});
test('last join waits for manual Start; host click starts once and sends pink status/announcement',async()=>{
 const s=full(session());s.slots[11]=null;const h=harness(s);
 await handleCustomSetup(h.i('pickjoin:2:0','123456789012345698',{ign:'Last'}),h.c);
 assert.equal(h.store.get(key).fullStartedAt,undefined);assert.ok(readyToStart(h.store.get(key)));
 await handleCustomSetup(h.i('start','123456789012345697'),h.c);assert.match(h.replies.at(-1).content,/Host or co-host/);
 await handleCustomSetup(h.i('start'),h.c);
 const started=h.store.get(key);assert.ok(started.fullStartedAt);assert.equal(started.startPosted,true);assert.equal(h.sent.length,2);
 assert.match(h.sent[0].embeds[0].data.title,/Farm Started/);assert.equal(h.sent[1].embeds[0].data.image.url,'attachment://farm-banner.png');
 assert.equal(farmSlots((await getRunningCustomFarms(h.c,g))[0]),12);
 await handleCustomSetup(h.i('start'),h.c);assert.match(h.replies.at(-1).content,/already started/);assert.equal(h.sent.length,2);
});
test('wrong role edits, swaps and starts are rejected',async()=>{
 const s=full(session()),h=harness(s);
 await handleCustomSetup(h.i('edit:0',owner,{ign:'Wrong',role:'Duelist',hero:'Phoenix'}),h.c);assert.match(h.replies.at(-1).content,/reserved for Vanguard/);
 await handleCustomSetup(h.i('managesave',owner,{from:'1',to:'3'}),h.c);assert.match(h.replies.at(-1).content,/wrong role/);
 const invalid=full(session());[invalid.slots[0],invalid.slots[2]]=[invalid.slots[2],invalid.slots[0]];
 const q=harness(invalid);await handleCustomSetup(q.i('start'),q.c);assert.match(q.replies.at(-1).content,/correct team roles/);assert.equal(q.store.get(key).fullStartedAt,undefined);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
process.env.HOST_ROLE_ID='123456789012345678';
const {farmPicker,handleFarmType,handleOtherDuration,handleFarmAltEdit,handleFarmAltModal,handleFarmConfirm}=await import('../src/services/farm/farmSelection.js');
const {farmEmbed,farmDuration,farmStartedEmbed,FARM_PINK,FARM_STARTED_GIF}=await import('../src/services/farm/sessionService.js');
const {pinkProgress,ensurePinkProgress}=await import('../src/services/farm/pinkProgress.js');
const owner='123456789012345679',guild='123456789012345680',msg='123456789012345681',now=Date.now();
const args=[owner,String(now),'0'];
const session={hostId:owner,type:'222',altAccounts:0,players:[],fullStartedAt:Date.now()-5*60000,startedAt:Date.now()};
function setup(user=owner){
 const store=new Map(),replies=[];
 const client={db:{isAvailable:()=>true,get:async(k,d)=>structuredClone(store.get(k)??d),set:async(k,v)=>store.set(k,structuredClone(v))}};
 const i={user:{id:user,displayAvatarURL:()=> 'https://example.com/avatar.png'},inGuild:()=>true,guildId:guild,channelId:'123456789012345682',message:{id:msg,attachments:new Map()},member:{roles:{cache:new Map([['123456789012345678',{}]])}},reply:async p=>replies.push(p),followUp:async p=>replies.push(p),deferUpdate:async()=>{},editReply:async p=>replies.push(p),showModal:async p=>replies.push(p)};
 return {i,client,replies,store};
}
test('pink picker exposes all five farm choices; host avatar and exact emojis',()=>{
 const e=farmPicker(setup().i,0,now);
 assert.equal(e.embeds[0].data.color,FARM_PINK);
 const buttons=e.components.flatMap(row=>row.toJSON().components).filter(component=>component.type===2);
 assert.deepEqual(buttons.map(b=>b.custom_id.split(':').at(-1)),['222','213','336','HYBRID','OTHER']);
 assert.equal(buttons[0].emoji.id,'1582470358739587174');
 assert.equal(buttons[1].emoji.id,'1582470393304846357');
 assert.equal(buttons[2].emoji.id,'1582470319451541504');
 assert.equal(buttons[4].emoji.id,'1582470489362669699');
});
test('only original host can select and duplicate clicks cannot duplicate farms',async()=>{
 const outsider=setup('123456789012345683');
 await handleFarmType(outsider.i,outsider.client,[...args,'222']);
 assert.match(outsider.replies[0].content,/Only the host/);
 assert.equal(outsider.store.size,0);
 const {i,client,replies,store}=setup();
 await handleFarmType(i,client,[...args,'213']);
 const farm=[...store.values()][0][0];
 assert.equal(farm.type,'213'); assert.equal(farm.messageId,msg);
 assert.equal(farmDuration(farm),60);
 assert.equal(replies[0].embeds[0].data.image.url,'attachment://farm-banner.png');
 await handleFarmType(i,client,[...args,'213']);
 assert.match(replies[1].content,/already have/);
 assert.equal([...store.values()][0].length,1);
});
test('Other opens a modal and honors validated custom duration',async()=>{
 const {i,client,replies,store}=setup();
 await handleFarmType(i,client,[...args,'OTHER']);
 assert.match(replies[0].data.custom_id,/farm_otherduration/);
 i.fields={getTextInputValue:()=> '45'};
 await handleOtherDuration(i,client,args);
 assert.equal(farmDuration([...store.values()][0][0]),45);
 assert.equal(farmDuration('222'),30);assert.equal(farmDuration('HYBRID'),60);assert.equal(farmDuration('336'),60);
});
test('active listing retains banner, omits recruitment roster, and integrates animated progress',()=>{
 const e={left:'<a:left:1>',right:'<a:right:2>',fill:'<a:fill:3>',empty:'<a:empty:4>',bow:'<a:bow:5>'};
 const embed=farmEmbed(session,e,{listing:true}).toJSON();
 assert.equal(embed.color,FARM_PINK);assert.equal(embed.image.url,'attachment://farm-banner.png');
 assert.match(embed.description,/<a:bow:5>/);
 assert.equal(embed.fields.length,4);
 assert.equal(farmStartedEmbed(session).toJSON().image.url,FARM_STARTED_GIF);
 assert.equal(pinkProgress(50,e).match(/<a:fill:3>/g).length,4);
});
test('progress uploads real animated GIFs only once and then reuses them',async()=>{
 const list=new Map();let uploaded=0;
 const client={application:{emojis:{fetch:async()=>list,create:async({name,attachment})=>{
  const bytes=await readFile(attachment); assert.equal(bytes.subarray(0,6).toString(),'GIF89a');
  const emoji={id:String(++uploaded),name,animated:true};list.set(emoji.id,emoji);return emoji;
 }}}};
 const a=await ensurePinkProgress(client),b=await ensurePinkProgress(client);assert.deepEqual(a,b);assert.equal(uploaded,5);
});

const liveButtons=(await import('../src/interactions/buttons/farmButtons.js')).default;
const liveModals=(await import('../src/interactions/modals/farmRemoveAlts.js')).default;
const click=(name,i,c)=>liveButtons.find(b=>b.name===name).execute(i,c);
const submit=(name,i,c)=>liveModals.find(m=>m.name===name).execute(i,c,[msg]);
function liveSetup(){
 const ctx=setup();const {i,client,replies}=ctx;
 let announced=0;const channel={guildId:guild,messages:{fetch:async()=>({attachments:new Map(),edit:async p=>replies.push(p)})},send:async()=>({id:String(++announced)})};
 client.channels={fetch:async()=>channel};
 i.deferReply=async()=>{};return {...ctx,announced:()=>announced};
}
test('type selection posts live panel with Add Alt Accounts alongside original buttons',async()=>{
 const {i,client,replies,store}=liveSetup();
 await handleFarmType(i,client,[...args,'222']);
 assert.equal([...store.values()][0][0].altAccounts,0);
 const buttons=replies[0].components[0].toJSON().components;
 assert.deepEqual(buttons.map(b=>b.custom_id),['farm_join','farm_leave','farm_addalts','farm_removealts','farm_end']);
 await click('farm_addalts',i,client);
 assert.equal(replies[1].data.custom_id,'farm_addaltsmodal:'+msg);
 i.fields={getTextInputValue:()=> '4'};
 await submit('farm_addaltsmodal',i,client);
 const farm=[...store.values()][0][0];
 assert.equal(farm.altAccounts,4);assert.equal(farm.fullStartedAt,null);
 assert.match(replies.at(-1),/Added 4/);
 assert.match(replies.at(-2).embeds[0].data.fields.find(f=>f.name.includes('Capacity')).value,/5\/12/);
 i.fields={getTextInputValue:()=> '2'};await submit('farm_removealtsmodal',i,client);
 assert.equal([...store.values()][0][0].altAccounts,2);
});
test('only host can add, filling capacity starts once, and stale/overflow edits fail',async()=>{
 const {i,client,replies,store,announced}=liveSetup();
 await handleFarmType(i,client,[...args,'222']);
 const outsider={...i,user:{id:'123456789012345683'}};
 await click('farm_addalts',outsider,client);
 assert.match(replies.at(-1).content,/Only the host/);
 outsider.fields={getTextInputValue:()=> '3'};await submit('farm_addaltsmodal',outsider,client);
 assert.match(replies.at(-1),/Only the active farm host/);
 i.fields={getTextInputValue:()=> '6'}; await Promise.all([submit('farm_addaltsmodal',i,client),submit('farm_addaltsmodal',i,client)]);
 assert.equal([...store.values()][0][0].altAccounts,6);
 assert.match(replies.at(-1),/Only 5 open/);
 i.fields={getTextInputValue:()=> '5'};await submit('farm_addaltsmodal',i,client);
 assert.ok([...store.values()][0][0].fullStartedAt);assert.equal(announced(),1);
 await submit('farm_addaltsmodal',i,client);assert.match(replies.at(-1),/full/);assert.equal(announced(),1);
 await liveModals.find(m=>m.name==='farm_addaltsmodal').execute(i,client,['wrong']);
 assert.match(replies.at(-1).content,/live farm panel/);
});

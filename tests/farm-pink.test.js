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
 assert.equal(store.size,0);
 const confirmArgs=[...args,'213','0'];
 await handleFarmConfirm(i,client,confirmArgs);
 const farm=[...store.values()][0][0];
 assert.equal(farm.type,'213'); assert.equal(farm.messageId,msg);
 assert.equal(farmDuration(farm),60);
 assert.equal(replies[1].embeds[0].data.image.url,'attachment://farm-banner.png');
 await handleFarmConfirm(i,client,confirmArgs);
 assert.match(replies[2].content,/already have/);
 assert.equal([...store.values()][0].length,1);
});
test('Other opens a modal and honors validated custom duration',async()=>{
 const {i,client,replies,store}=setup();
 await handleFarmType(i,client,[...args,'OTHER']);
 assert.match(replies[0].data.custom_id,/farm_otherduration/);
 i.fields={getTextInputValue:()=> '45'};
 await handleOtherDuration(i,client,args);
 assert.equal(store.size,0);
 await handleFarmConfirm(i,client,[...args,'OTHER','45']);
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

test('type selection precedes alt button; modal count is carried to recruitment',async()=>{
 const {i,client,replies,store}=setup();
 const picker=farmPicker(i,2,now);
 assert.ok(picker.components.flatMap(row=>row.toJSON().components).every(c=>c.type===2&&c.custom_id.startsWith('farm_picktype:')));
 await handleFarmType(i,client,[owner,String(now),'2','222']);
 assert.equal(store.size,0);
 const [edit,start]=replies[0].components[0].toJSON().components;
 assert.equal(edit.label,'Add Alt Accounts');assert.equal(start.label,'Start Farm');
 assert.match(replies[0].embeds[0].data.description,/Alt accounts:\*\* 2/);
 await handleFarmAltEdit(i,client,edit.custom_id.split(':').slice(1));
 const modal=replies[1].toJSON();assert.match(modal.custom_id,/farm_altmodal:/);
 i.fields={getTextInputValue:()=> '4'};
 await handleFarmAltModal(i,client,modal.custom_id.split(':').slice(1));
 const updated=replies[2].components[0].toJSON().components[1];
 assert.equal(updated.custom_id,'farm_confirm:'+owner+':'+now+':4:222:0');
 assert.equal(store.size,0);
 await handleFarmConfirm(i,client,updated.custom_id.split(':').slice(1));
 const farm=[...store.values()][0][0];assert.equal(farm.altAccounts,4);assert.equal(farm.players.length,0);
});
test('invalid, expired or foreign alt edit and confirmation cannot create or alter farms',async()=>{
 for(const [user,issued,value] of [[owner,now,'12'],[owner,now,'-1'],[owner,now-901000,'2'],['123456789012345683',now,'2']]){
  const {i,client,replies,store}=setup(user);i.fields={getTextInputValue:()=>value};
  await handleFarmAltModal(i,client,[owner,String(issued),'0','222','0']);
  assert.match(replies[0].content,/Only the host|whole number/);assert.equal(store.size,0);
 }
 const {i,client,replies,store}=setup();
 await handleFarmConfirm(i,client,[...args,'222','0']);
 i.fields={getTextInputValue:()=> '4'};await handleFarmAltModal(i,client,[...args,'222','0']);
 assert.match(replies[1].content,/already have/);assert.equal([...store.values()][0][0].altAccounts,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits, ChannelType } from 'discord.js';
import { ANTI_RAID_GUILD,BLOCKED_WORDS,findBlockedWord,handleAntiRaid,classifySpam,timeoutMinutes,getRaidLocks,unlockRaidChannel,updateAntiRaidConfig } from '../src/services/moderation/antiRaid.js';
const now=Date.now(),guildId=ANTI_RAID_GUILD;
function setup(){
 const db=new Map(),deleted=[],timeouts=[],logs=[],edits=[],overwrites=new Map();
 const client={db:{isAvailable:()=>true,get:async(k,d)=>structuredClone(db.get(k)??d),set:async(k,v)=>db.set(k,structuredClone(v))}};
 const everyone={id:guildId};const guild={id:guildId,ownerId:'owner',roles:{everyone},members:{me:{permissions:{has:()=>true}}},channels:{fetch:async id=>id==='private'?logChannel:null}};
 const logChannel={guildId,isSendable:()=>true,permissionsFor:()=>({has:()=>false}),send:async p=>logs.push(p)};
 const channel={id:'raid-channel',guildId,type:ChannelType.GuildText,permissionsFor:()=>({has:()=>true}),permissionOverwrites:{cache:overwrites,edit:async(r,opts)=>{edits.push(opts.SendMessages);overwrites.set(r.id,{allow:{has:()=>opts.SendMessages===true},deny:{has:()=>opts.SendMessages===false}});}}};
 let seq=0;
 function msg(userId,content='spam',opts={}){
  const member={id:userId,guild,roles:{cache:new Map()},permissions:{has:()=>false},moderatable:true,timeout:async(m,reason)=>timeouts.push({userId,m,reason}),...opts.member};
  const id='msg-'+(++seq);
  return {id,guild,author:{id:userId,bot:!!opts.bot},member,content,channel,channelId:opts.channelId||channel.id,mentions:{users:{size:opts.mentions||0},roles:{size:0},everyone:!!opts.everyone},deletable:true,delete:async()=>deleted.push(id)};
 }
 return {client,guild,channel,msg,deleted,timeouts,logs,edits};
}
test('thresholds and escalation',()=>{
 const entries=Array.from({length:5},(_,i)=>({at:now+i*100,channelId:'a',text:'different'+i,mentions:0}));
 assert.equal(classifySpam(entries.slice(0,4),now+400),null);
 assert.equal(classifySpam(entries,now+400).minutes,10);
 assert.equal(classifySpam(entries.map((e,i)=>({...e,channelId:i%2?'a':'b'})),now+400).minutes,60);
 assert.equal(classifySpam([{at:now,channelId:'a',text:'x',mentions:5}],now).minutes,30);
 assert.equal(classifySpam(entries.slice(0,3).map(e=>({...e,text:'same'})),now+400).minutes,10);
 assert.equal(timeoutMinutes(10,2),20);assert.equal(timeoutMinutes(60,9),1440);
});
test('three distinct offenders trigger a single lockdown; spam is deleted, timeouts and private logs generated, original restored',async()=>{
 const x=setup(),{client,guild,channel,msg,deleted,timeouts,logs,edits}=x;
 await updateAntiRaidConfig(client,guildId,cfg=>({...cfg,logChannelId:'private'}));
 for(let n=0;n<3;n++){
  const user='raider-'+n;
  for(let j=0;j<3;j++)await handleAntiRaid(msg(user),client,{now:now+n*1000+j*10});
 }
 assert.equal(deleted.length,9);assert.equal(timeouts.length,3);assert.ok(timeouts.every(t=>t.m===600000));
 assert.equal(logs.length,3);assert.deepEqual(edits,[false]);
 assert.equal((await getRaidLocks(client,guildId))[channel.id].previous,null);
 assert.equal(await unlockRaidChannel(client,guild,channel),true);
 assert.deepEqual(edits,[false,null]);assert.deepEqual(await getRaidLocks(client,guildId),{});
});
test('staff, bots, exempt channels and ordinary single messages are not punished; concurrent spam punished once',async()=>{
 const {client,msg,deleted,timeouts}=setup();
 await updateAntiRaidConfig(client,guildId,cfg=>({...cfg,exemptChannels:['approved'],logChannelId:null}));
 for(let j=0;j<6;j++){
  await handleAntiRaid(msg('staff','same',{member:{permissions:{has:p=>p===PermissionFlagsBits.ManageMessages}}}),client,{now:now+j});
  await handleAntiRaid(msg('bot','same',{bot:true}),client,{now:now+j});
  await handleAntiRaid(msg('approved','same',{channelId:'approved'}),client,{now:now+j});
 }
 await handleAntiRaid(msg('normal','hello'),client,{now});
 assert.equal(timeouts.length,0);assert.equal(deleted.length,0);
 await Promise.all(Array.from({length:8},(_,i)=>handleAntiRaid(msg('concurrent','same'),client,{now:now+30000+i})));
 assert.equal(timeouts.length,1);assert.equal(deleted.length,8);
});
test('existing locks are not claimed; unlock fails safely for untracked channels',async()=>{
 const {client,guild,channel,edits}=setup();
 channel.permissionOverwrites.cache.set(guildId,{deny:{has:()=>true},allow:{has:()=>false}});
 const {lockRaidChannel}=await import('../src/services/moderation/antiRaid.js');
 assert.equal(await lockRaidChannel(client,guild,channel),false);
 assert.equal(await unlockRaidChannel(client,guild,channel),false);assert.deepEqual(edits,[]);
});
test('new strike escalates and does not shorten existing moderation timeout',async()=>{
 const {client,msg,timeouts}=setup();
 await updateAntiRaidConfig(client,guildId,cfg=>({...cfg,exemptChannels:[]}));
 for(let j=0;j<3;j++)await handleAntiRaid(msg('repeat'),client,{now:now+60000+j});
 for(let j=0;j<3;j++)await handleAntiRaid(msg('repeat'),client,{now:now+700000+j});
 assert.deepEqual(timeouts.map(t=>t.m),[600000,1200000]);
 await handleAntiRaid(msg('already','ping',{mentions:6,member:{communicationDisabledUntilTimestamp:now+10000000}}),client,{now:now+900000});
 assert.equal(timeouts.length,2);
});

test('blocked words match case-insensitively and with punctuation without matching substrings',()=>{
 for(const word of BLOCKED_WORDS){
  assert.equal(findBlockedWord(word),word);
  assert.equal(findBlockedWord('**'+word.toUpperCase()+'!**'),word);
  assert.equal(findBlockedWord('_'+word+'_'),word);
 }
 for(const text of ['braid','raiding','grape','nukes','scrape','trpe','préraid','raidé','raid123','normal message','']){
  assert.equal(findBlockedWord(text),null,text);
 }
});
test('one blocked word triggers message deletion, immediate timeout and private audit without lockdown',async()=>{
 const {client,msg,deleted,timeouts,logs,edits}=setup();
 await updateAntiRaidConfig(client,guildId,cfg=>({...cfg,exemptChannels:[],logChannelId:'private'}));
 for(let i=0;i<BLOCKED_WORDS.length;i++){
  assert.equal(await handleAntiRaid(msg('keyword-'+i,'please '+BLOCKED_WORDS[i].toUpperCase()+'!'),client,{now:now+1000000+i}),true);
 }
 assert.equal(timeouts.length,7);
 assert.ok(timeouts.every(t=>t.m===600000&&t.reason.includes('Blocked word:')));
 assert.equal(logs.length,7);
 assert.ok(logs.every(log=>log.content.includes('deleted: 1')));
 assert.equal(deleted.length,7);
 assert.deepEqual(edits,[]);
});
test('keyword filter preserves exemptions, guild scope, hierarchy and existing longer timeouts',async()=>{
 const {client,msg,timeouts,deleted}=setup();
 await updateAntiRaidConfig(client,guildId,cfg=>({...cfg,exemptChannels:['safe'],exemptRoles:['trusted'],logChannelId:null}));
 assert.equal(await handleAntiRaid(msg('kw-staff','raid',{member:{permissions:{has:p=>p===PermissionFlagsBits.ManageMessages}}}),client,{now:now+1100000}),false);
 assert.equal(await handleAntiRaid(msg('kw-bot','raid',{bot:true}),client,{now:now+1100000}),false);
 assert.equal(await handleAntiRaid(msg('kw-approved','raid',{channelId:'safe'}),client,{now:now+1100000}),false);
 assert.equal(await handleAntiRaid(msg('kw-exempt','raid',{member:{roles:{cache:new Map([['trusted',{}]])}}}),client,{now:now+1100000}),false);
 assert.equal(await handleAntiRaid({...msg('kw-other','raid'),guild:{id:'other'}},client,{now:now+1100000}),false);
 assert.equal(await handleAntiRaid({...msg('kw-dm','raid'),guild:null},client,{now:now+1100000}),false);
 assert.equal(await handleAntiRaid({...msg('kw-webhook','raid'),webhookId:'hook'},client,{now:now+1100000}),false);
 assert.equal(await handleAntiRaid(msg('kw-normal','I like grapes and braiding'),client,{now:now+1100000}),false);
 await handleAntiRaid(msg('kw-hierarchy','raid',{member:{moderatable:false}}),client,{now:now+1100000});
 await handleAntiRaid(msg('kw-already','raid',{member:{communicationDisabledUntilTimestamp:now+11000000}}),client,{now:now+1100000});
 assert.equal(timeouts.length,0);
 assert.equal(deleted.length,2);
 await updateAntiRaidConfig(client,guildId,cfg=>({...cfg,enabled:false}));
 assert.equal(await handleAntiRaid(msg('kw-disabled','raid'),client,{now:now+1100001}),false);
 assert.equal(timeouts.length,0);
});
test('keyword strikes escalate, concurrent messages do not cause duplicate timeouts, and spam keeps its stronger penalty',async()=>{
 const {client,msg,timeouts,deleted}=setup();
 await updateAntiRaidConfig(client,guildId,cfg=>({...cfg,enabled:true,exemptChannels:[],exemptRoles:[],logChannelId:null}));
 await Promise.all([handleAntiRaid(msg('kw-concurrent','NUKE'),client,{now:now+1200000}),handleAntiRaid(msg('kw-concurrent','raid'),client,{now:now+1200001})]);
 assert.equal(timeouts.length,1);
 assert.equal(deleted.length,2);
 await handleAntiRaid(msg('kw-concurrent','r@pe'),client,{now:now+1900000});
 assert.deepEqual(timeouts.map(t=>t.m),[600000,1200000]);
 await handleAntiRaid(msg('kw-spam','raid',{mentions:6}),client,{now:now+1900001});
 assert.equal(timeouts.at(-1).m,1800000);
 assert.equal(deleted.length,4);
});

test('concurrent ordinary messages remain intact, and a failed deletion does not prevent a timeout',async()=>{
 const {client,msg,timeouts,deleted}=setup();
 await updateAntiRaidConfig(client,guildId,cfg=>({...cfg,enabled:true,exemptChannels:[],exemptRoles:[],logChannelId:null}));
 const bad=msg('kw-delete-race','raid'),ordinary=msg('kw-delete-race','hello');
 await Promise.all([handleAntiRaid(bad,client,{now:now+2200000}),handleAntiRaid(ordinary,client,{now:now+2200001})]);
 assert.deepEqual(deleted,[bad.id]);
 assert.equal(timeouts.length,1);
 const denied={...msg('kw-no-delete','nuke'),delete:async()=>{throw Error('Missing permissions');}};
 await handleAntiRaid(denied,client,{now:now+2200002});
 assert.equal(timeouts.length,2);
 assert.deepEqual(deleted,[bad.id]);
});

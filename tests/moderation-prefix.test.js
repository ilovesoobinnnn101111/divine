import test from 'node:test';
import assert from 'node:assert/strict';
import { PermissionFlagsBits } from 'discord.js';
import { parseModerationShortcut, parseModerationUserId, parseTimeoutMinutes, resolveModerationTarget } from '../src/services/moderation/moderationInput.js';
import { BAN_DELETE_SECONDS, buildBanNotice } from '../src/services/moderation/banNotice.js';
import { ModerationService } from '../src/services/moderation/moderationService.js';
import { createMockInteraction, resolvePrefixAccessKey, supportsPrefixExecution } from '../src/utils/messageAdapter.js';
import { memberMeetsCommandPermissions, getCommandDefaultPermissions } from '../src/utils/permissionGuard.js';
import { getPrefixRestriction } from '../src/config/commands/prefixRestrictions.js';
import { resolveSubcommandAlias } from '../src/config/commands/commandAliases.js';
import ban from '../src/commands/Moderation/ban.js';
import warn from '../src/commands/Moderation/warn.js';
import kick from '../src/commands/Moderation/kick.js';
import timeout from '../src/commands/Moderation/timeout.js';

const uid='123456789012345678', mid='234567890123456789', bid='345678901234567890';

test('dot shortcuts preserve full reasons and target mentions even with another guild prefix',()=>{
 for (const command of ['ban','warn','kick']) {
  assert.deepEqual(parseModerationShortcut('.'+command+' <@'+uid+'> repeated harassment in chat','!'),{commandName:command,args:['<@'+uid+'>','repeated harassment in chat'],prefix:'.'});
 }
 assert.deepEqual(parseModerationShortcut('.timeout '+uid+' 1h "repeated spam in chat"','!').args,[uid,'1h','repeated spam in chat']);
 assert.deepEqual(parseModerationShortcut('.ban preview','!').args,['preview']);
 assert.equal(parseModerationShortcut('.bananas '+uid,'!'),null);
 assert.equal(parseModerationShortcut('.p song','!'),null);
 assert.equal(parseModerationShortcut('!ban '+uid,'!').commandName,'ban');
 assert.equal(parseModerationUserId('<@!'+uid+'>'),uid);
 assert.equal(parseModerationUserId(uid),uid);
 for(const bad of ['<@&'+uid+'>','@everyone','123','username',uid+'junk']) assert.throws(()=>parseModerationUserId(bad));
});

test('timeout input uses exact positive minutes or m/h/d/w units with the Discord limit',()=>{
 for(const [value,expected] of [['10',10],['10m',10],['1h',60],['1d',1440],['1w',10080],['28d',40320]]) assert.equal(parseTimeoutMinutes(value),expected);
 for(const bad of ['0','-1','1.5h','10junk','29d','100w','']) assert.throws(()=>parseTimeoutMinutes(bad));
});

test('all four commands preserve their permission requirements and existing access keys',()=>{
 const commands={ban,warn,kick,timeout};
 const ordinary={id:'ordinary',guild:{id:'guild',ownerId:'owner'},permissions:{has:()=>false},roles:{cache:new Map()}};
 for(const [name,command] of Object.entries(commands)){
  const input='.'+name+' '+uid+(name==='timeout'?' 10m':'')+' full reason';
  const {args}=parseModerationShortcut(input,'!');
  assert.equal(supportsPrefixExecution(command),true);
  assert.equal(getPrefixRestriction(command,args,resolveSubcommandAlias).blocked,false);
  assert.equal(resolvePrefixAccessKey(command.data,args),name);
  const expected={ban:PermissionFlagsBits.BanMembers,kick:PermissionFlagsBits.KickMembers,warn:PermissionFlagsBits.ModerateMembers,timeout:PermissionFlagsBits.ModerateMembers}[name];
  assert.equal(getCommandDefaultPermissions(command.data),expected);
  assert.equal(memberMeetsCommandPermissions(ordinary,expected,{commandCategory:'moderation'}),false);
 }
});

function setup({dmFails=false,banFails=false,lookupFails=false,higherRole=false,bannable=true}={}){
 const calls=[],replies=[];
 const guild={id:'test-guild',name:'Divine Test',ownerId:'owner',client:{}};
 const user={id:uid,tag:'Target',bot:false,send:async payload=>{calls.push(['dm',payload]);if(dmFails)throw new Error('DMs closed');}};
 const moderator={id:mid,user:{id:mid,tag:'Staff'},guild,roles:{highest:{position:10,name:'Staff'},cache:new Map()},permissions:{has:()=>true}};
 const member={id:uid,user,guild,bannable,kickable:true,moderatable:true,roles:{highest:{position:higherRole?20:1,name:'Member'}}};
 guild.members={me:{id:bid,permissions:{has:()=>true},roles:{highest:{position:30,name:'Divine'}}},cache:new Map(),fetch:async id=>{if(lookupFails)throw new Error('network failure');if(id===uid)return member;throw Object.assign(new Error('Unknown member'),{code:10007});},ban:async(id,options)=>{calls.push(['ban',id,options]);if(banFails)throw new Error('ban failed');}};
 const client={user:{id:bid},users:{fetch:async()=>user}};
 const message={author:moderator.user,member:moderator,guild,channel:{id:'channel',send:async payload=>{replies.push(payload);return {id:'reply',edit:async()=>{}};}},client,id:'msg',createdTimestamp:Date.now(),createdAt:new Date()};
 const logAction=async data=>{calls.push(['log',data.event]);return 123;};
 return {calls,replies,guild,user,moderator,member,client,message,logAction};
}

test('preview delivers the exact white notice to staff without DM or ban',async()=>{
 const f=setup();
 const parsed=parseModerationShortcut('.ban preview repeated harassment','!');
 const interaction=createMockInteraction(f.message,ban.data,parsed.args);
 await ban.execute(interaction,null,f.client);
 assert.equal(f.calls.length,0);
 const embed=f.replies[0].embeds[0].toJSON();
 assert.deepEqual(embed,buildBanNotice(f.guild.name,'repeated harassment').toJSON());
 assert.equal(embed.color,0xFFFFFF);
 assert.match(embed.description,/previous 7 days/);
});

test('prefix targets resolve a fetched user even when the member is not cached',async()=>{
 const f=setup();
 const parsed=parseModerationShortcut('.kick <@'+uid+'> full reason','!');
 const i=createMockInteraction(f.message,kick.data,parsed.args);
 const result=await resolveModerationTarget(i,f.client);
 assert.equal(result.member,f.member);
 assert.equal(result.user,f.user);
 assert.equal(i.options.getString('reason'),'full reason');
});

test('ban sends the previewed DM first, requests seven-day message deletion, and logs the outcome',async()=>{
 const f=setup();
 const result=await ModerationService.banUser({guild:f.guild,user:f.user,moderator:f.moderator,reason:'Repeated harassment',logAction:f.logAction});
 assert.equal(result.dmDelivered,true);
 assert.equal(result.deleteDays,7);
 assert.equal(result.caseId,123);
 assert.deepEqual(f.calls.map(x=>x[0]),['dm','ban','log']);
 assert.deepEqual(f.calls[0][1].embeds[0].toJSON(),buildBanNotice(f.guild.name,'Repeated harassment').toJSON());
 assert.equal(f.calls[1][2].deleteMessageSeconds,BAN_DELETE_SECONDS);
 assert.equal(f.calls[1][2].reason,'Repeated harassment');
 assert.equal(f.calls[2][1].metadata.dmDelivered,true);
});

test('closed DMs do not prevent a ban or message cleanup; failed ban sends a correction',async()=>{
 const closed=setup({dmFails:true});
 const result=await ModerationService.banUser({guild:closed.guild,user:closed.user,moderator:closed.moderator,logAction:closed.logAction});
 assert.equal(result.dmDelivered,false);
 assert.equal(closed.calls.find(x=>x[0]==='ban')[2].deleteMessageSeconds,604800);
 const failed=setup({banFails:true});
 await assert.rejects(ModerationService.banUser({guild:failed.guild,user:failed.user,moderator:failed.moderator,logAction:failed.logAction}),/ban failed/);
 assert.deepEqual(failed.calls.map(x=>x[0]),['dm','ban','dm']);
 assert.match(failed.calls[2][1].content,/Correction/);
});

test('ban fails safely before DM or deletion when member lookup or hierarchy checks fail',async()=>{
 for(const opts of [{lookupFails:true},{higherRole:true},{bannable:false}]){
  const f=setup(opts);
  await assert.rejects(ModerationService.banUser({guild:f.guild,user:f.user,moderator:f.moderator,logAction:f.logAction}));
  assert.equal(f.calls.length,0);
 }
});

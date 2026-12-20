import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { hasUniversalCommandAccess } from '../farm/config.js';
import { withRecordLock } from '../farm/records.js';

export const ANTI_RAID_GUILD='1571956072351014954';
const MIN=60000, DAY=24*60*MIN, WINDOW=5000, RAID_WINDOW=15000;
const buckets=new Map(), raidHits=new Map(), configCache=new Map();
const ids=value=>String(value||'').split(',').map(v=>v.trim()).filter(Boolean);
const key=(guild,kind)=>'antiRaid:v1:'+guild+':'+kind;
const defaults=()=>({enabled:true,logChannelId:null,exemptChannels:[],exemptRoles:[]});
const has=(member,permission)=>Boolean(member?.permissions?.has(permission));
let nextSweep=0;
function sweep(now){
 if(now<nextSweep)return;
 nextSweep=now+60000;
 for(const [k,b] of buckets)if(now-b.last>60000&&!b.busy)buckets.delete(k);
 for(const [k,hits] of raidHits)if(!hits.some(h=>now-h.at<=RAID_WINDOW))raidHits.delete(k);
}
export async function getAntiRaidConfig(client,guildId){
 const cached=configCache.get(guildId);
 if(cached&&cached.until>Date.now())return cached.value;
 const raw=await client.db.get(key(guildId,'config'),null);
 const value={...defaults(),...(raw||{})};
 configCache.set(guildId,{value,until:Date.now()+30000});
 return value;
}
export async function updateAntiRaidConfig(client,guildId,mutator){
 if(!client.db?.isAvailable?.())throw Error('Database unavailable');
 return withRecordLock(client,guildId,'antiRaidConfig',async()=>{
  const current={...defaults(),...(await client.db.get(key(guildId,'config'),null)||{})};
  const value=mutator(current);
  await client.db.set(key(guildId,'config'),value);
  configCache.set(guildId,{value,until:Date.now()+30000});return value;
 });
}
export function isExemptMessage(message,cfg){
 if(!message.guild||!message.member||message.author?.bot||message.webhookId||message.system)return true;
 if(message.guild.id!==ANTI_RAID_GUILD)return true;
 const member=message.member;
 if(member.id===message.guild.ownerId||hasUniversalCommandAccess(member,message.guild.id)||
  has(member,PermissionFlagsBits.Administrator)||has(member,PermissionFlagsBits.ModerateMembers)||has(member,PermissionFlagsBits.ManageMessages)||has(member,PermissionFlagsBits.ManageGuild))return true;
 const roles=[...(cfg.exemptRoles||[]),...ids(process.env.ANTI_RAID_EXEMPT_ROLE_IDS)];
 if(roles.some(id=>member.roles?.cache?.has(id)))return true;
 const channels=[...(cfg.exemptChannels||[]),...ids(process.env.ANTI_RAID_EXEMPT_CHANNEL_IDS),cfg.logChannelId].filter(Boolean);
 return channels.includes(message.channelId)||channels.includes(message.channel?.parentId);
}
export const BLOCKED_WORDS=Object.freeze(['nuke','raid','rape','r4pe','r2pe','rpe','r@pe']);
const blockedWordPattern=new RegExp('(?:^|[^\\p{L}\\p{N}\\p{M}])('+BLOCKED_WORDS.join('|')+')(?=$|[^\\p{L}\\p{N}\\p{M}])','iu');
export function findBlockedWord(content){
 return String(content||'').match(blockedWordPattern)?.[1].toLowerCase()||null;
}
export function classifySpam(entries,now){
 const recent=entries.filter(e=>now-e.at<=WINDOW),last=recent.at(-1);
 if(!last)return null;
 if(last.mentions>=5||last.everyone)return {reason:'Mass mentions',minutes:30,entries:[last]};
 if(recent.length>=5&&new Set(recent.map(e=>e.channelId)).size>=2)return {reason:'Cross-channel spam',minutes:60,entries:recent};
 const duplicate=last.text?recent.filter(e=>e.text===last.text):[];
 if(duplicate.length>=3)return {reason:'Repeated identical messages',minutes:10,entries:duplicate};
 const burst=recent.filter(e=>now-e.at<=3000&&e.channelId===last.channelId);
 if(burst.length>=5)return {reason:'Rapid message spam',minutes:10,entries:burst};
 return null;
}
export const timeoutMinutes=(base,strikes)=>Math.min(1440,base*2**Math.min(8,Math.max(0,strikes-1)));
async function strike(client,guildId,userId,now){
 return withRecordLock(client,guildId,'antiRaidStrike:'+userId,async()=>{
  const k=key(guildId,'strike:'+userId),previous=await client.db.get(k,null);
  const count=previous&&now-previous.at<DAY?Math.min(9,(previous.count||0)+1):1;
  await client.db.set(k,{count,at:now});return count;
 });
}
async function deleteMessage(msg){
 if(msg.deletable===false)return false;
 try{await msg.delete();return true;}catch{return false;}
}
export function privateLogChannel(channel,guild){
 return Boolean(channel?.guildId===guild.id&&channel.isSendable?.()&&channel.permissionsFor?.(guild.roles.everyone)?.has(PermissionFlagsBits.ViewChannel)===false);
}
async function audit(client,guild,cfg,incident,auditChannelId){
 console.info('[antiRaid]',JSON.stringify({guildId:guild.id,...incident}));
 try{
  const id=cfg.logChannelId||await auditChannelId?.();
  if(!id)return;
  const channel=await guild.channels.fetch(id).catch(()=>null);
  if(!privateLogChannel(channel,guild))return;
  const content=['**Divine Anti-Raid**',...Object.entries(incident).map(([k,v])=>k+': '+String(v))].join('\n').slice(0,1900);
  await channel.send({content,allowedMentions:{parse:[]}});
 }catch(error){console.warn('[antiRaid] log delivery failed',error.message);}
}
const overwriteState=(channel,guild)=>{const o=channel.permissionOverwrites.cache.get(guild.roles.everyone.id);return o?.deny.has(PermissionFlagsBits.SendMessages)?false:o?.allow.has(PermissionFlagsBits.SendMessages)?true:null;};
export async function getRaidLocks(client,guildId){return (await client.db.get(key(guildId,'locks'),{}))||{};}
export async function lockRaidChannel(client,guild,channel){
 if(!client.db?.isAvailable?.()||![ChannelType.GuildText,ChannelType.GuildAnnouncement].includes(channel.type)||!channel.permissionsFor?.(guild.members.me)?.has(PermissionFlagsBits.ManageRoles))return false;
 return withRecordLock(client,guild.id,'antiRaidLocks',async()=>{
  const locks=await getRaidLocks(client,guild.id);
  if(locks[channel.id]||overwriteState(channel,guild)===false)return false;
  // Save original state before touching Discord so a restart cannot lose it.
  locks[channel.id]={previous:overwriteState(channel,guild),at:Date.now()};
  await client.db.set(key(guild.id,'locks'),locks);
  try{await channel.permissionOverwrites.edit(guild.roles.everyone,{SendMessages:false},{reason:'Divine: multiple confirmed spam violations'});return true;}
  catch(error){console.warn('[antiRaid] lockdown failed',error.message);return false;}
 });
}
export async function unlockRaidChannel(client,guild,channel){
 if(!client.db?.isAvailable?.())throw Error('Database unavailable');
 return withRecordLock(client,guild.id,'antiRaidLocks',async()=>{
  const locks=await getRaidLocks(client,guild.id),saved=locks[channel.id];
  if(!saved)return false;
  // If staff already changed the deny, do not overwrite their decision.
  if(overwriteState(channel,guild)===false)await channel.permissionOverwrites.edit(guild.roles.everyone,{SendMessages:saved.previous},{reason:'Divine: staff ended raid lockdown'});
  delete locks[channel.id];await client.db.set(key(guild.id,'locks'),locks);return true;
 });
}
export async function handleAntiRaid(message,client,{now=Date.now(),auditChannelId}={}){
 if(message.guild?.id!==ANTI_RAID_GUILD||message.author?.bot||!client.db?.isAvailable?.())return false;
 const cfg=await getAntiRaidConfig(client,message.guild.id);
 if(!cfg.enabled||isExemptMessage(message,cfg))return false;
 sweep(now);
 const guild=message.guild,userId=message.author.id,bucketKey=guild.id+':'+userId;
 const bucket=buckets.get(bucketKey)||{entries:[],busy:false,last:now,blockedUntil:0};
 buckets.set(bucketKey,bucket);bucket.last=now;
 const blockedWord=findBlockedWord(message.content);
 if(bucket.busy||now<bucket.blockedUntil){
  if(blockedWord||bucket.busyDeletes||now<bucket.blockedUntil)await deleteMessage(message);
  return true;
 }
 const entry={message,at:now,channelId:message.channelId,text:String(message.content||'').trim().replace(/\s+/g,' ').toLowerCase(),mentions:(message.mentions?.users?.size||0)+(message.mentions?.roles?.size||0),everyone:message.mentions?.everyone===true};
 bucket.entries=bucket.entries.filter(e=>now-e.at<=WINDOW);
 if(bucket.entries.some(e=>e.message.id===message.id))return false;
 bucket.entries.push(entry);
 const spam=classifySpam(bucket.entries,now);
 if(!spam&&!blockedWord)return false;
 // Keep keyword-only incidents separate from confirmed spam so they cannot
 // trigger a channel lockdown or delete other members' messages.
 const violation=spam||{reason:'Blocked word: '+blockedWord,minutes:10,entries:[entry]};
 bucket.busy=true;bucket.busyDeletes=Boolean(spam);
 if(spam)bucket.entries=[];
 try{
  let count=1;try{count=await strike(client,guild.id,userId,now);}catch(error){console.warn('[antiRaid] escalation unavailable',error.message);}
  const duration=timeoutMinutes(violation.minutes,count);
  let deleted=0;
  for(const e of violation.entries)if(await deleteMessage(e.message))deleted++;
  let timedOut=false;
  if(message.member.moderatable&&has(guild.members.me,PermissionFlagsBits.ModerateMembers)){
   try{
    // Never shorten an existing timeout.
    if((message.member.communicationDisabledUntilTimestamp||0)<now+duration*MIN)
     await message.member.timeout(duration*MIN,'Divine anti-raid: '+violation.reason);
    timedOut=true;
   }catch(error){console.warn('[antiRaid] timeout failed',error.message);}
  }
  let lockdown=false;
  if(spam){
   bucket.blockedUntil=now+15000;
   const raidKey=guild.id+':'+message.channelId;
   const hits=(raidHits.get(raidKey)||[]).filter(h=>now-h.at<=RAID_WINDOW&&h.userId!==userId);
   hits.push({userId,at:now});raidHits.set(raidKey,hits);
   if(hits.length>=3){try{lockdown=await lockRaidChannel(client,guild,message.channel);}catch(error){console.warn('[antiRaid] lockdown error',error.message);}}
  }
  await audit(client,guild,cfg,{userId,channelId:message.channelId,reason:violation.reason,deleted,detected:violation.entries.length,timeout:timedOut?duration+' minutes':'Not applied (check permissions/hierarchy)',strike:count,lockdown,messageIds:violation.entries.map(e=>e.message.id).join(', ')},auditChannelId);
  return true;
 }finally{bucket.busy=false;bucket.busyDeletes=false;}
}

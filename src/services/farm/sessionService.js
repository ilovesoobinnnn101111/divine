import { fileURLToPath } from 'node:url';
import { postReviewPanel } from './reviews.js';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { farmConfig, memberHasFarmCommandRole } from './config.js';
import { ensurePinkProgress, pinkProgress } from './pinkProgress.js';
import { appendRecord, withRecordLock } from './records.js';

export const FARM_PINK=0xF7C9DD;
export const FARM_FLOWER='<:pink_flower:1582469744265658591>';
export const FARM_SPARKLE='<a:aaa_004pink:1582469937505501194>';
export const FARM_STARTED_GIF='https://i.pinimg.com/originals/37/c2/70/37c2709d13d637e177e7bea5571d0a05.gif';
export const farmTypeLabel=type=>({'222':'2-2-2 QP','213':'2-1-3 QP','336':'3-3-6 Arcade','HYBRID':'Hybrid','REGULAR':'Regular','OTHER':'Other'}[type]||String(type));
const FARM_BANNER_NAME = 'farm-banner.png';
const FARM_BANNER_PATH = fileURLToPath(new URL('./assets/farm-banner.png', import.meta.url));

// The original banner ships with the bot; preserve its Discord attachment on
// each edit and upload it only if missing (including old active sessions).
export function farmBannerPayload(message) {
 const existing = [...(message?.attachments?.values?.() || [])];
 const keep = message ? { attachments: existing.map(attachment => ({ id: attachment.id })) } : {};
 if (existing.some(attachment => attachment.name === FARM_BANNER_NAME)) return keep;
 return { ...keep, files: [{ attachment: FARM_BANNER_PATH, name: FARM_BANNER_NAME }] };
}

const key = guildId => `${farmConfig.databasePrefix}${guildId}:active`;

export function canHost(member) {
  return memberHasFarmCommandRole(member, [...farmConfig.roles.host, ...farmConfig.roles.manager]);
}

export async function getActiveFarms(client,guildId){
 const value=await client.db.get(key(guildId),null);
 return Array.isArray(value)?value:value?[value]:[];
}
export async function getActiveFarm(client,guildId,selector){
 const rows=await getActiveFarms(client,guildId);
 return selector?rows.find(s=>s.messageId===selector||s.hostId===selector):rows[0];
}
export async function saveActiveFarm(client,guildId,session){
 if(!client.db?.isAvailable?.())throw Error('Database unavailable');
 if(!session)throw Error('Session required');
 await withRecordLock(client,guildId,'activeStorage',async()=>{
 const rows=await getActiveFarms(client,guildId);
 const i=rows.findIndex(s=>s.messageId===session.messageId);
 if(i>=0)rows[i]={...rows[i],...session,startAnnouncementId:rows[i].startAnnouncementId||session.startAnnouncementId,listingId:rows[i].listingId||session.listingId};
 else {if(rows.some(s=>s.hostId===session.hostId))throw Error('Host already has an active farm');rows.push(session);}
 await client.db.set(key(guildId),rows);
 });
}
// Atomically update an existing session; never recreate a farm that has ended.
export async function mutateActiveFarm(client,guildId,messageId,mutator){
 if(!client.db?.isAvailable?.())throw Error('Database unavailable');
 return withRecordLock(client,guildId,'activeStorage',async()=>{
  const rows=await getActiveFarms(client,guildId);
  const index=rows.findIndex(row=>row.messageId===messageId);
  if(index<0)return {error:'This farm is no longer active.'};
  const session=rows[index];
  const error=mutator(session);
  if(error)return {error};
  await client.db.set(key(guildId),rows);
  return {session};
 });
}
const listingChannel=process.env.ACTIVE_FARMS_CHANNEL_ID || '1571956075366711401';
export const earlyReasons = Object.freeze({DC:'DC',GRIEF:'Griefing',TROLL:'Trolling',OTHER:'Other reason'});
export async function syncFarmListing(client,guildId,session){
 const channel=await client.channels.fetch(listingChannel).catch(()=>null);
 if(channel?.guildId!==guildId||!channel.isSendable())return;
 const payload={embeds:[farmEmbed(session,await ensurePinkProgress(client),{listing:true})],components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('View Farm').setURL('https://discord.com/channels/'+guildId+'/'+session.channelId+'/'+session.messageId))],allowedMentions:{parse:[]}};
 const old=session.listingId?await channel.messages.fetch(session.listingId).catch(()=>null):null;
 if(old)await old.edit({...payload,...farmBannerPayload(old)});
 else {
 await withRecordLock(client,guildId,'activeStorage',async()=>{
 const rows=await getActiveFarms(client,guildId);
 const current=rows.find(s=>s.messageId===session.messageId);
 if(!current||current.listingId!==session.listingId)return;
 const msg=await channel.send({...payload,...farmBannerPayload()});
 current.listingId=msg.id;
 try{await client.db.set(key(guildId),rows);}catch(error){await msg.delete().catch(()=>{});throw error;}
 });
 }
}
export function farmButtons(session) {
  return [new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('farm_join').setLabel('Join').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('farm_leave').setLabel('Leave').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('farm_addalts').setLabel('Add Alt Accounts').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('farm_removealts').setLabel('Remove alts').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('farm_end').setLabel('End farm').setStyle(ButtonStyle.Danger),
  )];
}

export const farmDuration = value => {
 const type=typeof value==='object'?value.type:value;
 if(type==='222')return 30;
 if(type==='OTHER'&&typeof value==='object'&&Number.isInteger(value.customDurationMinutes)&&value.customDurationMinutes>=1&&value.customDurationMinutes<=180)return value.customDurationMinutes;
 return 60;
};
export const farmSlots = session => Number.isInteger(session.participantCount)?Math.max(0,Math.min(12,session.participantCount)):Math.min(12, 1 + session.altAccounts + session.players.length);
export function farmEmbed(session,emojis=null,{listing=false}={}) {
 const duration=farmDuration(session);
 const start=session.fullStartedAt;
 const elapsed=start?Math.max(0,Date.now()-start):0;
 const progress=session.completed?100:Math.min(100,elapsed/(duration*60000)*100);
 const remaining=session.completed?0:Math.max(0,Math.ceil((duration*60000-elapsed)/60000));
 const type=farmTypeLabel(session.type),slots=farmSlots(session);
 const status=session.completed?'COMPLETED':start?'ACTIVE':'WAITING';
 const end=start?Math.floor((start+duration*60000)/1000):null;
 const arrow='╰', roster=[...new Set([session.hostId,...session.players])].map(id=>'<@'+id+'>').join(' ');
 const embed=new EmbedBuilder().setColor(FARM_PINK)
 .setDescription('## '+FARM_FLOWER+' Current '+type+' Farm Status\n\n**Progress**\n'+pinkProgress(progress,emojis)+'\n`'+progress.toFixed(1)+'%` | **'+(session.completed?'Complete':remaining+'m remaining')+'**')
 .addFields(
 {name:'╰ Host',value:FARM_SPARKLE+' <@'+session.hostId+'>',inline:true},
 {name:'╰ Status',value:FARM_SPARKLE+' **'+status+'**'+(end&&!session.completed?'\nEnds <t:'+end+':R>':''),inline:true},
 {name:'╰ Farm Type',value:FARM_SPARKLE+' **'+type+'**',inline:true},
 {name:'╰ Capacity',value:FARM_SPARKLE+' **'+slots+'/12 Players** | '+(slots>=12?'✕ **FULL**':'**'+(12-slots)+' OPEN**')});
 if(!listing)embed.addFields({name:arrow+' Players',value:roster},{name:arrow+' Alt Accounts',value:FARM_SPARKLE+' '+session.altAccounts+' alt account(s)'});
 embed.setFooter({text:type+' Farm '+(end?'ends at':'• '+duration+' minutes')});
 if(end)embed.setTimestamp(end*1000);
 return embed.setImage('attachment://'+FARM_BANNER_NAME);
}

export function farmStartedEmbed(farm){
 const type=farmTypeLabel(farm.type);
 return new EmbedBuilder().setColor(FARM_PINK).setTitle(FARM_FLOWER+' Farm Started!')
 .setDescription('<@'+farm.hostId+'>’s farm has started! Listen to your host, and make sure to give feedback at the end!')
 .addFields({name:FARM_SPARKLE+' Farm Type',value:type,inline:true},{name:FARM_SPARKLE+' Ends',value:'<t:'+Math.floor((farm.fullStartedAt+farmDuration(farm)*60000)/1000)+':R>',inline:true})
 .setImage(FARM_STARTED_GIF).setTimestamp(farm.fullStartedAt);
}

export async function refreshFarmMessage(client, session) {
  const channel = await client.channels.fetch(session.channelId).catch(() => null);
  const message = await channel?.messages.fetch(session.messageId).catch(() => null);
  if (message) await message.edit({ embeds: [farmEmbed(session,await ensurePinkProgress(client))], components: session.completed ? [] : farmButtons(session), ...farmBannerPayload(message) });
}

export function farmCompletionEmbed(r){
 const check='<:1CL_checkwhite:1575465471015260190>', sparkle='<a:001_sparkles:1575070315724279918>', stars='<a:1z_2whitestar:1575070645174272001>', fly='<:gwhitefly:1573946548956569737>', butterfly='<:gs_white_butterfly:1573946745577279608>', arrow='<:x_whitearrow:1575129831988002968>', cat='<:qw_pwhitekat:1575470985405010022>';
 const done=r.reason==='COMPLETED', early=r.reason==='EARLY', type=farmTypeLabel(r.type);
 const seconds=Math.floor(r.durationMs/1000);
 const embed=new EmbedBuilder().setColor(done?FARM_PINK:0xED4245).setDescription('## '+(done?check+' ':'')+sparkle+' '+type+' Farm '+(done?'Completed':early?'Ended Early':'Cancelled'))
 .addFields({name:butterfly+' Host',value:'<@'+r.hostId+'>',inline:true},{name:cat+' Co-Host',value:r.coHostId?'<@'+r.coHostId+'>':'None',inline:true},{name:stars+' Duration',value:Math.floor(seconds/60)+'m '+seconds%60+'s',inline:true},{name:fly+' Farm Type',value:arrow+' **'+type+'**'},{name:sparkle+' Status',value:arrow+' **'+(done?'COMPLETED':early?'ENDED EARLY':'CANCELLED')+'**'});
 if(!done)embed.addFields({name:arrow+' Reason',value:earlyReasons[r.earlyReason]||r.reason});
 return embed.setFooter({text:'Session ended | '+type+' Farm'+(r.reason!=='CANCELLED'?' | Please rate your experience!':'')}).setTimestamp(r.endedAt);
}

/** Save a completed session before removing the active session. */
export async function completeFarm(client, guildId, session, reason = 'COMPLETED', earlyReason = null) {
  const removed=await withRecordLock(client,guildId,'activeStorage',async()=>{
  const rows=await getActiveFarms(client,guildId);
  const current=rows.find(s=>s.messageId===session.messageId);
  if(!current)return null;
  const endedAt=Date.now();
  const record={
    id: current.messageId,
    hostId: current.hostId,
    coHostId: current.coHostId || null,
    playerIds: [...new Set(current.players || [])].filter(id => id !== current.hostId),
    startedAt: current.startedAt,
    fullStartedAt: current.fullStartedAt || null,
    endedAt,
    durationMs: current.fullStartedAt ? Math.max(0,endedAt-current.fullStartedAt) : 0,
    type: current.type,
    reason,
    earlyReason,
  };
  await appendRecord(client,guildId,'completedSessions',record);
   await client.db.set(key(guildId),rows.filter(s=>s.messageId!==session.messageId));
   return {...current,record};
  });
  if(!removed)return false;
  session.listingId=removed.listingId;
  if(session.listingId){const channel=await client.channels.fetch(listingChannel).catch(()=>null);if(channel?.guildId===guildId)await channel.messages.delete(session.listingId).catch(()=>{});}
  try {
    const channel=await client.channels.fetch(process.env.FARM_END_LOG_CHANNEL_ID || '1573919237347741776');
    if(channel?.guildId===guildId && channel.isSendable()){
      const embed=farmCompletionEmbed(removed.record);
      await channel.send({embeds:[embed],allowedMentions:{parse:[]}});
    } else console.warn('Farm end log channel unavailable in configured guild');
  } catch(error){console.error('Farm end log failed:',error);}
  try { const origin=await client.channels.fetch(removed.channelId); if(origin?.guildId===guildId&&origin.isSendable())await origin.send({embeds:[farmCompletionEmbed(removed.record)],allowedMentions:{parse:[]}}); } catch(error){console.error('Farm completion embed failed:',error);}
  if(reason!=='CANCELLED')try{await postReviewPanel(client,guildId,removed.record,removed.channelId);}catch(error){console.error('Farm review panel failed:',error);}
  return true;
}

export async function announceFarmStart(client,guildId,messageId){
 return withRecordLock(client,guildId,'activeStorage',async()=>{
 const rows=await getActiveFarms(client,guildId);
 const farm=rows.find(s=>s.messageId===messageId);
 if(!farm?.fullStartedAt||farm.startAnnouncementId||Date.now()-farm.fullStartedAt>=farmDuration(farm)*60000)return;
 const channel=await client.channels.fetch(farm.channelId);
 if((channel.guildId??channel.guild?.id)!==guildId||!channel.send)return;
 const ids=[...new Set([farm.hostId,...farm.players])];
 const message=await channel.send({content:ids.map(id=>'<@'+id+'>').join(' '),embeds:[farmStartedEmbed(farm)],allowedMentions:{parse:[],users:ids}});
 farm.startAnnouncementId=message.id;
 try{await client.db.set(key(guildId),rows);}catch(error){await message.delete().catch(()=>{});throw error;}
 });
}

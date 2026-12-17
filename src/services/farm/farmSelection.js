import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, MessageFlags } from 'discord.js';
import { farmConfig } from './config.js';
import { withRecordLock } from './records.js';
import { canHost, getActiveFarm, saveActiveFarm, farmEmbed, farmButtons, farmBannerPayload, announceFarmStart, FARM_PINK, FARM_FLOWER, FARM_SPARKLE } from './sessionService.js';
import { getRunningCustomFarms } from './customSetup.js';
import { ensurePinkProgress } from './pinkProgress.js';

const choices=[
 ['222','2-2-2 QP (30 mins)',{id:'1582470358739587174',name:'pink_bow',animated:true}],
 ['213','2-1-3 QP (60 mins)',{id:'1582470393304846357',name:'pink_bouquet'}],
 ['336','3-3-6 Arcade (60 mins)',{id:'1582470319451541504',name:'pink_bow'}],
 ['HYBRID','Hybrid (60 mins)',{id:'1582470319451541504',name:'pink_bow'}],
 ['OTHER','Other (custom)',{id:'1582470489362669699',name:'y_x_exclamation'}]
];
const allowed=i=>i.inGuild()&&(!farmConfig.guildId||i.guildId===farmConfig.guildId)&&canHost(i.member);
const deny=(i,content)=>i.reply({content,flags:MessageFlags.Ephemeral});
const valid=(i,owner,issued,alts)=>allowed(i)&&owner===i.user.id&&/^\d{13}$/.test(issued)&&Date.now()>=Number(issued)&&Date.now()-Number(issued)<900000&&/^\d{1,2}$/.test(alts)&&Number(alts)<=11;

export function farmPicker(interaction,alts=0,now=Date.now()){
 const embed=new EmbedBuilder().setColor(FARM_PINK)
 .setDescription('## '+FARM_FLOWER+' Start Farm Session\n\n**'+FARM_SPARKLE+' Quick Play**\n> ╰ 222 QP\n> ╰ 213 QP\n\n**'+FARM_SPARKLE+' Arcade & Other**\n> ╰ 336 Arcade\n> ╰ Hybrid\n> ╰ Other')
 .setFooter({text:'Choose the farm type · '+alts+' alt account(s)'});
 const avatar=interaction.user.displayAvatarURL?.({size:128});
 if(avatar)embed.setThumbnail(avatar);
 const buttons=choices.map(([type,label,emoji])=>new ButtonBuilder().setCustomId('farm_picktype:'+interaction.user.id+':'+now+':'+alts+':'+type).setLabel(label).setEmoji(emoji).setStyle(ButtonStyle.Secondary));
 return {embeds:[embed],components:[new ActionRowBuilder().addComponents(buttons[0],buttons[1]),new ActionRowBuilder().addComponents(buttons[2],buttons[3],buttons[4])],allowedMentions:{parse:[]}};
}
const validChoice=(i,owner,issued,alts,type,duration)=>valid(i,owner,issued,alts)&&choices.some(c=>c[0]===type)&&i.message?.id&&
 (type==='OTHER'?/^\d{1,3}$/.test(duration)&&Number(duration)>=1&&Number(duration)<=180:duration==='0');
function confirmPicker(i,owner,issued,alts,type,duration){
 const label=type==='OTHER'?'Other ('+duration+' mins)':choices.find(c=>c[0]===type)[1];
 const tail=[owner,issued,alts,type,duration].join(':');
 const embed=new EmbedBuilder().setColor(FARM_PINK)
  .setDescription('## '+FARM_FLOWER+' Farm Setup\n\n**Farm type:** '+label+'\n**Alt accounts:** '+alts+'\n\nAdd any alt accounts, or start the farm with the current count.');
 const avatar=i.user.displayAvatarURL?.({size:128});if(avatar)embed.setThumbnail(avatar);
 return {embeds:[embed],components:[new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId('farm_altedit:'+tail).setLabel('Add Alt Accounts').setStyle(ButtonStyle.Secondary),
  new ButtonBuilder().setCustomId('farm_confirm:'+tail).setLabel('Start Farm').setStyle(ButtonStyle.Success)
 )],allowedMentions:{parse:[]}};
}
async function showConfirmation(i,client,owner,issued,alts,type,duration){
 if(!validChoice(i,owner,issued,alts,type,duration)) return deny(i,'Only the host who opened this menu can configure it. Menus expire after 15 minutes.');
 if(!client.db?.isAvailable?.())return deny(i,'Database unavailable. Try again later.');
 await i.deferUpdate();
 return withRecordLock(client,i.guildId,'farmSelection:'+owner,async()=>{
  if(await getActiveFarm(client,i.guildId,owner)||(await getRunningCustomFarms(client,i.guildId)).some(f=>f.hostId===owner))return i.followUp({content:'You already have an active farm. End it before starting another.',flags:MessageFlags.Ephemeral});
  return i.editReply(confirmPicker(i,owner,issued,alts,type,duration));
 });
}
export async function handleFarmAltEdit(i,client,[owner,issued,alts,type,duration]){
 if(!validChoice(i,owner,issued,alts,type,duration))return deny(i,'Only the host who opened this menu can configure it. Menus expire after 15 minutes.');
 const modal=new ModalBuilder().setCustomId('farm_altmodal:'+ [owner,issued,alts,type,duration].join(':')).setTitle('Add Alt Accounts');
 modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('altaccounts').setLabel('Number of alt accounts (0–11)').setStyle(TextInputStyle.Short).setMaxLength(2).setRequired(true).setValue(String(Number(alts)))));
 return i.showModal(modal);
}
export async function handleFarmAltModal(i,client,[owner,issued,alts,type,duration]){
 if(!validChoice(i,owner,issued,alts,type,duration))return deny(i,'Only the host who opened this menu can configure it. Menus expire after 15 minutes.');
 const raw=i.fields.getTextInputValue('altaccounts').trim();
 if(!/^\d{1,2}$/.test(raw)||Number(raw)>11)return deny(i,'Enter a whole number from 0 to 11.');
 return showConfirmation(i,client,owner,issued,String(Number(raw)),type,duration);
}
export async function handleFarmConfirm(i,client,[owner,issued,alts,type,duration]){
 if(!validChoice(i,owner,issued,alts,type,duration))return deny(i,'Only the host who opened this menu can start the farm. Menus expire after 15 minutes.');
 return choose(i,client,owner,issued,alts,type,Number(duration));
}
// Compatibility with dropdowns already sent before this update.

export async function handleFarmAltCount(i,client,[owner,issued]){
 const alts=i.values?.[0];
 if(i.values?.length!==1||typeof alts!=='string'||!valid(i,owner,issued,alts)||!i.message?.id)
  return deny(i,'Only the host who opened this menu can select alt accounts (0–11). Menus expire after 15 minutes.');
 if(!client.db?.isAvailable?.())return deny(i,'Database unavailable. Try again later.');
 await i.deferUpdate();
 return withRecordLock(client,i.guildId,'farmSelection:'+owner,async()=>{
  if(await getActiveFarm(client,i.guildId,owner)||(await getRunningCustomFarms(client,i.guildId)).some(f=>f.hostId===owner))
   return i.followUp({content:'You already have an active farm. End it before starting another.',flags:MessageFlags.Ephemeral});
  return i.editReply(farmPicker(i,Number(alts),Number(issued)));
 });
}
async function choose(i,client,owner,issued,alts,type,duration){
 if(!valid(i,owner,issued,alts)||!choices.some(c=>c[0]===type)||!i.message?.id)return deny(i,'Only the host who opened this menu can select a farm type. Menus expire after 15 minutes.');
 if(!client.db?.isAvailable?.())return deny(i,'Database unavailable. Try again later.');
 await i.deferUpdate();
 return withRecordLock(client,i.guildId,'farmSelection:'+owner,async()=>{
  if(await getActiveFarm(client,i.guildId,owner)||(await getRunningCustomFarms(client,i.guildId)).some(f=>f.hostId===owner))return i.followUp({content:'You already have an active farm. End it before starting another.',flags:MessageFlags.Ephemeral});
  const count=Number(alts),session={hostId:owner,type,altAccounts:count,players:[],startedAt:Date.now(),fullStartedAt:count===11?Date.now():null,channelId:i.channelId,messageId:i.message.id,...(type==='OTHER'?{customDurationMinutes:duration}:{})};
  await saveActiveFarm(client,i.guildId,session);
  // The public picker becomes the live recruitment message; its ID stays stable.
  await i.editReply({embeds:[farmEmbed(session,await ensurePinkProgress(client))],components:farmButtons(session),...farmBannerPayload(i.message),allowedMentions:{parse:[]}});
  if(session.fullStartedAt)await announceFarmStart(client,i.guildId,session.messageId);
 });
}
export async function handleFarmType(i,client,[owner,issued,alts,type]){
 if(!valid(i,owner,issued,alts)||!choices.some(c=>c[0]===type))return deny(i,'Only the host who opened this menu can select a farm type. Menus expire after 15 minutes.');
 if(type==='OTHER'){
  const modal=new ModalBuilder().setCustomId('farm_otherduration:'+owner+':'+issued+':'+alts).setTitle('Custom farm duration');
  modal.addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('minutes').setLabel('Duration in minutes (1–180)').setStyle(TextInputStyle.Short).setMaxLength(3).setRequired(true)));
  return i.showModal(modal);
 }
 return showConfirmation(i,client,owner,issued,alts,type,'0');
}
export async function handleOtherDuration(i,client,[owner,issued,alts]){
 if(!valid(i,owner,issued,alts))return deny(i,'This farm menu has expired or belongs to another host.');
 const raw=i.fields.getTextInputValue('minutes').trim(),duration=Number(raw);
 if(!/^\d{1,3}$/.test(raw)||!Number.isInteger(duration)||duration<1||duration>180)return deny(i,'Enter a whole number from 1 to 180 minutes.');
 return showConfirmation(i,client,owner,issued,alts,'OTHER',String(duration));
}

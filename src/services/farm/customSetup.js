import {appendRecord,readRecords} from './records.js';
import {farmCompletionEmbed,farmStartedEmbed,farmEmbed,farmBannerPayload,getActiveFarm} from './sessionService.js';
import {ensurePinkProgress} from './pinkProgress.js';
import {postReviewPanel} from './reviews.js';
import {balanceText,heroLabel,heroEmoji,heroEmojiMarkup} from './farmBalance.js';
import {heroRoster,resolveHero} from './heroRoster.js';
import {ActionRowBuilder,ButtonBuilder,ButtonStyle,ChannelSelectMenuBuilder,UserSelectMenuBuilder,ChannelType,StringSelectMenuBuilder,ModalBuilder,TextInputBuilder,TextInputStyle,MessageFlags,EmbedBuilder} from 'discord.js';
import {farmConfig,memberHasFarmCommandRole} from './config.js';
import {withRecordLock} from './records.js';
const allowed=i=>i.inGuild()&&i.guildId===(process.env.TEST_GUILD_ID||farmConfig.guildId);
const host=i=>memberHasFarmCommandRole(i.member,[...farmConfig.roles.host,...farmConfig.roles.manager]);
const manager=(i,s)=>i.user.id===s.owner||i.user.id===s.cohost||memberHasFarmCommandRole(i.member,farmConfig.roles.manager);
const key=(g,id)=>farmConfig.databasePrefix+g+':custom:'+id;
const row=(...x)=>new ActionRowBuilder().addComponents(...x);
const button=(id,label)=>new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);
const prefix=(s,a)=>'customfarm:'+s.id+':'+a;
const privateReply=(i,content)=>i.reply({content,flags:MessageFlags.Ephemeral});
const reserved=s=>(s.reserved||[]).filter(id=>!s.slots.some(p=>p?.user===id));
const blocked=(s,id)=>s.slots.filter(p=>!p).length<=Math.max(reserved(s).length,s.priority||0)&&!reserved(s).includes(id);
const duration=s=>s.type==='222'?30:60;
const roles=['Vanguard','Duelist','Strategist'];
export const CUSTOM_FARM_GIF='https://i.pinimg.com/originals/3c/c9/89/3cc98941ca6db70cf9636f20ed787721.gif';
export const roleForSlot=(s,index)=>['222','HYBRID'].includes(String(s.type).toUpperCase())&&Number.isInteger(index)&&index>=0&&index<12?roles[Math.floor((index%6)/2)]:null;
export const fitsSlot=(s,index,role)=>!roleForSlot(s,index)||roleForSlot(s,index)===role;
export const freeRoleSlot=(s,role)=>s.slots.findIndex((p,j)=>!p&&fitsSlot(s,j,role));
export const readyToStart=s=>Array.isArray(s.slots)&&s.slots.length===12&&s.slots.every((p,j)=>p&&fitsSlot(s,j,p.role)&&resolveHero(p.role,p.hero))&&new Set(s.slots.map(p=>p.user)).size===12;
export function customStatus(s){
 return {hostId:s.owner,coHostId:s.cohost,type:s.type==='Hybrid'?'HYBRID':s.type==='336 Arcade'?'336':s.type,players:s.slots.filter(Boolean).map(p=>p.user),participantCount:s.slots.filter(Boolean).length,altAccounts:0,startedAt:s.created,fullStartedAt:s.fullStartedAt,channelId:s.channel,messageId:s.messages[0]};
}
export async function getRunningCustomFarms(c,g){
 const rows=await readRecords(c,g,'customRoomIndex');
 const states=await Promise.all([...new Set(rows.map(r=>r.id))].map(id=>c.db.get(key(g,id),null)));
 return states.filter(s=>s?.fullStartedAt&&!s.closed&&!s.finished&&s.messages?.length===3).map(customStatus);
}
const clean=x=>String(x||'').replace(/[@`]/g,'').slice(0,60);
export function panels(s,guild){
 const count=s.slots.filter(Boolean).length,ready=readyToStart(s);
 const balance=balanceText(s.slots);
 const timing=s.closed?'\n**Farm ended**':s.fullStartedAt?'\n**Ends:** <t:'+Math.floor((s.fullStartedAt+duration(s)*60000)/1000)+':R>':ready?'\n**Ready to start — press Start Farm**':count===12?'\n**Fix the team roles before starting**':'\n**Waiting for 12 players**';
 const e=title=>new EmbedBuilder().setColor(0xFFFFFF).setTitle(title);
 const recruitment=e('<a:001_sparkles:1575070315724279918> DIVINE — CUSTOM FARM').setDescription('<:gs_white_butterfly:1573946745577279608> **Host:** <@'+s.owner+'>\nCo-host: '+(s.cohost?'<@'+s.cohost+'>':'None')+'\n<:x_whitearrow:1575129831988002968> **Voice:** <#'+s.vc+'>\nType: '+s.type+'\n<:awhitestar:1573946665520337017> **Players:** '+count+'/12\nReserved slots: '+(s.reserved?.length||s.priority||0)+'/3\n\n**Farm balance · HP and tier points**\n'+balance+timing).setImage(CUSTOM_FARM_GIF);
 return [{embeds:[recruitment],components:[row(button(prefix(s,'join'),'Join Farm'),button(prefix(s,'leave'),'Leave'),button(prefix(s,'priority'),'Priority Slots'),button(prefix(s,'manage'),'Manage Teams'),button(prefix(s,'close'),'Close')),row(new ButtonBuilder().setCustomId(prefix(s,'start')).setLabel(s.fullStartedAt?'Farm Started':'Start Farm').setStyle(ButtonStyle.Success).setDisabled(!ready||Boolean(s.fullStartedAt)||Boolean(s.closed)))]},
 ...[0,1].map(t=>({embeds:[e('<:gs_white_butterfly:1573946745577279608> TEAM '+(t+1)+' — '+s.slots.slice(t*6,t*6+6).filter(Boolean).length+'/6').setDescription(s.slots.slice(t*6,t*6+6).map((p,j)=>{
 const k=t*6+j,role=roleForSlot(s,k);
 return '<:x_whitearrow:1575129831988002968> **'+(k+1)+'.** '+(p?'<@'+p.user+'> · '+clean(p.ign)+' · '+clean(p.role)+' · '+heroLabel(p,guild):(role?'**'+role+'** · ':'')+'<:1CL_checkwhite:1575465471015260190> Available');
 }).join('\n'))],components:[row(new StringSelectMenuBuilder().setCustomId(prefix(s,'slot')).setPlaceholder('Edit team slot').addOptions(Array.from({length:6},(_,j)=>{
 const k=t*6+j,p=s.slots[k],role=roleForSlot(s,k),emoji=p&&heroEmoji(p.hero);
 return {label:'Slot '+(k+1)+(role?' · '+role:''),value:String(k),...(p?{description:p.hero}:{}),...(emoji?{emoji}:{})};
 })))]}))];
}
export async function beginSetup(i,c){
 if(!allowed(i)||!host(i))return privateReply(i,'Host or Host Manager role required.');
 if(!c.db?.isAvailable?.())return privateReply(i,'Database unavailable.');
 await i.deferReply({flags:MessageFlags.Ephemeral});
 const co=i.options.getUser('cohost');if(co&&(co.bot||co.id===i.user.id||!await i.guild.members.fetch(co.id).catch(()=>null)))return i.editReply('Select another current human member.');
 const s={id:i.id,owner:i.user.id,cohost:co?.id||null,channel:i.channelId,created:Date.now(),slots:Array(12).fill(null),priority:0,messages:[]};
 await c.db.set(key(i.guildId,s.id),s);
 return i.editReply({content:'Choose a voice channel.',components:[row(new ChannelSelectMenuBuilder().setCustomId(prefix(s,'vc')).setChannelTypes(ChannelType.GuildVoice))]});
}
async function refresh(i,s){const ch=await i.guild.channels.fetch(s.channel);const p=panels(s,i.guild);if(s.closed)for(const panel of p){panel.components=[];panel.embeds[0].setFooter({text:'Farm closed'});}await Promise.all(s.messages.map(async(id,j)=>(await ch.messages.fetch(id)).edit({...p[j],allowedMentions:{parse:[]}})));}
function modal(s,a,title,fields){return new ModalBuilder().setCustomId(prefix(s,a)).setTitle(title).addComponents(...fields.map(([id,label,max])=>row(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short).setMaxLength(max).setRequired(true))));}
export async function handleCustomSetup(i,c){
 if(!allowed(i)||!c.db?.isAvailable?.())return privateReply(i,'Custom farm unavailable.');
 const [,id,a,n]=i.customId.split(':');if(!/^\d{17,20}$/.test(id))return privateReply(i,'Invalid setup.');
 return withRecordLock(c,i.guildId,'custom:'+id,async()=>{
 const k=key(i.guildId,id),s=await c.db.get(k,null);if(!s||s.closed||(!s.fullStartedAt&&Date.now()-s.created>86400000))return privateReply(i,'Setup closed or expired.');
 const staff=manager(i,s);
 if(['vc','type','priority','prioritysave','close','start'].includes(a)&&!staff)return privateReply(i,'Host or co-host only.');
 if(a==='vc'&&!s.messages.length){s.vc=i.values[0];const vc=await i.guild.channels.fetch(s.vc).catch(()=>null);if(vc?.type!==ChannelType.GuildVoice)return privateReply(i,'Choose a voice channel.');await c.db.set(k,s);return i.update({content:'Choose farm type.',components:[row(new StringSelectMenuBuilder().setCustomId(prefix(s,'type')).addOptions([{label:'222 (30 min)',value:'222'},{label:'Hybrid (60 min)',value:'Hybrid'},{label:'336 Arcade (60 min)',value:'336 Arcade'}]))]});}
 if(a==='type'&&!s.messages.length&&s.vc){if(!['222','Hybrid','336 Arcade'].includes(i.values[0]))return privateReply(i,'Invalid farm type.');await i.deferUpdate();s.type=i.values[0];const ch=await i.guild.channels.fetch(s.channel);try{for(const p of panels(s,i.guild)){const m=await ch.send({...p,allowedMentions:{parse:[]}});s.messages.push(m.id);}await c.db.set(k,s);await appendRecord(c,i.guildId,'customRoomIndex',{id:s.id});}catch(error){await Promise.allSettled(s.messages.map(id=>ch.messages.delete(id)));s.messages=[];await c.db.set(k,s);throw error;}return i.editReply({content:'Custom farm panels posted.',components:[]});}
 if(s.messages.length!==3)return privateReply(i,'Setup is incomplete.');
 if(a==='rolepick'){
 const role=i.values[0];if(!roles.includes(role)||freeRoleSlot(s,role)<0)return privateReply(i,'No open slot for this role. Choose another role.');
 return i.update({content:'Choose your hero.',components:Array.from({length:Math.ceil(heroRoster[role].length/25)},(_,page)=>row(new StringSelectMenuBuilder().setCustomId(prefix(s,'heropick:'+role+':'+page)).setPlaceholder('Select hero'+(heroRoster[role].length>25?' — list '+(page+1):'')).addOptions(heroRoster[role].slice(page*25,page*25+25).map(h=>({label:h,value:h,...(heroEmoji(h)?{emoji:heroEmoji(h)}:{})})))))});
 }
 if(a==='heropick'){
 const role=n,hero=resolveHero(role,i.values[0]);if(!hero||freeRoleSlot(s,role)<0)return privateReply(i,'Invalid hero or no open slot for this role.');
 return i.showModal(modal(s,'pickjoin:'+roles.indexOf(role)+':'+heroRoster[role].indexOf(hero),'Enter your IGN',[['ign','In-game name',40]]));
 }
 if(a==='join'){if(s.slots.some(p=>p?.user===i.user.id))return privateReply(i,'Already joined. Edit your team slot.');if(!s.slots.some(p=>!p))return privateReply(i,'Farm full.');if(blocked(s,i.user.id))return privateReply(i,'Remaining slots are reserved.');return i.reply({flags:MessageFlags.Ephemeral,content:'Choose your role.',components:[row(new StringSelectMenuBuilder().setCustomId(prefix(s,'rolepick')).setPlaceholder('Select role').addOptions(roles.filter(r=>freeRoleSlot(s,r)>=0).map(r=>({label:r,value:r}))))]});}
 if(a==='priority')return i.reply({flags:MessageFlags.Ephemeral,content:'Select up to three priority members. Clear removes all reservations.',components:[row(new UserSelectMenuBuilder().setCustomId(prefix(s,'reserve')).setMinValues(1).setMaxValues(3)),row(button(prefix(s,'clearreserve'),'Clear'))]});
 if(a==='manage'){
 if(!staff)return privateReply(i,'Host or co-host only.');
 return i.showModal(modal(s,'managesave','Manage team slots',[['from','Source slot (1-12)',2],['to','Destination (1-12), or 0 to remove',2]]));
 }
 if(a==='slot'){const j=Number(i.values[0]),p=s.slots[j];if(!staff&&p?.user!==i.user.id)return privateReply(i,'You may edit only your own slot.');if(!p)return privateReply(i,'Use Join Farm to fill an empty slot.');return i.showModal(modal(s,'edit:'+j,'Edit hero and IGN',[['ign','In-game name',40],['role','Vanguard / Duelist / Strategist',20],['hero','Hero name',40]]));}
 if(a==='pickjoin'){
 const role=roles[Number(n)],hero=heroRoster[role]?.[Number(i.customId.split(':')[4])],ign=i.fields.getTextInputValue('ign').trim();
 if(!hero||!ign||s.slots.some(p=>p?.user===i.user.id)||blocked(s,i.user.id))return privateReply(i,'Invalid selection, already joined, or slots reserved.');
 const j=freeRoleSlot(s,role);if(j<0)return privateReply(i,'No open '+role+' slot.');s.slots[j]={user:i.user.id,ign,role,hero};
 }else if(a==='joinsave'||a==='edit'){
 const ign=i.fields.getTextInputValue('ign').trim(),hero=i.fields.getTextInputValue('hero').trim(),role=roles.find(r=>r.toLowerCase()===i.fields.getTextInputValue('role').trim().toLowerCase());if(!role||!ign||!hero)return privateReply(i,'Provide a valid role, hero and IGN.');
 const canonical=resolveHero(role,hero);if(!canonical)return privateReply(i,'Hero not in the baseline '+role+' catalog. Available: '+heroRoster[role].join(', ')+'.');
 let j=Number(n);if(a==='joinsave'){if(s.slots.some(p=>p?.user===i.user.id)||blocked(s,i.user.id))return privateReply(i,'Already joined or remaining slots reserved.');j=freeRoleSlot(s,role);if(j<0)return privateReply(i,'No open '+role+' slot.');}else if(!s.slots[j]||(!staff&&s.slots[j].user!==i.user.id))return privateReply(i,'Slot unavailable.');
 if(!fitsSlot(s,j,role))return privateReply(i,'This slot is reserved for '+roleForSlot(s,j)+'.');
 s.slots[j]={user:a==='joinsave'?i.user.id:s.slots[j].user,ign,role,hero:canonical};
 }else if(a==='leave'){s.slots=s.slots.map(p=>p?.user===i.user.id?null:p);}
 else if(a==='managesave'){if(!staff)return privateReply(i,'Host or co-host only.');const from=i.fields.getTextInputValue('from').trim(),to=i.fields.getTextInputValue('to').trim();if(!/^(?:[1-9]|1[0-2])$/.test(from)||!/^(?:[0-9]|1[0-2])$/.test(to))return privateReply(i,'Use slot numbers 1–12, or destination 0 to remove.');const x=Number(from)-1,y=Number(to)-1;if(!s.slots[x])return privateReply(i,'Source slot is empty.');if(y===-1)s.slots[x]=null;else {if(!fitsSlot(s,y,s.slots[x].role)||(s.slots[y]&&!fitsSlot(s,x,s.slots[y].role)))return privateReply(i,'That move would put a hero into the wrong role slot.');[s.slots[x],s.slots[y]]=[s.slots[y],s.slots[x]];}}
 else if(a==='reserve'||a==='clearreserve'){if(!staff)return privateReply(i,'Host or co-host only.');const ids=a==='reserve'?[...new Set(i.values)]:[];if(ids.length>3)return privateReply(i,'Maximum three members.');await i.deferReply({flags:MessageFlags.Ephemeral});for(const id of ids){const m=await i.guild.members.fetch(id).catch(()=>null);if(!m||m.user.bot)return i.editReply('Select current human members only.');}s.reserved=ids;s.priority=0;await c.db.set(k,s);await refresh(i,s);return i.editReply('Priority reservations updated.');}
 else if(a==='prioritysave'){const x=i.fields.getTextInputValue('count');if(!/^[0-3]$/.test(x))return privateReply(i,'Choose 0 to 3.');s.priority=Number(x);}
 else if(a==='start'){
 if(s.fullStartedAt)return privateReply(i,'This farm has already started.');
 if(!readyToStart(s))return privateReply(i,'Fill all 12 slots with the correct team roles before starting.');
 await i.deferReply({flags:MessageFlags.Ephemeral});
 const started=await withRecordLock(c,i.guildId,'farmSelection:'+s.owner,async()=>{
  if(await getActiveFarm(c,i.guildId,s.owner)||(await getRunningCustomFarms(c,i.guildId)).some(f=>f.hostId===s.owner))return false;
  s.fullStartedAt=Date.now();s.lastReminder=0;await c.db.set(k,s);return true;
 });
 if(!started)return i.editReply('The host already has an active farm. End it before starting this one.');
 await refresh(i,s);
 try {await postCustomStart(c,i.guildId,s,i.guild);await syncCustomListing(c,i.guildId,s,i.guild);}catch(error){console.warn('Custom farm start announcement/listing will retry:',error.message);}
 return i.editReply('Farm started! The '+duration(s)+' minute countdown is running.');
 }else if(a==='close'){s.closed=true;s.endReason=s.fullStartedAt?'EARLY':'CANCELLED';}else return privateReply(i,'Invalid action.');
 await i.deferReply({flags:MessageFlags.Ephemeral});await c.db.set(k,s);await refresh(i,s);const joined=a==='pickjoin'||a==='joinsave';const player=joined?s.slots.find(p=>p?.user===i.user.id):null;return i.editReply(s.closed?'Farm closed.':player?'Joined as '+heroEmojiMarkup(player.hero)+' '+player.hero+' in slot '+(s.slots.indexOf(player)+1)+'.':'Farm updated.');
 });
}

async function postCustomStart(c,g,s,guild){
 if(!s.fullStartedAt||s.startPosted)return;
 const ch=await guild.channels.fetch(s.channel);
 if(!ch?.isSendable())return;
 const ids=[...new Set([s.owner,...s.slots.filter(Boolean).map(p=>p.user)])];
 const sent=await ch.send({content:ids.map(id=>'<@'+id+'>').join(' '),embeds:[farmStartedEmbed(customStatus(s))],allowedMentions:{parse:[],users:ids}});
 s.startPosted=true;
 try{await c.db.set(key(g,s.id),s);}catch(error){s.startPosted=false;await sent.delete?.().catch(()=>{});throw error;}
}
async function syncCustomListing(c,g,s,guild){
 const listing=await guild.channels.fetch(process.env.ACTIVE_FARMS_CHANNEL_ID||'1571956075366711401').catch(()=>null);
 if(!listing?.isSendable()||(listing.guildId&&listing.guildId!==g))return;
 const payload={embeds:[farmEmbed(customStatus(s),await ensurePinkProgress(c),{listing:true})],components:[row(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('View Farm').setURL('https://discord.com/channels/'+g+'/'+s.channel+'/'+s.messages[0]))],allowedMentions:{parse:[]}};
 const old=s.listingId?await listing.messages.fetch(s.listingId).catch(()=>null):null;
 if(old)await old.edit({...payload,...farmBannerPayload(old)});else{const m=await listing.send({...payload,...farmBannerPayload()});s.listingId=m.id;try{await c.db.set(key(g,s.id),s);}catch(e){await m.delete().catch(()=>{});throw e;}}
}

let monitorStarted=false;
export function startCustomFarmMonitor(c){
 if(monitorStarted)return;monitorStarted=true;
 const g=process.env.TEST_GUILD_ID||farmConfig.guildId;if(!g)return;
 const tick=async()=>{try{
 if(!c.db?.isAvailable?.())return;
 const guild=await c.guilds.fetch(g);
 const rows=await readRecords(c,g,'customRoomIndex');
 for(const id of new Set(rows.map(r=>r.id)))try{await withRecordLock(c,g,'custom:'+id,async()=>{
 const k=key(g,id),s=await c.db.get(k,null);if(!s||s.finished||s.messages.length!==3)return;
 const ch=await guild.channels.fetch(s.channel);if(!ch?.isSendable())return;
 const elapsed=s.fullStartedAt?Date.now()-s.fullStartedAt:0;
 if(!s.fullStartedAt&&Date.now()-s.created>86400000){s.closed=true;s.endReason='CANCELLED';}
 if(s.closed||(s.fullStartedAt&&elapsed>=duration(s)*60000)){
 s.closed=true;const reason=s.endReason||'COMPLETED';const record={id:s.messages[0],hostId:s.owner,coHostId:s.cohost,playerIds:s.slots.filter(Boolean).map(p=>p.user).filter(id=>id!==s.owner),startedAt:s.created,fullStartedAt:s.fullStartedAt||null,endedAt:Date.now(),durationMs:Math.max(0,elapsed),type:s.type==='Hybrid'?'HYBRID':s.type==='336 Arcade'?'336':s.type,reason};
 await c.db.set(k,s);await refresh({guild},s);
 if(!s.logged){const existing=await readRecords(c,g,'completedSessions');if(!existing.some(r=>r.id===record.id))await appendRecord(c,g,'completedSessions',record);s.logged=true;await c.db.set(k,s);}
 if(!s.endPosted){await ch.send({embeds:[farmCompletionEmbed(record)],allowedMentions:{parse:[]}});s.endPosted=true;await c.db.set(k,s);}
 if(reason==='EARLY'&&!s.earlyPosted){const log=await guild.channels.fetch(process.env.FARM_END_LOG_CHANNEL_ID||'1573919237347741776').catch(()=>null);if(log?.isSendable())await log.send({embeds:[farmCompletionEmbed(record)],allowedMentions:{parse:[]}});s.earlyPosted=true;await c.db.set(k,s);}
 if(reason!=='CANCELLED'&&!s.reviewPosted){await postReviewPanel(c,g,record,s.channel);s.reviewPosted=true;await c.db.set(k,s);}
 if(s.listingId){const listing=await guild.channels.fetch(process.env.ACTIVE_FARMS_CHANNEL_ID||'1571956075366711401').catch(()=>null);if(listing?.isSendable())await listing.messages.delete(s.listingId).catch(()=>{});}
 s.finished=true;await c.db.set(k,s);return;
 }
 if(!s.fullStartedAt){await syncCustomListing(c,g,s,guild);return;}
 await postCustomStart(c,g,s,guild);
 await syncCustomListing(c,g,s,guild);
 const ids=[...new Set([s.owner,...s.slots.filter(Boolean).map(p=>p.user)])];
 const interval=Math.floor(elapsed/900000);if(interval>(s.lastReminder||0)){await ch.send({content:'**Custom farm reminder — '+Math.ceil((duration(s)*60000-elapsed)/60000)+' minutes remaining.** '+ids.map(id=>'<@'+id+'>').join(' '),allowedMentions:{parse:[],users:ids}});s.lastReminder=interval;await c.db.set(k,s);}
 });}catch(e){console.error('Custom farm monitor room failed',e);}
 }catch(e){console.error('Custom farm monitor failed',e);}finally{setTimeout(tick,15000).unref?.();}};
 void tick();
}

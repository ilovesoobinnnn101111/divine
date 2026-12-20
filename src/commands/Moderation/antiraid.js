import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags } from 'discord.js';
import { hasUniversalCommandAccess } from '../../services/farm/config.js';
import { ANTI_RAID_GUILD,BLOCKED_WORDS,getAntiRaidConfig,updateAntiRaidConfig,getRaidLocks,unlockRaidChannel,privateLogChannel } from '../../services/moderation/antiRaid.js';
const chan=o=>o.setName('channel').setDescription('Channel').addChannelTypes(ChannelType.GuildText,ChannelType.GuildAnnouncement).setRequired(true);
export default {
 registrationScope:'guild',
 data:new SlashCommandBuilder().setName('antiraid').setDescription('Manage Divine automatic spam and raid protection').setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
 .addSubcommand(s=>s.setName('status').setDescription('Show current protection and locked channels'))
 .addSubcommand(s=>s.setName('unlock').setDescription('Restore a channel locked by Divine anti-raid').addChannelOption(chan))
 .addSubcommand(s=>s.setName('log').setDescription('Choose a private anti-raid log channel').addChannelOption(chan))
 .addSubcommand(s=>s.setName('exempt').setDescription('Exempt a channel from spam protection').addChannelOption(chan))
 .addSubcommand(s=>s.setName('unexempt').setDescription('Restore protection to an exempt channel').addChannelOption(chan))
 .addSubcommand(s=>s.setName('exemptrole').setDescription('Exempt a trusted role').addRoleOption(o=>o.setName('role').setDescription('Trusted role').setRequired(true)))
 .addSubcommand(s=>s.setName('unexemptrole').setDescription('Restore protection to a role').addRoleOption(o=>o.setName('role').setDescription('Role').setRequired(true)))
 .addSubcommand(s=>s.setName('enable').setDescription('Enable automatic anti-raid'))
 .addSubcommand(s=>s.setName('disable').setDescription('Pause automatic protection (does not unlock channels)')),
 async execute(i,g,c){
  if(i.guildId!==ANTI_RAID_GUILD||!(hasUniversalCommandAccess(i.member,i.guildId)||i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)))return i.reply({content:'Manage Server permission required.',flags:MessageFlags.Ephemeral});
  if(!c.db?.isAvailable?.())return i.reply({content:'Database unavailable.',flags:MessageFlags.Ephemeral});
  await i.deferReply({flags:MessageFlags.Ephemeral});
  try{
   const action=i.options.getSubcommand();
   if(action==='status'){
    const cfg=await getAntiRaidConfig(c,i.guildId),locks=await getRaidLocks(c,i.guildId);
    return i.editReply({content:['**Divine Anti-Raid: '+(cfg.enabled?'Enabled':'Disabled')+'**','5 messages / 3 seconds · 3 identical / 5 seconds · 5 mentions · 5 messages across channels / 5 seconds','Blocked words (message deleted + 10-minute initial timeout): '+BLOCKED_WORDS.join(', '),'Raid lockdown: 3 distinct spam offenders in the same channel / 15 seconds','Log: '+(cfg.logChannelId?'<#'+cfg.logChannelId+'>':'private audit channel if configured; Railway logs otherwise'),'Locked: '+(Object.keys(locks).map(id=>'<#'+id+'>').join(', ')||'None'),'Exempt channels: '+(cfg.exemptChannels.map(id=>'<#'+id+'>').join(', ')||'None'),'Exempt roles: '+(cfg.exemptRoles.map(id=>'<@&'+id+'>').join(', ')||'None')].join('\n').slice(0,1900),allowedMentions:{parse:[]}});
   }
   if(action==='unlock'){
    const channel=i.options.getChannel('channel',true);
    return i.editReply(await unlockRaidChannel(c,i.guild,channel)?'Raid lockdown cleared and original Send Messages setting restored.':'Divine has no recorded raid lockdown for that channel.');
   }
   if(action==='log'){
    const channel=i.options.getChannel('channel',true);
    if(!privateLogChannel(channel,i.guild))return i.editReply('Choose a private text channel hidden from @everyone.');
    await updateAntiRaidConfig(c,i.guildId,cfg=>({...cfg,logChannelId:channel.id}));
    return i.editReply({content:'Raid logs will be sent to <#'+channel.id+'>.',allowedMentions:{parse:[]}});
   }
   if(action==='exempt'||action==='unexempt'){
    const id=i.options.getChannel('channel',true).id;
    await updateAntiRaidConfig(c,i.guildId,cfg=>({...cfg,exemptChannels:action==='exempt'?[...new Set([...cfg.exemptChannels,id])]:cfg.exemptChannels.filter(x=>x!==id)}));
   }else if(action==='exemptrole'||action==='unexemptrole'){
    const role=i.options.getRole('role',true);
    if(role.id===i.guildId)return i.editReply('Cannot exempt @everyone.');
    await updateAntiRaidConfig(c,i.guildId,cfg=>({...cfg,exemptRoles:action==='exemptrole'?[...new Set([...cfg.exemptRoles,role.id])]:cfg.exemptRoles.filter(x=>x!==role.id)}));
   }else await updateAntiRaidConfig(c,i.guildId,cfg=>({...cfg,enabled:action==='enable'}));
   return i.editReply('Anti-raid settings saved.');
  }catch(error){console.error('[antiRaid] command failed',error.message);return i.editReply('Could not update anti-raid settings. Check Divine’s permissions and Railway logs.');}
 }
};

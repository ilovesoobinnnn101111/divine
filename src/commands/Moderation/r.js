import { hasUniversalCommandAccess } from '../../services/farm/config.js';
import { SlashCommandBuilder, PermissionFlagsBits } from 'discord.js';
import { findRoleMatches } from '../../services/moderation/roleStyles.js';
const CHECK='<a:00_check2:1581530056809779290>';
const running=new Set();
export default {
 data:new SlashCommandBuilder().setName('r').setDescription('Toggle a server member role')
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles)
  .addUserOption(o=>o.setName('user').setDescription('Member').setRequired(true))
  .addStringOption(o=>o.setName('role').setDescription('Role name, mention or ID').setRequired(true)),
 registrationScope:'prefix',
 async execute(i){
  const respond=(text,success=false)=>i.reply({embeds:[{description:(success?CHECK+' ':'')+text}],allowedMentions:{parse:[],repliedUser:false}});
  const guild=i.guild,actor=i.member;
  if(!guild||!(hasUniversalCommandAccess(actor,guild.id)||actor?.permissions.has(PermissionFlagsBits.ManageRoles)))return respond('You need Manage Roles permission.');
  if(!guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles))return respond('Divine needs Manage Roles permission.');
  const user=i.options.getUser('user'),name=i.options.getString('role')?.trim();
  if(!user||!name)return respond('Usage: `.r @member role name`');
  const roles=await guild.roles.fetch();
  const matches=findRoleMatches(roles,name);
  if(matches.length!==1)return respond(matches.length?'Multiple roles match that name. Type the full name or mention the intended role.':'Role not found. Type the role name, mention or ID.');
  const role=matches[0],owner=guild.ownerId===actor.id;
  if(role.id===guild.id||role.managed||!role.editable)return respond('That role cannot be managed by Divine.');
  if(!owner&&(actor.roles.highest.comparePositionTo(role)<=0||!actor.permissions.has(role.permissions)))return respond('You cannot manage that role.');
  const key=guild.id+':'+user.id+':'+role.id;
  if(running.has(key))return respond('A role update is already in progress.');
  running.add(key);
  try{
   const target=await guild.members.fetch({user:user.id,force:true}).catch(()=>null);
   if(!target)return respond('Member not found.');
   if(!target.manageable||(!owner&&target.id!==actor.id&&actor.roles.highest.comparePositionTo(target.roles.highest)<=0))return respond('You cannot manage that member.');
   const remove=target.roles.cache.has(role.id),reason='Role toggle requested by '+actor.id;
   if(remove)await target.roles.remove(role.id,reason);else await target.roles.add(role.id,reason);
   return respond('<@'+actor.id+'>: **'+(remove?'Removed':'Added')+'** <@&'+role.id+'> '+(remove?'from':'to')+' <@'+target.id+'>.',true);
  }catch(e){console.error('[role toggle]',e.code||e.message);return respond('Could not update that role. Check role hierarchy and permissions.');}
  finally{running.delete(key);}
 }
};

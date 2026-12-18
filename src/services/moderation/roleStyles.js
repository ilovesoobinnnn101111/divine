import { Colors, GuildFeature, PermissionFlagsBits } from 'discord.js';
import { hasUniversalCommandAccess } from '../farm/config.js';

const CHECK='<a:00_check2:1581530056809779290>';
const names=Object.freeze({
 pink:0xFFC0CB,hotpink:0xFF69B4,lightpink:0xFFB6C1,pastelpink:0xF8C8DC,rose:0xFF007F,
 white:0xFFFFFF,black:0x000001,red:0xFF0000,blue:0x0000FF,green:0x008000,
 yellow:0xFFFF00,purple:0x800080,orange:0xFFA500,gold:0xFFD700,silver:0xC0C0C0,
 gray:0x808080,grey:0x808080,cyan:0x00FFFF,magenta:0xFF00FF,lime:0x00FF00,
 lavender:0xE6E6FA,lilac:0xC8A2C8,peach:0xFFE5B4,cream:0xFFFDD0,beige:0xF5F5DC,
 mint:0x98FF98,teal:0x008080,navy:0x000080,maroon:0x800000,brown:0x795548,darkbrown:0x4E342E,lightbrown:0xB08968,chocolate:0x7B3F00,
 lightblue:0xADD8E6,babypink:0xF4C2C2,babyblue:0x89CFF0,default:0
});
const discordNames=Object.fromEntries(Object.entries(Colors).map(([name,value])=>[name.toLowerCase(),value]));
const running=new Set();
const unquote=s=>s?.length>=2&&s.startsWith('"')&&s.endsWith('"')?s.slice(1,-1):s;
export function parseRoleColor(raw){
 if(typeof raw!=='string')return null;
 const clean=unquote(raw.trim()).toLowerCase();
 if(/^#[0-9a-f]{3}$/.test(clean))return parseInt([...clean.slice(1)].map(c=>c+c).join(''),16);
 if(/^#?[0-9a-f]{6}$/.test(clean))return parseInt(clean.replace('#',''),16);
 const name=clean.replace(/[ _-]/g,'');
 return Object.hasOwn(names,name)?names[name]:Object.hasOwn(discordNames,name)?discordNames[name]:null;
}
const formatHex=n=>'#'+n.toString(16).toUpperCase().padStart(6,'0');
export const isRoleStyleCommand=content=>/^\.r\s+(?:color|icon)(?:\s|$)/i.test(content||'');
function takeToken(text){
 const m=text.trimStart().match(/^("(?:[^"]+)"|\S+)(?:\s+|$)/);
 return m?[unquote(m[1]),text.trimStart().slice(m[0].length)]:[null,''];
}
export function parseRoleStyleCommand(content){
 if(!isRoleStyleCommand(content))return null;
 const [,action,rest='']=content.match(/^\.r\s+(color|icon)(?:\s+([\s\S]*))?$/i)||[];
 if(!action)return {error:'Use .r color <color> <role>, .r color g <color1> <color2> <role>, or .r icon <emoji> <role>.'};
 const [first,remaining]=takeToken(rest);
 if(!first)return {error:action.toLowerCase()==='color'?'Use .r color <color> <role> or .r color g <color1> <color2> <role>.':'Use .r icon <emoji> <role>.'};
 if(action.toLowerCase()==='icon'){
  const role=unquote(remaining.trim());return role?{type:'icon',icon:first,role}:{error:'Specify the role after the emoji.'};
 }
 let primary,secondary=null,role;
 if(first.toLowerCase()==='g'||first.toLowerCase()==='gradient'){
  const [c1,afterFirst]=takeToken(remaining),[c2,afterSecond]=takeToken(afterFirst);
  primary=parseRoleColor(c1);secondary=parseRoleColor(c2);role=unquote(afterSecond.trim());
  if(primary===null||secondary===null)return {error:'Enter two valid color names or hex codes, e.g. .r color g pink white @Role.'};
 }else{primary=parseRoleColor(first);role=unquote(remaining.trim());if(primary===null)return {error:'Unknown color. Use a color name or hex code like pink or #FFC0CB.'};}
 if(!role)return {error:'Specify a role by mention, ID, or exact name.'};
 return {type:secondary===null?'solid':'gradient',primary,secondary,role};
}
const normalizedName=value=>String(value).normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
export function findRoleMatches(roles,name,{partial=true}={}){
 name=unquote(String(name??'').trim());
 const id=name.match(/^<@&(\d{17,20})>$/)?.[1]||(/^\d{17,20}$/.test(name)?name:null);
 if(id)return [roles.get(id)].filter(Boolean);
 const all=[...roles.values()];
 const exact=all.filter(role=>role.name.toLowerCase()===name.toLowerCase());
 if(exact.length)return exact;
 const query=normalizedName(name);
 if(!query)return [];
 const normalized=all.filter(role=>normalizedName(role.name)===query);
 if(normalized.length)return normalized;
 if(partial&&query.length>=3)return all.filter(role=>normalizedName(role.name).includes(query));
 return [];
}
export function resolveRoleStyle(roles,parsed){
 // Preserve actual names like "White Dictator" for a single color.
 let matches=findRoleMatches(roles,parsed.role,{partial:false});
 if(matches.length)return {parsed,matches};
 if(parsed.type==='solid'){
  const [possibleColor,remainder]=takeToken(parsed.role);
  const secondary=parseRoleColor(possibleColor),name=unquote(remainder.trim());
  if(secondary!==null&&name){
   matches=findRoleMatches(roles,name);
   if(matches.length)return {parsed:{...parsed,type:'gradient',secondary,role:name},matches};
  }
 }
 return {parsed,matches:findRoleMatches(roles,parsed.role)};
}
export function roleIconOptions(value){
 if(/^(none|remove|clear)$/i.test(value))return {icon:null,unicodeEmoji:null};
 const emoji=value.match(/^<a?:[A-Za-z0-9_]{2,32}:(\d{17,20})>$/);
 if(emoji)return {icon:'https://cdn.discordapp.com/emojis/'+emoji[1]+'.png?size=64',unicodeEmoji:null};
 // Single Unicode emoji grapheme; no arbitrary URLs, files, or text.
 const clusters=[...new Intl.Segmenter('en',{granularity:'grapheme'}).segment(value)];
 if(clusters.length===1&&/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(value))return {icon:null,unicodeEmoji:value};
 return null;
}
export async function handleRoleStyleMessage(message){
 let parsed=parseRoleStyleCommand(message.content);
 if(!parsed)return false;
 if(!message.guild||message.author?.bot)return true;
 const {guild,member:actor}=message;
 const reply=async(text,success=false,color)=>{await message.reply({embeds:[{description:(success?CHECK+' ':'')+text,...(color===undefined?{}:{color})}],allowedMentions:{parse:[],repliedUser:false}});return true;};
 const owner=guild.ownerId===actor?.id;
 if(!actor||!(owner||hasUniversalCommandAccess(actor,guild.id)||actor.permissions?.has(PermissionFlagsBits.ManageRoles)))return reply('You need Manage Roles permission.');
 if(!guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles))return reply('Divine needs Manage Roles permission.');
 if(parsed.error)return reply(parsed.error);
 try{
  const roles=await guild.roles.fetch();
  const resolved=resolveRoleStyle(roles,parsed);
  parsed=resolved.parsed;
  const matches=resolved.matches;
  if(matches.length!==1)return reply(matches.length?'Multiple roles match that name. Mention the intended role or type its full name.':'Role not found. Type the role name, mention, or ID.');
 let options,description,swatch;
 if(parsed.type==='icon'){
  options=roleIconOptions(parsed.icon);
  if(!options)return reply('Use a single Unicode emoji or custom Discord emoji. Use none to clear the role icon.');
  if(!guild.features.includes(GuildFeature.RoleIcons))return reply('This server does not have Discord role icons enabled.');
  description=options.icon||options.unicodeEmoji?'Updated the icon for':'Removed the icon from';
 }else{
  if(parsed.type==='gradient'&&!guild.features.includes(GuildFeature.EnhancedRoleColors))return reply('Enhanced Role Styles must be enabled in Server Boosts before using gradient colors.');
  options={colors:{primaryColor:parsed.primary,secondaryColor:parsed.secondary,tertiaryColor:null}};
  swatch=parsed.primary;
  description=parsed.type==='gradient'?'Set the gradient ('+formatHex(parsed.primary)+' → '+formatHex(parsed.secondary)+') for':'Set the color ('+formatHex(parsed.primary)+') for';
 }
  const role=matches[0];
  if(role.id===guild.id||role.managed||!role.editable)return reply('That role cannot be managed by Divine.');
  if(!owner&&(actor.roles.highest.comparePositionTo(role)<=0||!actor.permissions.has(role.permissions)))return reply('You cannot manage that role.');
  const lock=guild.id+':'+role.id;
  if(running.has(lock))return reply('A role update is already in progress. Try again shortly.');
  running.add(lock);
  try{
   await role.edit({...options,reason:'Role appearance updated by '+actor.id});
   return reply(description+' <@&'+role.id+'>.',true,swatch);
  }finally{running.delete(lock);}
 }catch(error){console.error('[role style]',error.code||error.message);return reply('Could not update that role. Check role hierarchy, permissions, and the server’s role style or icon perks.');}
}

import test from 'node:test';
import assert from 'node:assert/strict';
import { GuildFeature, PermissionFlagsBits } from 'discord.js';
import { parseRoleStyleCommand, parseRoleColor, roleIconOptions, handleRoleStyleMessage } from '../src/services/moderation/roleStyles.js';
const guildId='1571956072351014954',roleId='1571956072955257020',priv='1571956072955257015';
test('period only, existing member toggle untouched; color and gradient parse role names, mentions, ID',()=>{
 assert.equal(parseRoleStyleCommand(',r color pink Mod'),null);
 assert.equal(parseRoleStyleCommand('.r @member Role'),null);
 assert.deepEqual(parseRoleStyleCommand('.r color pink Royal Member'),{type:'solid',primary:0xffc0cb,secondary:null,role:'Royal Member'});
 assert.deepEqual(parseRoleStyleCommand('.r color g pink white <@&'+roleId+'>'),{type:'gradient',primary:0xffc0cb,secondary:0xffffff,role:'<@&'+roleId+'>'});
 assert.equal(parseRoleStyleCommand('.r color "light pink" "Royal Member"').primary,0xffb6c1);
 assert.equal(parseRoleColor('#abc'),0xaabbcc);
 assert.equal(parseRoleColor('zzzzzz'),null);assert.ok(parseRoleStyleCommand('.r color g pink bogus Role').error);
});
test('Unicode, custom emojis and icon removal only; rejects external URLs and plain text',()=>{
 assert.deepEqual(roleIconOptions('🎀'),{icon:null,unicodeEmoji:'🎀'});
 assert.deepEqual(roleIconOptions('<a:bow:1571956072955257021>'),{icon:'https://cdn.discordapp.com/emojis/1571956072955257021.png?size=64',unicodeEmoji:null});
 assert.deepEqual(roleIconOptions('none'),{icon:null,unicodeEmoji:null});
 assert.equal(roleIconOptions('https://example.com/image.png'),null);
 assert.equal(roleIconOptions('normal'),null);
});
function setup({allow=true,roleIds=[],hierarchy=1,editable=true,managed=false,features=[GuildFeature.RoleIcons,GuildFeature.EnhancedRoleColors],duplicate=false,roleName='Royal Member',additional=[]}={}){
 const edits=[],replies=[];
 const role={id:roleId,name:roleName,permissions:0n,editable,managed,edit:async options=>edits.push(options)};
 const roles=new Map([[roleId,role]]);
 if(duplicate)roles.set('another',{...role,id:'another'});
 for(const [id,name] of additional)roles.set(id,{...role,id,name});
 const guild={id:guildId,ownerId:'owner',features,roles:{fetch:async()=>roles},members:{me:{permissions:{has:()=>true}}}};
 const member={id:'actor',guild,permissions:{has:p=>p===PermissionFlagsBits.ManageRoles?allow:true},roles:{highest:{comparePositionTo:()=>hierarchy},cache:new Map(roleIds.map(id=>[id,{}]))}};
 const message={guild,member,author:{id:'actor'},reply:async payload=>replies.push(payload)};
 const run=async content=>handleRoleStyleMessage({...message,content});
 return {run,edits,replies};
}
test('solid clears gradient; gradient and icons edit only appearance',async()=>{
 const {run,edits,replies}=setup();
 await run('.r color pink Royal Member');
 assert.deepEqual(edits[0].colors,{primaryColor:0xffc0cb,secondaryColor:null,tertiaryColor:null});
 await run('.r color g pink white '+roleId);
 assert.deepEqual(edits[1].colors,{primaryColor:0xffc0cb,secondaryColor:0xffffff,tertiaryColor:null});
 await run('.r icon 🎀 Royal Member');assert.equal(edits[2].unicodeEmoji,'🎀');
 await run('.r icon none Royal Member');assert.equal(edits[3].unicodeEmoji,null);
 assert.ok(edits.every(e=>!('permissions' in e)&&!('position' in e)&&!('name' in e)));
 assert.ok(replies.every(r=>r.allowedMentions.parse.length===0));
});
test('permissions, hierarchy, integration-managed roles and duplicate names are enforced',async()=>{
 for(const opts of [{allow:false},{hierarchy:0},{editable:false},{managed:true},{duplicate:true}]){
  const x=setup(opts);await x.run('.r color pink Royal Member');assert.equal(x.edits.length,0);
 }
 const x=setup({allow:false,roleIds:[priv]});await x.run('.r color pink Royal Member');assert.equal(x.edits.length,1);
 const y=setup({allow:false,roleIds:[priv],hierarchy:0});await y.run('.r color pink Royal Member');assert.equal(y.edits.length,0);
});
test('boost features required for gradients and icons; solid color still works',async()=>{
 const x=setup({features:[]});
 await x.run('.r color g pink white Royal Member');
 await x.run('.r icon 🎀 Royal Member');
 assert.equal(x.edits.length,0);
 assert.match(x.replies[0].embeds[0].description,/Enhanced Role Styles/);
 await x.run('.r color pink Royal Member');assert.equal(x.edits.length,1);
});

test('two colors without g resolve decorated role name, and name lookup works for icon, solid and explicit gradient',async()=>{
 const x=setup({roleName:'♛ 𝓓𝓲𝓬𝓽𝓪𝓽𝓸𝓻 ♛'});
 await x.run('.r color black white Dictator');
 assert.deepEqual(x.edits[0].colors,{primaryColor:1,secondaryColor:0xffffff,tertiaryColor:null});
 await x.run('.r color pink dictator');assert.equal(x.edits[1].colors.primaryColor,0xffc0cb);
 await x.run('.r icon 🎀 Dictator');assert.equal(x.edits[2].unicodeEmoji,'🎀');
 await x.run('.r color g pink white Dictator');assert.equal(x.edits[3].colors.secondaryColor,0xffffff);
});
test('an exact full role name starting with a color wins, partial ambiguity does not guess',async()=>{
 const x=setup({roleName:'White Dictator',additional:[['other','Dictator']]});
 await x.run('.r color black white Dictator');
 assert.equal(x.edits[0].colors.secondaryColor,null);
 const y=setup({roleName:'Dictator I',additional:[['other','Dictator II']]});
 await y.run('.r color black white Dictator');assert.equal(y.edits.length,0);
 assert.match(y.replies[0].embeds[0].description,/Multiple roles/);
 const z=setup({roleName:'Head Dictator'});
 await z.run('.r color pink Dictator');assert.equal(z.edits.length,1);
});

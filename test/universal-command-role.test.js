import test from 'node:test';
import assert from 'node:assert/strict';
import { hasUniversalCommandAccess, memberHasFarmCommandRole, memberHasFarmRole } from '../src/services/farm/config.js';
const guildId='1571956072351014954', role='1571956072955257015';
const member=(roles,guild=guildId)=>({guild:{id:guild},roles:{cache:new Map(roles.map(id=>[id,{}]))}});
test('universal command role works in production guild',()=>{
 assert.equal(hasUniversalCommandAccess(member([role])),true);
 assert.equal(hasUniversalCommandAccess({roles:[role]},guildId),true);
 assert.equal(memberHasFarmCommandRole(member([role]),['other']),true);
 assert.equal(memberHasFarmCommandRole(member([role]),[]),true);
});
test('no cross-guild, DM, user-ID, missing-member or bot escalation',()=>{
 assert.equal(hasUniversalCommandAccess(member([role],'other')),false);
 assert.equal(hasUniversalCommandAccess({roles:[role]}),false);
 assert.equal(hasUniversalCommandAccess({id:role,roles:[],guild:{id:guildId}}),false);
 assert.equal(hasUniversalCommandAccess(null,guildId),false);
 assert.equal(hasUniversalCommandAccess({...member([role]),user:{bot:true}}),false);
});
test('ordinary role checks still work; actual role membership is not fabricated',()=>{
 assert.equal(memberHasFarmCommandRole(member(['other']),['other']),true);
 assert.equal(memberHasFarmCommandRole(member([]),['other']),false);
 assert.equal(memberHasFarmRole(member([role]),['other']),false);
 assert.equal(memberHasFarmRole(member([role]),[role]),true);
});

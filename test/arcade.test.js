import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultWallet, daily, DAILY_MS, credit, begin, play, replayRound, verifyRound, handValue, voiceCredit, GAMES, MAX_COINS } from '../src/services/arcade/game.js';
import { gameView, walletView, fairView, canGrant } from '../src/services/arcade/interface.js';
import command from '../src/commands/Economy/coins.js';
const seed='ab'.repeat(32),id='aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const player={id:'1',username:'Tester',displayAvatarURL:()=> 'https://example.com/avatar.png'};
const accessMember={roles:{cache:new Map([['1571956072892342291',{}]])}};
const funded=()=>({...defaultWallet(),coins:10000});
const controls=p=>p.components.slice(1);
const container=p=>p.components[0].toJSON();
const header=p=>container(p).components[0].components[0].content;
const stats=p=>container(p).components.find(c=>c.type===10).content;
const countComponents=c=>1+(c.components||[]).reduce((n,x)=>n+countComponents(x),0)+(c.accessory?countComponents(c.accessory):0);
test('daily is free, exactly 250, and has persistent cooldown',()=>{const w=defaultWallet();daily(w,100);assert.equal(w.coins,250);assert.throws(()=>daily(w,101));daily(w,100+DAILY_MS);assert.equal(w.coins,500);});
test('amounts, active-round exclusivity, and reserve cap',()=>{const w=funded();assert.throws(()=>begin(w,'crash',-1));assert.throws(()=>begin(w,'crash',11000));const r=begin(w,'crash',100,{},seed,id);assert.equal(w.coins,9900);assert.throws(()=>begin(w,'mines',100));assert.throws(()=>credit(w,MAX_COINS));const result=play(w,id,r.revision,'abandon');assert.equal(result.phase,'cancelled');assert.equal(w.coins,10000);assert.equal(controls(gameView(player,w,result)).length,0);});
test('all games settle once, deterministic proof survives JSON round trip',()=>{
 for(const g of GAMES){const w=funded();let r=begin(w,g,100,g==='roulette'?{choice:'red'}:{},seed,id);const hash=r.hash;
  const ready=gameView(player,w,r);assert.equal(controls(ready).length,1);assert.ok(!JSON.stringify(ready).includes(seed));
  r=play(w,id,0,'start');assert.equal(r.hash,hash);assert.throws(()=>play(w,id,0,'start'));
  if(r.phase!=='done'){const active=gameView(player,w,r);assert.ok(controls(active).length<=5);assert.ok(!JSON.stringify(active).includes(seed));r=play(w,id,r.revision,g==='blackjack'?'stand':'abandon');}
  assert.equal(w.active,null);assert.equal(w.games,1);assert.equal(w.coins,9900+r.payout);assert.equal(w.profit,r.payout-100);assert.ok(verifyRound(JSON.parse(JSON.stringify(r))));assert.equal(verifyRound({...r,payout:r.payout+1}),false);assert.throws(()=>play(w,id,r.revision,'start'));const rows=controls(gameView(player,w,r));assert.equal(rows.at(-1).components.length,3);assert.ok(rows.length<=5);
  assert.ok(JSON.stringify(fairView(player,w)).includes('Verified'));
 }
});
test('mines cashout, tower cashout and crash cashout',()=>{
 for(const g of ['mines','towers','crash']){const w=funded();let r=begin(w,g,100,{},seed,id);r=play(w,id,0,'start');
  if(g==='mines'){const safe=Array.from({length:20},(_,i)=>i).find(i=>!r.hazards.includes(i));r=play(w,id,r.revision,'cell'+safe);}
  if(g==='towers'){const safe=[0,1,2,3].find(i=>!r.hazards[0].includes(i));r=play(w,id,r.revision,'tile'+safe);}
  r=play(w,id,r.revision,'cash');assert.ok(r.payout>=100);assert.ok(verifyRound(r));
 }
});
test('blackjack correctly handles soft aces',()=>{assert.equal(handValue([0,13,9]),12);assert.equal(handValue([0,12]),21);});
test('voice credit is deduplicated, daily cap resets',()=>{const w=defaultWallet();const now=Date.UTC(2026,11,13);assert.ok(voiceCredit(w,now));assert.equal(voiceCredit(w,now+100),false);for(let i=1;i<130;i++)voiceCredit(w,now+i*60000);assert.equal(w.vcToday,120);assert.equal(w.coins,120);assert.ok(voiceCredit(w,now+86400000));assert.equal(w.vcToday,1);assert.ok(container(walletView(player,w,now+86400000)));});
test('manifest uses 1 guild command, admin grant checks Administrator',()=>{const j=command.data.toJSON();assert.equal(j.name,'coins');assert.equal(command.registrationScope,'guild');assert.equal(j.options.length,10);assert.ok(!j.options.some(o=>o.name==='give'));assert.ok(!j.options.some(o=>o.name==='balance'));assert.equal(canGrant({memberPermissions:{has:()=>false}}),false);assert.equal(canGrant({memberPermissions:{has:()=>true}}),true);});
test('database wallet updates are transactional and disabled without PostgreSQL',async()=>{
 const {walletTransaction}=await import('../src/services/arcade/store.js');
 const calls=[];let saved;
 const conn={query:async(sql,params)=>{
  calls.push(sql);
  if(sql.startsWith('SELECT state'))return {rows:[{state:defaultWallet()}]};
  if(sql.startsWith('UPDATE divine_arcade_wallets'))saved=JSON.parse(params[2]);
  return {rows:[],rowCount:1};
 },release(){calls.push('RELEASE');}};
 const pool={connect:async()=>conn};
 const client={db:{db:{pool},isAvailable:()=>true}};
 await assert.rejects(()=>walletTransaction({db:{isAvailable:()=>false}},'g','u',()=>{}),/persistent database required/);
 const result=await walletTransaction(client,'g','u',w=>daily(w,100));
 assert.equal(result.wallet.coins,250);assert.equal(saved.coins,250);
 assert.ok(calls.some(s=>s.includes('FOR UPDATE')));assert.equal(calls.at(-2),'COMMIT');
 await assert.rejects(()=>walletTransaction(client,'g','u',()=>{throw new Error('failure');}),/failure/);
 assert.equal(calls.at(-2),'ROLLBACK');assert.equal(calls.at(-1),'RELEASE');
});
test('public coin and balance commands defer without ephemeral flags, with owner-bound buttons',async()=>{
 const {default:balance}=await import('../src/commands/Economy/balance.js');
 const {handleArcadeButton}=await import('../src/services/arcade/interface.js');
 const prev=process.env.TEST_GUILD_ID;process.env.TEST_GUILD_ID='guild';
 try{
  const conn={async query(sql){if(sql.startsWith('SELECT state'))return {rows:[{state:defaultWallet()}]};return {rows:[],rowCount:1};},release(){}};
  const client={db:{db:{pool:{connect:async()=>conn}},isAvailable:()=>true}};
  const deferred=[];const replies=[];
  const i={guildId:'guild',member:accessMember,user:player,id:'interaction',options:{getSubcommand:()=> 'daily',getUser:()=>null},deferReply:async(...args)=>{deferred.push(args);i.deferred=true;},editReply:async p=>{replies.push(p);}};
  await command.execute(i,null,client);await balance.execute(i,null,client);
  assert.deepEqual(deferred,[[],[]]);assert.equal(replies.length,2);assert.match(header(replies[0]),/DAILY CLAIMED/);assert.match(header(replies[1]),/BALANCE/);
  const w=funded(),r=begin(w,'crash',100,{},seed,id);
  const button=controls(gameView(player,w,r))[0].components[0].data.custom_id;assert.equal(button.split(':')[1],player.id);
  let rejected;
  await handleArcadeButton({guildId:'guild',user:{id:'other'},reply:async p=>{rejected=p;}},null,button.split(':').slice(1));
  assert.match(rejected.content,/Only the player/);assert.equal(rejected.flags,64);
 }finally{if(prev===undefined)delete process.env.TEST_GUILD_ID;else process.env.TEST_GUILD_ID=prev;}
});
test('all game illustrations are valid PNG attachments with no external image dependency',()=>{
 for(const g of GAMES){const w=funded();let r=begin(w,g,100,g==='roulette'?{choice:'red'}:{},seed,id);r=play(w,id,0,'start');
  const payload=gameView(player,w,r);const file=payload.files[0];
  assert.equal(file.name,'divine-result.png');assert.equal(file.attachment.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(container(payload).components.find(c=>c.type===12).items[0].media.url,'attachment://divine-result.png');
  assert.ok( file.attachment.length<1000000);
 }
});
test('standalone give is admin-only, public, credits the same wallet and formats big amounts',async()=>{
 const {default:give}=await import('../src/commands/Economy/give.js');
 assert.equal(give.data.toJSON().name,'give');assert.equal(give.data.toJSON().default_member_permissions,'8');assert.equal(give.registrationScope,'guild');
 const prev=process.env.TEST_GUILD_ID;process.env.TEST_GUILD_ID='guild';
 try{
  let state=defaultWallet(),grants=0;const conn={async query(sql,params){
   if(sql.startsWith('SELECT state'))return {rows:[{state}]};
   if(sql.startsWith('INSERT INTO divine_arcade_grants'))return {rowCount:grants++===0?1:0};
   if(sql.startsWith('UPDATE divine_arcade_wallets'))state=JSON.parse(params[2]);
   return {rows:[],rowCount:1};
  },release(){}};
  const client={db:{db:{pool:{connect:async()=>conn}},isAvailable:()=>true}};
  let denied,replies=[],deferred=[];const member={...player,id:'recipient'};
  const i={guildId:'guild',id:'grant1',user:player,memberPermissions:{has:()=>false},options:{getUser:()=>member,getInteger:()=>100000000000},reply:async p=>{denied=p;},deferReply:async(...a)=>{deferred.push(a);i.deferred=true;},editReply:async p=>{replies.push(p);}};
  await give.execute(i,null,client);assert.match(denied.content,/administrators/);assert.equal(state.coins,0);
  i.memberPermissions.has=()=>true;
  await give.execute(i,null,client);assert.deepEqual(deferred,[[]]);assert.equal(state.coins,100000000000);
  const e=replies[0];assert.match(header(e),/ADMIN GIVE/);assert.match(stats(e),/AMOUNT/);assert.match(stats(e),/USER BALANCE/);assert.match(stats(e),/100,000,000,000/);
  await give.execute(i,null,client);assert.equal(state.coins,100000000000);assert.match(replies[1].content,/already been processed/);
 }finally{if(prev===undefined)delete process.env.TEST_GUILD_ID;else process.env.TEST_GUILD_ID=prev;}
});

test('results retain three replay buttons and boards reveal disabled tiles',()=>{
 for(const g of GAMES){const w=funded();let r=begin(w,g,100,g==='roulette'?{choice:'black'}:{},seed,id);r=play(w,id,0,'start');if(r.phase!=='done')r=play(w,id,r.revision,'abandon');
  const payload=gameView(player,w,r),buttons=payload.components.at(-1).toJSON().components;
  assert.deepEqual(buttons.map(b=>b.custom_id.split(':').at(-1)),['replay-half','replay-same','replay-double']);
  assert.deepEqual(buttons.map(b=>b.disabled),[false,false,false]);
  for(const row of controls(payload).slice(0,-1))for(const b of row.toJSON().components)assert.equal(b.disabled,true);
  const before=w.coins,next=replayRound(w,r.id,r.revision,'replay-half');
  assert.equal(next.wager,50);assert.equal(w.coins,before-50+(next.phase==='done'?next.payout:0));assert.notEqual(next.id,r.id);assert.deepEqual(next.settings,r.settings);
  assert.throws(()=>replayRound(w,r.id,r.revision,'replay-half'));
  assert.ok(verifyRound(r));
 }
});
test('replay cannot exceed wallet or wager limit; half wager rounds down',()=>{
 const w=funded();let r=begin(w,'roulette',1,{choice:'red'},seed,id);r=play(w,id,0,'start');
 const buttons=gameView(player,w,r).components.at(-1).toJSON().components;assert.equal(buttons[0].disabled,true);
 assert.throws(()=>replayRound(w,r.id,r.revision,'replay-half'));
});
test('successful public replay dispatch starts a new round; stale clicks cannot debit twice',async()=>{
 const {handleArcadeButton}=await import('../src/services/arcade/interface.js');
 const prev=process.env.TEST_GUILD_ID;process.env.TEST_GUILD_ID='guild';
 try{
  let state=funded(),r=begin(state,'roulette',100,{choice:'red'},seed,id);r=play(state,id,0,'start');
  const before=state.coins,button=gameView(player,state,r).components.at(-1).toJSON().components[1];
  const conn={async query(sql,params){if(sql.startsWith('SELECT state'))return {rows:[{state:structuredClone(state)}]};
   if(sql.startsWith('UPDATE divine_arcade_wallets'))state=JSON.parse(params[2]);return {rows:[],rowCount:1};},release(){}};
  const client={db:{db:{pool:{connect:async()=>conn}},isAvailable:()=>true}};
  let payload,error;const i={guildId:'guild',member:accessMember,user:player,deferUpdate:async()=>{i.deferred=true;},editReply:async p=>{payload=p;},followUp:async p=>{error=p;}};
  await handleArcadeButton(i,client,button.custom_id.split(':').slice(1));assert.equal(state.coins,before-100+state.last.payout);assert.match(header(payload),/RESULT/);assert.equal(controls(payload)[0].components.length,3);const settled=state.coins;
  await handleArcadeButton(i,client,button.custom_id.split(':').slice(1));assert.equal(state.coins,settled);assert.match(error.content,/no longer replayable/);
 }finally{if(prev===undefined)delete process.env.TEST_GUILD_ID;else process.env.TEST_GUILD_ID=prev;}
});

test('native large-heading cards fit Discord component limits with all interactive controls',()=>{
 for(const g of GAMES){
  const w=funded();let r=begin(w,g,100,g==='roulette'?{choice:'red'}:{},seed,id);
  for(const phase of ['ready','active','done']){
   if(phase==='active')r=play(w,id,r.revision,'start');
   if(phase==='done'&&r.phase!=='done')r=play(w,id,r.revision,'abandon');
   const p=gameView(player,w,r),json=p.components.map(c=>c.toJSON());
   assert.equal(p.flags,32768);assert.deepEqual(p.embeds,[]);assert.equal(p.content,null);
   assert.match(header(p),/^## /);assert.match(stats(p),/<:0001_asulacoin:1581529966770659400>/);
   assert.equal(container(p).components[0].accessory.type,11);
   assert.ok(json.reduce((n,c)=>n+countComponents(c),0)<=40);
   assert.ok(controls(p).length<=5);
  }
 }
});

test('Coins cards render without legacy embeds, even if global embed styling strips footers',async()=>{
 const {EmbedBuilder}=await import('discord.js');
 const {dailyView,giveView}=await import('../src/services/arcade/interface.js');
 const original=EmbedBuilder.prototype.toJSON;
 EmbedBuilder.prototype.toJSON=function(){throw new Error('Legacy embed rendering must not be invoked');};
 try{
  const w=funded();daily(w,Date.now());
  for(const p of [walletView(player,w),dailyView(player,w),giveView(player,w,250,player),fairView(player,w)]){
   assert.equal(p.flags,32768);assert.match(container(p).components.at(-1).content,/Divine Coins/);
  }
  let r=begin(w,'blackjack',100,{},seed,id);
  assert.match(header(gameView(player,w,r)),/READY/);
  r=play(w,id,r.revision,'start');
  if(r.phase!=='done')r=play(w,id,r.revision,'stand');
  const p=gameView(player,w,r);
  assert.match(container(p).components.at(-1).content,/Fair nonce/);assert.equal(controls(p).at(-1).components.length,3);
  assert.doesNotThrow(()=>walletView({id:'1',username:'No avatar'},w).components[0].toJSON());
 }finally{EmbedBuilder.prototype.toJSON=original;}
});

test('server emoji lookup respects animated icons, explicit IDs and restricted emoji fallbacks',async()=>{
 const {iconText,iconButton,decorateText}=await import('../src/services/arcade/emojis.js');
 const guild={emojis:{cache:new Map([
  ['1',{id:'1',name:'goldcoin',animated:true,available:true}],
  ['2',{id:'2',name:'divine_coin'}],
  ['3',{id:'3',name:'gem',roles:{cache:new Map([['role',{}]])}}],
 ])}};
 assert.equal(iconText(guild,'coin'),'<:0001_asulacoin:1581529966770659400>');assert.equal(iconText(guild,'gem'),'💎');
 assert.deepEqual(iconButton(guild,'coin'),{id:'1',name:'goldcoin',animated:true});
 const old=process.env.DIVINE_COINS_EMOJIS;process.env.DIVINE_COINS_EMOJIS='{"coin":"2"}';
 try{assert.match(decorateText(guild,'🪙 100'),/<:0001_asulacoin:1581529966770659400>/);}finally{if(old===undefined)delete process.env.DIVINE_COINS_EMOJIS;else process.env.DIVINE_COINS_EMOJIS=old;}
});
test('all original emoji PNGs are transparent 128px, setup only creates missing icons and can be rerun',async()=>{
 const {ICONS,renderEmoji,setupCoinEmojis}=await import('../src/services/arcade/emojis.js');
 for(const key of Object.keys(ICONS)){
  const art=renderEmoji(key);assert.equal(art.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(art.readUInt32BE(16),128);assert.equal(art.readUInt32BE(20),128);assert.equal(art[25],6);assert.ok(art.length<256000);
 }
 const cache=new Map([['1',{id:'1',name:'coin'}]]);let creates=0;
 const guild={id:'guild',emojis:{cache,fetch:async()=>cache,create:async({name,attachment})=>{assert.ok(Buffer.isBuffer(attachment));const e={id:String(++creates+1),name};cache.set(e.id,e);return e;}}};
 const results=await setupCoinEmojis(guild);assert.equal(results.length,12);assert.equal(results[0].status,'configured');assert.equal(creates,11);
 assert.ok((await setupCoinEmojis(guild)).every(r=>r.status==='reused'||r.status==='configured'));assert.equal(creates,11);
 const fallback={id:'full',emojis:{cache:new Map(),fetch:async()=>{},create:async()=>{throw Object.assign(new Error('Full'),{code:30008});}}};
 assert.ok((await setupCoinEmojis(fallback)).slice(1).every(r=>r.status==='unavailable'&&r.reason==='emoji slots full'));
});
test('large Coins cards and replay buttons actually send guild custom emoji IDs',()=>{
 const cache=new Map([['100',{id:'100',name:'coin',animated:true}],['101',{id:'101',name:'blackjack'}],['102',{id:'102',name:'half'}]]);
 const guild={emojis:{cache}},w=funded();
 assert.match(stats(walletView(player,w,Date.now(),guild)),/<:0001_asulacoin:1581529966770659400>/);
 let r=begin(w,'blackjack',100,{},seed,id);
 const ready=gameView(player,w,r,guild);
 assert.match(header(ready),/<:blackjack:101>/);
 assert.equal(controls(ready)[0].toJSON().components[0].emoji.id,'101');
 r=play(w,id,r.revision,'start');if(r.phase!=='done')r=play(w,id,r.revision,'stand');
 const buttons=controls(gameView(player,w,r,guild)).at(-1).toJSON().components;
 assert.equal(buttons[0].emoji.id,'102');assert.equal(buttons[1].emoji.id,'101');
});
test('emoji installation is gated to administrators and never enters wallet transaction',async()=>{
 const prev=process.env.TEST_GUILD_ID;process.env.TEST_GUILD_ID='guild';
 try{
  let denied,reply,deferral;
  const cache=new Map();let n=0;
  const guild={id:'guild',emojis:{cache,fetch:async()=>cache,create:async({name})=>{const e={name,id:String(++n)};cache.set(e.id,e);return e;}}};
  const i={guildId:'guild',guild,user:player,memberPermissions:{has:()=>false},options:{getSubcommand:()=> 'setupemojis'},reply:async p=>denied=p,deferReply:async p=>deferral=p,editReply:async p=>reply=p};
  await command.execute(i,null,null);assert.match(denied.content,/administrators/);assert.equal(n,0);
  i.memberPermissions.has=()=>true;await command.execute(i,null,null);assert.equal(n,11);assert.equal(deferral.flags,64);assert.match(reply.content,/created/);
 }finally{if(prev===undefined)delete process.env.TEST_GUILD_ID;else process.env.TEST_GUILD_ID=prev;}
});

test('new slash rounds skip the ready confirmation and reserve coins only once',async()=>{
 const prev=process.env.TEST_GUILD_ID;process.env.TEST_GUILD_ID='guild';
 try{
  let state=funded(),payload;const conn={async query(sql,params){if(sql.startsWith('SELECT state'))return {rows:[{state:structuredClone(state)}]};if(sql.startsWith('UPDATE divine_arcade_wallets'))state=JSON.parse(params[2]);return {rows:[],rowCount:1};},release(){}};
  const client={db:{db:{pool:{connect:async()=>conn}},isAvailable:()=>true}};
  const i={guildId:'guild',member:accessMember,user:player,options:{getSubcommand:()=> 'mines',getInteger:k=>k==='wager'?100:3},deferReply:async()=>{i.deferred=true},editReply:async p=>payload=p};
  await command.execute(i,null,client);assert.equal(state.active.phase,'playing');assert.equal(state.coins,9900);assert.equal(controls(payload).length,5);assert.doesNotMatch(header(payload),/READY/);
 }finally{if(prev===undefined)delete process.env.TEST_GUILD_ID;else process.env.TEST_GUILD_ID=prev;}
});
test('donation locks both wallets in ordered transaction, preserves game stats and rejects duplicate or unaffordable transfers',async()=>{
 const {donateCoins}=await import('../src/services/arcade/store.js');
 const initial={a:{...funded(),coins:400},b:{...funded(),coins:100}};
 let state=structuredClone(initial),audit=new Set(),snapshot,locks=[];
 const conn={async query(sql,p){
  if(sql==='BEGIN'){snapshot=[structuredClone(state),new Set(audit)];}
  if(sql==='ROLLBACK'&&snapshot){[state,audit]=snapshot;}
  if(sql.startsWith('SELECT state')){locks.push(p[1]);return {rows:[{state:structuredClone(state[p[1]])}]};}
  if(sql.startsWith('INSERT INTO divine_arcade_donations')){if(audit.has(p[0]))return {rowCount:0};audit.add(p[0]);return {rowCount:1};}
  if(sql.startsWith('UPDATE divine_arcade_wallets'))state[p[1]]=JSON.parse(p[2]);return {rows:[],rowCount:1};
 },release(){}};
 const client={db:{db:{pool:{connect:async()=>conn}},isAvailable:()=>true}};
 const result=await donateCoins(client,'guild','b','a',50,'one');assert.deepEqual(locks,['a','b']);assert.equal(result.senderWallet.coins,50);assert.equal(result.recipientWallet.coins,450);
 assert.equal(state.a.games,0);assert.equal(state.b.profit,0);
 await assert.rejects(()=>donateCoins(client,'guild','b','a',50,'one'),/already been processed/);
 await assert.rejects(()=>donateCoins(client,'guild','b','a',999,'two'),/enough/);
 await assert.rejects(()=>donateCoins(client,'guild','a','a',1,'three'),/yourself/);
 assert.equal(state.a.coins,450);assert.equal(state.b.coins,50);
});
test('role toggle adds or removes exact role with permission and hierarchy guards',async()=>{
 const {default:cmd}=await import('../src/commands/Moderation/r.js');
 const {PermissionFlagsBits}=await import('discord.js');
 const role={id:'123456789012345678',name:'Dictator',managed:false,editable:true,permissions:0n};
 const cache=new Map(),highest={comparePositionTo:()=>1};
 const target={id:'target',manageable:true,roles:{highest,cache,add:async id=>cache.set(id,role),remove:async id=>cache.delete(id)}};
 let response;const guild={id:'guild',ownerId:'owner',roles:{fetch:async()=>new Map([[role.id,role]])},members:{me:{permissions:{has:()=>true}},fetch:async()=>target}};
 const i={guild,member:{id:'actor',roles:{highest},permissions:{has:()=>true}},options:{getUser:()=>({id:'target'}),getString:()=> 'dictator'},reply:async p=>response=p};
 await cmd.execute(i);assert.ok(cache.has(role.id));assert.match(response.embeds[0].description,/Added/);assert.match(response.embeds[0].description,/1581530056809779290/);
 await cmd.execute(i);assert.ok(!cache.has(role.id));assert.match(response.embeds[0].description,/Removed/);
 i.member.permissions.has=()=>false;await cmd.execute(i);assert.match(response.embeds[0].description,/Manage Roles/);assert.ok(!cache.has(role.id));
});

test('positive and negative profit/net use the requested animated emojis; zero is neutral',()=>{
 const win='<a:a_aa_euphia_money:1570477226850525265>',loss='<a:a_aa_euphia_cry_scared_shiver:1470155199380193290>';
 for(const [amount,emoji] of [[100,win],[-100,loss],[0,null]]){
  const w={...funded(),profit:amount},body=stats(walletView(player,w));
  assert.equal(body.includes(win),emoji===win);assert.equal(body.includes(loss),emoji===loss);
 }
 const w=funded();let r=begin(w,'crash',100,{},seed,id);r=play(w,id,0,'start');r=play(w,id,r.revision,'abandon');
 assert.ok(stats(gameView(player,w,r)).includes(loss));
 assert.ok(!stats(gameView(player,w,r)).includes(win));
});

test('coin access is limited to exactly four roles, with no permission bypass',async()=>{
 const {hasCoinAccess,COIN_ACCESS_ROLE_IDS}=await import('../src/services/arcade/access.js');
 const ids=['1571956072892342291','1571956072896532673','1571956072934154370','1571956072942411897'];
 assert.deepEqual(COIN_ACCESS_ROLE_IDS,ids);
 for(const role of ids){
  assert.equal(hasCoinAccess({guildId:'guild',member:{roles:{cache:new Map([[role,{}]])}}}),true);
  assert.equal(hasCoinAccess({guildId:'guild',member:{roles:[role]}}),true);
 }
 assert.equal(hasCoinAccess({guildId:'guild',member:{roles:{cache:new Map([['other',{}]])}},memberPermissions:{has:()=>true}}),false);
 assert.equal(hasCoinAccess({guildId:'guild'}),false);
 assert.equal(hasCoinAccess({member:accessMember}),false);
});
test('unapproved members cannot start any coin subcommand, read balance, or use old buttons',async()=>{
 const {default:balance}=await import('../src/commands/Economy/balance.js');
 const {handleArcadeButton}=await import('../src/services/arcade/interface.js');
 const prev=process.env.TEST_GUILD_ID;process.env.TEST_GUILD_ID='guild';
 try{
  let responses=[];
  const i={guildId:'guild',user:player,member:{roles:{cache:new Map()}},memberPermissions:{has:()=>true},
   options:{getSubcommand:()=>'',getUser:()=>null},reply:async p=>responses.push(p),
   deferReply:async()=>assert.fail('Unauthorized command deferred'),deferUpdate:async()=>assert.fail('Unauthorized button deferred')};
  for(const sub of [...GAMES,'daily','resume','abandon','fair']){
   i.options.getSubcommand=()=>sub;
   await command.execute(i,null,null);
  }
  await balance.execute(i,null,null);
  for(const action of ['start','stand','cashout','replay-same','replay-half','replay-double']){
   await handleArcadeButton(i,null,[player.id,id,'0',action]);
  }
  assert.equal(responses.length,GAMES.length+4+1+6);
  for(const response of responses){assert.match(response.content,/do not have a role/);assert.equal(response.flags,64);}
 }finally{if(prev===undefined)delete process.env.TEST_GUILD_ID;else process.env.TEST_GUILD_ID=prev;}
});

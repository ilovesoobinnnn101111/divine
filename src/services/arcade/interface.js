import { hasCoinAccess, COIN_ACCESS_DENIED } from './access.js';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, PermissionFlagsBits, ContainerBuilder, SectionBuilder, TextDisplayBuilder, ThumbnailBuilder, MediaGalleryBuilder, MediaGalleryItemBuilder } from 'discord.js';
import { ArcadeError, DAILY_AMOUNT, DAILY_MS, format, handValue, cardLabel, multiplier, play, verifyRound, replayRound, replayAmount, canReplay } from './game.js';
import { walletTransaction } from './store.js';
import { renderGameArt } from './art.js';
import { decorateText, iconButton, iconText } from './emojis.js';
export const configuredGuild=()=> (process.env.TEST_GUILD_ID||process.env.GUILD_ID||'').trim();
export const allowed=i=>!!i.guildId&&i.guildId===configuredGuild();
const NAME={roulette:'Roulette',blackjack:'Blackjack',mines:'Mines',towers:'Towers',crash:'Crash'};
const COLOR=0xF2F0F4;
const coin=n=>'🪙 `'+format(n)+'`';
const stat=(name,value,inline=false)=>({name:name.toUpperCase(),value:String(value),inline});
const value=n=>'`'+format(n)+'`';
const signed=n=>'🪙 `'+(n>=0?'+':'')+format(n)+'`';
const profit=n=>signed(n)+(n>0?' <a:a_aa_euphia_money:1585418986483351552>':n<0?' <a:a_aa_euphia_cry_scared_shiver:1470155199380193290>':'');
const clean=s=>String(s||'').replace(/[\r\n]/g,' ').slice(0,80);
function frame(user,title,guild,icon='coin'){
 // Keep Coins presentation data independent of the bot's legacy embed styling.
 // Only the final native Components V2 builders interact with Discord.js.
 const data={
  title, guild, icon,
  avatar:user.displayAvatarURL?.({size:128}),
  footer:clean(user.username)+' · Divine Coins · no cash value',
  timestamp:Date.now(),
  fields:[],
 };
 return {
  data,
  setDescription(description){data.description=description;return this;},
  addFields(...fields){data.fields.push(...fields);return this;},
  setFooter({text}){data.footer=text;return this;},
 };
}
const display=content=>new TextDisplayBuilder().setContent(content);
const smallStat=new Set(['COMMITMENT','SHA-256 COMMITMENT','REVEALED SEED','ROUND','MOVES']);
function output(embed,components=[],art=null){
 // Use native Components V2 text displays instead of tiny legacy embed fields.
 // Heading Markdown is rendered at Discord's native heading sizes, not an image.
 const e=embed.data,container=new ContainerBuilder().setAccentColor(COLOR);
 const heading=display('## ***'+e.title+'*** '+iconText(e.guild,e.icon));
 const header=[heading];
 if(e.description)header.push(display(decorateText(e.guild,e.description).split('\n').map(line=>line.startsWith('> ')?line:line).join('\n')));
 if(e.avatar){
  const section=new SectionBuilder().addTextDisplayComponents(...header)
   .setThumbnailAccessory(new ThumbnailBuilder().setURL(e.avatar));
  container.addSectionComponents(section);
 }else container.addTextDisplayComponents(...header);
 if(e.fields?.length){
  const stats=e.fields.map(f=>smallStat.has(f.name)
   ?'**'+f.name+'**\n'+f.value
   :'**'+f.name+'**\n> '+f.value).join('\n');
  container.addTextDisplayComponents(display(decorateText(e.guild,stats)));
 }
 if(art)container.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL('attachment://divine-result.png')));
 const ts=Math.floor(e.timestamp/1000);
 container.addTextDisplayComponents(display('-# '+(e.footer||'Divine Coins · virtual coins')+' · <t:'+ts+':t>'));
 // Clearing legacy content/embeds also upgrades old game messages when a player clicks.
 return {flags:MessageFlags.IsComponentsV2,content:null,embeds:[],components:[container,...components],attachments:[],...(art?{files:[{attachment:art,name:'divine-result.png'}]}:{}),allowedMentions:{parse:[]}};
}
export function walletView(user,w,now=Date.now(),guild){
 const embed=frame(user,'BALANCE',guild).setDescription('🪙 **'+clean(user.username)+'’s wallet**')
 .addFields(stat('Balance',coin(w.coins)),stat('Games',value(w.games),true),stat('Wins',value(w.wins),true),
 stat('Profit',profit(w.profit)),stat('VC today',coin(w.vcDay===new Date(now).toISOString().slice(0,10)?w.vcToday:0)));
 return output(embed);
}
export function dailyView(user,w,guild){
 return output(frame(user,'DAILY CLAIMED',guild).setDescription('🟡 **Come back in 20 hours for more.**\nNext claim <t:'+Math.ceil((w.lastDaily+DAILY_MS)/1000)+':R>')
 .addFields(stat('Reward',signed(DAILY_AMOUNT)+' 🟢'),stat('User balance',coin(w.coins))));
}
export function giveView(user,w,amount,admin,guild){
 const embed=frame(user,'ADMIN GIVE',guild).setDescription('🪙 **<@'+user.id+'> received coins.**')
 .addFields(stat('Amount',signed(amount)+' 🟢'),stat('User balance',coin(w.coins)));
 if(admin?.username)embed.setFooter({text:clean(admin.username)+' · Divine Coins · no cash value'});
 return output(embed);
}
const makeButton=(r,action,label,style=ButtonStyle.Secondary,disabled=false,icon)=>{
 const button=new ButtonBuilder().setCustomId('divinearcade:'+r.ownerId+':'+r.id+':'+r.revision+':'+action).setStyle(style).setDisabled(disabled);
 if(label)button.setLabel(label);
 if(icon)button.setEmoji(iconButton(r.uiGuild,icon));
 return button;
};
const row=(...buttons)=>new ActionRowBuilder().addComponents(buttons);
function resultLabel(r){return r.payout>r.wager?'WIN 🟢':r.payout===r.wager?'PUSH ⚪':'LOSS 🔴';}
function replayRow(w,r){
 const verb={blackjack:'Deal',roulette:'Spin',crash:'Fly again',mines:'Play again',towers:'Play again'}[r.game];
 return row(...[['replay-half','½ ',ButtonStyle.Secondary],['replay-same',verb+' ',ButtonStyle.Success],['replay-double','2× ',ButtonStyle.Secondary]].map(([action,label,style])=>
  makeButton(r,action,label+format(replayAmount(r.wager,action)),style,!canReplay(w,r,action),action==='replay-half'?'half':action==='replay-double'?'double':gameIcon(r.game))));
}
function minesRows(r,done){
 return Array.from({length:4},(_,i)=>row(...Array.from({length:5},(_,j)=>{
  const n=i*5+j,opened=r.opened.includes(n),bad=r.hazards.includes(n);
  const label=(done||opened)?'':'▫️';
  const style=(done||opened)?bad?ButtonStyle.Danger:ButtonStyle.Success:ButtonStyle.Secondary;
  return makeButton(r,'cell'+n,label,style,done||opened,(done||opened)?bad?'mine':'gem':undefined);
 })));
}
function towerRows(r,done){
 if(!done)return [row(...Array.from({length:4},(_,j)=>makeButton(r,'tile'+j,String(j+1),ButtonStyle.Secondary,false,'gate')))];
 // Discord permits only five action rows: retain four visible floors, full nine-floor board in the artwork.
 const count=Math.min(4,r.hazards.length),offset=Math.max(0,Math.min(r.hazards.length-count,r.picks.length-1));
 return Array.from({length:count},(_,i)=>{
  const floor=offset+count-i-1;
  return row(...Array.from({length:4},(_,j)=>makeButton(r,'closed'+floor+'-'+j,'',r.picks[floor]===j?(r.hazards[floor].includes(j)?ButtonStyle.Danger:ButtonStyle.Success):ButtonStyle.Secondary,true,r.hazards[floor].includes(j)?'mine':'gem')));
 });
}
function selection(r){return r.settings.choice==='number'?String(r.settings.number):r.settings.choice.toUpperCase();}
const START={roulette:'Spin',blackjack:'Deal',mines:'Reveal board',towers:'Climb',crash:'Launch'};
const gameIcon=g=>({mines:'gem',towers:'gate',blackjack:'blackjack',roulette:'roulette',crash:'crash'}[g]||'coin');
export function gameView(user,w,r,guild){
 r={...r,ownerId:user.id,uiGuild:guild};
 const done=r.phase==='done',ready=r.phase==='ready';
 const embed=frame(user,NAME[r.game].toUpperCase()+(done?' RESULT':ready?' READY':r.phase==='cancelled'?' CANCELLED':''),guild,gameIcon(r.game));
 const components=[];
 if(r.phase==='cancelled')return output(embed.setDescription('**Unplayed round cancelled.** Your wager was returned.').addFields(stat('User balance',coin(w.coins))));
 if(ready){
  embed.setDescription('**'+START[r.game]+' to begin.**')
  .addFields(stat('Bet',coin(r.wager)),stat('User balance',coin(w.coins)));
  if(r.game==='roulette')embed.addFields(stat('Selection',selection(r)));
  if(r.game==='mines')embed.addFields(stat('Mines',value(r.settings.mines)));
  if(r.game==='towers')embed.addFields(stat('Difficulty',r.settings.difficulty.toUpperCase()));
  embed.addFields(stat('Commitment','`'+r.hash+'`'));
  components.push(row(makeButton(r,'start',START[r.game]+' '+format(r.wager),ButtonStyle.Success,false,gameIcon(r.game)),makeButton(r,'abandon','Cancel',ButtonStyle.Secondary)));
  return output(embed,components);
 }
 const bet=stat('Bet',coin(r.wager)),balance=stat('User balance',coin(w.coins));
 if(r.game==='blackjack'){
  const dealer=done?r.dealer.map(cardLabel).join(' ')+' · **'+handValue(r.dealer)+'**':cardLabel(r.dealer[0])+'  ▧';
  embed.setDescription('**♠ Dealer** '+dealer+'\n**♣ You** '+r.player.map(cardLabel).join(' ')+' · **'+handValue(r.player)+'**'+(done?' · **'+r.reason.toUpperCase()+'**':''));
  embed.addFields(bet,stat('Wagered',coin(r.wager)),...(done?[stat('Result',resultLabel(r))]:[]));
  if(!done)components.push(row(makeButton(r,'hit','Hit',ButtonStyle.Primary,false,'blackjack'),makeButton(r,'stand','Stand',ButtonStyle.Secondary)));
 }else if(r.game==='roulette'){
  const color=iconText(guild,'roulette');
  embed.setDescription('**'+color+' The ball landed on '+r.color+' '+r.result+'.**\n> '+selection(r));
  embed.addFields(stat('Wager',coin(r.wager)),stat('Result',r.color.toUpperCase()+' `'+r.result+'`'),stat('Outcome',resultLabel(r)));
 }else if(r.game==='mines'){
  embed.setDescription(done?'**'+(r.reason==='Mine revealed'?'💥 You hit a mine':r.reason)+'.**':'**Select a tile to reveal a crystal.**');
  embed.addFields(stat('Wager',coin(r.wager)),stat('Mines',value(r.settings.mines)),...(done?[stat('Result',resultLabel(r))]:[]),
  stat('Multiplier',done&&r.payout===0?'`0.00×`':'`'+Math.min(36,multiplier(r)).toFixed(2)+'×`'));
  components.push(...minesRows(r,done));
  if(!done)components.push(row(makeButton(r,'cash','Cash out '+format(Math.floor(r.wager*Math.min(36,multiplier(r)))),ButtonStyle.Success,r.opened.length===0)));
 }else if(r.game==='towers'){
  embed.setDescription(done?'**'+(r.reason==='Tower trap'?'💥 A trap ended your climb':r.reason)+'.**':'**Choose a gate on the next floor.**');
  embed.addFields(bet,stat('Difficulty',r.settings.difficulty.toUpperCase()),stat('Floor','`'+r.floor+'/9`'),stat('Multiplier',done&&r.payout===0?'`0.00×`':'`'+Math.min(36,multiplier(r)).toFixed(2)+'×`'));
  components.push(...towerRows(r,done));
  if(!done)components.push(row(makeButton(r,'cash','Cash out '+format(Math.floor(r.wager*Math.min(36,multiplier(r)))),ButtonStyle.Success,r.floor===0)));
 }else if(r.game==='crash'){
  const crashed=done&&r.reason==='Crashed',cashed=done&&r.reason==='Cashed out',point=(crashed?r.crashAt:r.step)/100;
  embed.setDescription(cashed?'**Collected at '+(r.step/100).toFixed(2)+'× · '+coin(r.payout)+'**\n💥 Flight ended at '+(r.crashAt/100).toFixed(2)+'×.':'**'+(crashed?'💥 Flight ended at ':done?'Flight closed at ':'🚀 Current multiplier: ')+point.toFixed(2)+'×'+(done?'.':'')+'**');
  embed.addFields(bet,stat('Cashed out',done&&r.payout>0?'`'+(r.step/100).toFixed(2)+'×`':'—'),stat(done?'Crash point':'Multiplier',done?'`'+(r.crashAt/100).toFixed(2)+'×`':'`'+point.toFixed(2)+'×`'));
  if(!done)components.push(row(makeButton(r,'next','Advance +0.25×',ButtonStyle.Primary,false,'crash'),makeButton(r,'cash','Cash out '+format(Math.floor(r.wager*multiplier(r))),ButtonStyle.Success)));
 }
 if(done){
  embed.addFields(stat('Return',coin(r.payout)),stat('Net',profit(r.payout-r.wager)),balance);
  embed.setFooter({text:clean(user.username)+' · Fair nonce '+r.nonce+' · /coins fair · virtual coins'});
  components.push(replayRow(w,r));
 }else embed.addFields(balance,stat('Commitment','`'+r.hash+'`'));
 return output(embed,components,renderGameArt(r));
}
export function donationView(sender,recipient,amount,senderWallet,recipientWallet,guild){
 return output(frame(sender,'DONATION',guild).setDescription('🪙 **<@'+sender.id+'> donated to <@'+recipient.id+'>.**')
 .addFields(stat('Amount',coin(amount)),stat('Your balance',coin(senderWallet.coins)),stat('Their balance',coin(recipientWallet.coins))));
}
export function fairView(user,w,guild){
 const r=w.last;
 if(!r)return output(frame(user,'FAIRNESS',guild,'push').setDescription('No completed round to verify yet.'));
 return output(frame(user,'ROUND VERIFICATION',guild,'push')
 .setDescription(verifyRound(r)?'**Verified** · Seed commitment and game replay match.':'**Verification failed** · Report this round to staff.')
 .addFields(stat('Round',r.id),stat('Game',NAME[r.game]),stat('Random draws',value(r.nonce)),stat('SHA-256 commitment','`'+r.hash+'`'),stat('Revealed seed','`'+r.seed+'`'),stat('Moves',r.moves.join(', ').slice(0,1000)||'None')));
}
export async function respondError(i,e){
 const payload={content:e instanceof ArcadeError?e.message:'Coins are temporarily unavailable. Try again later.',embeds:[],components:[],allowedMentions:{parse:[]}};
 if(!(e instanceof ArcadeError))console.error('[arcade]',e.stack||e.message);
 if(i.deferred||i.replied)return i.editReply(payload);
 return i.reply({...payload,flags:MessageFlags.Ephemeral});
}
export async function handleArcadeButton(i,client,args){
 if(!allowed(i))return i.reply({content:'Coins are only available in the configured Divine server.',flags:MessageFlags.Ephemeral});
 const owner=args.length===4?args[0]:null;
 if(owner&&owner!==i.user.id)return i.reply({content:'Only the player who started this game can use its buttons.',flags:MessageFlags.Ephemeral});
 if(!hasCoinAccess(i))return i.reply({content:COIN_ACCESS_DENIED,flags:MessageFlags.Ephemeral});
 const [id,rev,action]=args.length===4?args.slice(1):args;
 if(!/^[0-9a-f-]{36}$/.test(id||'')||!/^\d+$/.test(rev||'')||typeof action!=='string')return i.reply({content:'Invalid coin game control.',flags:MessageFlags.Ephemeral});
 try{
  await i.deferUpdate();
  const {wallet,result}=await walletTransaction(client,i.guildId,i.user.id,w=>action.startsWith('replay-')?replayRound(w,id,Number(rev),action):play(w,id,Number(rev),action));
  await i.editReply(gameView(i.user,wallet,result,i.guild));
 }catch(e){
  if(!(e instanceof ArcadeError))console.error('[arcade button]',e.stack||e.message);
  if(i.deferred||i.replied)return i.followUp({content:e instanceof ArcadeError?e.message:'Coins are temporarily unavailable.',flags:MessageFlags.Ephemeral});
  return respondError(i,e);
 }
}
export const canGrant=i=>i.memberPermissions?.has(PermissionFlagsBits.Administrator)===true;

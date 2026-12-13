import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { ArcadeError, DAILY_AMOUNT, DAILY_MS, format, handValue, cardLabel, multiplier, play, verifyRound } from './game.js';
import { walletTransaction } from './store.js';
export const configuredGuild=()=> (process.env.TEST_GUILD_ID||process.env.GUILD_ID||'').trim();
export const allowed=i=>!!i.guildId&&i.guildId===configuredGuild();
const NAME={roulette:'Roulette',blackjack:'Blackjack',mines:'Crystal Mines',towers:'Moon Tower',crash:'Star Flight'};
const COLORS={pink:0xD95387,green:0x6BCB9C,red:0xD47183,neutral:0x695B82};
const coin=n=>'🪙 '+format(n);
const box=(name,value,inline=true)=>({name,value:String(value),inline});
function frame(user,title,color=COLORS.pink){
 return new EmbedBuilder().setColor(color).setTitle(title).setThumbnail(user.displayAvatarURL({size:128}))
 .setFooter({text:'Divine Arcade · free virtual coins · no cash value'}).setTimestamp();
}
export function walletView(user,w,now=Date.now()){
 return {embeds:[frame(user,'✦  Divine wallet').setDescription('**'+user.username.replace(/[*_`]/g,'')+'** · Arcade coins')
 .addFields(box('Balance',coin(w.coins)),box('Games',format(w.games)),box('Wins',format(w.wins)),
 box('Game profit',coin(w.profit)),box('VC today',coin(w.vcDay===new Date(now).toISOString().slice(0,10)?w.vcToday:0)),
 box('Daily reward',w.lastDaily&&now<w.lastDaily+DAILY_MS?'<t:'+Math.ceil((w.lastDaily+DAILY_MS)/1000)+':R>':'Available'))]};
}
export function dailyView(user,w){return {embeds:[frame(user,'✦  Daily reward claimed',COLORS.green).setDescription('Your free coins have been added. Next claim <t:'+Math.ceil((w.lastDaily+DAILY_MS)/1000)+':R>.')
 .addFields(box('Reward','+'+coin(DAILY_AMOUNT)),box('Balance',coin(w.coins)))]};}
export function giveView(user,w,amount){return {embeds:[frame(user,'✦  Arcade grant',COLORS.green).setDescription('<@'+user.id+'> received free arcade coins.')
 .addFields(box('Amount','+'+coin(amount)),box('Balance',coin(w.coins)))],allowedMentions:{parse:[]}};}
const makeButton=(r,action,label,style=ButtonStyle.Secondary,disabled=false)=>new ButtonBuilder().setCustomId('divinearcade:'+r.id+':'+r.revision+':'+action).setLabel(label).setStyle(style).setDisabled(disabled);
const row=(...buttons)=>new ActionRowBuilder().addComponents(buttons);
export function gameView(user,w,r){
 const done=r.phase==='done'||r.phase==='cancelled',ready=r.phase==='ready';
 const embed=frame(user,'✦  '+NAME[r.game]+(done?' · '+r.reason:ready?' · Ready':' · In progress'),done?(r.payout>r.wager?COLORS.green:r.payout<r.wager?COLORS.red:COLORS.neutral):COLORS.pink);
 const components=[];
 embed.addFields(box('Stake',coin(r.wager)),box('Wallet',coin(w.coins)));
 if(r.phase==='cancelled'){embed.setDescription('Unplayed round cancelled. Your stake was returned.');return {embeds:[embed],components:[]};}
 if(ready){
  embed.setDescription('Round ready. The outcome seed is locked in before you reveal the result.\n**Commitment**\n`'+r.hash+'`');
  if(r.game==='roulette')embed.addFields(box('Selection',r.settings.choice==='number'?r.settings.number:r.settings.choice));
  if(r.game==='mines')embed.addFields(box('Hazards',r.settings.mines));
  if(r.game==='towers')embed.addFields(box('Difficulty',r.settings.difficulty));
  components.push(row(makeButton(r,'start',r.game==='roulette'?'Spin':r.game==='blackjack'?'Deal':'Begin',ButtonStyle.Primary),makeButton(r,'abandon','Cancel',ButtonStyle.Secondary)));
 }else{
  if(r.game==='roulette')embed.setDescription('**'+r.result+' · '+r.color.toUpperCase()+'**\nSelection: '+(r.settings.choice==='number'?r.settings.number:r.settings.choice));
  if(r.game==='blackjack'){
   embed.setDescription('**Your hand**  '+r.player.map(cardLabel).join('  ')+' · **'+handValue(r.player)+'**\n**Dealer**  '+(done?r.dealer.map(cardLabel).join('  ')+' · **'+handValue(r.dealer)+'**':cardLabel(r.dealer[0])+'  ▧'));
   if(!done)components.push(row(makeButton(r,'hit','Hit',ButtonStyle.Primary),makeButton(r,'stand','Stand',ButtonStyle.Secondary)));
  }
  if(r.game==='mines'){
   const squares=Array.from({length:20},(_,i)=>r.opened.includes(i)?(r.hazards.includes(i)?'💥':'💎'):done?(r.hazards.includes(i)?'💣':'▫️'):'⬜');
   embed.setDescription(Array.from({length:4},(_,i)=>squares.slice(i*5,i*5+5).join('  ')).join('\n'));
   embed.addFields(box('Crystals',r.opened.filter(i=>!r.hazards.includes(i)).length),box('Multiplier',done&&r.payout===0?'0×':Math.min(36,multiplier(r)).toFixed(2)+'×'));
   if(!done){
    for(let i=0;i<4;i++)components.push(row(...Array.from({length:5},(_,j)=>{const n=i*5+j;return makeButton(r,'cell'+n,r.opened.includes(n)?'💎':String(n+1),r.opened.includes(n)?ButtonStyle.Success:ButtonStyle.Secondary,r.opened.includes(n));})));
    components.push(row(makeButton(r,'cash','Collect '+coin(Math.floor(r.wager*Math.min(36,multiplier(r)))),ButtonStyle.Success,r.opened.length===0)));
   }
  }
  if(r.game==='towers'){
   const levels=Array.from({length:9},(_,i)=>'**'+(i+1)+'**  '+Array.from({length:4},(_,j)=>i<r.picks.length&&r.picks[i]===j?(r.hazards[i].includes(j)?'💥':'🌙'):done?(r.hazards[i].includes(j)?'🪨':'▫️'):'▧').join('  '));
   embed.setDescription(levels.reverse().join('\n')).addFields(box('Floor',r.floor+'/9'),box('Difficulty',r.settings.difficulty));
   if(!done)components.push(row(...Array.from({length:4},(_,j)=>makeButton(r,'tile'+j,'Gate '+(j+1),ButtonStyle.Primary))),row(makeButton(r,'cash','Collect '+coin(Math.floor(r.wager*Math.min(36,multiplier(r)))),ButtonStyle.Success,r.floor===0)));
  }
  if(r.game==='crash'){
   embed.setDescription('**'+(r.step/100).toFixed(2)+'×**  🚀\n'+(done&&r.reason==='Crashed'?'Flight ended at '+(r.crashAt/100).toFixed(2)+'×.':'Turn-based flight: advance by 0.25× or collect.'));
   if(!done)components.push(row(makeButton(r,'next','Advance',ButtonStyle.Primary),makeButton(r,'cash','Collect '+coin(Math.floor(r.wager*multiplier(r))),ButtonStyle.Success)));
  }
  if(done)embed.addFields(box('Return',coin(r.payout)),box('Net',coin(r.payout-r.wager)),box('Fair proof','Use `/arcade fair` to verify this round.',false));
  else embed.addFields(box('Commitment','`'+r.hash+'`',false));
 }
 return {embeds:[embed],components,allowedMentions:{parse:[]}};
}
export function fairView(user,w){
 const r=w.last;
 if(!r)return {embeds:[frame(user,'✦  Fairness').setDescription('No completed round to verify yet.')]};
 return {embeds:[frame(user,'✦  Round verification',verifyRound(r)?COLORS.green:COLORS.red)
 .setDescription(verifyRound(r)?'**Verified** · Seed commitment and game replay match.':'**Verification failed** · Report this round to staff.')
 .addFields(box('Round',r.id,false),box('Game',NAME[r.game]),box('Random draws',r.nonce),box('SHA-256 commitment','`'+r.hash+'`',false),box('Revealed seed','`'+r.seed+'`',false),box('Moves',r.moves.join(', ').slice(0,1024)||'None',false))]};
}
export async function respondError(i,e){
 const payload={content:e instanceof ArcadeError?e.message:'Arcade is temporarily unavailable. Try again later.',embeds:[],components:[],allowedMentions:{parse:[]}};
 if(!(e instanceof ArcadeError))console.error('[arcade]',e.message);
 if(i.deferred||i.replied)return i.editReply(payload);
 return i.reply({...payload,flags:MessageFlags.Ephemeral});
}
export async function handleArcadeButton(i,client,args){
 if(!allowed(i))return i.reply({content:'This arcade is only available in the configured Divine server.',flags:MessageFlags.Ephemeral});
 // Private controls are bound to the user and persisted round ID and revision.
 const [id,rev,action]=args;
 if(!/^[0-9a-f-]{36}$/.test(id||'')||!/^\d+$/.test(rev||'')||typeof action!=='string')return i.reply({content:'Invalid arcade control.',flags:MessageFlags.Ephemeral});
 try{
  await i.deferUpdate();
  const {wallet,result}=await walletTransaction(client,i.guildId,i.user.id,w=>play(w,id,Number(rev),action));
  await i.editReply(gameView(i.user,wallet,result));
 }catch(e){
  // Do not replace the original game on a stale/wrong-user click.
  if(i.deferred||i.replied)return i.followUp({content:e instanceof ArcadeError?e.message:'Arcade is temporarily unavailable.',flags:MessageFlags.Ephemeral});
  return respondError(i,e);
 }
}
export const canGrant=i=>i.memberPermissions?.has(PermissionFlagsBits.Administrator)===true;

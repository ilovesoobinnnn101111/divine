import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { ArcadeError, DAILY_AMOUNT, DAILY_MS, format, handValue, cardLabel, multiplier, play, verifyRound } from './game.js';
import { walletTransaction } from './store.js';
import { renderGameArt } from './art.js';
export const configuredGuild=()=> (process.env.TEST_GUILD_ID||process.env.GUILD_ID||'').trim();
export const allowed=i=>!!i.guildId&&i.guildId===configuredGuild();
const NAME={roulette:'Roulette',blackjack:'Blackjack',mines:'Mines',towers:'Towers',crash:'Crash'};
const COLORS={pink:0x272530,green:0x4D977C,red:0xB94D72,neutral:0x272530};
const coin=n=>'🪙 '+format(n);
const box=(name,value,inline=true)=>({name:name.toUpperCase(),value:'**'+String(value)+'**',inline});
function frame(user,title,color=COLORS.pink){
 return new EmbedBuilder().setColor(color).setTitle(title).setThumbnail(user.displayAvatarURL({size:128}))
 .setFooter({text:'Divine · coins have no cash value'}).setTimestamp();
}
export function walletView(user,w,now=Date.now()){
 return {embeds:[frame(user,'BALANCE  ✦').setDescription('**'+user.username.replace(/[*_`]/g,'')+'** · Wallet')
 .addFields(box('Balance',coin(w.coins)),box('Games',format(w.games)),box('Wins',format(w.wins)),
 box('Profit',coin(w.profit)),box('VC today',coin(w.vcDay===new Date(now).toISOString().slice(0,10)?w.vcToday:0)),
 box('Daily reward',w.lastDaily&&now<w.lastDaily+DAILY_MS?'<t:'+Math.ceil((w.lastDaily+DAILY_MS)/1000)+':R>':'Available'))]};
}
export function dailyView(user,w){return {embeds:[frame(user,'DAILY CLAIMED  ✦',COLORS.green).setDescription('Your free coins have been added. Next claim <t:'+Math.ceil((w.lastDaily+DAILY_MS)/1000)+':R>.')
 .addFields(box('Reward','+'+coin(DAILY_AMOUNT)),box('Balance',coin(w.coins)))]};}
export function giveView(user,w,amount,admin){
 const granted=format(amount),balance=format(w.coins);
 const compact=Math.max(granted.length,balance.length)<=8;
 const embed=frame(user,'ADMIN GIVE  ✦',COLORS.neutral)
  .setDescription('🪙 **<@'+user.id+'> received coins.**')
  .addFields(
   {name:'AMOUNT',value:'**+'+granted+'**  🟢',inline:compact},
   {name:'USER BALANCE',value:'**'+balance+'**  🪙',inline:compact}
  );
 if(admin?.username)embed.setFooter({text:admin.username+' · Divine · coins have no cash value'});
 return {embeds:[embed],allowedMentions:{parse:[]}};
}
const makeButton=(r,action,label,style=ButtonStyle.Secondary,disabled=false)=>new ButtonBuilder().setCustomId('divinearcade:'+r.ownerId+':'+r.id+':'+r.revision+':'+action).setLabel(label).setStyle(style).setDisabled(disabled);
const row=(...buttons)=>new ActionRowBuilder().addComponents(buttons);
export function gameView(user,w,r){
 r={...r,ownerId:user.id};
 const done=r.phase==='done'||r.phase==='cancelled',ready=r.phase==='ready';
 const embed=frame(user,NAME[r.game].toUpperCase()+(done?' RESULT':ready?' READY':' IN PROGRESS')+'  ✦',done?(r.payout>r.wager?COLORS.green:r.payout<r.wager?COLORS.red:COLORS.neutral):COLORS.pink);
 const components=[];
 embed.addFields(box('Bet',coin(r.wager)),box('User balance',coin(w.coins)));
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
   embed.setDescription('**'+((done&&r.reason==='Crashed'?r.crashAt:r.step)/100).toFixed(2)+'×**  🚀\n'+(done&&r.reason==='Crashed'?'Flight ended at '+(r.crashAt/100).toFixed(2)+'×.':'Turn-based flight: advance by 0.25× or collect.'));
   if(!done)components.push(row(makeButton(r,'next','Advance',ButtonStyle.Primary),makeButton(r,'cash','Collect '+coin(Math.floor(r.wager*multiplier(r))),ButtonStyle.Success)));
  }
  if(done)embed.addFields(box('Outcome',r.reason),box('Return',coin(r.payout)),box('Net',coin(r.payout-r.wager)),box('Fair proof','Use `/coins fair` to verify this round.',false));
  else embed.addFields(box('Commitment','`'+r.hash+'`',false));
  if(done)embed.setFooter({text:'Divine · fair nonce '+r.nonce+' · /coins fair · no cash value'});
 }
 const art=renderGameArt(r);
 if(art)embed.setImage('attachment://divine-result.png');
 return {embeds:[embed],components,attachments:[],...(art?{files:[{attachment:art,name:'divine-result.png'}]}:{}),allowedMentions:{parse:[]}};
}
export function fairView(user,w){
 const r=w.last;
 if(!r)return {embeds:[frame(user,'FAIRNESS  ✦').setDescription('No completed round to verify yet.')]};
 return {embeds:[frame(user,'ROUND VERIFICATION  ✦',verifyRound(r)?COLORS.green:COLORS.red)
 .setDescription(verifyRound(r)?'**Verified** · Seed commitment and game replay match.':'**Verification failed** · Report this round to staff.')
 .addFields(box('Round',r.id,false),box('Game',NAME[r.game]),box('Random draws',r.nonce),box('SHA-256 commitment','`'+r.hash+'`',false),box('Revealed seed','`'+r.seed+'`',false),box('Moves',r.moves.join(', ').slice(0,1024)||'None',false))]};
}
export async function respondError(i,e){
 const payload={content:e instanceof ArcadeError?e.message:'Coins are temporarily unavailable. Try again later.',embeds:[],components:[],allowedMentions:{parse:[]}};
 if(!(e instanceof ArcadeError))console.error('[arcade]',e.message);
 if(i.deferred||i.replied)return i.editReply(payload);
 return i.reply({...payload,flags:MessageFlags.Ephemeral});
}
export async function handleArcadeButton(i,client,args){
 if(!allowed(i))return i.reply({content:'Coins are only available in the configured Divine server.',flags:MessageFlags.Ephemeral});
 // New public controls include an explicit owner ID. Older controls remain compatible.
 const owner=args.length===4?args[0]:null;
 if(owner&&owner!==i.user.id)return i.reply({content:'Only the player who started this game can use its buttons.',flags:MessageFlags.Ephemeral});
 const [id,rev,action]=args.length===4?args.slice(1):args;
 if(!/^[0-9a-f-]{36}$/.test(id||'')||!/^\d+$/.test(rev||'')||typeof action!=='string')return i.reply({content:'Invalid coin game control.',flags:MessageFlags.Ephemeral});
 try{
  await i.deferUpdate();
  const {wallet,result}=await walletTransaction(client,i.guildId,i.user.id,w=>play(w,id,Number(rev),action));
  await i.editReply(gameView(i.user,wallet,result));
 }catch(e){
  // Do not replace the original game on a stale/wrong-user click.
  if(i.deferred||i.replied)return i.followUp({content:e instanceof ArcadeError?e.message:'Coins are temporarily unavailable.',flags:MessageFlags.Ephemeral});
  return respondError(i,e);
 }
}
export const canGrant=i=>i.memberPermissions?.has(PermissionFlagsBits.Administrator)===true;

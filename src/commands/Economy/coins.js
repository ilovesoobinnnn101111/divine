import { hasCoinAccess, COIN_ACCESS_DENIED } from '../../services/arcade/access.js';
import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { GAMES, MAX_WAGER, ArcadeError, begin, daily, play } from '../../services/arcade/game.js';
import { walletTransaction } from '../../services/arcade/store.js';
import { allowed, dailyView, gameView, fairView, respondError, canGrant } from '../../services/arcade/interface.js';
import { setupCoinEmojis } from '../../services/arcade/emojis.js';
const wager=o=>o.setName('wager').setDescription('Free virtual coins').setMinValue(1).setMaxValue(MAX_WAGER).setRequired(true);
const data=new SlashCommandBuilder().setName('coins').setDescription('Divine games using free, non-redeemable virtual coins')
 .addSubcommand(s=>s.setName('daily').setDescription('Claim 250 free coins every 20 hours'))
 .addSubcommand(s=>s.setName('roulette').setDescription('Spin a virtual roulette wheel')
  .addIntegerOption(wager).addStringOption(o=>o.setName('choice').setDescription('Choose a color, parity, or exact number').setRequired(true)
   .addChoices(...['red','black','green','even','odd','number'].map(value=>({name:value,value}))))
  .addIntegerOption(o=>o.setName('number').setDescription('Exact number when choosing number').setMinValue(0).setMaxValue(36)))
 .addSubcommand(s=>s.setName('blackjack').setDescription('Play a hand of twenty-one').addIntegerOption(wager))
 .addSubcommand(s=>s.setName('mines').setDescription('Reveal crystals while avoiding hazards').addIntegerOption(wager)
  .addIntegerOption(o=>o.setName('mines').setDescription('Number of hidden hazards (default 3)').setMinValue(1).setMaxValue(10)))
 .addSubcommand(s=>s.setName('towers').setDescription('Climb the moon tower').addIntegerOption(wager)
  .addStringOption(o=>o.setName('difficulty').setDescription('Number of traps per floor').addChoices({name:'Easy',value:'easy'},{name:'Medium',value:'medium'},{name:'Hard',value:'hard'})))
 .addSubcommand(s=>s.setName('crash').setDescription('Turn-based star flight: advance or collect').addIntegerOption(wager))
 .addSubcommand(s=>s.setName('fair').setDescription('Verify the seed and replay of your last round'))
 .addSubcommand(s=>s.setName('resume').setDescription('Resume an unfinished game after a restart'))
 .addSubcommand(s=>s.setName('abandon').setDescription('Cancel an unrevealed round or forfeit an active one'))
 .addSubcommand(s=>s.setName('setupemojis').setDescription('Admin: reuse or install the Divine Coins emoji set'));

export default {data,slashOnly:true,registrationScope:'guild',
 async execute(i,config,client){
  if(!allowed(i))return i.reply({content:'Coins are only available in the configured Divine server.',flags:MessageFlags.Ephemeral});
  const sub=i.options.getSubcommand();
  if(sub==='setupemojis'){
   if(!canGrant(i))return i.reply({content:'Only server administrators can install Coins emojis.',flags:MessageFlags.Ephemeral});
   await i.deferReply({flags:MessageFlags.Ephemeral});
   try{
    const results=await setupCoinEmojis(i.guild);
    const summary=results.map(r=>r.emoji+' **'+r.key+'** — '+r.status+(r.reason?' ('+r.reason+')':'')).join('\n');
    return await i.editReply({content:'**Divine Coins emoji setup**\n'+summary+'\nExisting emojis were not changed.',allowedMentions:{parse:[]}});
   }catch(e){console.error('[arcade emoji setup]',e.stack||e.message);return i.editReply({content:'Emoji setup could not finish. Check that Divine has Create Expressions, then try again.',allowedMentions:{parse:[]}});}
  }
  if(!hasCoinAccess(i))return i.reply({content:COIN_ACCESS_DENIED,flags:MessageFlags.Ephemeral});
  try{
   await i.deferReply();
   const {wallet,result}=await walletTransaction(client,i.guildId,i.user.id,w=>{
    if(sub==='daily')return daily(w);
    if(sub==='resume'){if(!w.active)throw new ArcadeError('You have no unfinished round.');return w.active.phase==='ready'?play(w,w.active.id,w.active.revision,'start'):w.active;}
    if(sub==='abandon'){if(!w.active)throw new ArcadeError('You have no unfinished round.');return play(w,w.active.id,w.active.revision,'abandon');}
    if(GAMES.includes(sub)){
     const o=i.options;
     const r=begin(w,sub,o.getInteger('wager',true),{
      ...(sub==='roulette'?{choice:o.getString('choice'),number:o.getInteger('number')}:{}),
      ...(sub==='mines'?{mines:o.getInteger('mines')??3}:{}),
      ...(sub==='towers'?{difficulty:o.getString('difficulty')??'easy'}:{})
     });
     return play(w,r.id,r.revision,'start');
    }
   });
   if(sub==='daily')return i.editReply(dailyView(i.user,wallet,i.guild));
   if(sub==='fair')return i.editReply(fairView(i.user,wallet,i.guild));
   return i.editReply(gameView(i.user,wallet,result,i.guild));
  }catch(e){return respondError(i,e);}
 }
};

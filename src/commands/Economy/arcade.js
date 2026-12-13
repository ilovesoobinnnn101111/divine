import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { GAMES, MAX_WAGER, MAX_COINS, ArcadeError, assertAmount, begin, credit, daily, play } from '../../services/arcade/game.js';
import { walletTransaction } from '../../services/arcade/store.js';
import { allowed, canGrant, walletView, dailyView, giveView, gameView, fairView, respondError } from '../../services/arcade/interface.js';
const wager=o=>o.setName('wager').setDescription('Free virtual arcade coins').setMinValue(1).setMaxValue(MAX_WAGER).setRequired(true);
const data=new SlashCommandBuilder().setName('arcade').setDescription('Divine games using free, non-redeemable virtual coins')
 .addSubcommand(s=>s.setName('balance').setDescription('Check your arcade wallet'))
 .addSubcommand(s=>s.setName('daily').setDescription('Claim 250 free arcade coins every 20 hours'))
 .addSubcommand(s=>s.setName('give').setDescription('Administrator only: grant free arcade coins')
  .addUserOption(o=>o.setName('user').setDescription('Member receiving coins').setRequired(true))
  .addIntegerOption(o=>o.setName('amount').setDescription('Number of coins to grant').setRequired(true).setMinValue(1).setMaxValue(MAX_COINS)))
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
 .addSubcommand(s=>s.setName('abandon').setDescription('Cancel an unrevealed round or forfeit an active one'));

export default {data,slashOnly:true,registrationScope:'guild',
 async execute(i,config,client){
  if(!allowed(i))return i.reply({content:'This arcade is only available in the configured Divine server.',flags:MessageFlags.Ephemeral});
  const sub=i.options.getSubcommand();
  try{
   if(sub==='give'&&!canGrant(i))throw new ArcadeError('Only server administrators can grant arcade coins.');
   await i.deferReply({flags:MessageFlags.Ephemeral});
   if(sub==='give'){
    const target=i.options.getUser('user',true),amount=i.options.getInteger('amount',true);
    if(target.bot)throw new ArcadeError('Choose a human member.');
    assertAmount(amount,MAX_COINS);
    const {wallet}=await walletTransaction(client,i.guildId,target.id,async(w,db)=>{
     const audit=await db.query('INSERT INTO divine_arcade_grants(interaction_id,guild_id,admin_id,user_id,amount) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING interaction_id',[i.id,i.guildId,i.user.id,target.id,amount]);
     if(!audit.rowCount)throw new ArcadeError('This grant has already been processed.');
     credit(w,amount);
    });
    return i.editReply(giveView(target,wallet,amount));
   }
   const {wallet,result}=await walletTransaction(client,i.guildId,i.user.id,w=>{
    if(sub==='daily')return daily(w);
    if(sub==='resume'){if(!w.active)throw new ArcadeError('You have no unfinished round.');return w.active;}
    if(sub==='abandon'){if(!w.active)throw new ArcadeError('You have no unfinished round.');return play(w,w.active.id,w.active.revision,'abandon');}
    if(GAMES.includes(sub)){
     const o=i.options;
     return begin(w,sub,o.getInteger('wager',true),{
      ...(sub==='roulette'?{choice:o.getString('choice'),number:o.getInteger('number')}:{}),
      ...(sub==='mines'?{mines:o.getInteger('mines')??3}:{}),
      ...(sub==='towers'?{difficulty:o.getString('difficulty')??'easy'}:{})
     });
    }
   });
   if(sub==='balance')return i.editReply(walletView(i.user,wallet));
   if(sub==='daily')return i.editReply(dailyView(i.user,wallet));
   if(sub==='fair')return i.editReply(fairView(i.user,wallet));
   return i.editReply(gameView(i.user,wallet,result));
  }catch(e){return respondError(i,e);}
 }
};

import { SlashCommandBuilder, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { MAX_COINS, ArcadeError, assertAmount, credit } from '../../services/arcade/game.js';
import { walletTransaction } from '../../services/arcade/store.js';
import { allowed, canGrant, giveView, respondError } from '../../services/arcade/interface.js';
export default {
 data:new SlashCommandBuilder().setName('give').setDescription('Administrator: grant Divine coins to a member')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addUserOption(o=>o.setName('user').setDescription('Member receiving coins').setRequired(true))
  .addIntegerOption(o=>o.setName('amount').setDescription('Number of coins').setRequired(true).setMinValue(1).setMaxValue(MAX_COINS)),
 slashOnly:true,registrationScope:'guild',
 async execute(i,config,client){
  if(!allowed(i))return i.reply({content:'Coins are only available in the configured Divine server.',flags:MessageFlags.Ephemeral});
  if(!canGrant(i))return i.reply({content:'Only server administrators can grant coins.',flags:MessageFlags.Ephemeral});
  try{
   const target=i.options.getUser('user',true),amount=i.options.getInteger('amount',true);
   if(target.bot)throw new ArcadeError('Choose a human member.');
   assertAmount(amount,MAX_COINS);
   await i.deferReply();
   const {wallet}=await walletTransaction(client,i.guildId,target.id,async(w,db)=>{
    const audit=await db.query('INSERT INTO divine_arcade_grants(interaction_id,guild_id,admin_id,user_id,amount) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING interaction_id',[i.id,i.guildId,i.user.id,target.id,amount]);
    if(!audit.rowCount)throw new ArcadeError('This grant has already been processed.');
    credit(w,amount);
   });
   return i.editReply(giveView(target,wallet,amount,i.user,i.guild));
  }catch(e){return respondError(i,e);}
 }
};

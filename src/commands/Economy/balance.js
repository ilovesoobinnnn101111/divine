import { hasCoinAccess, COIN_ACCESS_DENIED } from '../../services/arcade/access.js';
import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { ArcadeError } from '../../services/arcade/game.js';
import { walletTransaction } from '../../services/arcade/store.js';
import { allowed, walletView, respondError } from '../../services/arcade/interface.js';
export default {
 data:new SlashCommandBuilder().setName('balance').setDescription('View your Divine coins and game statistics')
  .addUserOption(o=>o.setName('user').setDescription('View another member’s coins')),
 slashOnly:true,registrationScope:'guild',
 async execute(i,config,client){
  if(!allowed(i))return i.reply({content:'Coins are only available in the configured Divine server.',flags:MessageFlags.Ephemeral});
  if(!hasCoinAccess(i))return i.reply({content:COIN_ACCESS_DENIED,flags:MessageFlags.Ephemeral});
  try{
   const user=i.options.getUser('user')||i.user;
   if(user.bot)throw new ArcadeError('Bots do not have coin balances.');
   await i.deferReply();
   const {wallet}=await walletTransaction(client,i.guildId,user.id,()=>{});
   return i.editReply(walletView(user,wallet,Date.now(),i.guild));
  }catch(e){return respondError(i,e);}
 }
};

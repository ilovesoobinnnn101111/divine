import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { ArcadeError, MAX_COINS } from '../../services/arcade/game.js';
import { donateCoins } from '../../services/arcade/store.js';
import { allowed, donationView, respondError } from '../../services/arcade/interface.js';
export default {
 data:new SlashCommandBuilder().setName('donate').setDescription('Send free virtual coins to another server member')
  .addUserOption(o=>o.setName('user').setDescription('Member receiving the coins').setRequired(true))
  .addIntegerOption(o=>o.setName('amount').setDescription('Whole virtual coins to donate').setMinValue(1).setMaxValue(MAX_COINS).setRequired(true)),
 slashOnly:true,registrationScope:'guild',
 async execute(i,config,client){
  if(!allowed(i))return i.reply({content:'Coins are only available in the configured Divine server.',flags:MessageFlags.Ephemeral});
  try{
   const recipient=i.options.getUser('user',true),amount=i.options.getInteger('amount',true);
   if(recipient.bot)throw new ArcadeError('Choose a human member.');
   if(recipient.id===i.user.id)throw new ArcadeError('You cannot donate to yourself.');
   if(!await i.guild.members.fetch(recipient.id).catch(()=>null))throw new ArcadeError('Choose a member of this server.');
   await i.deferReply();
   const {senderWallet,recipientWallet}=await donateCoins(client,i.guildId,i.user.id,recipient.id,amount,i.id);
   return await i.editReply(donationView(i.user,recipient,amount,senderWallet,recipientWallet,i.guild));
  }catch(e){return respondError(i,e);}
 }
};

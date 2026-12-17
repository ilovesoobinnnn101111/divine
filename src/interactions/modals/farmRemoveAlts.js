import { MessageFlags } from 'discord.js';
import { mutateActiveFarm, refreshFarmMessage, announceFarmStart } from '../../services/farm/sessionService.js';
import { withRecordLock } from '../../services/farm/records.js';
const handler=(action)=>({
 name:'farm_'+action+'altsmodal',
 async execute(interaction,client,args=[]){
  const deny=content=>interaction.reply({content,flags:MessageFlags.Ephemeral});
  if(!interaction.inGuild())return deny('Server only.');
  const messageId=args[0]||interaction.message?.id;
  if(!messageId||interaction.message?.id!==messageId)return deny('Open the alt account dialog from the live farm panel.');
  const raw=interaction.fields.getTextInputValue('amount').trim(),amount=Number(raw);
  if(!/^\d{1,2}$/.test(raw)||amount<1||amount>11)return deny('Enter a whole number from 1 to 11.');
  if(!client.db?.isAvailable?.())return deny('Database unavailable. Try again later.');
  await interaction.deferReply({flags:MessageFlags.Ephemeral});
  return withRecordLock(client,interaction.guildId,'activeMonitor',async()=>{
   const result=await mutateActiveFarm(client,interaction.guildId,messageId,session=>{
    if(session.hostId!==interaction.user.id)return 'Only the active farm host can change alt accounts.';
    if(action==='add'){
     const available=11-session.altAccounts-session.players.length;
     if(amount>available)return available>0?'Only '+available+' open slot(s) remain.':'This farm is full (12/12 spots).';
     session.altAccounts+=amount;
     if(!session.fullStartedAt&&1+session.altAccounts+session.players.length>=12)session.fullStartedAt=Date.now();
    }else{
     if(amount>session.altAccounts)return 'Enter a whole number between 1 and your current alt account count.';
     session.altAccounts-=amount;
    }
   });
   if(result.error)return interaction.editReply(result.error);
   const session=result.session;
   if(session.fullStartedAt)await announceFarmStart(client,interaction.guildId,session.messageId);
   await refreshFarmMessage(client,session);
   return interaction.editReply((action==='add'?'Added ':'Removed ')+amount+' alt account(s). You now have '+session.altAccounts+'.');
  });
 }
});
export default [handler('remove'),handler('add')];

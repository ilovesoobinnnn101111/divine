import { Events, ChannelType } from 'discord.js';
import { configuredGuild } from '../services/arcade/interface.js';
import { voiceCredit } from '../services/arcade/game.js';
import { walletTransaction } from '../services/arcade/store.js';
const timers=new WeakMap();
export default {name:Events.ClientReady,once:true,execute(readyClient,client=readyClient){
 if(timers.has(client))return;
 let running=false;
 const timer=setInterval(async()=>{
  if(running||!client.isReady()||!client.db?.isAvailable?.())return;
  const guild=client.guilds.cache.get(configuredGuild());if(!guild)return;
  running=true;
  try{
   const now=Date.now();
   for(const channel of guild.channels.cache.values()){
    if(channel.type!==ChannelType.GuildVoice||channel.id===guild.afkChannelId)continue;
    const members=[...channel.members.values()].filter(m=>!m.user.bot&&!m.voice.selfDeaf&&!m.voice.serverDeaf);
    if(members.length<2)continue;
    // One observed eligible minute per member; UTC day cap and bucket are persisted.
    for(const member of members)await walletTransaction(client,guild.id,member.id,w=>voiceCredit(w,now));
   }
  }catch(e){console.error('[arcade voice]',e.message);}finally{running=false;}
 },60000);
 timer.unref();timers.set(client,timer);
}};

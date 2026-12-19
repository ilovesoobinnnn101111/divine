import { credentialsFromEnv } from './api.js';
import { targetGuild, getPool, emptyNotification } from './store.js';

export async function checkYouTubeQueue(client, env=process.env) {
  const guildId=targetGuild(env);
  if(!guildId || !env.YOUTUBE_CREDENTIALS_JSON || !client.isReady?.()) return;
  const {channel_id:youtubeChannel}=credentialsFromEnv(env);
  const pool=await getPool(client);
  const channelId=await emptyNotification(pool,guildId,youtubeChannel);
  if(!channelId) return;
  const channel=await client.channels.fetch(channelId).catch(()=>null);
  if(channel?.guildId===guildId && channel.isTextBased?.() && typeof channel.send==='function') {
    await channel.send({content:'**Divine YouTube queue is empty.** Add an original MP4 using `/youtube queue` to keep daily Shorts going. No duplicate video will be uploaded.',allowedMentions:{parse:[]}}).catch(()=>{});
  }
}

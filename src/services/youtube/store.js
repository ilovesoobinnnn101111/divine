import { YouTubeError } from './api.js';
const schemas = new WeakMap();
export const defaultTime = '18:00';
export const targetGuild = (env = process.env) => (env.YOUTUBE_GUILD_ID || env.GUILD_ID || '').trim();
export function mayManage(interaction, env = process.env) {
  if (!targetGuild(env) || interaction.guildId !== targetGuild(env) ||
      interaction.user?.bot || !interaction.user?.id) return false;
  const owners = (env.YOUTUBE_USER_IDS || env.OWNER_IDS || '').split(',').map(s => s.trim());
  const roles = (env.YOUTUBE_ROLE_IDS ?? '1571956072955257015,1571956072913178631').split(',').map(s=>s.trim()).filter(Boolean);
  const memberRoles = interaction.member?.roles;
  return interaction.guild?.ownerId === interaction.user.id || owners.includes(interaction.user.id) ||
    roles.some(id => Array.isArray(memberRoles) ? memberRoles.includes(id) : memberRoles?.cache?.has(id));
}
export async function getPool(client) {
  const pool = client.db?.db?.pool;
  if (!pool || !client.db?.isAvailable?.()) throw new YouTubeError('Persistent PostgreSQL is unavailable. No video was uploaded.');
  if (!schemas.has(pool)) {
    const setup = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS divine_youtube_settings (
        guild_id text PRIMARY KEY, enabled boolean NOT NULL DEFAULT false,
        daily_time time NOT NULL DEFAULT '18:00', log_channel text, last_empty_notice date
      )`);
      await pool.query(`CREATE TABLE IF NOT EXISTS divine_youtube_uploads (
        id bigserial PRIMARY KEY, guild_id text NOT NULL, channel_id text NOT NULL,
        sha256 text NOT NULL, title text NOT NULL, discord_user text NOT NULL,
        state text NOT NULL DEFAULT 'uploading',
        scheduled_at timestamptz, video_id text, visibility text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (channel_id,sha256)
      )`);
      await pool.query('CREATE INDEX IF NOT EXISTS divine_youtube_guild_schedule ON divine_youtube_uploads(guild_id, scheduled_at)');
    })().catch(error => { schemas.delete(pool); throw error; });
    schemas.set(pool, setup);
  }
  await schemas.get(pool);
  return pool;
}
export async function settings(pool,guildId) {
  const {rows} = await pool.query('SELECT enabled, daily_time::text AS daily_time, log_channel FROM divine_youtube_settings WHERE guild_id=$1',[guildId]);
  return rows[0] || {enabled:false,daily_time:defaultTime,log_channel:null};
}
export async function setSettings(pool,guildId,{enabled,time,channel}) {
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new YouTubeError('Use 24-hour Eastern time HH:MM, e.g. 18:00.');
  const conn=await pool.connect();
  try {
    await conn.query('BEGIN');
    await conn.query('SELECT pg_advisory_xact_lock(hashtext($1))',['divine-youtube:'+guildId]);
    const result=await conn.query(`INSERT INTO divine_youtube_settings (guild_id,enabled,daily_time,log_channel)
      VALUES ($1,$2,COALESCE($3::time,'18:00'),$4)
      ON CONFLICT(guild_id) DO UPDATE SET enabled=$2,
      daily_time=COALESCE($3::time,divine_youtube_settings.daily_time),
      log_channel=COALESCE($4,divine_youtube_settings.log_channel)
      RETURNING enabled,daily_time::text AS daily_time,log_channel`,[guildId,enabled,time||null,channel||null]);
    await conn.query('COMMIT');
    return result.rows[0];
  } catch(error) {await conn.query('ROLLBACK').catch(()=>{}); throw error;}
  finally {conn.release();}
}
async function nextSlot(conn,guildId,channelId,time) {
  const {rows}=await conn.query(`WITH days AS (
      SELECT day::date AS day, (day::date + $3::time) AT TIME ZONE 'America/New_York' AS slot
      FROM generate_series((now() AT TIME ZONE 'America/New_York')::date::timestamp,
        (now() AT TIME ZONE 'America/New_York')::date::timestamp + interval '365 days',
        interval '1 day') day
    ) SELECT slot FROM days WHERE slot > now() + interval '30 minutes'
      AND NOT EXISTS (SELECT 1 FROM divine_youtube_uploads u
        WHERE u.guild_id=$1 AND u.channel_id=$2 AND u.state <> 'canceled' AND u.scheduled_at IS NOT NULL
          AND (u.scheduled_at AT TIME ZONE 'America/New_York')::date=days.day)
      ORDER BY slot LIMIT 1`,[guildId,channelId,time]);
  if (!rows[0]) throw new YouTubeError('The daily queue is full.');
  return new Date(rows[0].slot).toISOString();
}
export async function reserve(pool, item) {
  const conn=await pool.connect();
  try {
    await conn.query('BEGIN');
    await conn.query('SELECT pg_advisory_xact_lock(hashtext($1))',['divine-youtube:'+item.guildId]);
    const {rows:existing}=await conn.query('SELECT id,state FROM divine_youtube_uploads WHERE channel_id=$1 AND sha256=$2',[item.channelId,item.hash]);
    if(existing.length) throw new YouTubeError('This video has already been submitted to Divine (record '+existing[0].id+'). Use an original new clip.');
    let scheduledAt=item.publishAt||null;
    if(item.daily) {
      const config=await settings(conn,item.guildId);
      if(!config.enabled) throw new YouTubeError('Daily queue is off. Enable it with /youtube autoshorts first.');
      scheduledAt=await nextSlot(conn,item.guildId,item.channelId,config.daily_time);
    }
    const {rows}=await conn.query(`INSERT INTO divine_youtube_uploads
      (guild_id,channel_id,sha256,title,discord_user,scheduled_at,visibility)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id,scheduled_at`,
      [item.guildId,item.channelId,item.hash,item.title,item.user,scheduledAt,item.privacy]);
    await conn.query('COMMIT');
    return rows[0];
  } catch(error) {
    await conn.query('ROLLBACK').catch(()=>{});
    if(error.code==='23505') throw new YouTubeError('This exact video has already been submitted.');
    throw error;
  } finally {conn.release();}
}
export async function finish(pool,id,result) {
  const {rows}=await pool.query(`UPDATE divine_youtube_uploads SET state=$2,video_id=COALESCE($3,video_id),
    visibility=COALESCE($4,visibility) WHERE id=$1 RETURNING *`,
    [id,result.state,result.videoId||null,result.visibility||null]);
  return rows[0];
}
export async function listRecords(pool,guildId,channelId) {
  const {rows}=await pool.query(`SELECT id,title,state,scheduled_at,video_id,visibility,created_at FROM divine_youtube_uploads
    WHERE guild_id=$1 AND channel_id=$2 ORDER BY
    CASE WHEN state IN ('scheduled','uploading') AND scheduled_at>=now() THEN 0 ELSE 1 END,
    CASE WHEN state IN ('scheduled','uploading') AND scheduled_at>=now() THEN scheduled_at END ASC,
    created_at DESC LIMIT 15`,[guildId,channelId]);
  return rows;
}
export async function findRecord(pool,guildId,channelId,id) {
  const {rows}=await pool.query('SELECT * FROM divine_youtube_uploads WHERE guild_id=$1 AND channel_id=$2 AND id=$3',[guildId,channelId,id]);
  if(!rows[0]) throw new YouTubeError('No matching upload record in this server.');
  return rows[0];
}
export async function emptyNotification(pool,guildId,channelId) {
  const {rows}=await pool.query(`UPDATE divine_youtube_settings s SET last_empty_notice=(now() AT TIME ZONE 'America/New_York')::date
    WHERE s.guild_id=$1 AND s.enabled AND s.log_channel IS NOT NULL
      AND (now() AT TIME ZONE 'America/New_York')::time >= s.daily_time
      AND (s.last_empty_notice IS NULL OR s.last_empty_notice < (now() AT TIME ZONE 'America/New_York')::date)
      AND NOT EXISTS (SELECT 1 FROM divine_youtube_uploads u WHERE u.guild_id=s.guild_id AND u.channel_id=$2
        AND u.state IN ('scheduled','uploading') AND u.scheduled_at > now())
    RETURNING log_channel`,[guildId,channelId]);
  return rows[0]?.log_channel;
}

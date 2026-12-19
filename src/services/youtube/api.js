import { createHash } from 'node:crypto';
export class YouTubeError extends Error {}
const API = 'https://www.googleapis.com/youtube/v3';
const UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status';
const SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';
export const INVITE = 'https://discord.gg/champboost';
export const MAX_BYTES = 25 * 1024 * 1024;
export const MIN_LEAD_MS = 30 * 60 * 1000;
export function credentialsFromEnv(env = process.env) {
  let credentials;
  try { credentials = JSON.parse(env.YOUTUBE_CREDENTIALS_JSON || 'null'); } catch {}
  if (!credentials || !['client_id','client_secret','refresh_token','channel_id'].every(key =>
    typeof credentials[key] === 'string' && credentials[key].trim()) ||
    !/^UC[A-Za-z0-9_-]{22}$/.test(credentials.channel_id)) {
    throw new YouTubeError('YouTube is not configured. Ask the bot owner to set YOUTUBE_CREDENTIALS_JSON in Railway.');
  }
  return credentials;
}
async function request(fetcher, url, options = {}, timeout = 30000) {
  try { return await fetcher(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(timeout) }); }
  catch { throw new YouTubeError('Network request failed or timed out. Check YouTube Studio before retrying any upload.'); }
}
async function jsonResponse(response, action) {
  let payload;
  try { payload = await response.json(); } catch {}
  if (!response.ok || !payload || typeof payload !== 'object') {
    const reason = payload?.error?.errors?.[0]?.reason;
    const safeReason = typeof reason === 'string' && /^[A-Za-z0-9_]{1,60}$/.test(reason) ? ' (' + reason + ')' : '';
    throw new YouTubeError(action + ' failed (HTTP ' + response.status + ')' + safeReason + '. Check account permissions and YouTube Studio.');
  }
  return payload;
}
export async function authenticate(env = process.env, fetcher = fetch) {
  const config = credentialsFromEnv(env);
  const response = await request(fetcher, 'https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({
      client_id: config.client_id, client_secret: config.client_secret,
      refresh_token: config.refresh_token, grant_type: 'refresh_token',
    }),
  });
  if (!response.ok) throw new YouTubeError('Google authorization expired or was rejected. Reauthorize the bot and update its Railway variable.');
  const token = await jsonResponse(response, 'Google authorization');
  if (typeof token.access_token !== 'string' || (token.scope && !token.scope.split(' ').includes(SCOPE))) {
    throw new YouTubeError('Bot authorization needs the YouTube management scope. Run the bot authorization helper again.');
  }
  const headers = { Authorization: 'Bearer ' + token.access_token };
  const channels = await jsonResponse(await request(fetcher, API + '/channels?part=id,snippet&mine=true', {headers}), 'Channel verification');
  const channel = channels.items?.find(item => item.id === config.channel_id);
  if (!channel) throw new YouTubeError('Configured YouTube channel did not match the authorized channel. No changes were made.');
  return { headers, channel, fetcher };
}
export function scheduleTime(value, now = Date.now()) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?(?:Z|[+-]\d\d:\d\d)$/.test(value)) {
    throw new YouTubeError('Enter a date and time with timezone, e.g. 2027-01-01T18:00:00-05:00.');
  }
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || ms < now + MIN_LEAD_MS) throw new YouTubeError('Schedule at least 30 minutes in the future.');
  return new Date(ms).toISOString();
}
export function metadata({title, description = '', privacy = 'private', publishAt, madeForKids, synthetic = false, invite = INVITE}) {
  title = title?.trim();
  if (!title || title.length > 100 || /[<>]/.test(title)) throw new YouTubeError('Title must be 1–100 characters without angle brackets.');
  if (typeof madeForKids !== 'boolean') throw new YouTubeError('Select whether this video is made for kids.');
  if (!['private','public','unlisted'].includes(privacy)) throw new YouTubeError('Invalid visibility.');
  if (publishAt && privacy !== 'private') throw new YouTubeError('Scheduled videos must start private.');
  const footer = '\n\nMarvel Rivals community • Lord Farming by Divine\nJoin our Discord: ' + invite + '\n#MarvelRivals #Shorts';
  description = (description || '').trim() + footer;
  if (/[<>]/.test(description) || Buffer.byteLength(description, 'utf8') > 5000) throw new YouTubeError('Description is too long or contains angle brackets.');
  const status = {privacyStatus: privacy, selfDeclaredMadeForKids: madeForKids, containsSyntheticMedia: synthetic};
  if (publishAt) status.publishAt = scheduleTime(publishAt.replace(/\.000Z$/, 'Z'));
  return {snippet: {title, description, categoryId: '20'}, status};
}
const mib = size => (size / (1024 * 1024)).toFixed(2) + ' MiB';
function attachmentSize(value) {
  if (value == null) return null;
  if (typeof value === 'string' && /^\d+$/.test(value)) value = Number(value);
  if (!Number.isSafeInteger(value) || value < 0) throw new YouTubeError('Discord returned an invalid attachment size. Reattach the original video.');
  return value;
}
// A genuine ISO Base Media file can have harmless padding atoms before ftyp.
// Inspect bounded top-level box headers, never search arbitrary bytes for "ftyp".
function hasMp4Signature(bytes) {
  const limit = Math.min(bytes.length, 65536);
  let offset = 0;
  while (offset + 8 <= limit) {
    let size = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    let header = 8;
    if (size === 1) {
      if (offset + 16 > limit) return false;
      const length = bytes.readBigUInt64BE(offset + 8);
      if (length > BigInt(bytes.length - offset)) return false;
      size = Number(length); header = 16;
    }
    if (size < header || size > bytes.length - offset) return false;
    if (type === 'ftyp') return size >= header + 4;
    if (!['free','skip','wide'].includes(type)) return false;
    offset += size;
  }
  return false;
}
export async function downloadAttachment(attachment, fetcher = fetch) {
  if (!attachment) throw new YouTubeError('Select a video in the required video attachment field.');
  const declared = attachmentSize(attachment.size);
  if (declared !== null && declared > MAX_BYTES) {
    throw new YouTubeError('This video is ' + mib(declared) + '; the upload limit is 25 MiB. Compress the video or choose a smaller clip.');
  }
  if (declared !== null && declared < 8) throw new YouTubeError('Discord reported an empty or incomplete video. Reattach the original MP4.');
  let url;
  try { url = new URL(attachment.url); } catch {}
  if (!url || url.protocol !== 'https:' || !['cdn.discordapp.com','media.discordapp.net'].includes(url.hostname) ||
      url.username || url.password || url.port || !/^\/(?:attachments|ephemeral-attachments)\/\d+\/\d+\/[^/]+$/.test(url.pathname)) {
    throw new YouTubeError('Only Discord video attachments are accepted. Use the video attachment field, not a link.');
  }
  const response = await request(fetcher, url, {}, 90000);
  if (!response.ok || !response.body) throw new YouTubeError('Discord could not provide the video. Reattach it and retry.');
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new YouTubeError('The downloaded video exceeds the 25 MiB upload limit.');
      if (declared !== null && size > declared) throw new YouTubeError('Discord returned more bytes than expected. Reattach the original video.');
      parts.push(Buffer.from(value));
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error instanceof YouTubeError) throw error;
    throw new YouTubeError('Discord download was interrupted. Reattach the original video.');
  }
  const bytes = Buffer.concat(parts, size);
  if (declared !== null && size !== declared) throw new YouTubeError('Discord returned an incomplete video (' + mib(size) + ' of ' + mib(declared) + '). Reattach it and retry.');
  // Discord/mobile clients can rename files or omit filenames. Validate the
  // downloaded media signature rather than rejecting valid clips by extension.
  if (!hasMp4Signature(bytes)) throw new YouTubeError('The downloaded attachment is not a supported MP4 video. Export the clip as MP4 and reattach it.');
  return { bytes, hash: createHash('sha256').update(bytes).digest('hex') };
}
export async function uploadVideo(auth, bytes, body) {
  const {headers, fetcher} = auth;
  const initialization = await request(fetcher, UPLOAD, {
    method: 'POST', headers: {...headers, 'Content-Type': 'application/json',
      'X-Upload-Content-Type':'video/mp4', 'X-Upload-Content-Length': String(bytes.length)},
    body: JSON.stringify(body),
  });
  if (!initialization.ok) await jsonResponse(initialization, 'YouTube upload setup');
  let url;
  try { url = new URL(initialization.headers.get('location')); } catch {}
  if (!url || url.protocol !== 'https:' || !['www.googleapis.com', 'youtube.googleapis.com'].includes(url.hostname)
      || url.username || url.password || url.pathname !== '/upload/youtube/v3/videos') {
    throw new YouTubeError('YouTube did not return a valid upload session. Check Studio.');
  }
  const result = await jsonResponse(await request(fetcher, url, {
    method: 'PUT', headers: {...headers,'Content-Type':'video/mp4','Content-Length':String(bytes.length)},
    body: bytes,
  }, 180000), 'Video upload');
  if (!/^[A-Za-z0-9_-]{11}$/.test(result.id || '')) throw new YouTubeError('YouTube returned no valid video ID. Check Studio before trying again.');
  return result;
}
export async function readVideo(auth, id, parts = 'snippet,status,statistics') {
  const result = await jsonResponse(await request(auth.fetcher, API + '/videos?' + new URLSearchParams({part:parts,id}), {headers:auth.headers}), 'Video lookup');
  const item = result.items?.find(video => video.id === id);
  if (!item || item.snippet?.channelId !== auth.channel.id) throw new YouTubeError('Video not found on the configured channel.');
  return item;
}
export async function cancelVideo(auth, id) {
  const existing = await readVideo(auth, id, 'snippet,status');
  const current = existing.status || {};
  if (current.privacyStatus !== 'private' || !current.publishAt || Date.parse(current.publishAt) < Date.now() + 5 * 60000) {
    throw new YouTubeError('Only future private scheduled videos can be canceled here, at least 5 minutes before publishing. Check YouTube Studio.');
  }
  const status = {privacyStatus: 'private'};
  for (const key of ['license','embeddable','publicStatsViewable','selfDeclaredMadeForKids','containsSyntheticMedia']) {
    if (current[key] !== undefined) status[key] = current[key];
  }
  await jsonResponse(await request(auth.fetcher, API + '/videos?part=status', {
    method:'PUT', headers:{...auth.headers,'Content-Type':'application/json'},
    body:JSON.stringify({id,status}),
  }), 'Cancel publication');
  const updated = await readVideo(auth, id, 'snippet,status');
  if (updated.status?.privacyStatus !== 'private' || updated.status?.publishAt) {
    throw new YouTubeError('YouTube did not confirm cancellation. Check the video in Studio immediately.');
  }
  return updated;
}

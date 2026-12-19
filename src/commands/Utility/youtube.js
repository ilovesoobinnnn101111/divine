import { SlashCommandBuilder, MessageFlags, ChannelType } from 'discord.js';
import { YouTubeError, authenticate, credentialsFromEnv, metadata, downloadAttachment, uploadVideo, readVideo, cancelVideo, scheduleTime } from '../../services/youtube/api.js';
import { getPool, mayManage, settings, setSettings, reserve, finish, listRecords, findRecord } from '../../services/youtube/store.js';

const attachmentOptions = sub => sub
  .addAttachmentOption(o=>o.setName('video').setDescription('An original MP4 attachment (max 25 MiB)').setRequired(true))
  .addStringOption(o=>o.setName('title').setDescription('YouTube video title').setMaxLength(100).setRequired(true))
  .addBooleanOption(o=>o.setName('made_for_kids').setDescription('Is the content specifically directed at children?').setRequired(true));
const descriptionOptions = sub => sub
  .addStringOption(o=>o.setName('description').setDescription('Optional video description; Divine adds the Discord invite and hashtags').setMaxLength(1700))
  .addBooleanOption(o=>o.setName('altered_media').setDescription('Disclose realistic altered or synthetic material if applicable'));
const idOption = sub => sub.addStringOption(o=>o.setName('record').setDescription('Divine upload record number from /youtube shortqueue').setRequired(true).setMaxLength(18));

const data=new SlashCommandBuilder().setName('youtube').setDescription('Manage Divine’s YouTube channel uploads and daily queue')
  .addSubcommand(s=>descriptionOptions(attachmentOptions(s.setName('upload').setDescription('Upload immediately (private by default)'))
    .addStringOption(o=>o.setName('privacy').setDescription('Visibility, defaults to private').addChoices({name:'Private',value:'private'},{name:'Public',value:'public'},{name:'Unlisted',value:'unlisted'}))))
  .addSubcommand(s=>descriptionOptions(attachmentOptions(s.setName('schedule').setDescription('Upload now and automatically publish at a specified future time'))
    .addStringOption(o=>o.setName('publish_at').setDescription('ISO time with timezone, e.g. 2027-01-01T18:00:00-05:00').setRequired(true))))
  .addSubcommand(s=>descriptionOptions(attachmentOptions(s.setName('queue').setDescription('Schedule an original Short for the next available daily slot'))))
  .addSubcommand(s=>s.setName('shortqueue').setDescription('See scheduled videos, recent uploads and their record IDs'))
  .addSubcommand(s=>s.setName('autoshorts').setDescription('Enable the daily queue, change its Eastern time and set a staff alert channel')
    .addBooleanOption(o=>o.setName('enabled').setDescription('Enable or pause new daily additions; existing schedules stay active').setRequired(true))
    .addStringOption(o=>o.setName('time').setDescription('Eastern time (24 hour HH:MM), default 18:00').setMaxLength(5))
    .addChannelOption(o=>o.setName('alerts').setDescription('Staff channel for daily empty-queue alerts').addChannelTypes(ChannelType.GuildText,ChannelType.GuildAnnouncement)))
  .addSubcommand(s=>idOption(s.setName('shortstats').setDescription('View live views, likes, comments and privacy for a tracked upload')))
  .addSubcommand(s=>idOption(s.setName('cancelshort').setDescription('Cancel future publication and keep the upload private')))
  .addSubcommand(s=>s.setName('status').setDescription('Verify which YouTube channel Divine can manage'));

const suppress={allowedMentions:{parse:[]}};
const formatTime=value=>value ? '<t:'+Math.floor(new Date(value).getTime()/1000)+':F>' : '—';
const clean=value=>String(value??'').replace(/[\r\n]/g,' ').replace(/[@`]/g,'').slice(0,100);
const activeUploads=new Set();

async function submit(interaction,pool,kind) {
  const guildId=interaction.guildId;
  if(activeUploads.has(guildId)) throw new YouTubeError('Another YouTube upload is in progress. Try again after it finishes.');
  activeUploads.add(guildId);
  let record, uploadedId;
  try {
    const o=interaction.options;
    const privacy=kind==='upload'?(o.getString('privacy')||'private'):'private';
    const publishAt=kind==='schedule'?scheduleTime(o.getString('publish_at',true)):null;
    const fields={title:o.getString('title',true),description:o.getString('description')||'',privacy,
      publishAt,madeForKids:o.getBoolean('made_for_kids',true),synthetic:o.getBoolean('altered_media')||false};
    metadata(fields);
    if(kind==='queue' && !(await settings(pool,guildId)).enabled) throw new YouTubeError('Daily queue is off. Use /youtube autoshorts enabled:True first.');
    const auth=await authenticate();
    const {bytes,hash}=await downloadAttachment(o.getAttachment('video',true));
    record=await reserve(pool,{guildId,channelId:auth.channel.id,hash,title:fields.title,user:interaction.user.id,
      publishAt,privacy,daily:kind==='queue'});
    const scheduled=record.scheduled_at?new Date(record.scheduled_at).toISOString():null;
    const body=metadata({...fields,publishAt:scheduled});
    const uploaded=await uploadVideo(auth,bytes,body);
    uploadedId=uploaded.id;
    let actual=uploaded.status||{};
    if(scheduled && (!actual.publishAt || Date.parse(actual.publishAt)!==Date.parse(scheduled))) {
      actual=(await readVideo(auth,uploadedId,'snippet,status')).status||{};
    }
    const confirmed=scheduled
      ? actual.privacyStatus==='private' && Date.parse(actual.publishAt)===Date.parse(scheduled)
      : actual.privacyStatus===privacy;
    await finish(pool,record.id,{state:confirmed?(scheduled?'scheduled':'uploaded'):'needs_review',videoId:uploadedId,visibility:actual.privacyStatus});
    if(!confirmed) return 'YouTube accepted the upload (#'+record.id+'), but did not confirm the requested privacy or schedule. Check Studio before any retry: https://youtu.be/'+uploadedId;
    return '**'+(scheduled?'Scheduled':'Uploaded')+'** — record #'+record.id+'\n'
      +clean(fields.title)+'\nhttps://youtu.be/'+uploadedId+'\n'
      +(scheduled?'Publication: '+formatTime(scheduled)+' (YouTube will publish automatically)':'Visibility: '+privacy)
      +'\nProcessing may still be underway.';
  } catch(error) {
    if(record) {
      await finish(pool,record.id,{state:'needs_review',videoId:uploadedId}).catch(()=>{});
      throw new YouTubeError('Upload record #'+record.id+' needs review. '+(uploadedId?'Video: https://youtu.be/'+uploadedId+'. ':'')
        +(error instanceof YouTubeError?error.message+' ':'')+'Check YouTube Studio before retrying to avoid a duplicate.');
    }
    throw error;
  } finally {activeUploads.delete(guildId);}
}
async function execute(interaction,_guildConfig,client) {
  if(!mayManage(interaction)) return interaction.reply({content:'Only authorized Divine YouTube managers in the configured server can use this command.',flags:MessageFlags.Ephemeral,...suppress});
  await interaction.deferReply({flags:MessageFlags.Ephemeral});
  try {
    const kind=interaction.options.getSubcommand();
    const guildId=interaction.guildId;
    const pool=await getPool(client);
    const short=['upload','schedule','queue'].includes(kind);
    if(short) return await interaction.editReply({content:await submit(interaction,pool,kind),...suppress});
    const config=credentialsFromEnv();
    const channelId=config.channel_id;
    if(kind==='status') {
      const auth=await authenticate();
      const cfg=await settings(pool,guildId);
      return interaction.editReply({content:'**YouTube connected:** '+clean(auth.channel.snippet?.title)+'\nhttps://www.youtube.com/channel/'+auth.channel.id+'\nDaily queue: '+(cfg.enabled?'On':'Off')+' • '+cfg.daily_time.slice(0,5)+' Eastern.',...suppress});
    }
    if(kind==='autoshorts') {
      const o=interaction.options;
      const channel=o.getChannel('alerts');
      const old=await settings(pool,guildId);
      if(channel && (!channel.isTextBased?.() || !channel.permissionsFor(interaction.guild.members.me)?.has(['ViewChannel','SendMessages']))) throw new YouTubeError('Divine cannot send messages in the selected alert channel.');
      const enabled=o.getBoolean('enabled',true);
      const selected=channel?.id||old.log_channel||(enabled?interaction.channelId:null);
      const updated=await setSettings(pool,guildId,{enabled,time:o.getString('time'),channel:selected});
      return interaction.editReply({content:'Daily Short queue is **'+(updated.enabled?'enabled':'paused')+'** at '+updated.daily_time.slice(0,5)+' Eastern. '+(updated.log_channel?'Alerts: <#'+updated.log_channel+'>. ':'')+'Previously scheduled videos stay scheduled. Use /youtube queue to add a new video; /youtube cancelshort to cancel a specific future upload.',...suppress});
    }
    if(kind==='shortqueue') {
      const cfg=await settings(pool,guildId);
      const rows=await listRecords(pool,guildId,channelId);
      const lines=rows.map(r=>'#'+r.id+' • '+clean(r.title).slice(0,65)+' • '+(r.state==='scheduled'&&new Date(r.scheduled_at)<new Date()?'scheduled time passed; check stats':r.state)+' '+(r.scheduled_at?formatTime(r.scheduled_at):'')+(r.video_id?' • https://youtu.be/'+r.video_id:''));
      return interaction.editReply({content:('**YouTube queue** • '+(cfg.enabled?'On':'Off')+' • '+cfg.daily_time.slice(0,5)+' ET\n'+(lines.join('\n')||'No uploads yet. Use /youtube queue to schedule one.')).slice(0,1950),...suppress});
    }
    const id=interaction.options.getString('record',true);
    if(!/^\d{1,18}$/.test(id)) throw new YouTubeError('Enter the numeric record ID from /youtube shortqueue.');
    const record=await findRecord(pool,guildId,channelId,id);
    if(!record.video_id) throw new YouTubeError('No confirmed video ID. Review this upload in YouTube Studio.');
    const auth=await authenticate();
    if(kind==='shortstats') {
      const video=await readVideo(auth,record.video_id);
      const stats=video.statistics||{};
      const status=video.status||{};
      return interaction.editReply({content:'**'+clean(video.snippet?.title)+'**\nhttps://youtu.be/'+video.id+'\nViews: '+(stats.viewCount??'Unavailable')+' • Likes: '+(stats.likeCount??'Unavailable')+' • Comments: '+(stats.commentCount??'Unavailable')+'\nVisibility: '+(status.privacyStatus||'Unknown')+(status.publishAt?' • Schedule: '+formatTime(status.publishAt):'')+'\nProcessing: '+(status.uploadStatus||'Unknown'),...suppress});
    }
    if(kind==='cancelshort') {
      if(record.state!=='scheduled' && record.state!=='needs_review') throw new YouTubeError('This record is not a scheduled upload.');
      await cancelVideo(auth,record.video_id);
      await finish(pool,record.id,{state:'canceled',visibility:'private'});
      return interaction.editReply({content:'Canceled scheduled publication for record #'+record.id+'. The video remains private in YouTube Studio; it was not deleted.',...suppress});
    }
    throw new YouTubeError('Unknown YouTube action.');
  } catch(error) {
    const message=error instanceof YouTubeError?error.message:'Divine could not complete the YouTube operation. Check PostgreSQL and YouTube Studio before retrying.';
    return interaction.editReply({content:message,...suppress}).catch(()=>{});
  }
}
export default {data,execute,registrationScope:'guild',slashOnly:true};

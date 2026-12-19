import test from 'node:test';
import assert from 'node:assert/strict';
import { metadata, scheduleTime, credentialsFromEnv, authenticate, downloadAttachment, uploadVideo, cancelVideo, INVITE, MAX_BYTES } from '../src/services/youtube/api.js';
import { mayManage, reserve } from '../src/services/youtube/store.js';
import command from '../src/commands/Utility/youtube.js';
const channel='UC'+'a'.repeat(22);
const fakeEnv={YOUTUBE_CREDENTIALS_JSON:JSON.stringify({client_id:'demo',client_secret:'demo',refresh_token:'demo',channel_id:channel})};
const vid='abcde123456';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
const original=Buffer.concat([Buffer.from([0,0,0,12]),Buffer.from('ftypmp42')]);
const future='2099-01-01T18:00:00-05:00';
test('command validates as one guild-scoped Discord command with eight subcommands',()=>{
  const json=command.data.toJSON();
  assert.equal(json.name,'youtube');
  assert.equal(command.registrationScope,'guild');
  assert.equal(json.options.length,8);
  for(const sub of json.options){
    let optional=false;
    for(const opt of sub.options||[]){if(!opt.required) optional=true;else assert.equal(optional,false);}
  }
});
test('explicit timezone and future scheduling; private and truthful audience',()=>{
  assert.equal(scheduleTime(future),'2099-01-01T23:00:00.000Z');
  assert.throws(()=>scheduleTime('2099-01-01T18:00:00'));
  assert.throws(()=>scheduleTime('2000-01-01T18:00:00Z'));
  const body=metadata({title:'Game clip',madeForKids:false,publishAt:future});
  assert.equal(body.status.privacyStatus,'private');
  assert.equal(body.status.selfDeclaredMadeForKids,false);
  assert.equal(body.status.publishAt,'2099-01-01T23:00:00.000Z');
  assert.ok(body.snippet.description.includes(INVITE));
  assert.throws(()=>metadata({title:'Test'}));
  assert.throws(()=>metadata({title:'Test',madeForKids:false,privacy:'public',publishAt:future}));
});
test('access scoped to server owner or allow-listed users and universal role',()=>{
  const env={GUILD_ID:'guild',OWNER_IDS:'person'};
  const g={guildId:'guild',guild:{ownerId:'owner'}};
  for(const id of ['person','owner']) assert.ok(mayManage({...g,user:{id}},env));
  assert.ok(mayManage({...g,user:{id:'staff'},member:{roles:['1571956072955257015']}},env));
  assert.equal(mayManage({...g,user:{id:'unknown'},member:{roles:[]}},env),false);
  assert.equal(mayManage({...g,guildId:'other',user:{id:'person'}},env),false);
  assert.equal(mayManage({...g,user:{id:'person',bot:true}},env),false);
});
test('auth requires private configuration and verifies the exact channel',async()=>{
  assert.throws(()=>credentialsFromEnv({}));
  const fetcher=async (url,opts)=>{
    if(String(url).includes('oauth2.googleapis.com')) return json({access_token:'fake',scope:'https://www.googleapis.com/auth/youtube.force-ssl'});
    assert.equal(opts.headers.Authorization,'Bearer fake');
    return json({items:[{id:channel,snippet:{title:'Test channel'}}]});
  };
  const auth=await authenticate(fakeEnv,fetcher);
  assert.equal(auth.channel.id,channel);
  await assert.rejects(()=>authenticate(fakeEnv,async url=>String(url).includes('oauth2.googleapis.com')?json({access_token:'fake'}):json({items:[]})),/did not match/);
});
test('download enforces host, size, MP4 and exact hash',async()=>{
  const attachment={name:'test.mp4',size:original.length,url:'https://cdn.discordapp.com/attachments/1/2/clip.mp4'};
  const a=await downloadAttachment(attachment,async()=>new Response(original));
  const b=await downloadAttachment(attachment,async()=>new Response(original));
  assert.equal(a.hash,b.hash);
  assert.equal(a.hash.length,64);
  assert.deepEqual(a.bytes,original);
  await assert.rejects(()=>downloadAttachment({...attachment,url:'https://example.com/attachments/1/2/clip.mp4'}));
  await assert.rejects(()=>downloadAttachment({...attachment,size:MAX_BYTES+1}));
  await assert.rejects(()=>downloadAttachment(attachment,async()=>new Response(Buffer.alloc(original.length))));
});
test('resumable API uploads only to validated Google session',async()=>{
  const seen=[];
  const auth={headers:{Authorization:'Bearer fake'},fetcher:async(url,opts)=>{
    seen.push([String(url),opts.method]);
    if(opts.method==='POST') return new Response(null,{headers:{location:'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=demo'}});
    assert.deepEqual(opts.body,original);
    return json({id:vid,status:{privacyStatus:'private'}});
  }};
  const result=await uploadVideo(auth,original,metadata({title:'Test',madeForKids:false}));
  assert.equal(result.id,vid);assert.equal(seen.length,2);
  await assert.rejects(()=>uploadVideo({...auth,fetcher:async()=>new Response(null,{headers:{location:'https://example.com/upload/youtube/v3/videos'}})},original,{}),/valid upload session/);
});
test('cancel preserves private video and verifies schedule removal',async()=>{
  let canceled=false;
  const auth={channel:{id:channel},headers:{},fetcher:async(url,options)=>{
    if(options.method==='PUT'){
      const body=JSON.parse(options.body);
      assert.equal(body.status.privacyStatus,'private');
      assert.equal(body.status.embeddable,true);
      assert.equal(body.status.publishAt,undefined);
      canceled=true;return json({id:vid});
    }
    return json({items:[{id:vid,snippet:{channelId:channel},status:{privacyStatus:'private',embeddable:true,...(canceled?{}:{publishAt:'2099-01-01T00:00:00Z'})}}]});
  }};
  assert.equal((await cancelVideo(auth,vid)).status.publishAt,undefined);
});
test('database reservation refuses duplicate before uploading',async()=>{
  const queries=[];
  const pool={connect:async()=>({query:async(sql)=>{
    queries.push(sql);
    return {rows:sql.startsWith('SELECT id,state')?[{id:12,state:'scheduled'}]:[]};
  },release(){}})};
  await assert.rejects(()=>reserve(pool,{guildId:'g',channelId:channel,hash:'h'}),/already been submitted/);
  assert.ok(queries.includes('ROLLBACK'));
  assert.ok(!queries.some(sql=>sql.startsWith('INSERT')));
});
test('database reservation assigns next daily slot with transaction',async()=>{
  const queries=[];
  const pool={connect:async()=>({query:async(sql)=>{
    queries.push(sql);
    if(sql.startsWith('SELECT enabled'))return {rows:[{enabled:true,daily_time:'18:00'}]};
    if(sql.startsWith('WITH days'))return {rows:[{slot:'2099-01-01T23:00:00Z'}]};
    if(sql.startsWith('INSERT'))return {rows:[{id:1,scheduled_at:'2099-01-01T23:00:00Z'}]};
    return {rows:[]};
  },release(){}})};
  const result=await reserve(pool,{guildId:'g',channelId:channel,hash:'h',daily:true});
  assert.equal(result.id,1);assert.ok(queries.includes('COMMIT'));assert.ok(queries.some(sql=>sql.includes('pg_advisory_xact_lock')));
});

test('queue accepts valid MP4 content despite Discord filename or size metadata differences',async()=>{
 const url='https://cdn.discordapp.com/attachments/1/2/clip';
 for(const attachment of [{filename:'clip.mp4',size:String(original.length),url},{name:'video',size:original.length,url},{url}]){
   const result=await downloadAttachment(attachment,async()=>new Response(original));
   assert.deepEqual(result.bytes,original);
 }
 const leading=Buffer.concat([Buffer.from([0,0,0,8]),Buffer.from('free'),original]);
 assert.deepEqual((await downloadAttachment({name:'clip',size:leading.length,url},async()=>new Response(leading))).bytes,leading);
 await assert.rejects(()=>downloadAttachment({url,size:MAX_BYTES+1},async()=>{throw Error('should not download')}),/25 MiB/);
 await assert.rejects(()=>downloadAttachment({url,size:original.length+1},async()=>new Response(original)),/incomplete video/);
 await assert.rejects(()=>downloadAttachment({url,size:original.length},async()=>new Response(Buffer.alloc(original.length))),/not a supported MP4/);
 await assert.rejects(()=>downloadAttachment({url:'https://cdn.discordapp.com:1234/attachments/1/2/clip'},async()=>new Response(original)),/Only Discord/);
});

test('slash command ephemeral attachments use the trusted Discord CDN path, including signed URLs',async()=>{
 const url='https://cdn.discordapp.com/ephemeral-attachments/123456789/987654321/clip.mp4?ex=fixture&is=fixture&hm=fixture';
 const result=await downloadAttachment({name:'clip.mp4',size:original.length,url,ephemeral:true},async actual=>{
   assert.equal(String(actual),url);
   return new Response(original);
 });
 assert.deepEqual(result.bytes,original);
 const media='https://media.discordapp.net/ephemeral-attachments/123456789/987654321/video.mp4';
 assert.deepEqual((await downloadAttachment({size:original.length,url:media},async()=>new Response(original))).bytes,original);
 for(const bad of ['https://cdn.discordapp.com.evil.example/ephemeral-attachments/1/2/clip.mp4','https://cdn.discordapp.com/ephemeral-attachments/1/2','https://cdn.discordapp.com/other-path/1/2/video.mp4']){
   await assert.rejects(()=>downloadAttachment({url:bad,size:original.length},async()=>{throw Error('must not fetch')}),/Only Discord/);
 }
});

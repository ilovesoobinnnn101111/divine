import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { farmEmbed, farmBannerPayload, refreshFarmMessage, syncFarmListing } from '../src/services/farm/sessionService.js';
const session = { hostId:'host', type:'222', altAccounts:0, players:[], startedAt:Date.now(), channelId:'origin', messageId:'message', listingId:'listing' };
const url = 'attachment://farm-banner.png';

test('farm embed always uses the bundled original banner even without a Railway URL', async () => {
 const previous=process.env.FARM_BANNER_URL;
 try {
  delete process.env.FARM_BANNER_URL;
  assert.equal(farmEmbed(session).toJSON().image.url,url);
  process.env.FARM_BANNER_URL='https://expired.example/banner.png';
  assert.equal(farmEmbed(session).toJSON().image.url,url);
  const files=farmBannerPayload().files;
  assert.equal(files[0].name,'farm-banner.png');
  const png=await readFile(files[0].attachment);
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
  assert.equal(png.readUInt32BE(16),1600);
  assert.equal(png.readUInt32BE(20),190);
 } finally { if(previous===undefined)delete process.env.FARM_BANNER_URL; else process.env.FARM_BANNER_URL=previous; }
});

test('refresh uploads the missing banner once, then retains it during subsequent edits',async()=>{
 const edits=[];
 const message={attachments:new Map(),edit:async payload=>edits.push(payload)};
 const client={channels:{fetch:async()=>({messages:{fetch:async()=>message}})}};
 await refreshFarmMessage(client,session);
 assert.equal(edits[0].files[0].name,'farm-banner.png');
 message.attachments.set('123',{id:'123',name:'farm-banner.png'});
 await refreshFarmMessage(client,{...session,players:['other']});
 assert.deepEqual(edits[1].attachments,[{id:'123'}]);
 assert.equal(edits[1].files,undefined);
 assert.equal(edits[1].embeds[0].toJSON().image.url,url);
});

test('active farm listing retains its own banner attachment',async()=>{
 let edited;
 const message={attachments:new Map([['456',{id:'456',name:'farm-banner.png'}]]),edit:async payload=>{edited=payload;}};
 const client={channels:{fetch:async()=>({guildId:'guild',isSendable:()=>true,messages:{fetch:async()=>message}})}};
 await syncFarmListing(client,'guild',session);
 assert.equal(edited.embeds[0].toJSON().image.url,url);
 assert.deepEqual(edited.attachments,[{id:'456'}]);
 assert.equal(edited.files,undefined);
});

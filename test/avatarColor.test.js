import test from 'node:test';
import assert from 'node:assert/strict';
import {deflateSync} from 'node:zlib';
import {dominantPngColor,avatarEmbedColor} from '../src/utils/avatarColor.js';

const chunk=(name,data)=>{const n=Buffer.alloc(4);n.writeUInt32BE(data.length);return Buffer.concat([n,Buffer.from(name),data,Buffer.alloc(4)]);};
function png(width,height,depth,type,rows,extra=[]){
 const h=Buffer.alloc(13);h.writeUInt32BE(width);h.writeUInt32BE(height,4);h[8]=depth;h[9]=type;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),...extra,chunk('IDAT',deflateSync(Buffer.from(rows))),chunk('IEND',Buffer.alloc(0))]);
}
test('dominant RGB ignores a minority color',()=>{
 assert.equal(dominantPngColor(png(3,1,8,2,[0,220,100,150,220,100,150,20,50,220])),0xdc6496);
});
test('transparent pixels are ignored and RGB filter Sub is decoded',()=>{
 assert.equal(dominantPngColor(png(3,1,8,6,[0,0,0,0,0,0,0,0,0,100,200,50,255])),0x64c832);
 assert.equal(dominantPngColor(png(2,1,8,2,[1,10,20,30,0,0,0])),0x0a141e);
});
test('indexed colors and transparency are supported',()=>{
 assert.equal(dominantPngColor(png(4,1,2,3,[0,0b00010101],[chunk('PLTE',Buffer.from([1,2,3,200,40,60])),chunk('tRNS',Buffer.from([0,255]))])),0xc8283c);
});
test('download requests bounded static user avatars, caches and safely falls back',async()=>{
 const image=png(1,1,8,2,[0,0,0,0]);let calls=0;
 const user={displayAvatarURL(options){assert.equal(options.extension,'png');assert.equal(options.forceStatic,true);return 'https://cdn.discordapp.com/avatars/123456789012345678/test.png?size=64';}};
 const fetcher=async()=>{calls++;return new Response(image);};
 assert.equal(await avatarEmbedColor(user,0xffffff,fetcher),0);
 assert.equal(await avatarEmbedColor(user,0xffffff,fetcher),0);assert.equal(calls,1);
 assert.equal(await avatarEmbedColor({displayAvatarURL:()=> 'https://example.com/avatar.png'},0xffffff,fetcher),0xffffff);assert.equal(calls,1);
 assert.equal(await avatarEmbedColor({displayAvatarURL:()=> 'https://cdn.discordapp.com/embed/avatars/0.png'},0xffffff,async()=>{throw Error('offline');}),0xffffff);
});
test('invalid and fully transparent PNGs are rejected',()=>{
 assert.throws(()=>dominantPngColor(Buffer.from('bad')));
 assert.throws(()=>dominantPngColor(png(1,1,8,6,[0,0,0,0,0])));
});

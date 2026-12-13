import { inflateSync } from 'node:zlib';

const MAX_BYTES = 1024 * 1024;
const PNG_SIGNATURE = Buffer.from([137,80,78,71,13,10,26,10]);
const paeth = (a,b,c) => {
 const p=a+b-c, pa=Math.abs(p-a), pb=Math.abs(p-b), pc=Math.abs(p-c);
 return pa<=pb&&pa<=pc?a:pb<=pc?b:c;
};

// Decode bounded, non-interlaced Discord PNG thumbnails, including indexed PNGs.
// Reading a small CDN thumbnail avoids downloading the full animated avatar.
export function dominantPngColor(png){
 if(!Buffer.isBuffer(png)||png.length>MAX_BYTES||!png.subarray(0,8).equals(PNG_SIGNATURE))throw Error('Invalid avatar PNG');
 let width,height,depth,type,channels,palette,transparency;const idat=[];
 for(let offset=8;offset+12<=png.length;){
  const len=png.readUInt32BE(offset),name=png.toString('ascii',offset+4,offset+8);
  if(len>png.length-offset-12)throw Error('Truncated PNG');
  const data=png.subarray(offset+8,offset+8+len);offset+=len+12;
  if(name==='IHDR'){
   if(data.length!==13||width!==undefined)throw Error('Invalid PNG header');
   width=data.readUInt32BE(0);height=data.readUInt32BE(4);depth=data[8];type=data[9];
   channels=({0:1,2:3,3:1,4:2,6:4})[type];
   if(!width||!height||width>256||height>256||!channels||data[10]||data[11]||data[12]||
      !(depth===8||([0,3].includes(type)&&[1,2,4].includes(depth))))throw Error('Unsupported avatar PNG');
  }else if(name==='PLTE')palette=data;
  else if(name==='tRNS')transparency=data;
  else if(name==='IDAT')idat.push(data);
  else if(name==='IEND')break;
 }
 if(!width||!idat.length||(type===3&&(!palette||palette.length%3)))throw Error('Incomplete PNG');
 const stride=Math.ceil(width*channels*depth/8),bpp=Math.max(1,Math.ceil(channels*depth/8));
 const rows=inflateSync(Buffer.concat(idat),{maxOutputLength:(stride+1)*height});
 if(rows.length!==(stride+1)*height)throw Error('Unexpected PNG data length');
 const histogram=new Map();let prior=Buffer.alloc(stride),pos=0;
 const sample=(row,x)=>depth===8?row[x]:(row[Math.floor(x*depth/8)]>>(8-depth-(x*depth%8)))&((1<<depth)-1);
 for(let y=0;y<height;y++){
  const filter=rows[pos++];if(filter>4)throw Error('Invalid PNG filter');
  const row=Buffer.alloc(stride);
  for(let x=0;x<stride;x++){
   const a=x>=bpp?row[x-bpp]:0,b=prior[x],c=x>=bpp?prior[x-bpp]:0;
   row[x]=(rows[pos++]+(filter===1?a:filter===2?b:filter===3?Math.floor((a+b)/2):filter===4?paeth(a,b,c):0))&255;
  }
  for(let x=0;x<width;x++){
   let r,g,b,alpha=255;const i=x*channels;
   if(type===3){const p=sample(row,x);if(p*3+2>=palette.length)throw Error('Invalid palette index');r=palette[p*3];g=palette[p*3+1];b=palette[p*3+2];alpha=transparency?.[p]??255;}
   else if(type===0){const v=sample(row,x);r=g=b=Math.round(v*255/((1<<depth)-1));if(transparency?.length>=2&&v===transparency.readUInt16BE(0))alpha=0;}
   else if(type===4){r=g=b=row[i];alpha=row[i+1];}
   else{r=row[i];g=row[i+1];b=row[i+2];if(type===6)alpha=row[i+3];else if(transparency?.length>=6&&r===transparency.readUInt16BE(0)&&g===transparency.readUInt16BE(2)&&b===transparency.readUInt16BE(4))alpha=0;}
   if(alpha<32)continue;
   const key=((r>>5)<<6)|((g>>5)<<3)|(b>>5),weight=alpha/255;
   const item=histogram.get(key)||{weight:0,r:0,g:0,b:0};
   item.weight+=weight;item.r+=r*weight;item.g+=g*weight;item.b+=b*weight;histogram.set(key,item);
  }
  prior=row;
 }
 let best;for(const item of histogram.values())if(!best||item.weight>best.weight)best=item;
 if(!best)throw Error('Avatar is transparent');
 return (Math.round(best.r/best.weight)<<16)|(Math.round(best.g/best.weight)<<8)|Math.round(best.b/best.weight);
}

const cache=new Map();
// Never fetch arbitrary user URLs; only Discord's avatar CDN is accepted.
export async function avatarEmbedColor(user,fallback=0xFFFFFF,fetcher=globalThis.fetch){
 try{
  const url=new URL(user.displayAvatarURL({extension:'png',forceStatic:true,size:64}));
  if(url.protocol!=='https:'||url.host!=='cdn.discordapp.com'||url.username||url.password||!/^\/(?:avatars\/\d+\/|guilds\/\d+\/users\/\d+\/avatars\/|embed\/avatars\/)[\w-]+\.png$/.test(url.pathname))return fallback;
  const key=url.href,hit=cache.get(key);
  if(hit&&hit.until>Date.now())return hit.color;
  const response=await fetcher(key,{signal:AbortSignal.timeout(4000),redirect:'error'});
  if(!response.ok||Number(response.headers.get('content-length'))>MAX_BYTES||!response.body)return fallback;
  const reader=response.body.getReader(),parts=[];let size=0;
  try{
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES){await reader.cancel();return fallback;}parts.push(Buffer.from(value));}
  }finally{reader.releaseLock();}
  const color=dominantPngColor(Buffer.concat(parts));
  if(cache.size>=512)cache.delete(cache.keys().next().value);
  cache.set(key,{color,until:Date.now()+3600000});return color;
 }catch{return fallback;}
}

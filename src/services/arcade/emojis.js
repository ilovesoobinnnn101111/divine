// Guild-owned emoji lookup and original transparent game icons.
// Never guess Discord snowflakes or create/delete emojis without an admin request.
import { deflateSync } from 'node:zlib';
export const ICONS={
 coin:{fallback:'🪙',aliases:['coin','coins','goldcoin','gold_coin','currency','casino_coin','balance']},
 gain:{fallback:'🟢',aliases:['win','greencheck','green_check','greenup','green_up','profit','success']},
 loss:{fallback:'🔴',aliases:['loss','redcross','red_cross','reddown','red_down','failed']},
 push:{fallback:'⚪',aliases:['draw','tie','neutral']},
 gem:{fallback:'💎',aliases:['gem','diamondgem','crystal','emerald','minesgem']},
 mine:{fallback:'💥',aliases:['mine','bomb','explosion','skull','trap']},
 gate:{fallback:'🚪',aliases:['tower','gate','door','towergate']},
 blackjack:{fallback:'🃏',aliases:['blackjack','cards','playingcards','playing_cards']},
 roulette:{fallback:'🎡',aliases:['roulette','roulettewheel','casino_wheel']},
 crash:{fallback:'🚀',aliases:['rocket','crash','spaceship']},
 half:{fallback:'⬇️',aliases:['half','arrowdown','arrow_down','downarrow']},
 double:{fallback:'⬆️',aliases:['double','arrowup','arrow_up','uparrow']},
};
const EXACT_COIN={id:'1581529966770659400',name:'0001_asulacoin',animated:false};
const ownedName=k=>'divine_'+k;
const norm=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
function usable(e){return e&&e.available!==false&&(!e.roles?.cache||e.roles.cache.size===0);}
export function findIcon(guild,key){
 const spec=ICONS[key];if(!spec)return null;
 const cache=guild?.emojis?.cache;if(!cache)return null;
 let overrides={};try{overrides=JSON.parse(process.env.DIVINE_COINS_EMOJIS||'{}')||{};}catch{}
 const preferred=overrides[key]&&cache.get(String(overrides[key]));
 if(usable(preferred))return preferred;
 if(key==='coin'&&usable(cache.get(EXACT_COIN.id)))return cache.get(EXACT_COIN.id);
 const candidates=[...cache.values()].filter(usable);
 for(const alias of [...spec.aliases,ownedName(key)]){
  const match=candidates.find(e=>norm(e.name)===norm(alias));if(match)return match;
 }
 return null;
}
export function iconText(guild,key){
 const e=key==='coin'?EXACT_COIN:findIcon(guild,key);return e?'<'+(e.animated?'a':'')+':'+e.name+':'+e.id+'>':ICONS[key]?.fallback||'';
}
export function iconButton(guild,key){
 const e=findIcon(guild,key);return e?{id:e.id,name:e.name,animated:!!e.animated}:{name:ICONS[key].fallback};
}
const REPLACE={'🪙':'coin','🟡':'coin','🟢':'gain','🔴':'loss','⚪':'push','💎':'gem','💥':'mine','💀':'mine','🚀':'crash'};
export function decorateText(guild,text){return String(text).replace(/🪙|🟡|🟢|🔴|⚪|💎|💥|💀|🚀/gu,c=>iconText(guild,REPLACE[c]));}

// Draw 32x32 original pixel-art symbols, upscaled to 128px with transparent edges.
// All shapes are procedural and use no external image assets.
const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function chunk(type,data){const tag=Buffer.from(type);let crc=0xffffffff;for(const b of Buffer.concat([tag,data]))crc=crcTable[(crc^b)&255]^(crc>>>8);const len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(data.length);sum.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,tag,data,sum]);}
export function renderEmoji(key){
 if(!ICONS[key])throw Error('Unknown icon');
 const N=32,S=128,px=Buffer.alloc(N*N*4);
 const put=(x,y,c)=>{x=Math.round(x);y=Math.round(y);if(x>=0&&x<N&&y>=0&&y<N){const i=(y*N+x)*4;px[i]=c>>16&255;px[i+1]=c>>8&255;px[i+2]=c&255;px[i+3]=255;}};
 const rect=(x,y,w,h,c)=>{for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++)put(i,j,c);};
 const disk=(x,y,r,c)=>{for(let j=y-r;j<=y+r;j++)for(let i=x-r;i<=x+r;i++)if((i-x)**2+(j-y)**2<=r*r)put(i,j,c);};
 const line=(x,y,X,Y,c,r=1)=>{const n=Math.max(1,Math.ceil(Math.hypot(X-x,Y-y)));for(let i=0;i<=n;i++)disk(Math.round(x+(X-x)*i/n),Math.round(y+(Y-y)*i/n),r,c);};
 const poly=(pts,c)=>{for(let y=0;y<N;y++)for(let x=0;x<N;x++){let inside=false;for(let i=0,j=pts.length-1;i<pts.length;j=i++){const [a,b]=pts[i],[d,e]=pts[j];if((b>y)!==(e>y)&&x<(d-a)*(y-b)/(e-b)+a)inside=!inside;}if(inside)put(x,y,c);}};
 const dark=0x38293e,ivory=0xfff1dd,gold=0xe5ad55,green=0x49c6a0,red=0xee668b,pink=0xe7a3cf,plum=0x875eb5;
 if(key==='coin'){
  disk(16,16,14,dark);disk(16,16,12,0xaf6c32);disk(15,14,11,gold);disk(15,14,8,0xffd78a);disk(15,14,6,0xe8a84d);
  poly([[15,5],[18,11],[25,14],[18,17],[15,24],[12,17],[5,14],[12,11]],ivory);disk(15,14,2,gold);rect(8,7,3,2,ivory);
 }else if(['gain','loss','push','half','double'].includes(key)){
  const col=key==='gain'||key==='double'?green:key==='loss'||key==='half'?red:plum;disk(16,16,14,dark);disk(16,16,12,col);disk(15,13,9,col);
  if(key==='gain'){line(9,16,14,21,ivory,2);line(14,21,23,10,ivory,2);}
  else if(key==='loss'){line(11,11,21,21,ivory,2);line(21,11,11,21,ivory,2);}
  else if(key==='push'){line(9,13,23,13,ivory,1);line(9,19,23,19,ivory,1);}
  else{const up=key==='double',y=up?9:23,Y=up?17:15;line(16,8,16,24,ivory,2);line(8,Y,16,y,ivory,2);line(16,y,24,Y,ivory,2);}
  rect(10,5,5,2,ivory);
 }else if(key==='gem'){
  poly([[16,1],[29,12],[24,23],[16,31],[4,21],[2,12]],dark);
  poly([[16,4],[26,12],[22,22],[16,27],[6,20],[5,12]],green);
  poly([[16,4],[16,15],[5,12]],0x9af6da);poly([[16,15],[26,12],[22,22],[16,27]],0x278e83);
  line(16,7,16,23,ivory,1);line(8,12,23,12,ivory,1);
 }else if(key==='mine'){
  disk(14,18,11,dark);disk(14,18,8,0x716281);disk(12,16,3,0xb1a5c6);rect(12,5,7,5,dark);
  line(16,8,22,4,gold,1);line(22,4,26,8,gold,1);disk(26,6,4,red);disk(26,6,2,ivory);
 }else if(key==='gate'){
  rect(4,7,24,24,dark);disk(16,9,12,dark);rect(7,9,18,19,gold);disk(16,9,9,gold);rect(10,10,12,18,plum);disk(16,10,6,plum);rect(15,10,2,18,dark);disk(19,18,2,ivory);rect(4,28,24,3,gold);
 }else if(key==='blackjack'){
  rect(8,2,19,25,dark);rect(10,4,15,21,ivory);rect(4,7,19,24,dark);rect(6,9,15,20,ivory);
  poly([[13,11],[20,19],[13,27],[7,19]],red);disk(13,18,2,pink);rect(9,11,2,3,gold);
 }else if(key==='roulette'){
  disk(16,16,14,dark);disk(16,16,12,gold);
  for(let y=4;y<28;y++)for(let x=4;x<28;x++){const d=Math.hypot(x-16,y-16);if(d>7&&d<11){const sector=Math.floor((Math.atan2(y-16,x-16)+Math.PI)*12/(2*Math.PI));put(x,y,sector===0?green:sector%2?red:dark);}}
  disk(16,16,7,gold);disk(16,16,5,plum);disk(16,16,2,ivory);disk(22,10,2,ivory);
 }else if(key==='crash'){
  poly([[26,2],[30,8],[24,21],[15,26],[5,17],[8,9]],dark);poly([[25,4],[27,8],[22,19],[15,23],[8,17],[11,10]],ivory);
  disk(20,12,4,dark);disk(20,12,2,pink);poly([[10,14],[3,17],[2,25],[12,21]],red);poly([[15,22],[13,30],[23,28],[23,19]],pink);poly([[7,22],[1,31],[12,28]],gold);
 }
 const raw=Buffer.alloc(S*(S*4+1));for(let y=0;y<S;y++)for(let x=0;x<S;x++){const i=(Math.floor(y/4)*N+Math.floor(x/4))*4;px.copy(raw,y*(S*4+1)+1+x*4,i,i+4);}
 const h=Buffer.alloc(13);h.writeUInt32BE(S);h.writeUInt32BE(S,4);h[8]=8;h[9]=6;
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',h),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const inProgress=new Set();
export async function setupCoinEmojis(guild){
 if(!guild?.emojis?.fetch||!guild?.emojis?.create)throw Error('Server emoji management unavailable.');
 if(inProgress.has(guild.id))throw Error('Emoji setup already running.');
 inProgress.add(guild.id);
 try{
  await guild.emojis.fetch();
  const results=[];
  for(const key of Object.keys(ICONS)){
   if(key==='coin'){results.push({key,status:'configured',emoji:iconText(guild,key)});continue;}
   const existing=findIcon(guild,key);
   if(existing){results.push({key,status:'reused',emoji:iconText(guild,key)});continue;}
   try{
    const emoji=await guild.emojis.create({attachment:renderEmoji(key),name:ownedName(key),reason:'Divine Coins emoji setup requested by server administrator'});
    results.push({key,status:'created',emoji:'<:'+emoji.name+':'+emoji.id+'>'});
   }catch(e){results.push({key,status:'unavailable',emoji:ICONS[key].fallback,reason:e.code===30008?'emoji slots full':e.code===50013?'missing permission':'creation failed'});}
  }
  return results;
 }finally{inProgress.delete(guild.id);}
}

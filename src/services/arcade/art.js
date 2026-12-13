// Original, dependency-free game illustrations. No external images or player data.
import { deflateSync } from 'node:zlib';
import { cardLabel, rouletteColor, handValue } from './game.js';
const W=640,H=340;
const rgb=h=>[h>>16&255,h>>8&255,h&255];
const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function chunk(type,data){
 const tag=Buffer.from(type);let crc=0xffffffff;for(const b of Buffer.concat([tag,data]))crc=crcTable[(crc^b)&255]^(crc>>>8);
 const len=Buffer.alloc(4),sum=Buffer.alloc(4);len.writeUInt32BE(data.length);sum.writeUInt32BE((crc^0xffffffff)>>>0);return Buffer.concat([len,tag,data,sum]);
}
const FONT={
 '0':['111','101','101','101','111'],'1':['010','110','010','010','111'],'2':['111','001','111','100','111'],'3':['111','001','111','001','111'],
 '4':['101','101','111','001','001'],'5':['111','100','111','001','111'],'6':['111','100','111','101','111'],'7':['111','001','010','010','010'],
 '8':['111','101','111','101','111'],'9':['111','101','111','001','111'],'A':['010','101','111','101','101'],'J':['001','001','001','101','111'],
 'Q':['111','101','101','111','001'],'K':['101','110','100','110','101'],'X':['101','101','010','101','101'],'.':['000','000','000','000','010'],
 '?':['111','001','011','000','010'],'-':['000','000','111','000','000'],
 ' ':['000','000','000','000','000'],'B':['110','101','110','101','110'],'C':['111','100','100','100','111'],
 'D':['110','101','101','101','110'],'E':['111','100','110','100','111'],'F':['111','100','110','100','100'],
 'G':['111','100','101','101','111'],'H':['101','101','111','101','101'],'I':['111','010','010','010','111'],
 'L':['100','100','100','100','111'],'M':['101','111','111','101','101'],'N':['101','111','111','111','101'],
 'O':['111','101','101','101','111'],'P':['110','101','110','100','100'],'R':['110','101','110','101','101'],
 'S':['111','100','111','001','111'],'T':['111','010','010','010','010'],'U':['101','101','101','101','111'],
 'V':['101','101','101','101','010'],'W':['101','101','111','111','101'],'Y':['101','101','010','010','010'],
 'Z':['111','001','010','100','111'],':':['000','010','000','010','000']
};
function canvas(){
 const pixels=Buffer.alloc(W*H*3);
 function pixel(x,y,color){x=Math.trunc(x);y=Math.trunc(y);if(x<0||x>=W||y<0||y>=H)return;const i=(y*W+x)*3;pixels[i]=color>>16&255;pixels[i+1]=color>>8&255;pixels[i+2]=color&255;}
 function rect(x,y,w,h,c){for(let a=Math.max(0,y|0);a<Math.min(H,y+h);a++)for(let b=Math.max(0,x|0);b<Math.min(W,x+w);b++)pixel(b,a,c);}
 function disk(x,y,r,c){for(let a=Math.ceil(y-r);a<=y+r;a++)for(let b=Math.ceil(x-r);b<=x+r;b++)if((b-x)**2+(a-y)**2<=r*r)pixel(b,a,c);}
 function line(x,y,xx,yy,c,r=2){let count=Math.max(1,Math.ceil(Math.hypot(xx-x,yy-y)));for(let i=0;i<=count;i++)disk(x+(xx-x)*i/count,y+(yy-y)*i/count,r,c);}
 function text(s,x,y,size,c){for(const ch of String(s)){const glyph=FONT[ch]||FONT['?'];for(let a=0;a<5;a++)for(let b=0;b<3;b++)if(glyph[a][b]==='1')rect(x+b*size,y+a*size,size,size,c);x+=size*4;}}
 function rounded(x,y,w,h,r,c){rect(x+r,y,w-2*r,h,c);rect(x,y+r,w,h-2*r,c);disk(x+r,y+r,r,c);disk(x+w-r-1,y+r,r,c);disk(x+r,y+h-r-1,r,c);disk(x+w-r-1,y+h-r-1,r,c);}
 function center(s,x,y,size,c){text(s,Math.round(x-String(s).length*size*2+size/2),y,size,c);}
 function gradient(x,y,w,h,top,bottom){const a=rgb(top),b=rgb(bottom);for(let i=0;i<h;i++){const t=i/Math.max(1,h-1);const col=a.map((v,j)=>Math.round(v+(b[j]-v)*t));rect(x,y+i,w,1,(col[0]<<16)|(col[1]<<8)|col[2]);}}
 function png(){const raw=Buffer.alloc(H*(W*3+1));for(let y=0;y<H;y++)pixels.copy(raw,y*(W*3+1)+1,y*W*3,(y+1)*W*3);const head=Buffer.alloc(13);head.writeUInt32BE(W);head.writeUInt32BE(H,4);head[8]=8;head[9]=2;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);}
 return {pixel,rect,disk,line,text,rounded,center,gradient,png};
}
const C={bg:0x171620,panel:0x252335,pink:0xe88fb9,gold:0xe6c78f,white:0xf3edf5,green:0x74c9a8,red:0xd55e7d,muted:0x454052};
export function renderGameArt(r){
 if(!r||r.phase==='ready'||r.phase==='cancelled')return null;
 const a=canvas(),{rect,disk,line,text,pixel,rounded,center,gradient}=a;gradient(0,0,W,H,0x24233b,0x0f1221);rounded(11,11,W-22,H-22,14,0x454158);rounded(13,13,W-26,H-26,12,0x1a2034);
 for(let i=0;i<38;i++)disk(25+(i*107)%590,22+(i*73)%296,i%3===0?2:1,0x51425c);
 const done=r.phase==='done';
 if(r.game==='roulette'){
  const wheel=[0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
  const cx=208,cy=170,outer=136;disk(cx,cy,outer+9,0x7d593b);disk(cx,cy,outer+5,C.gold);
  for(let y=cy-outer;y<=cy+outer;y++)for(let x=cx-outer;x<=cx+outer;x++){
   const d=Math.hypot(x-cx,y-cy);if(d>outer)continue;
   const angle=(Math.atan2(y-cy,x-cx)+Math.PI*2)%(Math.PI*2);const n=wheel[Math.floor(angle/(2*Math.PI)*37)];const col=rouletteColor(n);pixel(x,y,col==='red'?0x9e3356:col==='green'?0x367c64:0x292739);
  }
  disk(cx,cy,89,0x8e6847);disk(cx,cy,84,0x503952);disk(cx,cy,76,0x2a273d);for(let i=0;i<6;i++){const t=i*Math.PI/3;line(cx,cy,cx+Math.cos(t)*73,cy+Math.sin(t)*73,0x796079,2);}disk(cx,cy,44,C.gold);disk(cx,cy,40,C.panel);center(r.result,cx,cy-13,5,C.white);
  for(let i=0;i<wheel.length;i++){const angle=(i+.5)/37*2*Math.PI;const label=String(wheel[i]);text(label,cx+Math.cos(angle)*117-label.length*4,cy+Math.sin(angle)*117-5,2,C.white);}
  const k=wheel.indexOf(r.result),ang=(k+.5)/37*2*Math.PI;disk(cx+Math.cos(ang)*99,cy+Math.sin(ang)*99,6,C.gold);
  rounded(375,75,220,190,12,0x292b42);center('RESULT',485,95,4,C.gold);center(r.result,485,125,12,C.white);center(r.color.toUpperCase(),485,202,5,r.color==='red'?C.red:r.color==='green'?C.green:C.white);
 }else if(r.game==='blackjack'){
  function cards(hand,y,hide=false){
   const cw=Math.min(74,Math.floor(350/hand.length)-8),h=105;const start=320-(hand.length*(cw+8)-8)/2;
   for(let i=0;i<hand.length;i++){
    const x=start+i*(cw+8);rounded(x+3,y+4,cw,h,6,0x0e1120);rounded(x,y,cw,h,6,C.gold);rounded(x+2,y+2,cw-4,h-4,5,hide&&i>0?0x634d78:C.white);
    if(hide&&i>0){for(let j=0;j<5;j++)line(x+8,y+10+j*14,x+cw-8,y+23+j*14,C.pink,1);continue;}
    const label=cardLabel(hand[i]),rank=label.slice(0,-1),suit=label.slice(-1),color=suit==='♥'||suit==='♦'?0xb53869:0x28233c;
    text(rank,x+6,y+12,6,color);const sx=x+cw/2,sy=y+57;
    if(suit==='♦'){line(sx,sy-13,sx-10,sy,color,4);line(sx-10,sy,sx,sy+13,color,4);line(sx,sy+13,sx+10,sy,color,4);line(sx+10,sy,sx,sy-13,color,4);}
    else if(suit==='♥'){disk(sx-6,sy-5,7,color);disk(sx+6,sy-5,7,color);line(sx-7,sy,sx,sy+10,color,5);line(sx+7,sy,sx,sy+10,color,5);}
    else if(suit==='♣'){disk(sx,sy-8,7,color);disk(sx-8,sy+2,7,color);disk(sx+8,sy+2,7,color);line(sx,sy+2,sx,sy+13,color,3);}
    else{line(sx,sy-13,sx-9,sy,color,5);line(sx,sy-13,sx+9,sy,color,5);disk(sx-6,sy+2,7,color);disk(sx+6,sy+2,7,color);line(sx,sy+3,sx,sy+13,color,3);}
   }
  }
  rounded(24,23,592,141,12,0x222b42);rounded(24,176,592,141,12,0x222b42);
  text('DEALER',39,45,3,0xb3b5cb);text('PLAYER',39,198,3,0xb3b5cb);
  cards(r.dealer,38,!done);cards(r.player,191);
  rounded(500,75,88,37,8,0x39435d);center(done?String(handValue(r.dealer)):'?',544,83,4,C.white);
  rounded(500,227,88,37,8,handValue(r.player)>21?0xa83e62:0x39435d);center(String(handValue(r.player)),544,235,4,C.white);
  if(done){const label=r.reason==='Bust'?'BUST':r.payout>r.wager?'WIN':r.payout===r.wager?'PUSH':'LOSS';rounded(455,285,126,24,6,r.payout>r.wager?0x306f5a:r.payout===r.wager?0x4a4e65:0xa83e62);center(label,518,290,3,C.white);}
  line(36,170,604,170,C.gold,1);
 }else if(r.game==='crash'){
  const crashed=done&&r.reason==='Crashed',cashed=done&&r.reason==='Cashed out',value=(crashed||cashed?r.crashAt:r.step)/100;
  const max=Math.max(2,Math.ceil(value));rounded(22,24,596,292,11,0x24243f);
  for(let i=0;i<=4;i++){const y=276-i*53;line(72,y,595,y,0x41425b,1);text((1+(max-1)*i/4).toFixed(1)+'X',33,y-4,2,0xb5b5c9);}
  for(let i=0;i<=6;i++){let x=72+i*87;line(x,64,x,276,0x363951,1);}
  const steps=Math.max(1,Math.ceil((value*100-100)/25)),points=Array.from({length:steps+1},(_,i)=>Math.min(value,1+i*.25));
  let px=72,py=276;
  for(let i=1;i<points.length;i++){const x=72+i/Math.max(steps,4)*520,y=276-(points[i]-1)/(max-1)*212;line(px,py,x,y,crashed?C.red:C.pink,4);px=x;py=y;}
  disk(px,py,7,C.gold);if(cashed){const collected=r.step/100;const cx=72+Math.round((collected-1)*4)/Math.max(steps,4)*520,cy=276-(collected-1)/(max-1)*212;disk(cx,cy,7,C.green);}
  center(value.toFixed(2)+'X',320,37,9,(crashed||cashed)?C.red:C.white);
  center(cashed?'CASHED OUT '+(r.step/100).toFixed(2)+'X':crashed?'CRASHED':done?'FINISHED':'FLIGHT',320,90,3,cashed?C.green:crashed?C.red:C.gold);

 }else{
  const tower=r.game==='towers',rows=tower?9:4,cols=tower?4:5;
  const cw=tower?106:96,ch=tower?27:61,x0=tower?94:65,y0=tower?25:43;
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
   const idx=tower?rows-1-y:y*cols+x,picked=tower?r.picks[idx]===x:r.opened.includes(idx),bad=tower?r.hazards[idx].includes(x):r.hazards.includes(idx);
   const revealed=done||picked;const fill=revealed?(bad?0x703550:0x285b57):C.muted;
   const left=x0+x*(cw+7),top=y0+y*(ch+5);rounded(left,top,cw,ch,5,0x53536a);rounded(left+2,top+2,cw-4,ch-4,4,fill);
   if(!revealed&&!tower)text(String(idx+1),left+cw/2-7,top+ch/2-5,2,C.gold);
   if(tower&&x===0)text(String(idx+1),left-32,top+9,2,C.gold);
   if(picked||done){const cx=left+cw/2,cy=top+ch/2;const s=tower?7:13;line(cx,cy-s,cx+s,cy,bad?C.red:C.green,3);line(cx+s,cy,cx,cy+s,bad?C.red:C.green,3);line(cx,cy+s,cx-s,cy,bad?C.red:C.green,3);line(cx-s,cy,cx,cy-s,bad?C.red:C.green,3);}
  }
 }
 return a.png();
}

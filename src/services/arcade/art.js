// Original, dependency-free game illustrations. No external images or player data.
import { deflateSync } from 'node:zlib';
import { cardLabel, rouletteColor } from './game.js';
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
 '?':['111','001','011','000','010'],'-':['000','000','111','000','000']
};
function canvas(){
 const pixels=Buffer.alloc(W*H*3);
 function pixel(x,y,color){x=Math.trunc(x);y=Math.trunc(y);if(x<0||x>=W||y<0||y>=H)return;const i=(y*W+x)*3;pixels[i]=color>>16&255;pixels[i+1]=color>>8&255;pixels[i+2]=color&255;}
 function rect(x,y,w,h,c){for(let a=Math.max(0,y|0);a<Math.min(H,y+h);a++)for(let b=Math.max(0,x|0);b<Math.min(W,x+w);b++)pixel(b,a,c);}
 function disk(x,y,r,c){for(let a=Math.ceil(y-r);a<=y+r;a++)for(let b=Math.ceil(x-r);b<=x+r;b++)if((b-x)**2+(a-y)**2<=r*r)pixel(b,a,c);}
 function line(x,y,xx,yy,c,r=2){let count=Math.max(1,Math.ceil(Math.hypot(xx-x,yy-y)));for(let i=0;i<=count;i++)disk(x+(xx-x)*i/count,y+(yy-y)*i/count,r,c);}
 function text(s,x,y,size,c){for(const ch of String(s)){const glyph=FONT[ch]||FONT['?'];for(let a=0;a<5;a++)for(let b=0;b<3;b++)if(glyph[a][b]==='1')rect(x+b*size,y+a*size,size,size,c);x+=size*4;}}
 function png(){const raw=Buffer.alloc(H*(W*3+1));for(let y=0;y<H;y++)pixels.copy(raw,y*(W*3+1)+1,y*W*3,(y+1)*W*3);const head=Buffer.alloc(13);head.writeUInt32BE(W);head.writeUInt32BE(H,4);head[8]=8;head[9]=2;return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);}
 return {pixel,rect,disk,line,text,png};
}
const C={bg:0x171620,panel:0x252335,pink:0xe88fb9,gold:0xe6c78f,white:0xf3edf5,green:0x74c9a8,red:0xd55e7d,muted:0x454052};
export function renderGameArt(r){
 if(!r||r.phase==='ready'||r.phase==='cancelled')return null;
 const a=canvas(),{rect,disk,line,text,pixel}=a;rect(0,0,W,H,C.bg);rect(12,12,W-24,H-24,C.panel);
 for(let i=0;i<38;i++)disk(25+(i*107)%590,22+(i*73)%296,i%3===0?2:1,0x51425c);
 const done=r.phase==='done';
 if(r.game==='roulette'){
  const wheel=[0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
  const cx=208,cy=170,outer=136;disk(cx,cy,outer+8,C.gold);
  for(let y=cy-outer;y<=cy+outer;y++)for(let x=cx-outer;x<=cx+outer;x++){
   const d=Math.hypot(x-cx,y-cy);if(d>outer)continue;
   const angle=(Math.atan2(y-cy,x-cx)+Math.PI*2)%(Math.PI*2);const n=wheel[Math.floor(angle/(2*Math.PI)*37)];const col=rouletteColor(n);pixel(x,y,col==='red'?0x9e3356:col==='green'?0x367c64:0x292739);
  }
  disk(cx,cy,89,0x3a2d48);disk(cx,cy,78,C.bg);disk(cx,cy,41,C.gold);disk(cx,cy,35,C.panel);
  for(let i=0;i<wheel.length;i++){const angle=(i+.5)/37*2*Math.PI;const label=String(wheel[i]);text(label,cx+Math.cos(angle)*117-label.length*4,cy+Math.sin(angle)*117-5,2,C.white);}
  const k=wheel.indexOf(r.result),ang=(k+.5)/37*2*Math.PI;disk(cx+Math.cos(ang)*99,cy+Math.sin(ang)*99,6,C.gold);
  text(r.result,408,124,14,C.white);rect(400,206,160,7,r.color==='red'?C.red:r.color==='green'?C.green:C.muted);
 }else if(r.game==='blackjack'){
  function cards(hand,y,hide=false){
   const cw=Math.min(52,Math.floor(480/hand.length)-8),h=94;
   for(let i=0;i<hand.length;i++){
    const x=80+i*(cw+9);rect(x,y,cw,h,C.gold);rect(x+3,y+3,cw-6,h-6,hide&&i>0?0x634d78:C.white);
    if(hide&&i>0){for(let j=0;j<5;j++)line(x+8,y+10+j*14,x+cw-8,y+23+j*14,C.pink,1);continue;}
    const label=cardLabel(hand[i]),rank=label.slice(0,-1),suit=label.slice(-1),color=suit==='♥'||suit==='♦'?0xb53869:0x28233c;
    text(rank,x+6,y+12,6,color);const sx=x+cw/2,sy=y+57;
    if(suit==='♦'){line(sx,sy-13,sx-10,sy,color,4);line(sx-10,sy,sx,sy+13,color,4);line(sx,sy+13,sx+10,sy,color,4);line(sx+10,sy,sx,sy-13,color,4);}
    else if(suit==='♥'){disk(sx-6,sy-5,7,color);disk(sx+6,sy-5,7,color);line(sx-7,sy,sx,sy+10,color,5);line(sx+7,sy,sx,sy+10,color,5);}
    else if(suit==='♣'){disk(sx,sy-8,7,color);disk(sx-8,sy+2,7,color);disk(sx+8,sy+2,7,color);line(sx,sy+2,sx,sy+13,color,3);}
    else{line(sx,sy-13,sx-9,sy,color,5);line(sx,sy-13,sx+9,sy,color,5);disk(sx-6,sy+2,7,color);disk(sx+6,sy+2,7,color);line(sx,sy+3,sx,sy+13,color,3);}
   }
  }
  rect(60,22,520,126,C.bg);cards(r.dealer,38,!done);rect(60,184,520,126,C.bg);cards(r.player,200);line(60,170,580,170,C.gold,1);
 }else if(r.game==='crash'){
  const value=(done&&r.reason==='Crashed'?r.crashAt:r.step)/100;const max=Math.max(2,value+0.25);
  for(let i=0;i<6;i++){let y=40+i*48;line(60,y,580,y,C.muted,1);}
  for(let i=0;i<7;i++){let x=60+i*86;line(x,40,x,280,C.muted,1);}
  const steps=Math.max(0,Math.round((r.step-100)/25));let px=60,py=280;
  for(let i=1;i<=steps;i++){const x=60+i/Math.max(steps,4)*520,y=280-((1+i*.25-1)/(max-1))*220;line(px,py,x,y,done&&r.payout===0?C.red:C.pink,4);px=x;py=y;}
  disk(px,py,7,C.gold);text(value.toFixed(2)+'X',210,45,12,done&&r.payout===0?C.red:C.white);
 }else{
  const tower=r.game==='towers',rows=tower?9:4,cols=tower?4:5;
  const cw=tower?106:96,ch=tower?28:66,x0=tower?94:65,y0=tower?23:32;
  for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){
   const idx=tower?rows-1-y:y*cols+x,picked=tower?r.picks[idx]===x:r.opened.includes(idx),bad=tower?r.hazards[idx].includes(x):r.hazards.includes(idx);
   const revealed=done||picked;const fill=revealed?(bad?0x703550:0x285b57):C.muted;
   const left=x0+x*(cw+7),top=y0+y*(ch+5);rect(left,top,cw,ch,fill);
   if(!revealed&&!tower)text(String(idx+1),left+cw/2-7,top+ch/2-5,2,C.gold);
   if(tower&&x===0)text(String(idx+1),left-32,top+9,2,C.gold);
   if(picked||done&&bad){const cx=left+cw/2,cy=top+ch/2;const s=tower?7:13;line(cx,cy-s,cx+s,cy,bad?C.red:C.green,3);line(cx+s,cy,cx,cy+s,bad?C.red:C.green,3);line(cx,cy+s,cx-s,cy,bad?C.red:C.green,3);line(cx-s,cy,cx,cy-s,bad?C.red:C.green,3);}
  }
 }
 return a.png();
}

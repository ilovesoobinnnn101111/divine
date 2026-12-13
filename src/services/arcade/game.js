import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';

export const DAILY_AMOUNT=250, DAILY_MS=20*60*60*1000, MAX_WAGER=1000000, MAX_COINS=1_000_000_000_000;
export const GAMES=['roulette','blackjack','mines','towers','crash'];
export const defaultWallet=()=>({coins:0,games:0,wins:0,profit:0,lastDaily:0,vcDay:'',vcToday:0,vcBucket:-1,active:null,last:null});
export const commitment=seed=>createHash('sha256').update(seed,'hex').digest('hex');
export const format=n=>Number(n).toLocaleString('en-US');
export class ArcadeError extends Error {}
const fail=message=>{throw new ArcadeError(message);};
export function assertAmount(n,max=MAX_WAGER){if(!Number.isSafeInteger(n)||n<1||n>max)fail('Enter a whole number from 1 to '+format(max)+'.');}
export function credit(w,n){if(!Number.isSafeInteger(n)||n<0||w.coins+n+(w.active?w.active.wager*36:0)>MAX_COINS)fail('This transaction would exceed the coin balance limit.');w.coins+=n;}
export function daily(w,now=Date.now()){
 if(w.lastDaily&&now<w.lastDaily+DAILY_MS)fail('Next daily reward <t:'+Math.ceil((w.lastDaily+DAILY_MS)/1000)+':R>.');
 credit(w,DAILY_AMOUNT);w.lastDaily=now;return w;
}
export function voiceCredit(w,now=Date.now()){
 const bucket=Math.floor(now/60000),day=new Date(now).toISOString().slice(0,10);
 if(w.vcDay!==day){w.vcDay=day;w.vcToday=0;}
 if(w.vcBucket===bucket||w.vcToday>=120||w.coins+(w.active?w.active.wager*36:0)>=MAX_COINS)return false;
 w.vcBucket=bucket;w.vcToday++;credit(w,1);return true;
}
// HMAC-SHA256 counter stream, rejection sampling avoids modulo bias.
// The seed hash is computed before the first draw; the seed is disclosed only when finished.
export function randomInt(round,max){
 const ceiling=2**32-(2**32%max);
 while(true){
  const digest=createHmac('sha256',Buffer.from(round.seed,'hex')).update(round.id+':'+round.nonce++).digest();
  const value=digest.readUInt32BE(0);if(value<ceiling)return value%max;
 }
}
function shuffle(r,n){const a=Array.from({length:n},(_,i)=>i);for(let i=n-1;i>0;i--){const j=randomInt(r,i+1);[a[i],a[j]]=[a[j],a[i]];}return a;}
export function handValue(hand){
 let n=0,aces=0;for(const c of hand){const rank=c%13;if(rank===0){n+=11;aces++;}else n+=Math.min(rank+1,10);}
 while(n>21&&aces){n-=10;aces--;}return n;
}
export const cardLabel=c=>['A','2','3','4','5','6','7','8','9','10','J','Q','K'][c%13]+['♠','♥','♦','♣'][Math.floor(c/13)];
const red=new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
export const rouletteColor=n=>n===0?'green':red.has(n)?'red':'black';
export function begin(w,game,wager,options={},seed=randomBytes(32).toString('hex'),id=randomUUID()){
 assertAmount(wager);
 if(!GAMES.includes(game))fail('Unknown game.');
 if(w.active)fail('Finish or resume your existing round first.');
 if(w.coins<wager)fail('Not enough coins. Claim your free daily reward.');
 // Largest possible payout (36x), so settlement cannot exceed the balance cap.
 if(w.coins-wager+wager*36>MAX_COINS)fail('Lower your wager to stay below the balance limit.');
 const settings={};
 if(game==='roulette'){
  if(!['red','black','green','even','odd','number'].includes(options.choice))fail('Select a valid roulette choice.');
  if(options.choice==='number'&&(!Number.isInteger(options.number)||options.number<0||options.number>36))fail('Select a number from 0 to 36.');
  settings.choice=options.choice;settings.number=options.choice==='number'?options.number:null;
 }
 if(game==='mines'){settings.mines=options.mines??3;if(!Number.isInteger(settings.mines)||settings.mines<1||settings.mines>10)fail('Select 1–10 mines.');}
 if(game==='towers'){settings.difficulty=options.difficulty??'easy';if(!['easy','medium','hard'].includes(settings.difficulty))fail('Select a difficulty.');}
 w.coins-=wager;
 w.active={id,seed,hash:commitment(seed),game,wager,settings,nonce:0,revision:0,phase:'ready',moves:[],payout:0};
 return w.active;
}
// A finished result can be replayed exactly once; never accept an old result or an active round.
export function replayAmount(wager,action){
 if(action==='replay-half')return Math.floor(wager/2);
 if(action==='replay-same')return wager;
 if(action==='replay-double')return wager*2;
 fail('Choose a valid replay amount.');
}
export function canReplay(w,r,action){
 const amount=replayAmount(r.wager,action);
 return r.phase==='done'&&w.last?.id===r.id&&!w.active&&w.replayedRound!==r.id&&amount>=1&&amount<=MAX_WAGER&&amount<=w.coins&&w.coins+35*amount<=MAX_COINS;
}
export function replayRound(w,id,revision,action){
 const previous=w.last;
 if(!previous||previous.id!==id||previous.revision!==revision||w.replayedRound===id||w.active)fail('This result is no longer replayable. Use /coins to open a new game.');
 if(!canReplay(w,previous,action))fail('You do not have enough coins for this replay, or the wager exceeds the limit.');
 const next=begin(w,previous.game,replayAmount(previous.wager,action),previous.settings);
 w.replayedRound=id;
 return play(w,next.id,next.revision,'start');
}
const capped=(r,m)=>Math.floor(r.wager*Math.min(36,m));
function finish(w,r,payout,reason){
 w.active=null;credit(w,payout);w.games++;if(payout>r.wager)w.wins++;w.profit+=payout-r.wager;
 r.phase='done';r.payout=payout;r.reason=reason;w.last=r;w.active=null;return r;
}
function draw(r){return r.deck.pop();}
function blackjackEnd(w,r){
 while(handValue(r.dealer)<17)r.dealer.push(draw(r));
 const p=handValue(r.player),d=handValue(r.dealer);
 return finish(w,r,p>21?0:d>21||p>d?r.wager*2:p===d?r.wager:0,p>21?'Bust':d>21||p>d?'Victory':p===d?'Push':'Dealer wins');
}
export function multiplier(r){
 if(r.game==='mines'){
  let m=1;for(let i=0;i<r.opened.length;i++)m*=(20-i)/(20-r.settings.mines-i);
  return Math.max(1,m*0.97);
 }
 if(r.game==='towers')return Math.max(1,0.97*(4/(4-r.badCount))**r.floor);
 if(r.game==='crash')return r.step/100;
 return 1;
}
export function play(w,id,revision,action){
 const r=w.active;
 if(!r||r.id!==id||r.revision!==revision)fail('This control is stale. Use /coins resume.');
 if(action==='abandon'){
  if(r.phase==='ready'){w.active=null;credit(w,r.wager);return {...r,phase:'cancelled',payout:r.wager,reason:'Cancelled before reveal'};}
  return finish(w,r,0,'Round abandoned');
 }
 if(r.phase==='ready'){
  if(action!=='start')fail('Start the round first.');
  r.phase='playing';r.moves.push('start');r.revision++;
  if(r.game==='roulette'){
   r.result=randomInt(r,37);r.color=rouletteColor(r.result);
   const c=r.settings.choice,n=r.settings.number;
   const win=c==='number'?r.result===n:c==='even'?r.result!==0&&r.result%2===0:c==='odd'?r.result%2===1:r.color===c;
   return finish(w,r,win?r.wager*(c==='number'||c==='green'?36:2):0,win?'Victory':'No match');
  }
  if(r.game==='blackjack'){
   r.deck=shuffle(r,52);r.player=[draw(r),draw(r)];r.dealer=[draw(r),draw(r)];
   const p=handValue(r.player),d=handValue(r.dealer);
   if(p===21||d===21)return finish(w,r,p===21&&d===21?r.wager:p===21?Math.floor(r.wager*2.5):0,p===21&&d===21?'Push':p===21?'Blackjack':'Dealer blackjack');
  }
  if(r.game==='mines'){r.hazards=shuffle(r,20).slice(0,r.settings.mines);r.opened=[];}
  if(r.game==='towers'){
   r.badCount={easy:1,medium:2,hard:3}[r.settings.difficulty];r.floor=0;r.picks=[];r.hazards=Array.from({length:9},()=>shuffle(r,4).slice(0,r.badCount));
  }
  if(r.game==='crash'){r.step=100;r.crashAt=100+randomInt(r,1901);}
  return r;
 }
 let valid=false;
 if(r.game==='blackjack')valid=['hit','stand'].includes(action);
 if(r.game==='mines')valid=action==='cash'&&r.opened.length>0||/^cell(?:[0-9]|1[0-9])$/.test(action)&&!r.opened.includes(Number(action.slice(4)));
 if(r.game==='towers')valid=action==='cash'&&r.floor>0||/^tile[0-3]$/.test(action);
 if(r.game==='crash')valid=['next','cash'].includes(action);
 if(!valid)fail('Choose a valid move.');
 r.moves.push(action);r.revision++;
 if(action==='cash')return finish(w,r,capped(r,multiplier(r)),'Cashed out');
 if(r.game==='blackjack'){
  if(action==='stand')return blackjackEnd(w,r);
  r.player.push(draw(r));if(handValue(r.player)>21)return finish(w,r,0,'Bust');
  if(handValue(r.player)===21)return blackjackEnd(w,r);
 }
 if(r.game==='mines'){
  const cell=Number(action.slice(4));r.opened.push(cell);
  if(r.hazards.includes(cell))return finish(w,r,0,'Mine revealed');
  if(r.opened.length===20-r.settings.mines||multiplier(r)>=36)return finish(w,r,capped(r,multiplier(r)),'Board complete');
 }
 if(r.game==='towers'){
  const tile=Number(action.slice(4));r.picks.push(tile);
  if(r.hazards[r.floor].includes(tile))return finish(w,r,0,'Tower trap');
  r.floor++;if(r.floor===9||multiplier(r)>=36)return finish(w,r,capped(r,multiplier(r)),'Tower complete');
 }
 if(r.game==='crash'){
  r.step+=25;
  if(r.step>=r.crashAt)return finish(w,r,0,'Crashed');
 }
 return r;
}
const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export function verifyRound(r){
 if(!r||r.phase!=='done'||commitment(r.seed)!==r.hash)return false;
 try{
  const w=defaultWallet();w.coins=r.wager;
  const copy=begin(w,r.game,r.wager,r.settings,r.seed,r.id);
  let result=copy;
  for(const action of r.moves)result=play(w,r.id,result.revision,action);
  // Abandonment is recorded separately because it can be triggered before other moves.
  if(r.reason==='Round abandoned'&&w.active)result=play(w,r.id,result.revision,'abandon');
  return result.phase==='done'&&result.payout===r.payout&&result.reason===r.reason&&result.nonce===r.nonce&&canonical(result)===canonical(r);
 }catch{return false;}
}

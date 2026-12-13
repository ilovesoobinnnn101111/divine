import { defaultWallet, ArcadeError, assertAmount, MAX_COINS, credit } from './game.js';
const ready=new WeakMap();
function poolFor(client){
 const pool=client.db?.db?.pool;
 if(!client.db?.isAvailable?.()||!pool)throw new ArcadeError('Coins are temporarily unavailable: persistent database required.');
 return pool;
}
export async function ensureTables(pool){
 if(!ready.has(pool)){
  const init=(async()=>{
   const db=await pool.connect();
   try{
    await db.query('BEGIN');
    await db.query("SELECT pg_advisory_xact_lock(91360521)");
    await db.query(`CREATE TABLE IF NOT EXISTS divine_arcade_wallets (
       guild_id varchar(20) NOT NULL, user_id varchar(20) NOT NULL,
       state jsonb NOT NULL, PRIMARY KEY (guild_id,user_id))`);
    await db.query(`CREATE TABLE IF NOT EXISTS divine_arcade_grants (
       interaction_id varchar(20) PRIMARY KEY, guild_id varchar(20) NOT NULL,
       admin_id varchar(20) NOT NULL, user_id varchar(20) NOT NULL,
       amount bigint NOT NULL CHECK (amount>0), created_at timestamptz DEFAULT now())`);
    await db.query(`CREATE TABLE IF NOT EXISTS divine_arcade_donations (
       interaction_id varchar(20) PRIMARY KEY, guild_id varchar(20) NOT NULL,
       sender_id varchar(20) NOT NULL, recipient_id varchar(20) NOT NULL,
       amount bigint NOT NULL CHECK (amount>0), created_at timestamptz DEFAULT now())`);
    await db.query('COMMIT');
   }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}finally{db.release();}
  })();
  ready.set(pool,init);init.catch(()=>ready.delete(pool));
 }
 await ready.get(pool);
}
export async function walletTransaction(client,guild,user,operation){
 const pool=poolFor(client);await ensureTables(pool);
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  await db.query('INSERT INTO divine_arcade_wallets(guild_id,user_id,state) VALUES ($1,$2,$3::jsonb) ON CONFLICT DO NOTHING',[guild,user,JSON.stringify(defaultWallet())]);
  const row=await db.query('SELECT state FROM divine_arcade_wallets WHERE guild_id=$1 AND user_id=$2 FOR UPDATE',[guild,user]);
  const wallet={...defaultWallet(),...row.rows[0].state};
  const result=await operation(wallet,db);
  await db.query('UPDATE divine_arcade_wallets SET state=$3::jsonb WHERE guild_id=$1 AND user_id=$2',[guild,user,JSON.stringify(wallet)]);
  await db.query('COMMIT');return {wallet,result};
 }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}finally{db.release();}
}

// Both rows are locked in deterministic user-ID order. Concurrent games, grants
// and donations use the same wallet locks and the transfer is an atomic debit/credit.
export async function donateCoins(client,guild,sender,recipient,amount,interactionId){
 assertAmount(amount,MAX_COINS);
 if(sender===recipient)throw new ArcadeError('You cannot donate to yourself.');
 const pool=poolFor(client);await ensureTables(pool);
 const db=await pool.connect();
 try{
  await db.query('BEGIN');
  const wallets=new Map();
  for(const user of [sender,recipient].sort()){
   await db.query('INSERT INTO divine_arcade_wallets(guild_id,user_id,state) VALUES ($1,$2,$3::jsonb) ON CONFLICT DO NOTHING',[guild,user,JSON.stringify(defaultWallet())]);
   const row=await db.query('SELECT state FROM divine_arcade_wallets WHERE guild_id=$1 AND user_id=$2 FOR UPDATE',[guild,user]);
   wallets.set(user,{...defaultWallet(),...row.rows[0].state});
  }
  const from=wallets.get(sender),to=wallets.get(recipient);
  const audit=await db.query('INSERT INTO divine_arcade_donations(interaction_id,guild_id,sender_id,recipient_id,amount) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING interaction_id',[interactionId,guild,sender,recipient,amount]);
  if(audit.rowCount!==1)throw new ArcadeError('This donation has already been processed.');
  if(from.coins<amount)throw new ArcadeError('You do not have enough available coins.');
  credit(to,amount);from.coins-=amount;
  for(const [user,wallet] of wallets)await db.query('UPDATE divine_arcade_wallets SET state=$3::jsonb WHERE guild_id=$1 AND user_id=$2',[guild,user,JSON.stringify(wallet)]);
  await db.query('COMMIT');return {senderWallet:from,recipientWallet:to};
 }catch(e){await db.query('ROLLBACK').catch(()=>{});throw e;}finally{db.release();}
}

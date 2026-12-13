# Divine Arcade

A separate, guild-scoped feature for free virtual coins. Arcade coins cannot be
purchased, sold, transferred, redeemed, exchanged for cash, or used for paid
roles, boosts, prizes, or the existing economy/shop. Existing /balance and
/daily are untouched. One top-level command avoids consuming 11 Discord
command slots. The configured TEST_GUILD_ID (if set) or GUILD_ID is required.

## Commands

- /arcade balance — coins, completed games, wins, net game profit, voice earnings today.
- /arcade daily — 250 free coins, with a 20-hour cooldown.
- /arcade give user amount — administrators only; every grant has a durable
  interaction-ID audit entry.
- /arcade roulette wager choice [number] — 0–36, red/black/green/even/odd or exact number.
- /arcade blackjack wager — hit/stand and automatic dealer draw to 17.
- /arcade mines wager [mines] — four rows of five cells, one to ten hazards.
- /arcade towers wager [difficulty] — nine floors, four doors; easy/medium/hard
  have one/two/three traps per floor. Choose each floor or collect.
- /arcade crash wager — turn-based Star Flight. Advance in 0.25x steps or collect;
  no live animation/timing-based advantage.
- /arcade resume — reload the active round, including after restart.
- /arcade abandon — refund an unrevealed round; forfeit revealed rounds.
- /arcade fair — verify the most recent completed round against its SHA-256
  commitment and deterministic HMAC-SHA256 replay; the revealed seed is shown
  only after settlement. Proof is not an external audit.

Wagers are whole coins, limited to 1,000,000 per round. Wallets are capped at
1 trillion coins; payout for progressive games is capped at 36x. Voice rewards
are one coin per observed eligible minute (up to 120/day UTC) while in a
non-AFK voice channel with at least two non-bot, non-deafened members. No
offline time is credited.

## Deployment

Uses the existing persistent PostgreSQL connection. The two independent arcade
tables are created idempotently on first use; do not use memory fallback.
The bot database role needs CREATE TABLE permission. Existing tables and schema
version are not changed. The guild command loader registers /arcade on restart.
All game interactions are ephemeral and revision-checked to prevent double
settlement. To validate locally: node --test test/arcade.test.js.

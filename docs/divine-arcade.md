# Divine Coins

A separate, guild-scoped feature for free virtual coins. Coins cannot be
purchased, sold, transferred, redeemed, exchanged for cash, or used for paid
roles, boosts, prizes, or the existing economy/shop. The single /balance command displays this wallet; legacy economy data remains
unchanged and separate. /coins groups the games to conserve Discord command slots. The configured TEST_GUILD_ID (if set) or GUILD_ID is required.

## Commands

- /balance — coins, completed games, wins, net game profit, voice earnings today.
- /coins daily — 250 free coins, with a 20-hour cooldown.
- /give user amount — administrators only; every grant has a durable
  interaction-ID audit entry.
- /coins roulette wager choice [number] — 0–36, red/black/green/even/odd or exact number.
- /coins blackjack wager — hit/stand and automatic dealer draw to 17.
- /coins mines wager [mines] — four rows of five cells, one to ten hazards.
- /coins towers wager [difficulty] — nine floors, four doors; easy/medium/hard
  have one/two/three traps per floor. Choose each floor or collect.
- /coins crash wager — turn-based Star Flight. Advance in 0.25x steps or collect;
  no live animation/timing-based advantage.
- /coins resume — reload the active round, including after restart.
- /coins abandon — refund an unrevealed round; forfeit revealed rounds.
- /coins fair — verify the most recent completed round against its SHA-256
  commitment and deterministic HMAC-SHA256 replay; the revealed seed is shown
  only after settlement. Proof is not an external audit.

Wagers are whole coins, limited to 1,000,000 per round. Wallets are capped at
1 trillion coins; payout for progressive games is capped at 36x. Voice rewards
are one coin per observed eligible minute (up to 120/day UTC) while in a
non-AFK voice channel with at least two non-bot, non-deafened members. No
offline time is credited.

## Deployment

Uses the existing persistent PostgreSQL connection. The two independent coin
tables are created idempotently on first use; do not use memory fallback.
The bot database role needs CREATE TABLE permission. Existing tables and schema
version are not changed. The guild command loader registers /coins on restart.
Successful command cards are public. Buttons are owner-bound and revision-checked to prevent double settlement. Old /arcade registration is retired. To validate locally: node --test test/arcade.test.js.

Completed games retain three replay buttons (half, same and double wager).
Replay starts a fresh committed round with the same game settings and requires
the player to confirm before revealing the result. Controls are disabled when
the amount is unaffordable or outside the wager limits. Mines and Towers show
their revealed boards after settlement; Towers also includes a full nine-floor
graphic because Discord only allows five button rows per message. Result cards use Discord Components V2, with a near-white accent, a large
Markdown heading, larger coin amounts, stacked statistics, and original game
artwork. The client controls physical font sizes; older game messages convert
to this layout when their buttons are used.

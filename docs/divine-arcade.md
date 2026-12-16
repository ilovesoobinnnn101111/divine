# Divine Coins

A separate, guild-scoped feature for free virtual coins. Coins cannot be
purchased, sold, redeemed, exchanged for cash, or used for paid
roles, boosts, prizes, or the existing economy/shop. The single /balance command displays this wallet; legacy economy data remains
unchanged and separate. Members may donate these free virtual coins to other members of the same guild; there is no cash value or redemption. /coins groups the games to conserve Discord command slots. The configured TEST_GUILD_ID (if set) or GUILD_ID is required.

## Role access

Only members holding at least one of these roles may use /balance, /gamble, or player-facing /coins subcommands (including daily, fair, resume, and abandon), or click the coin game controls: `1571956072892342291`, `1571956072896532673`, `1571956072934154370`, `1571956072942411897`. Membership is checked on every interaction, including replay and cash out. Administrators must also hold one of these roles to play. Administrative emoji setup, /give, and /donate permissions are unchanged.

## Commands

- /balance — coins, completed games, wins, net game profit, voice earnings today.
- /coins daily — 250 free coins, with a 20-hour cooldown.
- /give user amount — administrators only; every grant has a durable
  interaction-ID audit entry.
- /donate user amount — transfer available coins to another human member; atomic, audited, and no confirmation.
- .r @member role name — prefix role toggle, requires Manage Roles and both role hierarchies.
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

Uses the existing persistent PostgreSQL connection. The three independent coin
tables are created idempotently on first use; do not use memory fallback.
The bot database role needs CREATE TABLE permission. Existing tables and schema
version are not changed. The guild command loader registers /coins on restart.
Successful command cards are public. Buttons are owner-bound and revision-checked to prevent double settlement. Old /arcade registration is retired. To validate locally: node --test test/arcade.test.js.

Completed games retain three replay buttons (half, same and double wager).
Replay and slash game commands start immediately with the same game settings
and no confirmation. A seed hash is computed before drawing, but instant results
do not publish a separate advance commitment; /coins fair verifies deterministic
replay afterward. Controls are disabled when
the amount is unaffordable or outside the wager limits. Mines and Towers show
their revealed boards after settlement; Towers also includes a full nine-floor
graphic because Discord only allows five button rows per message. Result cards use Discord Components V2, with a near-white accent, a prominent
Markdown heading, compact bold labels, quoted numeric amounts, stacked statistics, and original game
artwork. The client controls physical font sizes; older game messages convert
to this layout when their buttons are used.

## Server emojis

Existing unrestricted server emojis are matched by name (including animated
ones). An optional Railway environment variable, DIVINE_COINS_EMOJIS, accepts
a JSON object mapping icon keys to **existing guild emoji IDs** for exact
overrides (except the fixed coin emoji 0001_asulacoin:1581529966770659400). Keys: gain, loss, push, gem, mine, gate, blackjack, roulette,
crash, half, double. Only emojis available in the current guild are accepted.

After deploying, an administrator can run /coins setupemojis to install the
missing original transparent 128px pixel-art icons. Divine needs Create
Expressions permission or Administrator. This command never changes or
deletes existing emojis; running it again reuses existing matches. If slots
are full or permissions are missing, the command reports failures and the
cards/buttons use standard emoji as fallback (the requested coin ID stays fixed). The runtime game operations
never upload emojis and no coin data is changed by emoji setup.

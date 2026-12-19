# Divine YouTube uploads through Discord

The existing standalone uploader remains unchanged. This optional Discord integration uses Node.js and the existing PostgreSQL connection on Railway.

## One-time authorization on Windows

1. Use the original local Divine folder that contains your working `client_secrets.json` and `requirements-youtube.txt`. Download only the new `authorize_youtube_bot.py` file from the Divine repository into that folder; do not replace or upload your credential files.
2. Run `py authorize_youtube_bot.py` inside that folder. If needed, run `py -m pip install -r requirements-youtube.txt` first.
3. Sign in to the Google account/channel you want Divine to manage. The new permission allows uploading, reading stats, and modifying the privacy schedule; the Discord integration does not implement deleting YouTube videos. Check the channel name displayed in PowerShell and type YES to save.
4. In your local PowerShell, run `Get-Content .\youtube_bot_token.json -Raw | Set-Clipboard`. This copies the credential JSON without printing it. Open Railway → Divine service → Variables. Add a private variable named `YOUTUBE_CREDENTIALS_JSON` and paste its value directly from the clipboard. Never paste the token in Discord, ChatGPT, or GitHub. Clear the clipboard afterward.
5. Ensure Railway's existing `GUILD_ID` is the Divine server where you plan to use the commands. If needed set `YOUTUBE_GUILD_ID` to the same ID. Access is limited to the server owner, configured owner/user IDs, and the universal admin role (1571956072955257015) within that server. To narrow role access, set `YOUTUBE_ROLE_IDS` to the comma-separated approved roles. An empty variable disables role access if Railway preserves the empty value.
6. Deploy the updated repository, then run `/youtube status` in Discord. This confirms the exact authorized channel. If the scope or token is rejected, repeat authorization and update the Railway variable. External OAuth apps in Testing can issue refresh tokens with a seven-day lifetime; review Google's consent-screen publishing/verification process if you need long-lived access. The local uploader authorization remains separate.

## Discord commands

All commands are grouped under one guild-scoped slash command to protect the global command limit.

- `/youtube upload`: Attach an original MP4, set its actual title, select the audience classification, optionally choose privacy (default private), description and realistic altered/synthetic media disclosure. The video is uploaded immediately.
- `/youtube schedule`: Give a specific future ISO-8601 date and timezone, at least 30 minutes ahead. YouTube receives the video immediately and publishes it later.
- `/youtube autoshorts enabled:True`: Enable accepting daily queue entries. Default is 18:00 America/New_York; the optional time field changes future daily slots and the alerts field chooses a staff channel. If omitted, alerts go to the current command channel.
- `/youtube queue`: Upload an original MP4 and assign the next unused daily slot at the configured Eastern time. YouTube holds the upload private until its scheduled date. Queue several clips in advance to cover multiple days.
- `/youtube shortqueue`: View up to 15 records, with upcoming entries shown first.
- `/youtube shortstats`: Enter a record number from shortqueue to see views, likes, comments, status and confirmed publication time.
- `/youtube cancelshort`: Enter a future scheduled record number (at least 5 minutes before publication). Keeps the uploaded video private rather than deleting it. Verify in Studio.
- `/youtube autoshorts enabled:False`: Pause accepting new daily queue submissions. Already scheduled videos remain scheduled on YouTube; cancel them individually if desired.
- `/youtube status`: Confirm the authenticated YouTube channel and daily queue settings.

The bot uploads only Discord attachments up to 25 MiB. Both ordinary Discord attachments and private slash-command ephemeral attachments use the allowed Discord CDN download paths. It validates the downloaded MP4 container signature rather than requiring a particular filename or filename extension; the actual byte limit and declared-length check remain enforced. Failed validation explains whether the attachment is too large, incomplete, unavailable, or not supported. The bot uses an exact-file SHA-256 fingerprint stored in PostgreSQL to block resubmission of videos submitted through Divine, including after restart. Videos uploaded separately in YouTube Studio or the standalone script aren't in this deduplication history. Do not repurpose slightly modified duplicates to evade YouTube policy. When the future queue is empty, Divine sends a daily staff alert instead of repeating old content.

The tool checks MP4 file signature and size, not resolution/duration; prepare original square or vertical videos no longer than three minutes and confirm classification in YouTube Studio. Dividing, reusing or adding trivial changes to repetitive videos is not a substitute for original content.

Discord messages and video titles are supplied by the staff, not generated with AI. The uploader adds the Marvel Rivals hashtags and `https://discord.gg/champboost` to the description. YouTube Shorts description URLs are not clickable, so add that Discord invite manually under YouTube Studio → Customization → Profile → Links, and use a genuine call-to-action inviting viewers to the profile link. The invite is in descriptions only until that step.

## Operations

No video bytes are retained in PostgreSQL or on Railway. The API uploads the files immediately, relying on YouTube for durable scheduling. The PostgreSQL role must be allowed to create the two optional `divine_youtube_*` tables. No secrets are stored there. Upload failures after a reservation are marked needs_review and not retried automatically (including an interrupted deployment), to avoid duplicate videos. Review YouTube Studio before any manual retry. Exact files submitted through the bot stay blocked to avoid accidental repeated publication. The queue alert job runs every five minutes, with at most one empty notification per Eastern calendar day. Neither YouTube processing nor eventual publication can be guaranteed by the bot.

References: [YouTube API](https://developers.google.com/youtube/data/reference/rest/v3/videos), [YouTube spam policy](https://support.google.com/youtube/answer/2801973), [YouTube link behavior](https://support.google.com/youtube/answer/13748639).

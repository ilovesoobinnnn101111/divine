# Divine YouTube uploader

A standalone desktop script for uploading your own MP4 videos to your YouTube channel. It does **not** run with Divine's Discord bot, register commands, or require Railway changes.

## 1. Create the Google credentials

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or select a project, e.g. Divine YouTube Uploader.
2. Under APIs & Services → Library, enable **YouTube Data API v3**.
3. Open Google Auth Platform (or OAuth consent screen). Configure Branding (app name, support email and contact email), choose External for a personal Google account, and add your account as a test user under Audience if the app is in Testing.
4. Under Clients (or APIs & Services → Credentials), create an OAuth client ID of type **Desktop app**. Do not select Web application or manually configure a callback URI.
5. Download the client JSON, rename it to `client_secrets.json`, and place it next to `uploader.py` in your local Divine folder. Never commit it.

## 2. Authorize locally

From a terminal inside the Divine folder on your Windows PC:

```powershell
py -m pip install -r requirements-youtube.txt
py uploader.py authorize
```

The script opens Google's sign-in screen in your browser. Select the Google account and YouTube channel you actually want to upload to and authorize the upload permission. No video is uploaded in this step. The authorization is saved in `youtube_token.json` locally; do not share or commit this file either.

On macOS/Linux use `python3` in place of `py`. The browser must be on the computer running the script.

An External app in Testing generally receives refresh tokens that expire after seven days. If you lose access, run `py uploader.py authorize --reauthorize` and grant consent again. For long-lasting authorization, review Google's OAuth publishing and verification requirements.

## 3. Prepare and upload

Use your own or properly licensed video. For the intended format, export a vertical 9:16 MP4 of 60 seconds or less. YouTube also supports vertical or square Shorts up to three minutes; the uploader checks that the file is a nonempty MP4 by extension, not its actual aspect ratio or duration. YouTube determines whether an upload is classified as a Short.

A private test upload (not publicly visible):

```powershell
py uploader.py upload "my_video.mp4" --title "My Divine Short" --description "#Shorts" --category 20
```

To publish directly (only when you intend to make the video public):

```powershell
py uploader.py upload "my_video.mp4" --title "My Divine Short" --description "#Shorts" --privacy public --category 20
```

To schedule publication, use a future timestamp with an explicit timezone. For example, replace the placeholder time with the actual desired date and time:

```powershell
py uploader.py upload "my_video.mp4" --title "My Divine Short" --description "#Shorts" --publish-at "2027-01-01T15:00:00Z" --category 20
```

The uploader defaults to private and rejects past scheduled times. YouTube manages publication at the scheduled time, so your computer does not need to remain running after the upload is accepted. You can also specify `--made-for-kids` or `--not-made-for-kids` when appropriate; if omitted, the setting is left to YouTube/channel defaults. Check final privacy, scheduling, audience and processing status in [YouTube Studio](https://studio.youtube.com/). If an upload is interrupted, check Studio before rerunning to avoid duplicate videos.

## Security

Divine's public repository and Docker build exclude credential files. Keep the downloaded OAuth credentials and authorization token on your own computer. If either is accidentally exposed, revoke the affected authorization or client in Google and obtain fresh credentials. No Google access token, refresh token, Discord bot token, or YouTube video is included in this repository update.

Official references:
- [Google desktop OAuth guide](https://developers.google.com/identity/protocols/oauth2/native-app)
- [YouTube video resource (privacy and publishAt)](https://developers.google.com/youtube/v3/docs/videos)
- [YouTube Shorts requirements](https://support.google.com/youtube/answer/15424877)

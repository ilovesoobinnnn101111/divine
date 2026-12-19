"""Authorize Divine's Railway uploader without printing secrets or touching the local uploader token."""
from __future__ import annotations

import json
import os
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SCOPE = "https://www.googleapis.com/auth/youtube.force-ssl"


def main():
    from google_auth_oauthlib.flow import InstalledAppFlow
    from googleapiclient.discovery import build

    secret_path = ROOT / "client_secrets.json"
    output = ROOT / "youtube_bot_token.json"
    if not secret_path.is_file():
        print("Put this helper next to your existing client_secrets.json.")
        return 1
    try:
        flow = InstalledAppFlow.from_client_secrets_file(str(secret_path), [SCOPE])
        credentials = flow.run_local_server(
            host="127.0.0.1", port=0, prompt="consent select_account", access_type="offline"
        )
        granted = credentials.granted_scopes or credentials.scopes or []
        if SCOPE not in granted or not credentials.refresh_token:
            print("The YouTube management permission and offline authorization are required.")
            return 1
        with build("youtube", "v3", credentials=credentials, cache_discovery=False) as youtube:
            result = youtube.channels().list(part="id,snippet", mine=True).execute()
        channels = result.get("items", [])
        if not channels:
            print("No YouTube channel found. Select the account/channel you want to manage.")
            return 1
        if len(channels) == 1:
            selected = channels[0]
        else:
            print("Choose the channel that Divine may manage:")
            for i, channel in enumerate(channels, start=1):
                print(f"{i}. {channel['snippet']['title']}")
            try:
                i = int(input("Channel number: "))
                if not 1 <= i <= len(channels):
                    raise ValueError
                selected = channels[i - 1]
            except ValueError:
                print("Invalid choice; nothing saved.")
                return 1
        print(f"Authorized channel: {selected['snippet']['title']} ({selected['id']})")
        if input("Save the bot credentials for this channel? Type YES: ").strip() != "YES":
            print("Canceled; nothing saved.")
            return 1
        data = {
            "client_id": credentials.client_id,
            "client_secret": credentials.client_secret,
            "refresh_token": credentials.refresh_token,
            "channel_id": selected["id"],
        }
        if not all(data.values()):
            print("Google did not provide the required credentials.")
            return 1
        temp = None
        try:
            with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=ROOT, delete=False) as f:
                temp = Path(f.name)
                json.dump(data, f, separators=(",", ":"))
            if os.name == "posix":
                temp.chmod(0o600)
            os.replace(temp, output)
        finally:
            if temp:
                temp.unlink(missing_ok=True)
        print("Bot authorization saved locally to youtube_bot_token.json. No video was uploaded.")
        print("Keep that file private. Copy its contents directly into Railway's YOUTUBE_CREDENTIALS_JSON variable.")
        return 0
    except KeyboardInterrupt:
        print("Canceled; nothing uploaded.")
    except Exception:
        print("Bot authorization failed. Verify Google Cloud test users, YouTube Data API, and the selected channel.")
    return 1


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except ImportError:
        print("Run: py -m pip install -r requirements-youtube.txt")
        raise SystemExit(1)

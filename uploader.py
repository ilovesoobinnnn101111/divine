"""Upload your own videos to YouTube using an authorized desktop Google account."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import sys
import tempfile
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parent
DEFAULT_CLIENT_SECRETS = ROOT / "client_secrets.json"
DEFAULT_TOKEN = ROOT / "youtube_token.json"
SCOPES = ["https://www.googleapis.com/auth/youtube.upload"]


def future_publish_time(value: str, now: datetime | None = None) -> str:
    """Accept an ISO 8601 time with an explicit offset; return UTC."""
    try:
        date = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if date.tzinfo is None or date.utcoffset() is None or "T" not in value:
            raise ValueError
    except ValueError:
        raise ValueError(
            "Use an ISO 8601 date and time with a timezone, e.g. "
            "2027-01-01T15:00:00Z or 2027-01-01T10:00:00-05:00."
        ) from None
    date = date.astimezone(timezone.utc)
    if date <= (now or datetime.now(timezone.utc)):
        raise ValueError("The scheduled publication time must be in the future.")
    return date.isoformat(timespec="seconds").replace("+00:00", "Z")


def build_video_body(title, description="", privacy="private", publish_at=None,
                     category="22", made_for_kids=None):
    if not title.strip() or len(title) > 100 or any(c in title for c in "<>"):
        raise ValueError("Enter a title of 1–100 characters without angle brackets.")
    if len(description.encode("utf-8")) > 5000 or any(c in description for c in "<>"):
        raise ValueError("Description must be at most 5,000 UTF-8 bytes without angle brackets.")
    if privacy not in {"private", "public", "unlisted"}:
        raise ValueError("Privacy must be private, public, or unlisted.")
    if not category.isdecimal():
        raise ValueError("Category must be a numeric YouTube category ID.")
    status = {"privacyStatus": privacy}
    if publish_at:
        if privacy != "private":
            raise ValueError("Scheduled videos must use private privacy before publication.")
        status["publishAt"] = future_publish_time(publish_at)
    if made_for_kids is not None:
        status["selfDeclaredMadeForKids"] = made_for_kids
    return {
        "snippet": {"title": title, "description": description, "categoryId": category},
        "status": status,
    }


def validate_video(path: str | Path) -> Path:
    path = Path(path).expanduser().resolve()
    if path.suffix.lower() != ".mp4":
        raise ValueError("Select an MP4 video.")
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError("Video is missing or empty.")
    return path


def save_token(path: Path, token_json: str) -> None:
    """Save OAuth credentials atomically, with private permissions on POSIX."""
    path = path.expanduser().resolve()
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", dir=path.parent, delete=False
        ) as handle:
            temporary = Path(handle.name)
            handle.write(token_json)
        if os.name == "posix":
            temporary.chmod(0o600)
        os.replace(temporary, path)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def get_credentials(client_secrets: Path, token: Path, reauthorize=False):
    # Import lazily so --help and the offline validation tests do not require
    # Google packages or a Google account.
    from google.auth.exceptions import RefreshError
    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials
    from google_auth_oauthlib.flow import InstalledAppFlow

    client_secrets = client_secrets.expanduser().resolve()
    token = token.expanduser().resolve()
    if client_secrets == token:
        raise ValueError("The OAuth client and token must be separate files.")
    if token.is_file() and not reauthorize:
        try:
            creds = Credentials.from_authorized_user_file(str(token), SCOPES)
        except (ValueError, OSError):
            raise ValueError("Saved OAuth token is invalid. Run authorize --reauthorize.") from None
        if creds.valid and creds.refresh_token:
            return creds
        if creds.refresh_token:
            try:
                creds.refresh(Request())
            except RefreshError:
                raise ValueError("Google rejected the saved token. Run authorize --reauthorize.") from None
            save_token(token, creds.to_json())
            return creds

    if not client_secrets.is_file():
        raise ValueError("Missing client_secrets.json. Download Desktop app OAuth credentials from Google Cloud.")
    try:
        data = json.loads(client_secrets.read_text(encoding="utf-8"))
    except (ValueError, OSError):
        raise ValueError("The OAuth client file is not valid JSON.") from None
    if not isinstance(data, dict) or not isinstance(data.get("installed"), dict):
        raise ValueError("Create a Desktop app OAuth client, not a Web application client.")

    flow = InstalledAppFlow.from_client_secrets_file(str(client_secrets), SCOPES)
    creds = flow.run_local_server(host="127.0.0.1", port=0, prompt="consent", access_type="offline")
    if not creds.refresh_token:
        raise ValueError("Google did not issue an offline refresh token. Reauthorize and grant consent.")
    save_token(token, creds.to_json())
    return creds


def upload_short(video, body, credentials):
    from googleapiclient.discovery import build
    from googleapiclient.http import MediaFileUpload

    media = MediaFileUpload(str(video), mimetype="video/mp4",
                            chunksize=8 * 1024 * 1024, resumable=True)
    with build("youtube", "v3", credentials=credentials, cache_discovery=False) as youtube:
        request = youtube.videos().insert(part="snippet,status", body=body, media_body=media)
        result = None
        while result is None:
            progress, result = request.next_chunk(num_retries=3)
            if progress is not None:
                print(f"Uploading: {progress.progress():.0%}", flush=True)
    if not result.get("id"):
        raise RuntimeError("YouTube did not return a video ID. Check YouTube Studio before retrying.")
    return result


def make_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--client-secrets", type=Path, default=DEFAULT_CLIENT_SECRETS)
    parser.add_argument("--token", type=Path, default=DEFAULT_TOKEN)
    commands = parser.add_subparsers(dest="command", required=True)
    auth = commands.add_parser("authorize", help="Sign in to Google locally; no video is uploaded.")
    auth.add_argument("--reauthorize", action="store_true", help="Replace an expired or revoked OAuth token.")
    upload = commands.add_parser("upload", help="Upload a video now or schedule publication.")
    upload.add_argument("video", help="MP4 file path")
    upload.add_argument("--title", required=True)
    upload.add_argument("--description", default="")
    upload.add_argument("--privacy", choices=("private", "unlisted", "public"), default="private")
    upload.add_argument("--publish-at", help="Future ISO 8601 date and time with timezone")
    upload.add_argument("--category", default="22", help="YouTube category ID (22 = People & Blogs, 20 = Gaming)")
    audience = upload.add_mutually_exclusive_group()
    audience.add_argument("--made-for-kids", dest="made_for_kids", action="store_true", default=None)
    audience.add_argument("--not-made-for-kids", dest="made_for_kids", action="store_false")
    return parser


def main():
    args = make_parser().parse_args()
    try:
        if args.command == "authorize":
            get_credentials(args.client_secrets, args.token, args.reauthorize)
            print("YouTube authorization saved locally. No video uploaded.")
            return 0
        video = validate_video(args.video)
        body = build_video_body(args.title, args.description, args.privacy,
                                args.publish_at, args.category, args.made_for_kids)
        creds = get_credentials(args.client_secrets, args.token)
        # Recheck after authorization, as an elapsed scheduled time could publish immediately.
        if args.publish_at:
            body["status"]["publishAt"] = future_publish_time(args.publish_at)
        result = upload_short(video, body, creds)
        actual_status = result.get("status", {})
        print("Upload accepted by YouTube; processing may still be underway.")
        print(f"https://youtu.be/{result['id']}")
        if actual_status.get("privacyStatus"):
            print(f"YouTube privacy: {actual_status['privacyStatus']}")
        if actual_status.get("publishAt"):
            print(f"YouTube scheduled publication: {actual_status['publishAt']}")
        elif args.publish_at:
            print("Requested schedule was not confirmed in the response; check YouTube Studio.")
        return 0
    except (ValueError, RuntimeError, OSError) as error:
        print(f"Uploader: {error}", file=sys.stderr)
    except ImportError:
        print("Install dependencies: python -m pip install -r requirements-youtube.txt", file=sys.stderr)
    except KeyboardInterrupt:
        print("Canceled. Check YouTube Studio before restarting an interrupted upload.", file=sys.stderr)
    except Exception as error:
        # Do not log raw Google HTTP/OAuth errors: URLs and response bodies may contain secrets.
        status = getattr(getattr(error, "resp", None), "status", None)
        code = f" (HTTP {status})" if isinstance(status, int) else ""
        print(f"YouTube request failed{code}. Check API access, credentials, and YouTube Studio before retrying.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())

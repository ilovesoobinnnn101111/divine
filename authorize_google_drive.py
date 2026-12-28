"""Authorize Divine to read the user's two approved Google Drive clip folders.

This is separate from the YouTube token. It requests read-only Drive access and
stores the refresh token locally for copying directly into Railway.
"""
from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SCOPE = "https://www.googleapis.com/auth/drive.readonly"
FOLDERS = {
    "Marvel Rivals clips folder 1": "1fSXRUakQ8JFqUc2Q_wbKGdER6nUp0baw",
    "Marvel Rivals clips folder 2": "1J6vhmpsGs1CyAHis7rCTWQY80ezhpJIj",
}


def main() -> int:
    from google_auth_oauthlib.flow import InstalledAppFlow
    from googleapiclient.discovery import build

    secret_path = ROOT / "client_secrets.json"
    output = ROOT / "google_drive_token.json"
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
            print("Google Drive read-only permission and offline authorization are required.")
            return 1

        drive = build("drive", "v3", credentials=credentials, cache_discovery=False)
        for label, folder_id in FOLDERS.items():
            folder = drive.files().get(
                fileId=folder_id, fields="id,name,mimeType"
            ).execute()
            if folder.get("mimeType") != "application/vnd.google-apps.folder":
                print(f"{label}: the supplied link is not a Drive folder.")
                return 1
            result = drive.files().list(
                q=f"'{folder_id}' in parents and trashed = false",
                pageSize=5,
                orderBy="modifiedTime desc",
                fields="files(id,name,mimeType,modifiedTime)",
            ).execute()
            count = len(result.get("files", []))
            print(f"{label}: access confirmed; {count} recent item(s) visible in preview.")
            for item in result.get("files", []):
                print(f"  - {item.get('name', 'Unnamed file')}")

        print("\nBoth folders are accessible to the Google account you selected.")
        if input("Save the read-only Drive connection for Divine? Type YES: ").strip() != "YES":
            print("Canceled; no token file saved.")
            return 1

        data = {
            "client_id": credentials.client_id,
            "client_secret": credentials.client_secret,
            "refresh_token": credentials.refresh_token,
        }
        if not all(data.values()):
            print("Google did not provide all required credentials.")
            return 1

        temp = None
        try:
            with tempfile.NamedTemporaryFile(
                mode="w", encoding="utf-8", dir=ROOT, delete=False
            ) as handle:
                temp = Path(handle.name)
                json.dump(data, handle, separators=(",", ":"))
            if os.name == "posix":
                temp.chmod(0o600)
            os.replace(temp, output)
        finally:
            if temp:
                temp.unlink(missing_ok=True)

        print("\nSaved locally to google_drive_token.json.")
        print("Keep it private. Copy its complete contents directly into Railway as")
        print("GOOGLE_DRIVE_CREDENTIALS_JSON. Do not send the file or its contents in chat.")
        return 0
    except KeyboardInterrupt:
        print("Canceled; no token file saved.")
    except Exception as exc:
        # Avoid printing exception details because auth libraries can include sensitive context.
        print(f"Drive authorization or folder access failed ({type(exc).__name__}).")
        print("Check that Drive API is enabled and both folders are shared with the selected Google account.")
    return 1


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except ImportError:
        print("Run: py -m pip install -r requirements-youtube.txt")
        raise SystemExit(1)

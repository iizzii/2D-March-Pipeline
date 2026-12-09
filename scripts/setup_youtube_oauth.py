#!/usr/bin/env python3
"""One-time local OAuth helper to mint a long-lived YT_REFRESH_TOKEN for GitHub Actions.
Reads YT_CLIENT_ID and YT_CLIENT_SECRET from .env (or CLI args), opens a browser consent flow,
and prints the refresh token to paste into GitHub Repository Secrets.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from google_auth_oauthlib.flow import InstalledAppFlow

ROOT = Path(__file__).resolve().parent.parent
SCOPES = ["https://www.googleapis.com/auth/youtube.upload"]


def main() -> None:
    load_dotenv(ROOT / ".env")
    client_id = os.getenv("YT_CLIENT_ID", "").strip()
    client_secret = os.getenv("YT_CLIENT_SECRET", "").strip()

    if not client_id or not client_secret:
        print("ERROR: Set YT_CLIENT_ID and YT_CLIENT_SECRET in .env first.", file=sys.stderr)
        sys.exit(1)

    client_config = {
        "installed": {
            "client_id": client_id,
            "client_secret": client_secret,
            "auth_uri": "https://accounts.google.com/o/oauth2/auth",
            "token_uri": "https://oauth2.googleapis.com/token",
            "redirect_uris": ["http://localhost"],
        }
    }

    flow = InstalledAppFlow.from_client_config(client_config, SCOPES)
    creds = flow.run_local_server(port=0, access_type="offline", prompt="consent")

    if not creds.refresh_token:
        print("ERROR: Google did not return a refresh token. Revoke app access and retry.", file=sys.stderr)
        sys.exit(1)

    print("\n============================================================")
    print(" SUCCESS! Add these GitHub Repository Secrets:")
    print("============================================================")
    print(f"YT_CLIENT_ID     = {client_id}")
    print(f"YT_CLIENT_SECRET = {client_secret}")
    print(f"YT_REFRESH_TOKEN = {creds.refresh_token}")
    print("============================================================\n")


if __name__ == "__main__":
    main()

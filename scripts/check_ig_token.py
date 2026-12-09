#!/usr/bin/env python3
"""One-time helper to verify IG_USER_ID, Instagram Business Account linkage, and long-lived token expiry."""
from __future__ import annotations

import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
GRAPH_API = "https://graph.facebook.com/v21.0"


def main() -> None:
    load_dotenv(ROOT / ".env")
    token = os.getenv("IG_ACCESS_TOKEN", "").strip()
    ig_user_id = os.getenv("IG_USER_ID", "").strip()

    if not token or not ig_user_id:
        print("ERROR: Set IG_USER_ID and IG_ACCESS_TOKEN in .env first.", file=sys.stderr)
        sys.exit(1)

    # 1. Verify Instagram Business Account profile
    acc = requests.get(
        f"{GRAPH_API}/{ig_user_id}",
        params={"fields": "id,username,name,account_type,media_count", "access_token": token},
        timeout=30,
    )
    if not acc.ok:
        print(f"ERROR: Could not read IG_USER_ID={ig_user_id}: {acc.status_code} {acc.text}", file=sys.stderr)
        sys.exit(1)
    info = acc.json()
    print(f"Verified IG Account: @{info.get('username')} (id={info.get('id')}, name={info.get('name')})")

    # 2. Inspect token expiry via debug_token (works when token is self-inspected)
    dbg = requests.get(
        f"{GRAPH_API}/debug_token",
        params={"input_token": token, "access_token": token},
        timeout=30,
    )
    if dbg.ok:
        data = dbg.json().get("data", {})
        is_valid = data.get("is_valid")
        exp = data.get("expires_at", 0)
        scopes = data.get("scopes", [])
        exp_str = (
            "NEVER (system user / permanent)"
            if exp == 0
            else datetime.fromtimestamp(exp, tz=timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
        )
        print(f"Token valid: {is_valid} | Expires: {exp_str}")
        print(f"Scopes: {', '.join(scopes)}")
        required = {"instagram_basic", "instagram_content_publish"}
        missing = required - set(scopes)
        if missing:
            print(f"WARNING: Missing required scopes for Reels publishing: {', '.join(sorted(missing))}", file=sys.stderr)
            sys.exit(1)
    else:
        print(f"Note: debug_token returned {dbg.status_code} (account lookup succeeded).")


if __name__ == "__main__":
    main()

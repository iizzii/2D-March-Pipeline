#!/usr/bin/env python3
"""GitHub Actions idempotent daily publisher for YouTube Shorts + Instagram Reels + Facebook Reels (Graph API v21.0).
Also posts optional viral first comments on each platform, commits state/queue.json updates, and cleans up
expired GitHub Releases 3+ days after batch completion.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import requests

ROOT = Path(__file__).resolve().parent.parent
QUEUE_PATH = ROOT / "state" / "queue.json"
IST = ZoneInfo("Asia/Kolkata")
GRAPH_API = "https://graph.facebook.com/v21.0"
RUPLOAD_API = "https://rupload.facebook.com/video-upload/v21.0"


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def parse_iso_utc(val: str | None) -> datetime | None:
    if not val:
        return None
    try:
        return datetime.fromisoformat(val.replace("Z", "+00:00"))
    except ValueError:
        return None


def ensure_platform_slot(item: dict[str, Any], name: str) -> dict[str, Any]:
    if name not in item or not isinstance(item[name], dict):
        id_key = "media_id" if name == "instagram" else "video_id"
        item[name] = {"status": "queued", id_key: None, "published_at": None, "error": None}
    return item[name]


def select_target_item(items: list[dict[str, Any]], today_ist: date, force_id: str, platforms: str) -> dict[str, Any] | None:
    if force_id:
        for it in items:
            if it.get("episode_id") == force_id:
                return it
        print(f"ERROR: force_episode_id '{force_id}' not found in state/queue.json", file=sys.stderr)
        sys.exit(1)

    candidates: list[dict[str, Any]] = []
    for it in items:
        try:
            pub_d = date.fromisoformat(it["publish_date"])
        except Exception:
            continue
        if pub_d > today_ist:
            continue
        yt_q = it.get("youtube", {}).get("status") == "queued"
        ig_q = it.get("instagram", {}).get("status") == "queued"
        fb_q = it.get("facebook", {}).get("status") == "queued"
        if platforms == "youtube" and not yt_q:
            continue
        if platforms == "instagram" and not ig_q:
            continue
        if platforms == "facebook" and not fb_q:
            continue
        if not (yt_q or ig_q or fb_q):
            continue
        candidates.append(it)

    candidates.sort(key=lambda x: (x.get("publish_date", "9999-99-99"), x.get("episode_id", "")))
    return candidates[0] if candidates else None


def publish_youtube(item: dict[str, Any], dry_run: bool) -> None:
    slot = ensure_platform_slot(item, "youtube")
    client_id = os.getenv("YT_CLIENT_ID", "").strip()
    client_secret = os.getenv("YT_CLIENT_SECRET", "").strip()
    refresh_token = os.getenv("YT_REFRESH_TOKEN", "").strip()
    privacy = (os.getenv("YT_PRIVACY_STATUS", "public").strip() or "public").lower()
    if privacy not in ("public", "unlisted", "private"):
        privacy = "public"

    if not (client_id and client_secret and refresh_token):
        print("[YouTube] Secrets YT_CLIENT_ID/YT_CLIENT_SECRET/YT_REFRESH_TOKEN missing; skipping YouTube.")
        return

    title = item.get("youtube_title") or item["episode_id"]
    desc = item.get("youtube_description") or ""
    if "#shorts" not in title.lower() and "#shorts" not in desc.lower():
        desc = f"{desc}\n\n#Shorts".strip()
    tags = item.get("youtube_tags") or ["shorts", "animated story"]
    first_comment = (item.get("youtube_comment") or "").strip()

    if dry_run:
        print(f"[YouTube DRY RUN] Would upload '{title}' ({privacy}) + first comment: {first_comment[:60]}")
        return

    dl_dir = Path("/tmp/publish")
    dl_dir.mkdir(parents=True, exist_ok=True)
    local_mp4 = dl_dir / item["asset_name"]

    try:
        print(f"[YouTube] Downloading {item['asset_name']} from release {item['release_tag']}...")
        subprocess.run(
            ["gh", "release", "download", item["release_tag"], "-p", item["asset_name"], "-D", str(dl_dir), "--clobber"],
            check=True,
        )

        from google.auth.transport.requests import Request
        from google.oauth2.credentials import Credentials
        from googleapiclient.discovery import build
        from googleapiclient.http import MediaFileUpload

        creds = Credentials(
            token=None,
            refresh_token=refresh_token,
            token_uri="https://oauth2.googleapis.com/token",
            client_id=client_id,
            client_secret=client_secret,
            scopes=["https://www.googleapis.com/auth/youtube.upload"],
        )
        creds.refresh(Request())

        youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)
        body = {
            "snippet": {
                "title": title[:100],
                "description": desc[:5000],
                "tags": tags[:15],
                "categoryId": "23",
            },
            "status": {
                "privacyStatus": privacy,
                "selfDeclaredMadeForKids": False,
            },
        }
        media = MediaFileUpload(str(local_mp4), mimetype="video/mp4", chunksize=8 * 1024 * 1024, resumable=True)
        req = youtube.videos().insert(part="snippet,status", body=body, media_body=media)

        response = None
        while response is None:
            status, response = req.next_chunk()
            if status:
                print(f"  [YouTube] Upload progress: {int(status.progress() * 100)}%")

        video_id = response["id"]
        print(f"[YouTube] Published: https://youtube.com/shorts/{video_id}")
        item["youtube"] = {
            "status": "published",
            "video_id": video_id,
            "published_at": utc_now_iso(),
            "error": None,
        }

        # Post optional viral first comment (requires youtube.force-ssl scope; non-fatal if absent)
        if first_comment:
            try:
                youtube.commentThreads().insert(
                    part="snippet",
                    body={
                        "snippet": {
                            "videoId": video_id,
                            "topLevelComment": {"snippet": {"textOriginal": first_comment}},
                        }
                    },
                ).execute()
                print(f"[YouTube] Posted viral first comment on {video_id}")
            except Exception as c_exc:
                print(f"[YouTube WARN] First comment skipped (check youtube.force-ssl scope): {c_exc}")
    except Exception as exc:
        err_msg = f"{type(exc).__name__}: {exc}"
        print(f"[YouTube ERROR] {err_msg}", file=sys.stderr)
        slot["error"] = err_msg[:500]
    finally:
        if local_mp4.exists():
            local_mp4.unlink(missing_ok=True)


def preflight_video_url(video_url: str, label: str) -> None:
    head = requests.head(video_url, allow_redirects=True, timeout=30)
    ctype = (head.headers.get("Content-Type") or "").lower()
    print(f"[{label}] Pre-flight HEAD {head.status_code} ({ctype})")
    if head.status_code != 200 or ("video/mp4" not in ctype and "application/octet-stream" not in ctype):
        hint = (
            "Hint: GitHub Release asset URLs must be publicly accessible (public repo) for Meta servers to fetch video_url."
            if head.status_code in (401, 403, 404)
            else ""
        )
        raise RuntimeError(f"Pre-flight failed: HTTP {head.status_code}, Content-Type='{ctype}'. {hint}".strip())


def publish_instagram(item: dict[str, Any], dry_run: bool) -> None:
    slot = ensure_platform_slot(item, "instagram")
    access_token = os.getenv("IG_ACCESS_TOKEN", "").strip()
    ig_user_id = os.getenv("IG_USER_ID", "").strip()

    if not (access_token and ig_user_id):
        print("[Instagram] Secrets IG_USER_ID/IG_ACCESS_TOKEN missing; skipping Instagram.")
        return

    video_url = item.get("asset_download_url", "").strip()
    caption = item.get("instagram_caption", "").strip()
    first_comment = (item.get("instagram_comment") or "").strip()

    try:
        preflight_video_url(video_url, "Instagram")
    except Exception as exc:
        err_msg = f"Pre-flight error: {exc}"
        print(f"[Instagram ERROR] {err_msg}", file=sys.stderr)
        if not dry_run:
            slot["error"] = err_msg[:500]
        return

    if dry_run:
        print(f"[Instagram DRY RUN] Pre-flight OK. Would publish REELS + first comment: {first_comment[:60]}")
        return

    try:
        create_resp = requests.post(
            f"{GRAPH_API}/{ig_user_id}/media",
            data={
                "media_type": "REELS",
                "video_url": video_url,
                "caption": caption[:2200],
                "share_to_feed": "true",
                "access_token": access_token,
            },
            timeout=45,
        )
        create_json = create_resp.json()
        if not create_resp.ok or "id" not in create_json:
            raise RuntimeError(f"Create container failed ({create_resp.status_code}): {create_json}")
        creation_id = create_json["id"]
        print(f"[Instagram] Container created: {creation_id}. Polling status...")

        finished = False
        for attempt in range(1, 26):
            time.sleep(12)
            st_resp = requests.get(
                f"{GRAPH_API}/{creation_id}",
                params={"fields": "status_code,status", "access_token": access_token},
                timeout=30,
            )
            st_json = st_resp.json()
            code = (st_json.get("status_code") or "").upper()
            print(f"  [Instagram] Poll {attempt}/25: status_code={code} ({st_json.get('status', '')})")
            if code == "FINISHED":
                finished = True
                break
            if code in ("ERROR", "EXPIRED"):
                raise RuntimeError(f"Instagram container processing failed: {st_json}")

        if not finished:
            raise RuntimeError(f"Timed out waiting for container {creation_id} after 25 polls (5 mins)")

        pub_resp = requests.post(
            f"{GRAPH_API}/{ig_user_id}/media_publish",
            data={"creation_id": creation_id, "access_token": access_token},
            timeout=45,
        )
        pub_json = pub_resp.json()
        if not pub_resp.ok or "id" not in pub_json:
            raise RuntimeError(f"media_publish failed ({pub_resp.status_code}): {pub_json}")

        media_id = pub_json["id"]
        print(f"[Instagram] Published Reel media_id={media_id}")
        item["instagram"] = {
            "status": "published",
            "media_id": media_id,
            "published_at": utc_now_iso(),
            "error": None,
        }

        if first_comment:
            try:
                c_resp = requests.post(
                    f"{GRAPH_API}/{media_id}/comments",
                    data={"message": first_comment[:2000], "access_token": access_token},
                    timeout=30,
                )
                if c_resp.ok:
                    print(f"[Instagram] Posted viral first comment on {media_id}")
                else:
                    print(f"[Instagram WARN] First comment failed ({c_resp.status_code}): {c_resp.text[:200]}")
            except Exception as c_exc:
                print(f"[Instagram WARN] First comment error: {c_exc}")
    except Exception as exc:
        err_msg = f"{type(exc).__name__}: {exc}"
        print(f"[Instagram ERROR] {err_msg}", file=sys.stderr)
        slot["error"] = err_msg[:500]


def publish_facebook(item: dict[str, Any], dry_run: bool) -> None:
    """Publish Facebook Reel via Meta Graph API v21.0 (start -> hosted file_url upload -> finish) + viral first comment."""
    slot = ensure_platform_slot(item, "facebook")
    fb_token = os.getenv("FB_PAGE_ACCESS_TOKEN", "").strip()
    fb_page_id = os.getenv("FB_PAGE_ID", "").strip()

    if not (fb_token and fb_page_id):
        print("[Facebook] Secrets FB_PAGE_ID/FB_PAGE_ACCESS_TOKEN missing; skipping Facebook Reels.")
        return

    video_url = item.get("asset_download_url", "").strip()
    description = (item.get("facebook_description") or item.get("instagram_caption") or "").strip()
    first_comment = (item.get("facebook_comment") or item.get("instagram_comment") or "").strip()

    try:
        preflight_video_url(video_url, "Facebook")
    except Exception as exc:
        err_msg = f"Pre-flight error: {exc}"
        print(f"[Facebook ERROR] {err_msg}", file=sys.stderr)
        if not dry_run:
            slot["error"] = err_msg[:500]
        return

    if dry_run:
        print(f"[Facebook DRY RUN] Pre-flight OK. Would publish Facebook Reel + first comment: {first_comment[:60]}")
        return

    try:
        # Step 1: Initialize Reels upload session
        init_resp = requests.post(
            f"{GRAPH_API}/{fb_page_id}/video_reels",
            data={"upload_phase": "start", "access_token": fb_token},
            timeout=45,
        )
        init_json = init_resp.json()
        if not init_resp.ok or "video_id" not in init_json:
            raise RuntimeError(f"FB Reel init failed ({init_resp.status_code}): {init_json}")
        video_id = init_json["video_id"]
        print(f"[Facebook] Reel session started: video_id={video_id}")

        # Step 2: Upload via hosted file_url
        up_resp = requests.post(
            f"{RUPLOAD_API}/{video_id}",
            headers={"Authorization": f"OAuth {fb_token}", "file_url": video_url},
            timeout=90,
        )
        up_json = up_resp.json()
        if not up_resp.ok or not up_json.get("success"):
            raise RuntimeError(f"FB Reel hosted upload failed ({up_resp.status_code}): {up_json}")

        # Step 3: Publish Reel
        fin_resp = requests.post(
            f"{GRAPH_API}/{fb_page_id}/video_reels",
            data={
                "upload_phase": "finish",
                "video_id": video_id,
                "video_state": "PUBLISHED",
                "description": description[:2200],
                "access_token": fb_token,
            },
            timeout=60,
        )
        fin_json = fin_resp.json()
        if not fin_resp.ok or not fin_json.get("success"):
            raise RuntimeError(f"FB Reel publish failed ({fin_resp.status_code}): {fin_json}")

        print(f"[Facebook] Published Reel video_id={video_id}")
        item["facebook"] = {
            "status": "published",
            "video_id": video_id,
            "published_at": utc_now_iso(),
            "error": None,
        }

        if first_comment:
            try:
                c_resp = requests.post(
                    f"{GRAPH_API}/{video_id}/comments",
                    data={"message": first_comment[:2000], "access_token": fb_token},
                    timeout=30,
                )
                if c_resp.ok:
                    print(f"[Facebook] Posted viral first comment on {video_id}")
                else:
                    print(f"[Facebook WARN] First comment failed ({c_resp.status_code}): {c_resp.text[:200]}")
            except Exception as c_exc:
                print(f"[Facebook WARN] First comment error: {c_exc}")
    except Exception as exc:
        err_msg = f"{type(exc).__name__}: {exc}"
        print(f"[Facebook ERROR] {err_msg}", file=sys.stderr)
        slot["error"] = err_msg[:500]


def cleanup_expired_releases(items: list[dict[str, Any]], dry_run: bool) -> list[str]:
    """Delete GitHub Releases where ALL items are published/skipped AND latest published_at > 3 days old."""
    by_tag: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for it in items:
        tag = it.get("release_tag")
        if tag and not it.get("release_deleted"):
            by_tag[tag].append(it)

    deleted_tags: list[str] = []
    cutoff = datetime.now(timezone.utc) - timedelta(days=3)
    done_states = {"published", "skipped"}

    for tag, group in by_tag.items():
        all_done = all(
            g.get("youtube", {}).get("status") in done_states
            and g.get("instagram", {}).get("status") in done_states
            and (g.get("facebook", {}).get("status", "skipped") in done_states)
            for g in group
        )
        if not all_done:
            continue
        stamps = [
            dt
            for g in group
            for dt in (
                parse_iso_utc(g.get("youtube", {}).get("published_at")),
                parse_iso_utc(g.get("instagram", {}).get("published_at")),
                parse_iso_utc(g.get("facebook", {}).get("published_at")),
            )
            if dt is not None
        ]
        if not stamps or max(stamps) >= cutoff:
            continue

        if dry_run:
            print(f"[Cleanup DRY RUN] Would delete expired release: {tag}")
            continue

        print(f"[Cleanup] Deleting completed release (>3d old): {tag}")
        res = subprocess.run(["gh", "release", "delete", tag, "--yes", "--cleanup-tag"], capture_output=True, text=True)
        if res.returncode == 0 or "release not found" in res.stderr.lower():
            for g in group:
                g["release_deleted"] = True
            deleted_tags.append(tag)
        else:
            print(f"[Cleanup WARN] Failed to delete {tag}: {res.stderr.strip()}", file=sys.stderr)

    return deleted_tags


def commit_state_update(episode_id: str) -> None:
    subprocess.run(["git", "config", "user.name", "github-actions[bot]"], check=True)
    subprocess.run(["git", "config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"], check=True)
    subprocess.run(["git", "add", "state/queue.json"], check=True)
    diff = subprocess.run(["git", "diff", "--cached", "--quiet"])
    if diff.returncode == 0:
        print("[Git] No state changes to commit.")
        return
    subprocess.run(["git", "commit", "-m", f"chore(publish): update queue status for {episode_id}"], check=True)
    subprocess.run(["git", "pull", "--rebase", "origin", "main"], check=True)
    subprocess.run(["git", "push", "origin", "main"], check=True)
    print("[Git] Pushed updated state/queue.json to main.")


def write_step_summary(
    today_ist: date,
    item: dict[str, Any] | None,
    items: list[dict[str, Any]],
    deleted_tags: list[str],
    dry_run: bool,
) -> None:
    remaining = sum(
        1
        for it in items
        if (
            it.get("youtube", {}).get("status") == "queued"
            or it.get("instagram", {}).get("status") == "queued"
            or it.get("facebook", {}).get("status") == "queued"
        )
    )
    lines = [
        f"## Daily Publish Report — `{today_ist.isoformat()}` (IST){' [DRY RUN]' if dry_run else ''}",
        "",
    ]
    if remaining <= 2:
        lines += [
            f"> **WARNING: Only {remaining} queued day(s) left in `state/queue.json`! Open `Open_Studio.command` or `Generate_7_Shorts.command` on your Mac to refill.**",
            "",
        ]
    if not item:
        lines.append(f"No queued episodes due on or before `{today_ist.isoformat()}` (remaining future queued: **{remaining}**).")
    else:
        yt = item.get("youtube", {})
        ig = item.get("instagram", {})
        fb = item.get("facebook", {})
        yt_link = f"https://youtube.com/shorts/{yt['video_id']}" if yt.get("video_id") else (yt.get("error") or yt.get("status"))
        ig_info = f"`{ig['media_id']}`" if ig.get("media_id") else (ig.get("error") or ig.get("status"))
        fb_info = f"`{fb['video_id']}`" if fb.get("video_id") else (fb.get("error") or fb.get("status", "skipped"))
        lines += [
            f"- **Episode:** `{item['episode_id']}` (scheduled `{item['publish_date']}`)",
            f"- **Title:** {item.get('youtube_title', '')}",
            f"- **YouTube Shorts:** {yt.get('status')} — {yt_link}",
            f"- **Instagram Reels:** {ig.get('status')} — {ig_info}",
            f"- **Facebook Reels:** {fb.get('status', 'skipped')} — {fb_info}",
            f"- **Remaining Queued Days:** **{remaining}**",
        ]
    if deleted_tags:
        lines.append(f"- **Cleaned Expired Releases:** {', '.join(f'`{t}`' for t in deleted_tags)}")

    md = "\n".join(lines) + "\n"
    print("\n" + md)
    summary_path = os.getenv("GITHUB_STEP_SUMMARY", "").strip()
    if summary_path:
        with open(summary_path, "a", encoding="utf-8") as fh:
            fh.write(md)


def main() -> None:
    parser = argparse.ArgumentParser(description="Daily YouTube Shorts + Instagram Reels + Facebook Reels publisher.")
    parser.add_argument("--dry-run", action="store_true", help="Do not publish or push state changes")
    parser.add_argument("--force-episode-id", default="", help="Force publish a specific episode_id")
    parser.add_argument("--platforms", choices=["all", "both", "youtube", "instagram", "facebook"], default="all")
    args = parser.parse_args()

    today_ist = datetime.now(IST).date()
    if not QUEUE_PATH.exists():
        print("state/queue.json not found; exiting cleanly.")
        write_step_summary(today_ist, None, [], [], args.dry_run)
        return

    queue_data = json.loads(QUEUE_PATH.read_text(encoding="utf-8"))
    items: list[dict[str, Any]] = queue_data.get("items", [])

    target = select_target_item(items, today_ist, args.force_episode_id.strip(), args.platforms)
    if not target:
        print(f"No due queued episode found for {today_ist.isoformat()} (IST). Exiting cleanly.")
        deleted = cleanup_expired_releases(items, args.dry_run)
        if deleted and not args.dry_run:
            QUEUE_PATH.write_text(json.dumps(queue_data, indent=2) + "\n", encoding="utf-8")
            commit_state_update("release-cleanup")
        write_step_summary(today_ist, None, items, deleted, args.dry_run)
        return

    print(f"Selected episode: {target['episode_id']} (publish_date={target['publish_date']}, platforms={args.platforms})")

    if args.platforms in ("all", "both", "youtube") and target.get("youtube", {}).get("status") == "queued":
        publish_youtube(target, args.dry_run)
    if args.platforms in ("all", "both", "instagram") and target.get("instagram", {}).get("status") == "queued":
        publish_instagram(target, args.dry_run)
    if args.platforms in ("all", "facebook") and target.get("facebook", {}).get("status") == "queued":
        publish_facebook(target, args.dry_run)

    deleted = cleanup_expired_releases(items, args.dry_run)

    if not args.dry_run:
        QUEUE_PATH.write_text(json.dumps(queue_data, indent=2) + "\n", encoding="utf-8")
        if os.getenv("GITHUB_ACTIONS") == "true":
            commit_state_update(target["episode_id"])

    write_step_summary(today_ist, target, items, deleted, args.dry_run)


if __name__ == "__main__":
    main()

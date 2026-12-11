#!/usr/bin/env python3
"""Updates state/queue.json (next consecutive IST calendar days without overwriting existing queued days)
and state/history.json (anti-repeat ledger), then prints an ASCII summary table.
"""
from __future__ import annotations

import argparse
import json
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
QUEUE_PATH = ROOT / "state" / "queue.json"
HISTORY_PATH = ROOT / "state" / "history.json"
IST = ZoneInfo("Asia/Kolkata")


def next_start_date(existing_items: list[dict], today_ist: date) -> date:
    """If queue already has scheduled items >= today, start on latest_date + 1; otherwise start today."""
    latest: date | None = None
    for item in existing_items:
        raw = item.get("publish_date")
        if not raw:
            continue
        try:
            d = date.fromisoformat(raw)
        except ValueError:
            continue
        if d >= today_ist and (latest is None or d > latest):
            latest = d
    return (latest + timedelta(days=1)) if latest is not None else today_ist


def main() -> None:
    parser = argparse.ArgumentParser(description="Append passed batch episodes to state/queue.json and state/history.json.")
    parser.add_argument("--manifest", required=True, help="Path to tmp/batch_YYYYMMDD/manifest.json")
    parser.add_argument("--release-tag", required=True, help="GitHub Release tag")
    parser.add_argument("--assets-json", required=True, help="JSON file from `gh release view --json assets`")
    parser.add_argument("--passed-ids", nargs="+", required=True, help="List of episode_ids that passed QA and were uploaded")
    args = parser.parse_args()

    manifest = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    manifest_by_id = {e["episode_id"]: e for e in manifest.get("episodes", [])}

    assets_payload = json.loads(Path(args.assets_json).read_text(encoding="utf-8"))
    url_by_asset: dict[str, str] = {}
    for a in assets_payload.get("assets", []):
        name = a.get("name")
        url = a.get("url") or a.get("browser_download_url")
        if name and url:
            url_by_asset[name] = url

    queue_data = (
        json.loads(QUEUE_PATH.read_text(encoding="utf-8"))
        if QUEUE_PATH.exists()
        else {"version": 1, "timezone": "Asia/Kolkata", "items": []}
    )
    history_data = (
        json.loads(HISTORY_PATH.read_text(encoding="utf-8"))
        if HISTORY_PATH.exists()
        else {"version": 1, "episodes": []}
    )

    today_ist = datetime.now(IST).date()
    start_d = next_start_date(queue_data.get("items", []), today_ist)
    existing_ids = {item.get("episode_id") for item in queue_data.get("items", [])}
    existing_hist_ids = {h.get("episode_id") for h in history_data.get("episodes", [])}

    added_rows: list[tuple[str, str, str, str]] = []
    day_offset = 0

    for ep_id in args.passed_ids:
        if ep_id in existing_ids:
            continue
        m_entry = manifest_by_id.get(ep_id)
        if not m_entry:
            continue
        ep_json = json.loads(Path(m_entry["json_path"]).read_text(encoding="utf-8"))
        asset_name = f"{ep_id}.mp4"
        download_url = url_by_asset.get(asset_name)
        if not download_url:
            raise RuntimeError(f"Uploaded asset URL not found in release {args.release_tag} for {asset_name}")

        pub_date = (start_d + timedelta(days=day_offset)).isoformat()
        day_offset += 1
        meta = ep_json.get("metadata", {})

        queue_item = {
            "episode_id": ep_id,
            "publish_date": pub_date,
            "release_tag": args.release_tag,
            "asset_name": asset_name,
            "asset_download_url": download_url,
            "youtube_title": meta.get("youtube_title", ep_json.get("title", ep_id)),
            "youtube_description": meta.get("youtube_description", ""),
            "youtube_tags": meta.get("youtube_tags", []),
            "instagram_caption": meta.get("instagram_caption", ""),
            "youtube": {"status": "queued", "video_id": None, "published_at": None, "error": None},
            "instagram": {"status": "queued", "media_id": None, "published_at": None, "error": None},
        }
        queue_data["items"].append(queue_item)
        added_rows.append((pub_date, ep_id, ep_json.get("world", ep_json.get("set", "")), ep_json.get("title", "")))

        if ep_id not in existing_hist_ids:
            history_data["episodes"].append(
                {
                    "episode_id": ep_id,
                    "created_date": today_ist.isoformat(),
                    "publish_date": pub_date,
                    "world": ep_json.get("world", ep_json.get("set", "")),
                    "cast": m_entry.get("cast", []),
                    "title": ep_json.get("title", ""),
                    "premise_summary": m_entry.get("premise_summary", ""),
                    "punchline_summary": m_entry.get("punchline_summary", ""),
                    "topic_category": m_entry.get("topic_category", ""),
                }
            )

    QUEUE_PATH.write_text(json.dumps(queue_data, indent=2) + "\n", encoding="utf-8")
    HISTORY_PATH.write_text(json.dumps(history_data, indent=2) + "\n", encoding="utf-8")

    # Clean ASCII summary table
    print("\n+--------------+------------------+---------------------+------------------------------------------------+")
    print("| Publish IST  | Episode ID       | World               | Title                                          |")
    print("+--------------+------------------+---------------------+------------------------------------------------+")
    for pub_date, ep_id, world_name, title in added_rows:
        t_clip = (title[:44] + "..") if len(title) > 46 else title
        print(f"| {pub_date:<12} | {ep_id:<16} | {world_name:<19} | {t_clip:<46} |")
    print("+--------------+------------------+---------------------+------------------------------------------------+\n")


if __name__ == "__main__":
    main()

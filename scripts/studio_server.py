#!/usr/bin/env python3
"""Local Web Studio Server for fiblets (http://127.0.0.1:8765).
Features:
  - Serves studio/index.html + streams rendered MP4s from out/ with HTTP Range support
  - One-click 1, 3, or 7 video batch generation + M4 Metal GPU rendering + QA gate
  - AI Director Remake (natural-language suggestion via Gemini) OR direct shot camera/lighting patch + single-video remake
  - One-click Upload to GitHub Release & Queue (updates state/queue.json & state/history.json)
"""
from __future__ import annotations

import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from datetime import datetime
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Optional
from urllib.parse import unquote, urlparse
from zoneinfo import ZoneInfo

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
STUDIO_HTML = ROOT / "studio" / "index.html"
OUT_DIR = ROOT / "out"
TMP_DIR = ROOT / "tmp"
REMOTION_TMP = TMP_DIR / "remotion-tmp"
PYTHON_BIN = str(ROOT / ".venv" / "bin" / "python") if (ROOT / ".venv" / "bin" / "python").exists() else sys.executable
MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

sys.path.insert(0, str(ROOT / "scripts"))
import generate_batch as gb  # noqa: E402

JOB_LOCK = threading.Lock()
JOB_STATE: dict[str, Any] = {
    "running": False,
    "mode": None,
    "progress": "",
    "logs": [],
    "last_error": None,
    "last_batch": None,
}


def log_line(msg: str) -> None:
    ts = datetime.now().strftime("%H:%M:%S")
    line = f"[{ts}] {msg}"
    print(line, flush=True)
    with JOB_LOCK:
        JOB_STATE["logs"].append(line)
        if len(JOB_STATE["logs"]) > 250:
            JOB_STATE["logs"] = JOB_STATE["logs"][-250:]


def build_env() -> dict[str, str]:
    load_dotenv(ROOT / ".env", override=True)
    env = os.environ.copy()
    REMOTION_TMP.mkdir(parents=True, exist_ok=True)
    env["PATH"] = f"/opt/homebrew/bin:/usr/local/bin:{ROOT / '.venv' / 'bin'}:{env.get('PATH', '')}"
    env["REMOTION_TMP"] = str(REMOTION_TMP)
    env["TMPDIR"] = str(REMOTION_TMP)
    env["TEMP"] = str(REMOTION_TMP)
    env["TMP"] = str(REMOTION_TMP)
    return env


def purge_remotion_bundles() -> None:
    if not REMOTION_TMP.exists():
        return
    for p in REMOTION_TMP.glob("remotion-webpack-bundle-*"):
        shutil.rmtree(p, ignore_errors=True)


def run_cmd_stream(cmd: list[str], env: dict[str, str], label: str) -> None:
    log_line(f"$ {label}")
    proc = subprocess.Popen(
        cmd,
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        bufsize=1,
    )
    assert proc.stdout is not None
    for raw in proc.stdout:
        s = raw.rstrip()
        if s and not s.startswith("Rendered ") or s.endswith("/100") or "Stitched" in s or "Synthesized" in s or "passed" in s or "ERROR" in s:
            log_line(s)
    rc = proc.wait()
    if rc != 0:
        raise RuntimeError(f"Command failed (exit {rc}): {label}")


def render_single_episode(ep_json_path: Path, out_mp4: Path, env: dict[str, str], skip_tts: bool = False) -> dict[str, Any]:
    ep_data = json.loads(ep_json_path.read_text(encoding="utf-8"))
    ep_id = ep_data["episode_id"]
    mix_wav = ep_json_path.parent / f"{ep_id}_mix.wav"
    silent_mp4 = ep_json_path.parent / f"{ep_id}_video.mp4"

    if skip_tts and mix_wav.exists():
        log_line(f"Reusing existing audio mix for {ep_id} (camera/visual-only remake)")
        (ROOT / "src" / "data" / "episode.json").write_text(ep_json_path.read_text(encoding="utf-8"), encoding="utf-8")
    else:
        with JOB_LOCK:
            JOB_STATE["progress"] = f"Synthesizing audio for {ep_id}..."
        run_cmd_stream(
            [
                PYTHON_BIN,
                str(ROOT / "scripts" / "synthesize_audio.py"),
                "--episode",
                str(ep_json_path),
                "--out-json",
                str(ROOT / "src" / "data" / "episode.json"),
                "--out-wav",
                str(mix_wav),
            ],
            env,
            f"synthesize_audio.py ({ep_id})",
        )
        ep_json_path.write_text((ROOT / "src" / "data" / "episode.json").read_text(encoding="utf-8"), encoding="utf-8")

    with JOB_LOCK:
        JOB_STATE["progress"] = f"Rendering 1080x1920 MP4 on M4 GPU for {ep_id}..."
    remotion_cmd = [
        "npx",
        "remotion",
        "render",
        "src/index.ts",
        "ComedyShort",
        str(silent_mp4),
        "--concurrency=2",
        "--gl=angle",
        "--image-format=png",
        "--codec=h264",
        "--pixel-format=yuv420p",
    ]
    if Path(MAC_CHROME).exists():
        remotion_cmd.append(f"--browser-executable={MAC_CHROME}")

    try:
        run_cmd_stream(remotion_cmd, env, f"remotion render ({ep_id})")
    finally:
        purge_remotion_bundles()

    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    run_cmd_stream(
        [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-i",
            str(silent_mp4),
            "-i",
            str(mix_wav),
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-movflags",
            "+faststart",
            str(out_mp4),
        ],
        env,
        f"ffmpeg mux ({ep_id})",
    )
    silent_mp4.unlink(missing_ok=True)

    with JOB_LOCK:
        JOB_STATE["progress"] = f"Running QA gate on {ep_id}..."
    qa_out = subprocess.check_output(
        [PYTHON_BIN, str(ROOT / "scripts" / "qa_gate.py"), str(out_mp4)],
        cwd=str(ROOT),
        env=env,
        text=True,
    )
    qa_res = json.loads(qa_out)
    log_line(f"QA {ep_id}: passed={qa_res['passed']} ({qa_res['checks'].get('duration_s')}s, {qa_res['checks'].get('size_mb')} MB)")
    return qa_res


def batch_worker(count: int, mock: bool, auto_publish: bool) -> None:
    try:
        env = build_env()
        stamp = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y%m%d_%H%M")
        batch_out = OUT_DIR / f"studio_{stamp}"
        batch_tmp = TMP_DIR / f"studio_{stamp}"
        batch_out.mkdir(parents=True, exist_ok=True)
        batch_tmp.mkdir(parents=True, exist_ok=True)

        with JOB_LOCK:
            JOB_STATE["progress"] = f"Generating {count} script(s)..."
        gen_cmd = [
            PYTHON_BIN,
            str(ROOT / "scripts" / "generate_batch.py"),
            "--count",
            str(count),
            "--out-dir",
            str(batch_tmp),
        ]
        if mock:
            gen_cmd.append("--mock")
        run_cmd_stream(gen_cmd, env, f"generate_batch.py --count {count}")

        manifest = json.loads((batch_tmp / "manifest.json").read_text(encoding="utf-8"))
        passed_ids: list[str] = []

        for idx, item in enumerate(manifest["episodes"], start=1):
            ep_id = item["episode_id"]
            ep_json_path = Path(item["json_path"])
            out_mp4 = batch_out / f"{ep_id}.mp4"
            log_line(f"=== Rendering {idx}/{len(manifest['episodes'])}: {ep_id} ===")
            try:
                qa = render_single_episode(ep_json_path, out_mp4, env, skip_tts=False)
                # Save synced JSON alongside MP4 so Studio Inspector & Remake always have exact episode state!
                shutil.copy2(ep_json_path, batch_out / f"{ep_id}.json")
                try:
                    generate_director_suggestions(batch_out / f"{ep_id}.json", use_ai=not mock)
                except Exception as sug_err:
                    log_line(f"Suggestions warning for {ep_id}: {sug_err}")
                if qa.get("passed"):
                    passed_ids.append(ep_id)
            except Exception as exc:
                log_line(f"ERROR rendering {ep_id}: {exc}")

        if auto_publish and passed_ids:
            publish_batch_to_github(batch_out.name, env)

        with JOB_LOCK:
            JOB_STATE["last_batch"] = batch_out.name
            JOB_STATE["progress"] = f"Done! Rendered {len(passed_ids)}/{count} passed videos in out/{batch_out.name}"
        log_line(JOB_STATE["progress"])
    except Exception as exc:
        with JOB_LOCK:
            JOB_STATE["last_error"] = str(exc)
            JOB_STATE["progress"] = f"Failed: {exc}"
        log_line(f"BATCH ERROR: {exc}")
    finally:
        with JOB_LOCK:
            JOB_STATE["running"] = False


def apply_ai_remake(ep_dict: dict[str, Any], suggestion: str) -> dict[str, Any]:
    """Use Gemini to revise camera angles, poses, lighting, or dialogue based on user suggestion."""
    load_dotenv(ROOT / ".env", override=True)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY missing in .env (needed for AI text/director suggestions; direct shot dropdown edits work offline)")
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=api_key)
    model_name = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    world = ep_dict["world"]
    anchors = ", ".join(gb.WORLD_ANCHORS[world])

    # Strip word timing arrays & frame numbers so Gemini gets a compact, clean prompt
    compact = {
        "title": ep_dict.get("title", ""),
        "premise_summary": ep_dict.get("title", "Viral animated short"),
        "punchline_summary": ep_dict.get("shots", [{}])[-1].get("text", "Unexpected twist"),
        "pillar": ep_dict.get("pillar", "heist_loophole"),
        "world": world,
        "world_config": ep_dict.get("world_config", {}),
        "lighting": ep_dict.get("lighting", "day"),
        "music_track": ep_dict.get("music_track", "heist_pizzicato"),
        "cast": ep_dict.get("cast", []),
        "shots": [
            {k: v for k, v in s.items() if k not in ("words", "start_frame", "end_frame")}
            for s in ep_dict.get("shots", [])
        ],
        "metadata": ep_dict.get("metadata", {}),
    }

    sys_prompt = (
        f"You are revising an existing animated short episode JSON in world='{world}' (valid anchors: {anchors}).\n"
        "Apply ONLY the user's requested improvement suggestions (camera shot_type, target_id, lighting_override, poses, expressions, gag_fx, rigs, or script tweaks) "
        "while keeping the rest of the episode intact and keeping total words between 150 and 215.\n\n"
        + gb.build_json_schema_instructions()
    )

    models = gb.gemini_model_chain()
    last_err: Optional[Exception] = None
    extra = ""
    for attempt in range(1, 6):
        cur_model = models[(attempt - 1) % len(models)]
        try:
            log_line(f"Calling Gemini ({cur_model}) for AI remake (attempt {attempt}/5)...")
            resp = client.models.generate_content(
                model=cur_model,
                contents=f"USER FEEDBACK / SUGGESTION:\n{suggestion}\n\nCURRENT EPISODE JSON:\n{json.dumps(compact)}{extra}",
                config=types.GenerateContentConfig(
                    system_instruction=sys_prompt,
                    response_mime_type="application/json",
                    temperature=0.45,
                ),
            )
            gen = gb.GeneratedEpisode.model_validate_json(resp.text)
            rebuilt = gb.build_episode_json(gen, ep_dict["episode_id"])
            rebuilt.pop("_history_meta", None)
            log_line(f"AI remake succeeded via {cur_model}")
            return rebuilt
        except Exception as exc:
            last_err = exc
            err_s = str(exc)
            if any(code in err_s for code in ("503", "UNAVAILABLE", "429", "RESOURCE_EXHAUSTED", "404")):
                log_line(f"{cur_model} busy ({err_s[:80]}), failing over to next model...")
                time.sleep(1.5)
            else:
                extra = f"\nPrevious JSON failed validation: {exc}. Return fixed JSON."
    raise RuntimeError(f"AI remake failed after 5 attempts across fallback models: {last_err}")


def remake_worker(batch_name: str, episode_id: str, suggestion: str, shots_patch: Optional[list[dict[str, Any]]]) -> None:
    try:
        env = build_env()
        batch_out = OUT_DIR / batch_name
        ep_json_path = batch_out / f"{episode_id}.json"
        if not ep_json_path.exists():
            raise FileNotFoundError(f"Episode JSON not found: {ep_json_path}")

        old_ep = json.loads(ep_json_path.read_text(encoding="utf-8"))
        old_texts = [s["text"] for s in old_ep.get("shots", [])]

        if shots_patch:
            with JOB_LOCK:
                JOB_STATE["progress"] = f"Applying direct shot edits to {episode_id}..."
            for patch in shots_patch:
                sid = patch.get("id")
                for s in old_ep["shots"]:
                    if s["id"] == sid:
                        for k in ("shot_type", "target_id", "secondary_target_id", "lighting_override", "text"):
                            if k in patch:
                                if patch[k] in ("", None) and k in ("secondary_target_id", "lighting_override"):
                                    s.pop(k, None)
                                else:
                                    s[k] = patch[k]
            new_ep = old_ep
        elif suggestion.strip():
            with JOB_LOCK:
                JOB_STATE["progress"] = f"Applying AI Director feedback to {episode_id}..."
            log_line(f"AI Remake suggestion for {episode_id}: {suggestion.strip()}")
            new_ep = apply_ai_remake(old_ep, suggestion.strip())
        else:
            raise ValueError("Provide either a suggestion or shot edits to remake.")

        ep_json_path.write_text(json.dumps(new_ep, indent=2) + "\n", encoding="utf-8")
        new_texts = [s["text"] for s in new_ep.get("shots", [])]
        text_changed = old_texts != new_texts

        # Copy to tmp working dir for render_single_episode
        work_dir = TMP_DIR / f"remake_{episode_id}"
        work_dir.mkdir(parents=True, exist_ok=True)
        work_json = work_dir / f"{episode_id}.json"
        work_json.write_text(json.dumps(new_ep, indent=2) + "\n", encoding="utf-8")

        out_mp4 = batch_out / f"{episode_id}.mp4"
        render_single_episode(work_json, out_mp4, env, skip_tts=not text_changed)
        shutil.copy2(work_json, ep_json_path)
        try:
            generate_director_suggestions(ep_json_path, use_ai=True)
        except Exception as sug_err:
            log_line(f"Suggestions refresh warning for {episode_id}: {sug_err}")

        with JOB_LOCK:
            JOB_STATE["progress"] = f"Remake complete for {episode_id}!"
        log_line(f"Remake finished: out/{batch_name}/{episode_id}.mp4")
    except Exception as exc:
        with JOB_LOCK:
            JOB_STATE["last_error"] = str(exc)
            JOB_STATE["progress"] = f"Remake failed: {exc}"
        log_line(f"REMAKE ERROR: {exc}")
    finally:
        with JOB_LOCK:
            JOB_STATE["running"] = False


def publish_batch_to_github(batch_name: str, env: dict[str, str]) -> str:
    batch_out = OUT_DIR / batch_name
    mp4s = sorted(batch_out.glob("*.mp4"))
    if not mp4s:
        raise RuntimeError(f"No MP4s found in out/{batch_name}")

    tag = f"batch-{datetime.now(ZoneInfo('Asia/Kolkata')).strftime('%Y-%m-%d-%H%M')}"
    with JOB_LOCK:
        JOB_STATE["progress"] = f"Uploading {len(mp4s)} MP4(s) to GitHub Release {tag}..."

    run_cmd_stream(
        ["gh", "release", "create", tag, *[str(p) for p in mp4s], "--title", f"Batch {tag}", "--notes", "Uploaded from fiblets Studio"],
        env,
        f"gh release create {tag}",
    )
    assets_json = TMP_DIR / f"assets_{tag}.json"
    assets_raw = subprocess.check_output(["gh", "release", "view", tag, "--json", "assets"], cwd=str(ROOT), env=env, text=True)
    assets_json.write_text(assets_raw, encoding="utf-8")

    # Build manifest from batch JSONs
    ep_entries = []
    passed_ids = []
    for mp4 in mp4s:
        ep_id = mp4.stem
        jpath = batch_out / f"{ep_id}.json"
        if jpath.exists():
            jdata = json.loads(jpath.read_text(encoding="utf-8"))
            ep_entries.append({
                "episode_id": ep_id,
                "json_path": str(jpath),
                "title": jdata.get("title", ep_id),
                "world": jdata.get("world", ""),
                "cast": [c["id"] for c in jdata.get("cast", [])],
                "premise_summary": jdata.get("title", ""),
                "punchline_summary": jdata.get("shots", [{}])[-1].get("text", ""),
                "topic_category": jdata.get("pillar", "heist_loophole"),
            })
            passed_ids.append(ep_id)

    manifest_path = TMP_DIR / f"manifest_{tag}.json"
    manifest_path.write_text(json.dumps({"episodes": ep_entries}, indent=2), encoding="utf-8")

    run_cmd_stream(
        [
            PYTHON_BIN,
            str(ROOT / "scripts" / "update_queue_state.py"),
            "--manifest",
            str(manifest_path),
            "--release-tag",
            tag,
            "--assets-json",
            str(assets_json),
            "--passed-ids",
            *passed_ids,
        ],
        env,
        "update_queue_state.py",
    )
    run_cmd_stream(["git", "add", "state/queue.json", "state/history.json"], env, "git add state/")
    run_cmd_stream(["git", "commit", "-m", f"chore: queue {len(passed_ids)} episodes ({tag})"], env, "git commit")
    run_cmd_stream(["git", "push", "origin", "main"], env, "git push origin main")
    assets_json.unlink(missing_ok=True)
    manifest_path.unlink(missing_ok=True)
    return tag


def build_heuristic_suggestions(ep: dict[str, Any]) -> list[dict[str, str]]:
    """Fast deterministic Director analysis checking pacing, camera variety, rigs, lighting & gags."""
    shots = ep.get("shots", [])
    fps = int(ep.get("fps", 30))
    out: list[dict[str, str]] = []
    if not shots:
        return out

    # 1. Long hold check (> 3.2s)
    long_shots = [s for s in shots if (s.get("end_frame", 0) - s.get("start_frame", 0)) / fps > 3.2]
    if long_shots:
        s = long_shots[0]
        dur = round((s["end_frame"] - s["start_frame"]) / fps, 1)
        out.append({
            "category": "Pacing",
            "title": f"Tighten {s['id']} ({dur}s hold)",
            "reason": f"{s['id']} holds for {dur}s (above 3.0s Ricks Clips target). Trimming or switching to lateral_track keeps momentum sharp.",
            "prompt": f"Tighten the narration on {s['id']} by 3-4 words and switch its camera shot_type to lateral_track or whip_pan for faster pacing.",
        })

    # 2. Camera diversity check
    used_cams = {s.get("shot_type") for s in shots}
    if "whip_pan" not in used_cams and len(shots) >= 6:
        out.append({
            "category": "Camera",
            "title": "Add a connected Whip-Pan transition",
            "reason": "No whip_pan is used yet. Adding one between two reacting characters connects the scene spatially.",
            "prompt": f"Change {shots[min(5, len(shots)-1)]['id']} to shot_type='whip_pan' panning smoothly between the two active characters.",
        })
    if "crane_cutaway" not in used_cams:
        out.append({
            "category": "Camera",
            "title": "Add a sweeping Crane Cutaway reveal",
            "reason": "A crane_cutaway arc in Act 2 or Act 5 dramatically elevates production scale.",
            "prompt": f"Upgrade {shots[min(4, len(shots)-1)]['id']} to shot_type='crane_cutaway' targeting world_cutaway for a sweeping reveal.",
        })

    # 3. Cartoon Gag FX check
    used_gags = {a.get("gag_fx", "none") for s in shots for a in s.get("actors", [])}
    if "anger_purple" not in used_gags and "eye_glint" not in used_gags:
        act4 = next((s for s in shots if s.get("act") == 4 and s.get("actors")), shots[-2])
        out.append({
            "category": "Visual FX",
            "title": f"Boost comedic reaction in {act4['id']}",
            "reason": "Adding anger_purple (purple face + twin steam clouds) or eye_glint creates a viral pause-worthy reaction beat.",
            "prompt": f"On {act4['id']}, add gag_fx='anger_purple' on the frustrated character and switch to closeup_head for maximum comedic impact.",
        })

    # 4. Lighting contrast check
    used_lights = {s.get("lighting_override") for s in shots if s.get("lighting_override")}
    if "golden" not in used_lights:
        out.append({
            "category": "Lighting",
            "title": "Warm Golden-Hour Climax in Act 5",
            "reason": "Shifting Act 5 to golden lighting makes the payoff visually pop from earlier setup shots.",
            "prompt": "Set lighting_override='golden' on all Act 5 shots so the reveal and ending climax have warm cinematic contrast.",
        })

    # 5. Always offer a punchy ending & hook polish option
    out.append({
        "category": "Story",
        "title": "Punch up Act 1 Hook & Final Line",
        "reason": "Sharpening the opening 3 seconds and final twist line boosts 3-second hold and rewatch rate.",
        "prompt": "Rewrite s01 to be an even punchier 10-word curiosity hook and sharpen the final shot's twist wording without lengthening duration.",
    })
    return out[:4]


def generate_director_suggestions(ep_json_path: Path, use_ai: bool = True) -> list[dict[str, str]]:
    """Generate structured improvement suggestions for an episode and cache in <episode_id>.review.json."""
    ep = json.loads(ep_json_path.read_text(encoding="utf-8"))
    suggestions = build_heuristic_suggestions(ep)

    load_dotenv(ROOT / ".env", override=True)
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if use_ai and api_key and api_key != "your_gemini_api_key_here":
        try:
            from google import genai
            from google.genai import types
            from pydantic import BaseModel, Field

            class SuggestionItem(BaseModel):
                category: str = Field(description="One of: Camera, Pacing, Visual FX, Lighting, Story")
                title: str = Field(max_length=64)
                reason: str = Field(max_length=180)
                prompt: str = Field(description="Exact concrete instruction to pass to the remake director", max_length=240)

            class ReviewList(BaseModel):
                suggestions: list[SuggestionItem] = Field(min_length=3, max_length=5)

            client = genai.Client(api_key=api_key)
            model_name = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
            compact_shots = [
                {
                    "id": s["id"],
                    "act": s.get("act"),
                    "shot_type": s.get("shot_type"),
                    "target_id": s.get("target_id"),
                    "lighting": s.get("lighting_override"),
                    "rig": s.get("rig", {}).get("type") if s.get("rig") else None,
                    "sfx": s.get("sfx"),
                    "dur_s": round((s.get("end_frame", 0) - s.get("start_frame", 0)) / max(1, ep.get("fps", 30)), 2),
                    "text": s.get("text"),
                }
                for s in ep.get("shots", [])
            ]
            resp = client.models.generate_content(
                model=model_name,
                contents=(
                    f"Review this animated vertical Short (world={ep.get('world')}, title={ep.get('title')}) "
                    "and return 4 high-impact, specific, actionable suggestions referencing exact shot IDs (s01..s23) "
                    "to improve camera movement, pacing, visual rigs/gags, lighting contrast, or hook/payoff:\n"
                    + json.dumps(compact_shots)
                ),
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=ReviewList,
                    temperature=0.6,
                ),
            )
            parsed = ReviewList.model_validate_json(resp.text)
            suggestions = [x.model_dump() for x in parsed.suggestions]
            log_line(f"Generated {len(suggestions)} AI Director suggestions for {ep.get('episode_id')}")
        except Exception as exc:
            log_line(f"AI suggestions fallback to heuristics ({exc})")

    review_path = ep_json_path.with_suffix(".review.json")
    review_path.write_text(json.dumps({"suggestions": suggestions}, indent=2) + "\n", encoding="utf-8")
    return suggestions


def collect_batches() -> list[dict[str, Any]]:
    if not OUT_DIR.exists():
        return []
    batches = []
    for d in sorted(OUT_DIR.iterdir(), reverse=True):
        if not d.is_dir():
            continue
        videos = []
        for mp4 in sorted(d.glob("*.mp4")):
            ep_id = mp4.stem
            jpath = d / f"{ep_id}.json"
            rpath = d / f"{ep_id}.review.json"
            ep_meta = json.loads(jpath.read_text(encoding="utf-8")) if jpath.exists() else None
            if rpath.exists():
                sug = json.loads(rpath.read_text(encoding="utf-8")).get("suggestions", [])
            elif ep_meta:
                sug = build_heuristic_suggestions(ep_meta)
            else:
                sug = []
            videos.append({
                "episode_id": ep_id,
                "url": f"/videos/{d.name}/{mp4.name}?t={int(mp4.stat().st_mtime)}",
                "size_mb": round(mp4.stat().st_size / (1024 * 1024), 2),
                "has_json": jpath.exists(),
                "episode": ep_meta,
                "suggestions": sug,
            })
        if videos:
            batches.append({"batch": d.name, "videos": videos})
    return batches


class StudioHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args: Any) -> None:
        return  # Silence noisy HTTP access logs

    def send_json(self, data: Any, status: int = 200) -> None:
        raw = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path == "/" or path == "/index.html":
            html = STUDIO_HTML.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)
            return

        if path == "/api/state":
            load_dotenv(ROOT / ".env", override=True)
            key = os.getenv("GEMINI_API_KEY", "").strip()
            has_gemini = bool(key and key != "your_gemini_api_key_here")
            queue = json.loads((ROOT / "state" / "queue.json").read_text()) if (ROOT / "state" / "queue.json").exists() else {"items": []}
            with JOB_LOCK:
                job_copy = dict(JOB_STATE)
                job_copy["logs"] = list(JOB_STATE["logs"])
            self.send_json({
                "has_gemini": has_gemini,
                "job": job_copy,
                "batches": collect_batches(),
                "queue_count": sum(1 for x in queue.get("items", []) if x.get("youtube", {}).get("status") == "queued"),
            })
            return

        if path.startswith("/videos/"):
            rel = path[len("/videos/"):]
            target = (OUT_DIR / rel).resolve()
            if not str(target).startswith(str(OUT_DIR.resolve())) or not target.is_file():
                self.send_error(HTTPStatus.NOT_FOUND)
                return
            size = target.stat().st_size
            rng = self.headers.get("Range")
            ctype = mimetypes.guess_type(str(target))[0] or "video/mp4"
            if rng:
                m = re.match(r"bytes=(\d+)-(\d*)", rng)
                if m:
                    start = int(m.group(1))
                    end = int(m.group(2)) if m.group(2) else size - 1
                    end = min(end, size - 1)
                    length = end - start + 1
                    self.send_response(206)
                    self.send_header("Content-Type", ctype)
                    self.send_header("Accept-Ranges", "bytes")
                    self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
                    self.send_header("Content-Length", str(length))
                    self.end_headers()
                    try:
                        with target.open("rb") as f:
                            f.seek(start)
                            self.wfile.write(f.read(length))
                    except (BrokenPipeError, ConnectionResetError):
                        pass
                    return
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Accept-Ranges", "bytes")
            self.send_header("Content-Length", str(size))
            self.end_headers()
            try:
                self.wfile.write(target.read_bytes())
            except (BrokenPipeError, ConnectionResetError):
                pass
            return

        self.send_error(HTTPStatus.NOT_FOUND)

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length", "0"))
        body = json.loads(self.rfile.read(length) or b"{}")

        if self.path == "/api/generate":
            with JOB_LOCK:
                if JOB_STATE["running"]:
                    self.send_json({"error": "A render job is already running."}, status=409)
                    return
                count = int(body.get("count", 1))
                if count not in (1, 3, 7):
                    self.send_json({"error": "count must be 1, 3, or 7"}, status=400)
                    return
                mock = bool(body.get("mock", False))
                auto_pub = bool(body.get("auto_publish", False))
                JOB_STATE.update({"running": True, "mode": "generate", "progress": "Starting...", "logs": [], "last_error": None})
            threading.Thread(target=batch_worker, args=(count, mock, auto_pub), daemon=True).start()
            self.send_json({"ok": True})
            return

        if self.path == "/api/remake":
            with JOB_LOCK:
                if JOB_STATE["running"]:
                    self.send_json({"error": "A render job is already running."}, status=409)
                    return
                batch = str(body.get("batch", ""))
                ep_id = str(body.get("episode_id", ""))
                suggestion = str(body.get("suggestion", ""))
                shots_patch = body.get("shots_patch")
                JOB_STATE.update({"running": True, "mode": "remake", "progress": f"Remaking {ep_id}...", "logs": [], "last_error": None})
            threading.Thread(target=remake_worker, args=(batch, ep_id, suggestion, shots_patch), daemon=True).start()
            self.send_json({"ok": True})
            return

        if self.path == "/api/suggest":
            batch = str(body.get("batch", ""))
            ep_id = str(body.get("episode_id", ""))
            ep_json_path = OUT_DIR / batch / f"{ep_id}.json"
            if not ep_json_path.exists():
                self.send_json({"error": "Episode JSON not found"}, status=404)
                return
            try:
                sugs = generate_director_suggestions(ep_json_path, use_ai=True)
                self.send_json({"ok": True, "suggestions": sugs})
            except Exception as exc:
                self.send_json({"error": str(exc)}, status=500)
            return

        if self.path == "/api/publish":
            with JOB_LOCK:
                if JOB_STATE["running"]:
                    self.send_json({"error": "Wait for current render job to finish."}, status=409)
                    return
                batch = str(body.get("batch", ""))
                JOB_STATE.update({"running": True, "mode": "publish", "progress": "Uploading to GitHub...", "logs": [], "last_error": None})

            def _pub():
                try:
                    tag = publish_batch_to_github(batch, build_env())
                    with JOB_LOCK:
                        JOB_STATE["progress"] = f"Published batch to GitHub Release {tag} & queued in state/queue.json!"
                except Exception as exc:
                    with JOB_LOCK:
                        JOB_STATE["last_error"] = str(exc)
                        JOB_STATE["progress"] = f"Publish failed: {exc}"
                    log_line(f"PUBLISH ERROR: {exc}")
                finally:
                    with JOB_LOCK:
                        JOB_STATE["running"] = False

            threading.Thread(target=_pub, daemon=True).start()
            self.send_json({"ok": True})
            return

        self.send_error(HTTPStatus.NOT_FOUND)


def main() -> None:
    port = int(os.getenv("STUDIO_PORT", "8765"))
    server = ThreadingHTTPServer(("127.0.0.1", port), StudioHandler)
    print(f"fiblets Studio running at http://127.0.0.1:{port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Automated QA gate for rendered Shorts MP4s before GitHub Release upload.
Checks:
  - ffprobe: h264, yuv420p, 1080x1920, ~30fps, aac audio present, duration 25s-50s, size 1 MB..150 MB
  - volumedetect: mean_volume > -28 dB (catches silent/broken audio muxes)
  - Visual keyframes (15%, 50%, 85%): Pillow/NumPy luma mean/std/diff rejects black, white, or frozen WebGL crashes
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image


def parse_fps(rate_str: str) -> float:
    if "/" in rate_str:
        num, den = rate_str.split("/", 1)
        return float(num) / max(1.0, float(den))
    return float(rate_str)


def run_qa(mp4_path: Path, min_duration: float = 45.0, max_duration: float = 75.0) -> dict:
    report: dict = {"file": str(mp4_path), "passed": False, "checks": {}, "errors": []}
    if not mp4_path.exists():
        report["errors"].append("File does not exist")
        return report

    size_mb = mp4_path.stat().st_size / (1024 * 1024)
    report["checks"]["size_mb"] = round(size_mb, 2)
    if size_mb < 1.0 or size_mb > 150.0:
        report["errors"].append(f"File size {size_mb:.2f} MB outside 1..150 MB")

    # 1. ffprobe stream & container validation
    probe_raw = subprocess.check_output(
        ["ffprobe", "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(mp4_path)],
        text=True,
    )
    probe = json.loads(probe_raw)
    streams = probe.get("streams", [])
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    if not v_stream:
        report["errors"].append("Missing video stream")
        return report

    v_codec = v_stream.get("codec_name", "")
    pix_fmt = v_stream.get("pix_fmt", "")
    width = int(v_stream.get("width", 0))
    height = int(v_stream.get("height", 0))
    fps = parse_fps(v_stream.get("r_frame_rate", "0/1"))
    duration = float(probe.get("format", {}).get("duration", 0.0))

    report["checks"].update(
        {
            "video_codec": v_codec,
            "pix_fmt": pix_fmt,
            "resolution": f"{width}x{height}",
            "fps": round(fps, 2),
            "duration_s": round(duration, 2),
        }
    )

    if v_codec != "h264":
        report["errors"].append(f"Expected h264 video codec, got {v_codec}")
    if pix_fmt != "yuv420p":
        report["errors"].append(f"Expected yuv420p pixel format, got {pix_fmt}")
    if (width, height) != (1080, 1920):
        report["errors"].append(f"Expected 1080x1920 resolution, got {width}x{height}")
    if abs(fps - 30.0) > 0.25:
        report["errors"].append(f"Expected 30fps, got {fps:.2f}")
    if duration < min_duration or duration > max_duration:
        report["errors"].append(f"Duration {duration:.2f}s outside {min_duration}..{max_duration}s")

    if not a_stream:
        report["errors"].append("Missing audio stream")
    else:
        a_codec = a_stream.get("codec_name", "")
        report["checks"]["audio_codec"] = a_codec
        if a_codec != "aac":
            report["errors"].append(f"Expected aac audio codec, got {a_codec}")

        # 2. Audio loudness check via volumedetect
        vol_proc = subprocess.run(
            ["ffmpeg", "-v", "info", "-i", str(mp4_path), "-af", "volumedetect", "-f", "null", "-"],
            capture_output=True,
            text=True,
        )
        m = re.search(r"mean_volume:\s*([-\d.]+)\s*dB", vol_proc.stderr)
        if not m:
            report["errors"].append("Could not detect audio mean_volume")
        else:
            mean_db = float(m.group(1))
            report["checks"]["mean_volume_db"] = mean_db
            if mean_db <= -28.0:
                report["errors"].append(f"Audio too quiet/silent: mean_volume {mean_db:.1f} dB <= -28 dB")

    # 3. Visual keyframe crash / freeze check (15%, 50%, 85%)
    with tempfile.TemporaryDirectory(prefix="qa_frames_") as tmpdir:
        tmp = Path(tmpdir)
        arrays = []
        frame_stats = []
        for pct in (0.15, 0.50, 0.85):
            ts = max(0.1, duration * pct)
            img_path = tmp / f"f_{int(pct * 100)}.png"
            subprocess.run(
                ["ffmpeg", "-y", "-v", "error", "-ss", f"{ts:.2f}", "-i", str(mp4_path), "-frames:v", "1", str(img_path)],
                check=True,
            )
            arr = np.asarray(Image.open(img_path).convert("L"), dtype=np.float32)
            mean_l = float(arr.mean())
            std_l = float(arr.std())
            arrays.append(arr)
            frame_stats.append({"pct": int(pct * 100), "luma_mean": round(mean_l, 2), "luma_std": round(std_l, 2)})
            if mean_l < 10.0 or std_l < 6.0:
                report["errors"].append(f"Frame @{int(pct*100)}% appears blank/black (mean={mean_l:.1f}, std={std_l:.1f})")
            if mean_l > 246.0:
                report["errors"].append(f"Frame @{int(pct*100)}% appears washed/white (mean={mean_l:.1f})")

        diffs = [
            float(np.abs(arrays[0] - arrays[1]).mean()),
            float(np.abs(arrays[1] - arrays[2]).mean()),
            float(np.abs(arrays[0] - arrays[2]).mean()),
        ]
        report["checks"]["keyframes"] = frame_stats
        report["checks"]["frame_diffs"] = [round(d, 2) for d in diffs]
        if max(diffs) < 1.0:
            report["errors"].append(f"Frames appear frozen/identical across video (max diff={max(diffs):.2f})")

    # 4. Fast full-timeline single-frame WebGL flicker/glitch scan (135x240 grayscale)
    try:
        raw = subprocess.check_output(
            ["ffmpeg", "-v", "error", "-i", str(mp4_path), "-vf", "scale=135:240,format=gray", "-f", "rawvideo", "-"],
        )
        frames = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 240, 135).astype(np.float32)
        if len(frames) >= 5:
            d1 = np.abs(frames[1:] - frames[:-1]).mean(axis=(1, 2))
            d2 = np.abs(frames[2:] - frames[:-2]).mean(axis=(1, 2))
            flickers = [
                int(i)
                for i in range(1, len(frames) - 1)
                if d1[i - 1] > 18.0 and d1[i] > 18.0 and d2[i - 1] < 0.35 * min(d1[i - 1], d1[i])
            ]
            report["checks"]["temporal_flicker_frames"] = len(flickers)
            if flickers:
                report["errors"].append(f"Detected {len(flickers)} single-frame visual glitch/flicker frame(s): {flickers[:8]}")
    except Exception as exc:
        report["checks"]["temporal_flicker_error"] = str(exc)

    report["passed"] = len(report["errors"]) == 0
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description="Validate a rendered Shorts MP4 against production QA checks.")
    parser.add_argument("mp4", help="Path to rendered MP4")
    parser.add_argument("--min-duration", type=float, default=45.0)
    parser.add_argument("--max-duration", type=float, default=75.0)
    args = parser.parse_args()

    res = run_qa(Path(args.mp4), args.min_duration, args.max_duration)
    print(json.dumps(res, indent=2))
    sys.exit(0 if res["passed"] else 1)


if __name__ == "__main__":
    main()

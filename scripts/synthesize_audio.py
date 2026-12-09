#!/usr/bin/env python3
"""Multi-character TTS synthesis (edge-tts default, optional ElevenLabs) + exact 30fps word timings
+ FFmpeg comedy SFX placement, auto-ducked background music bed, and -14 LUFS loudness mastering.
"""
from __future__ import annotations

import argparse
import asyncio
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
SFX_DIR = ROOT / "public" / "sfx"
MUSIC_DIR = ROOT / "public" / "music"

# Distinct natural edge-tts voices + rate/pitch offsets for our 4 original characters
EDGE_VOICES: dict[str, dict[str, str]] = {
    "sam": {"voice": "en-US-AndrewNeural", "rate": "+4%", "pitch": "-2Hz"},
    "leo": {"voice": "en-US-BrianNeural", "rate": "+10%", "pitch": "+4Hz"},
    "maya": {"voice": "en-US-AvaNeural", "rate": "+8%", "pitch": "+2Hz"},
    "boss": {"voice": "en-US-ChristopherNeural", "rate": "+5%", "pitch": "-5Hz"},
}

MUSIC_BY_SET = {
    "office": "bouncy_marimba.wav",
    "cafe": "bouncy_marimba.wav",
    "couch": "quirky_pizzicato.wav",
    "street": "quirky_pizzicato.wav",
}


def ffprobe_duration(path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
        ],
        text=True,
    ).strip()
    return float(out)


def convert_to_wav48(src: Path, dst: Path) -> float:
    """Convert raw TTS audio to clean 48kHz stereo WAV and trim leading/trailing dead silence."""
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-i",
            str(src),
            "-af",
            "silenceremove=start_periods=1:start_silence=0.02:start_threshold=-45dB",
            "-ar",
            "48000",
            "-ac",
            "2",
            str(dst),
        ],
        check=True,
    )
    return ffprobe_duration(dst)


def fallback_word_timings(text: str, duration_s: float) -> list[dict[str, Any]]:
    toks = [t for t in text.strip().split() if t]
    if not toks:
        return []
    weights = [max(2, len(re.sub(r"[^a-zA-Z0-9]", "", t))) for t in toks]
    total_w = sum(weights)
    out = []
    cur = 0.0
    for tok, w in zip(toks, weights):
        seg = (w / total_w) * duration_s
        out.append({"word": tok, "start_s": cur, "end_s": cur + seg})
        cur += seg
    return out


async def synth_edge_tts(text: str, character: str, raw_mp3: Path) -> list[dict[str, Any]]:
    import edge_tts

    cfg = EDGE_VOICES.get(character, EDGE_VOICES["sam"])
    try:
        comm = edge_tts.Communicate(text, voice=cfg["voice"], rate=cfg["rate"], pitch=cfg["pitch"], boundary="WordBoundary")
    except TypeError:
        comm = edge_tts.Communicate(text, voice=cfg["voice"], rate=cfg["rate"], pitch=cfg["pitch"])

    boundaries: list[dict[str, Any]] = []
    with raw_mp3.open("wb") as f:
        async for chunk in comm.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                f.write(chunk["data"])
            elif ctype == "WordBoundary":
                start_s = chunk["offset"] / 10_000_000.0
                dur_s = chunk["duration"] / 10_000_000.0
                word = str(chunk.get("text", "")).strip()
                if word:
                    boundaries.append({"word": word, "start_s": start_s, "end_s": start_s + max(0.05, dur_s)})
    return boundaries


def synth_elevenlabs(text: str, voice_id: str, api_key: str, raw_mp3: Path) -> list[dict[str, Any]]:
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/with-timestamps"
    resp = requests.post(
        url,
        headers={"xi-api-key": api_key, "Content-Type": "application/json"},
        json={
            "text": text,
            "model_id": "eleven_turbo_v2_5",
            "voice_settings": {"stability": 0.45, "similarity_boost": 0.78},
        },
        timeout=60,
    )
    resp.raise_for_status()
    payload = resp.json()
    raw_mp3.write_bytes(base64.b64decode(payload["audio_base64"]))

    align = payload.get("alignment") or {}
    chars = align.get("characters", [])
    starts = align.get("character_start_times_seconds", [])
    ends = align.get("character_end_times_seconds", [])
    words: list[dict[str, Any]] = []
    buf = ""
    w_start = None
    w_end = 0.0
    for ch, st, en in zip(chars, starts, ends):
        if ch.isspace():
            if buf:
                words.append({"word": buf, "start_s": float(w_start), "end_s": float(w_end)})
                buf = ""
                w_start = None
        else:
            if w_start is None:
                w_start = st
            buf += ch
            w_end = en
    if buf and w_start is not None:
        words.append({"word": buf, "start_s": float(w_start), "end_s": float(w_end)})
    return words


def align_punctuation_words(original_text: str, raw_words: list[dict[str, Any]], clip_dur: float) -> list[dict[str, Any]]:
    """Preserve punctuation from script text while mapping exact TTS word boundaries."""
    orig_toks = [t for t in original_text.strip().split() if t]
    if not raw_words:
        return fallback_word_timings(original_text, clip_dur)
    if len(orig_toks) == len(raw_words):
        return [
            {"word": orig_toks[i], "start_s": raw_words[i]["start_s"], "end_s": raw_words[i]["end_s"]}
            for i in range(len(orig_toks))
        ]
    # Keep TTS words directly if tokenization differs (e.g. hyphenated words split by TTS)
    return raw_words


def find_punch_offset_s(beat: dict[str, Any], words_sec: list[dict[str, Any]], clip_dur: float) -> float:
    punch = (beat.get("punch_word") or "").strip().lower()
    punch_clean = re.sub(r"[^a-z0-9]", "", punch)
    if punch_clean:
        for w in words_sec:
            if punch_clean in re.sub(r"[^a-z0-9]", "", w["word"].lower()):
                return float(w["start_s"])
    return clip_dur * 0.45


def mix_episode_audio(
    dialogue_clips: list[tuple[Path, float]],
    sfx_events: list[tuple[Path, float]],
    music_path: Path,
    total_duration_s: float,
    out_wav: Path,
) -> None:
    """Place dialogue + SFX at exact millisecond offsets, auto-duck looped comedy music bed,
    and loudness-normalize to -14 LUFS stereo 48kHz WAV.
    """
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["ffmpeg", "-y", "-v", "error"]

    # Input 0: looped background music bed trimmed to episode duration
    cmd += ["-stream_loop", "-1", "-i", str(music_path)]

    # Inputs 1..D: dialogue clips
    for clip_path, _ in dialogue_clips:
        cmd += ["-i", str(clip_path)]

    # Inputs D+1..D+S: SFX clips
    for sfx_path, _ in sfx_events:
        cmd += ["-i", str(sfx_path)]

    filters: list[str] = []
    # Prepare music bed (-18 dB baseline before sidechain ducking, crisp fade-out at end)
    fade_start = max(0.0, total_duration_s - 0.25)
    filters.append(
        f"[0:a]atrim=0:{total_duration_s:.3f},asetpts=PTS-STARTPTS,"
        f"aresample=48000,aformat=channel_layouts=stereo,volume=0.22,"
        f"afade=t=in:st=0:d=0.15,afade=t=out:st={fade_start:.3f}:d=0.25[music_raw]"
    )

    # Delay each dialogue clip into exact timeline offset
    dlg_labels = []
    for idx, (_, offset_s) in enumerate(dialogue_clips, start=1):
        ms = max(0, int(round(offset_s * 1000)))
        lbl = f"dlg{idx}"
        filters.append(f"[{idx}:a]adelay={ms}|{ms},apad=whole_dur={total_duration_s:.3f}[{lbl}]")
        dlg_labels.append(f"[{lbl}]")

    if len(dlg_labels) == 1:
        filters.append(f"{dlg_labels[0]}acopy[dlg_mix]")
    else:
        filters.append(
            f"{''.join(dlg_labels)}amix=inputs={len(dlg_labels)}:duration=longest:normalize=0[dlg_mix]"
        )

    # Split dialogue for sidechain key + main speech bus (subtle presence EQ + gentle compression)
    filters.append(
        "[dlg_mix]highpass=f=85,acompressor=threshold=-18dB:ratio=3:attack=5:release=60,asplit=2[dlg_main][dlg_sc]"
    )

    # Duck background music under speech via sidechaincompress
    filters.append(
        "[music_raw][dlg_sc]sidechaincompress=threshold=0.025:ratio=6:attack=15:release=220:makeup=1[music_ducked]"
    )

    mix_buses = ["[dlg_main]", "[music_ducked]"]

    # Place SFX cues (-6 dB relative to voice, per SKILL.md standard mix)
    sfx_base_idx = 1 + len(dialogue_clips)
    if sfx_events:
        sfx_labels = []
        for s_i, (_, offset_s) in enumerate(sfx_events):
            in_i = sfx_base_idx + s_i
            ms = max(0, int(round(offset_s * 1000)))
            lbl = f"sfx{s_i}"
            filters.append(
                f"[{in_i}:a]aresample=48000,aformat=channel_layouts=stereo,"
                f"volume=0.52,adelay={ms}|{ms},apad=whole_dur={total_duration_s:.3f}[{lbl}]"
            )
            sfx_labels.append(f"[{lbl}]")
        if len(sfx_labels) == 1:
            filters.append(f"{sfx_labels[0]}acopy[sfx_bus]")
        else:
            filters.append(
                f"{''.join(sfx_labels)}amix=inputs={len(sfx_labels)}:duration=longest:normalize=0[sfx_bus]"
            )
        mix_buses.append("[sfx_bus]")

    # Final bus + -14 LUFS broadcast loudness normalization
    filters.append(
        f"{''.join(mix_buses)}amix=inputs={len(mix_buses)}:duration=first:normalize=0,"
        f"atrim=0:{total_duration_s:.3f},asetpts=PTS-STARTPTS,"
        f"loudnorm=I=-14:TP=-1.5:LRA=11[out]"
    )

    cmd += [
        "-filter_complex",
        ";".join(filters),
        "-map",
        "[out]",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-c:a",
        "pcm_s16le",
        str(out_wav),
    ]
    subprocess.run(cmd, check=True)


async def run_synthesis(episode_in: Path, episode_out: Path, wav_out: Path) -> None:
    ep = json.loads(episode_in.read_text(encoding="utf-8"))
    fps = int(ep.get("fps", 30))
    slot_to_char = {c["slot"]: c["character"] for c in ep["cast"]}

    el_key = os.getenv("ELEVENLABS_API_KEY", "").strip()
    el_voices = {
        "sam": os.getenv("ELEVENLABS_VOICE_SAM", "").strip(),
        "leo": os.getenv("ELEVENLABS_VOICE_LEO", "").strip(),
        "maya": os.getenv("ELEVENLABS_VOICE_MAYA", "").strip(),
        "boss": os.getenv("ELEVENLABS_VOICE_BOSS", "").strip(),
    }

    with tempfile.TemporaryDirectory(prefix="tts_mix_") as tmpdir:
        tmp = Path(tmpdir)
        dialogue_clips: list[tuple[Path, float]] = []
        sfx_events: list[tuple[Path, float]] = []
        cursor_s = 0.25  # Frame ~8 instant hook onset

        beats = ep["beats"]
        for idx, beat in enumerate(beats):
            char = slot_to_char.get(beat["speaker"], "sam")
            raw_mp3 = tmp / f"{beat['id']}.mp3"
            wav_clip = tmp / f"{beat['id']}.wav"

            if el_key and el_voices.get(char):
                raw_words = synth_elevenlabs(beat["text"], el_voices[char], el_key, raw_mp3)
            else:
                raw_words = await synth_edge_tts(beat["text"], char, raw_mp3)

            clip_dur = convert_to_wav48(raw_mp3, wav_clip)
            words_sec = align_punctuation_words(beat["text"], raw_words, clip_dur)

            # Comedic pacing: 0.38s deadpan silence before final punchline beat; 0.16s tight banter otherwise
            if idx > 0:
                cursor_s += 0.38 if idx == len(beats) - 1 else 0.16

            beat_start_s = cursor_s
            beat_end_s = beat_start_s + clip_dur
            dialogue_clips.append((wav_clip, beat_start_s))

            # Optional SFX cue placement
            sfx_name = beat.get("sfx")
            if sfx_name:
                sfx_file = SFX_DIR / f"{sfx_name}.wav"
                if sfx_file.exists():
                    if sfx_name in ("vine_boom", "record_scratch", "dramatic_sting", "rimshot", "crickets"):
                        sfx_off = beat_start_s + find_punch_offset_s(beat, words_sec, clip_dur)
                    else:
                        sfx_off = beat_start_s
                    sfx_events.append((sfx_file, sfx_off))

            # Write exact 30fps timings back into episode.json
            beat["start_frame"] = int(round(beat_start_s * fps))
            beat["end_frame"] = max(beat["start_frame"] + 1, int(round(beat_end_s * fps)))
            words_frames = []
            for w in words_sec:
                ws = int(round((beat_start_s + float(w["start_s"])) * fps))
                we = max(ws, int(round((beat_start_s + float(w["end_s"])) * fps)))
                words_frames.append({"word": w["word"], "start_frame": ws, "end_frame": we})
            beat["words"] = words_frames
            cursor_s = beat_end_s

        # Hard cut 0.40s after punchline peak/end
        total_duration_s = cursor_s + 0.40
        ep["duration_frames"] = max(30, int(round(total_duration_s * fps)))

        music_file = MUSIC_DIR / MUSIC_BY_SET.get(ep.get("set", "office"), "quirky_pizzicato.wav")
        if not music_file.exists():
            music_file = next(MUSIC_DIR.glob("*.wav"))

        mix_episode_audio(dialogue_clips, sfx_events, music_file, total_duration_s, wav_out)

    # Record relative audio path (empty or tmp path; video muxer uses wav_out directly)
    try:
        ep["audio_file"] = str(wav_out.relative_to(ROOT))
    except ValueError:
        ep["audio_file"] = str(wav_out)

    episode_out.parent.mkdir(parents=True, exist_ok=True)
    episode_out.write_text(json.dumps(ep, indent=2) + "\n", encoding="utf-8")
    print(f"Synthesized {wav_out.name}: {total_duration_s:.2f}s ({ep['duration_frames']} frames @ {fps}fps)")


def main() -> None:
    load_dotenv(ROOT / ".env")
    parser = argparse.ArgumentParser(description="Synthesize multi-voice TTS + comedy SFX + ducked music bed.")
    parser.add_argument("--episode", required=True, help="Input episode JSON path")
    parser.add_argument("--out-json", required=True, help="Output updated episode JSON path (e.g. src/data/episode.json)")
    parser.add_argument("--out-wav", required=True, help="Output mastered 48kHz -14 LUFS WAV path")
    args = parser.parse_args()
    asyncio.run(run_synthesis(Path(args.episode), Path(args.out_json), Path(args.out_wav)))


if __name__ == "__main__":
    main()

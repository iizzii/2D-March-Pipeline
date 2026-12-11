#!/usr/bin/env python3
"""Audio-Locked Viral Storytelling TTS & Mix Pipeline (Ricks Clips Mode):
  - Primary Narrator: edge-tts en-US-AndrewNeural at +12% rate (~175 WPM), fallback ChristopherNeural,
    or optional ElevenLabs via ELEVENLABS_API_KEY + ELEVENLABS_VOICE_NARRATOR.
  - Micro-interjection voices: character_boss, character_skeptic, character_guard, with >= 0.15s clean
    voice-switch buffer so character lines NEVER overlap narrator tails.
  - Safe dead-air trim (-48dB trailing threshold so final syllables NEVER get clipped).
  - AUDIO-LOCKED TIMELINE: computes final_audio_end_sec AFTER all dialogue, interjections, and SFX tails
    are placed, then sets duration_frames = ceil((final_audio_end_sec + 0.65) * fps) so no punchline or
    explosion climax ever cuts off prematurely!
"""
from __future__ import annotations

import argparse
import asyncio
import base64
import json
import math
import os
import re
import subprocess
import tempfile
from pathlib import Path
from typing import Any

import requests
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
SFX_DIR = ROOT / "public" / "sfx"
MUSIC_DIR = ROOT / "public" / "music"

# High-energy ~175 WPM storyteller + distinct character micro-interjection voices
EDGE_VOICES: dict[str, dict[str, str]] = {
    "narrator": {"voice": "en-US-AndrewNeural", "fallback": "en-US-ChristopherNeural", "rate": "+12%", "pitch": "+1Hz"},
    "character_boss": {"voice": "en-US-ChristopherNeural", "fallback": "en-US-GuyNeural", "rate": "+6%", "pitch": "-6Hz"},
    "character_skeptic": {"voice": "en-US-BrianNeural", "fallback": "en-US-AndrewNeural", "rate": "+9%", "pitch": "+3Hz"},
    "character_guard": {"voice": "en-US-GuyNeural", "fallback": "en-US-ChristopherNeural", "rate": "+8%", "pitch": "-4Hz"},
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


def convert_and_trim_wav48(src: Path, dst: Path) -> tuple[float, float]:
    """Convert TTS audio to 48kHz stereo WAV and safely trim ONLY true dead air (-48dB tail)."""
    raw_dur = ffprobe_duration(src)
    tmp_lead = dst.with_suffix(".lead.wav")
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-i",
            str(src),
            "-af",
            "silenceremove=start_periods=1:start_silence=0.015:start_threshold=-44dB",
            "-ar",
            "48000",
            "-ac",
            "2",
            str(tmp_lead),
        ],
        check=True,
    )
    after_lead_dur = ffprobe_duration(tmp_lead)
    lead_trimmed = max(0.0, raw_dur - after_lead_dur)

    # Gentle -48dB trailing trim + 0.04s guard margin so quiet trailing consonants are NEVER clipped!
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-v",
            "error",
            "-i",
            str(tmp_lead),
            "-af",
            "areverse,silenceremove=start_periods=1:start_silence=0.04:start_threshold=-48dB,areverse",
            "-ar",
            "48000",
            "-ac",
            "2",
            str(dst),
        ],
        check=True,
    )
    tmp_lead.unlink(missing_ok=True)
    return ffprobe_duration(dst), lead_trimmed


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


async def synth_edge_tts(text: str, voice_role: str, raw_mp3: Path) -> list[dict[str, Any]]:
    import edge_tts

    cfg = EDGE_VOICES.get(voice_role, EDGE_VOICES["narrator"])
    voices_to_try = [cfg["voice"], cfg["voice"], cfg.get("fallback", "en-US-ChristopherNeural")]
    last_err: Exception | None = None

    for attempt, voice_name in enumerate(voices_to_try):
        try:
            try:
                comm = edge_tts.Communicate(
                    text, voice=voice_name, rate=cfg["rate"], pitch=cfg["pitch"], boundary="WordBoundary"
                )
            except TypeError:
                comm = edge_tts.Communicate(text, voice=voice_name, rate=cfg["rate"], pitch=cfg["pitch"])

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
            if raw_mp3.exists() and raw_mp3.stat().st_size > 256:
                await asyncio.sleep(0.12)
                return boundaries
        except Exception as exc:
            last_err = exc
            await asyncio.sleep(0.6 * (attempt + 1))

    raise RuntimeError(f"edge-tts failed after {len(voices_to_try)} attempts for '{voice_role}': {last_err}")


def synth_elevenlabs(text: str, voice_id: str, api_key: str, raw_mp3: Path) -> list[dict[str, Any]]:
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/with-timestamps"
    resp = requests.post(
        url,
        headers={"xi-api-key": api_key, "Content-Type": "application/json"},
        json={
            "text": text,
            "model_id": "eleven_turbo_v2_5",
            "voice_settings": {"stability": 0.42, "similarity_boost": 0.80},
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


def align_words(original_text: str, raw_words: list[dict[str, Any]], clip_dur: float, lead_trim: float) -> list[dict[str, Any]]:
    orig_toks = [t for t in original_text.strip().split() if t]
    if not raw_words:
        return fallback_word_timings(original_text, clip_dur)
    shifted = []
    for w in raw_words:
        st = max(0.0, min(clip_dur - 0.03, float(w["start_s"]) - lead_trim))
        en = max(st + 0.03, min(clip_dur, float(w["end_s"]) - lead_trim))
        shifted.append({"word": w["word"], "start_s": st, "end_s": en})
    if len(orig_toks) == len(shifted):
        return [
            {"word": orig_toks[i], "start_s": shifted[i]["start_s"], "end_s": shifted[i]["end_s"]}
            for i in range(len(orig_toks))
        ]
    return shifted


def mix_episode_audio(
    dialogue_clips: list[tuple[Path, float]],
    sfx_events: list[tuple[Path, float]],
    music_drops: list[tuple[float, float]],
    music_path: Path,
    total_duration_s: float,
    out_wav: Path,
) -> None:
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    cmd = ["ffmpeg", "-y", "-v", "error"]
    cmd += ["-stream_loop", "-1", "-i", str(music_path)]
    for clip_path, _ in dialogue_clips:
        cmd += ["-i", str(clip_path)]
    for sfx_path, _ in sfx_events:
        cmd += ["-i", str(sfx_path)]

    filters: list[str] = []
    fade_start = max(0.0, total_duration_s - 0.25)

    drop_expr = ""
    if music_drops:
        conds = "+".join(f"between(t,{a:.3f},{b:.3f})" for a, b in music_drops)
        drop_expr = f",volume='if(gt({conds},0),0.04,1)':eval=frame"

    filters.append(
        f"[0:a]atrim=0:{total_duration_s:.3f},asetpts=PTS-STARTPTS,"
        f"aresample=48000,aformat=channel_layouts=stereo,volume=0.24{drop_expr},"
        f"afade=t=in:st=0:d=0.12,afade=t=out:st={fade_start:.3f}:d=0.25[music_raw]"
    )

    dlg_labels = []
    for idx, (_, offset_s) in enumerate(dialogue_clips, start=1):
        ms = max(0, int(round(offset_s * 1000)))
        lbl = f"dlg{idx}"
        filters.append(f"[{idx}:a]adelay={ms}|{ms},apad=whole_dur={total_duration_s:.3f}[{lbl}]")
        dlg_labels.append(f"[{lbl}]")

    if len(dlg_labels) == 1:
        filters.append(f"{dlg_labels[0]}acopy[dlg_mix]")
    else:
        filters.append(f"{''.join(dlg_labels)}amix=inputs={len(dlg_labels)}:duration=longest:normalize=0[dlg_mix]")

    filters.append(
        "[dlg_mix]highpass=f=85,acompressor=threshold=-17dB:ratio=3.2:attack=4:release=55,asplit=2[dlg_main][dlg_sc]"
    )
    filters.append(
        "[music_raw][dlg_sc]sidechaincompress=threshold=0.022:ratio=6.5:attack=12:release=180:makeup=1[music_ducked]"
    )

    mix_buses = ["[dlg_main]", "[music_ducked]"]

    sfx_base_idx = 1 + len(dialogue_clips)
    if sfx_events:
        sfx_labels = []
        for s_i, (_, offset_s) in enumerate(sfx_events):
            in_i = sfx_base_idx + s_i
            ms = max(0, int(round(offset_s * 1000)))
            lbl = f"sfx{s_i}"
            filters.append(
                f"[{in_i}:a]aresample=48000,aformat=channel_layouts=stereo,"
                f"volume=0.56,adelay={ms}|{ms},apad=whole_dur={total_duration_s:.3f}[{lbl}]"
            )
            sfx_labels.append(f"[{lbl}]")
        if len(sfx_labels) == 1:
            filters.append(f"{sfx_labels[0]}acopy[sfx_bus]")
        else:
            filters.append(f"{''.join(sfx_labels)}amix=inputs={len(sfx_labels)}:duration=longest:normalize=0[sfx_bus]")
        mix_buses.append("[sfx_bus]")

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

    el_key = os.getenv("ELEVENLABS_API_KEY", "").strip()
    el_voices = {
        "narrator": os.getenv("ELEVENLABS_VOICE_NARRATOR", "").strip(),
        "character_boss": os.getenv("ELEVENLABS_VOICE_BOSS", "").strip(),
        "character_skeptic": os.getenv("ELEVENLABS_VOICE_SKEPTIC", "").strip(),
        "character_guard": os.getenv("ELEVENLABS_VOICE_GUARD", "").strip(),
    }

    with tempfile.TemporaryDirectory(prefix="tts_ricks_") as tmpdir:
        tmp = Path(tmpdir)
        dialogue_clips: list[tuple[Path, float]] = []
        sfx_events: list[tuple[Path, float]] = []
        music_drops: list[tuple[float, float]] = []
        cursor_s = 0.08
        final_audio_end_sec = 0.0
        prev_voice = ""

        shots = ep["shots"]
        for idx, shot in enumerate(shots):
            voice_role = shot.get("voice", "narrator")
            raw_mp3 = tmp / f"{shot['id']}.mp3"
            wav_clip = tmp / f"{shot['id']}.wav"

            if el_key and el_voices.get(voice_role):
                raw_words = synth_elevenlabs(shot["text"], el_voices[voice_role], el_key, raw_mp3)
            else:
                raw_words = await synth_edge_tts(shot["text"], voice_role, raw_mp3)

            clip_dur, lead_trim = convert_and_trim_wav48(raw_mp3, wav_clip)
            words_sec = align_words(shot["text"], raw_words, clip_dur, lead_trim)

            # Enforce >= 0.15s clean buffer on narrator <-> character voice switches; 0.28s on reveal pause
            if idx > 0:
                voice_switched = (prev_voice == "narrator") != (voice_role == "narrator")
                if shot.get("pause_before_reveal"):
                    drop_start = max(0.0, cursor_s - 0.02)
                    music_drops.append((drop_start, drop_start + 0.30))
                    cursor_s += 0.28
                elif voice_switched:
                    cursor_s += 0.16
                else:
                    cursor_s += 0.08

            shot_start_s = cursor_s
            shot_end_s = shot_start_s + clip_dur
            dialogue_clips.append((wav_clip, shot_start_s))
            final_audio_end_sec = max(final_audio_end_sec, shot_end_s)

            # Place SFX cue and account for its FULL tail duration in final_audio_end_sec
            sfx_name = shot.get("sfx")
            if sfx_name:
                sfx_file = SFX_DIR / f"{sfx_name}.wav"
                if sfx_file.exists():
                    sfx_dur = ffprobe_duration(sfx_file)
                    if sfx_name == "explosion_big":
                        # Trigger explosion right as final climax line lands, never cutting off speech!
                        sfx_off = max(shot_start_s, shot_end_s - 0.20)
                        music_drops.append((max(0.0, sfx_off - 0.04), sfx_off + 0.35))
                    else:
                        sfx_off = shot_start_s
                    sfx_events.append((sfx_file, sfx_off))
                    final_audio_end_sec = max(final_audio_end_sec, sfx_off + sfx_dur)

            shot["start_frame"] = int(round(shot_start_s * fps))
            shot["end_frame"] = max(shot["start_frame"] + 1, int(round(shot_end_s * fps)))
            words_frames = []
            for w in words_sec:
                ws = int(round((shot_start_s + float(w["start_s"])) * fps))
                we = max(ws, int(round((shot_start_s + float(w["end_s"])) * fps)))
                words_frames.append({"word": w["word"], "start_frame": ws, "end_frame": we})
            shot["words"] = words_frames
            cursor_s = shot_end_s
            prev_voice = voice_role

        # AUDIO-LOCKED TIMELINE DURATION:
        # Never cuts off mid-word or clips final explosion SFX!
        duration_frames = max(30, math.ceil((final_audio_end_sec + 0.65) * fps))
        total_duration_s = duration_frames / fps
        ep["duration_frames"] = duration_frames
        # Extend final shot cleanly through the 0.65s visual climax hold
        shots[-1]["end_frame"] = duration_frames - 1

        track_name = ep.get("music_track", "heist_pizzicato")
        music_file = MUSIC_DIR / f"{track_name}.wav"
        if not music_file.exists():
            music_file = next(MUSIC_DIR.glob("*.wav"))

        mix_episode_audio(dialogue_clips, sfx_events, music_drops, music_file, total_duration_s, wav_out)

    try:
        ep["audio_file"] = str(wav_out.relative_to(ROOT))
    except ValueError:
        ep["audio_file"] = str(wav_out)

    episode_out.parent.mkdir(parents=True, exist_ok=True)
    episode_out.write_text(json.dumps(ep, indent=2) + "\n", encoding="utf-8")
    total_words = sum(len(s["text"].split()) for s in shots)
    wpm = total_words / max(0.1, final_audio_end_sec / 60.0)
    print(
        f"Synthesized {wav_out.name}: audio_end={final_audio_end_sec:.2f}s -> "
        f"total={total_duration_s:.2f}s ({duration_frames}f @ {fps}fps), "
        f"{len(shots)} shots, {total_words} words (~{wpm:.0f} WPM)"
    )


def main() -> None:
    load_dotenv(ROOT / ".env")
    parser = argparse.ArgumentParser(description="Synthesize audio-locked viral storytelling narration + SFX + music.")
    parser.add_argument("--episode", required=True, help="Input episode JSON path")
    parser.add_argument("--out-json", required=True, help="Output synced episode JSON path")
    parser.add_argument("--out-wav", required=True, help="Output mastered 48kHz -14 LUFS WAV path")
    args = parser.parse_args()
    asyncio.run(run_synthesis(Path(args.episode), Path(args.out_json), Path(args.out_wav)))


if __name__ == "__main__":
    main()

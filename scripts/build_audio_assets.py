#!/usr/bin/env python3
"""Generate 14 crisp royalty-free adventure/comedy SFX + 2 full 16-bar heist/adventure
pizzicato music loops (48kHz mono/stereo WAV, keeping public/ strictly under 20 MB).
"""
from __future__ import annotations

import math
import random
import struct
import wave
from pathlib import Path

SR = 48000
ROOT = Path(__file__).resolve().parent.parent
SFX_DIR = ROOT / "public" / "sfx"
MUSIC_DIR = ROOT / "public" / "music"


def write_wav(path: Path, samples: list[float], stereo: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    peak = max((abs(s) for s in samples), default=1.0)
    scale = 0.90 / peak if peak > 0.90 else 1.0
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2 if stereo else 1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        if stereo:
            raw = bytearray()
            for i in range(0, len(samples), 2):
                l = max(-1.0, min(1.0, samples[i] * scale))
                r = max(-1.0, min(1.0, samples[i + 1] * scale))
                raw += struct.pack("<hh", int(l * 32767), int(r * 32767))
            wf.writeframes(bytes(raw))
        else:
            pcm = struct.pack(
                f"<{len(samples)}h",
                *(int(max(-1.0, min(1.0, s * scale)) * 32767) for s in samples),
            )
            wf.writeframes(pcm)


def gen_shovel_dig() -> list[float]:
    rng = random.Random(101)
    n = int(SR * 0.48)
    out = []
    lp = 0.0
    for i in range(n):
        t = i / SR
        # Metallic scrape + gravel crunch bursts
        noise = rng.uniform(-1, 1)
        lp = 0.72 * lp + 0.28 * noise
        hp = noise - lp
        env = math.exp(-t * 9.0) * (1.0 + 0.5 * math.sin(t * 48))
        thud = math.sin(2 * math.pi * (140 - 70 * t) * t) * math.exp(-t * 24) * 0.65
        clang = math.sin(2 * math.pi * 1180 * t) * math.exp(-t * 32) * 0.18
        out.append((hp * 0.55 + lp * 0.35) * env + thud + clang)
    return out


def gen_metal_saw() -> list[float]:
    rng = random.Random(102)
    n = int(SR * 0.62)
    out = []
    for i in range(n):
        t = i / SR
        stroke = abs(math.sin(2 * math.pi * 3.8 * t))
        raspy = math.sin(2 * math.pi * 920 * t + 3.0 * math.sin(2 * math.pi * 145 * t))
        grit = rng.uniform(-1, 1) * 0.35
        env = stroke * math.sin(math.pi * min(1.0, t / 0.62))
        out.append((raspy * 0.45 + grit) * env)
    return out


def gen_wood_chop() -> list[float]:
    rng = random.Random(103)
    n = int(SR * 0.32)
    out = []
    for i in range(n):
        t = i / SR
        crack = rng.uniform(-1, 1) * math.exp(-t * 42) * 0.8
        wood = (
            math.sin(2 * math.pi * 240 * t) * 0.6
            + math.sin(2 * math.pi * 510 * t) * 0.35
        ) * math.exp(-t * 28)
        out.append(crack + wood)
    return out


def gen_cannon_boom() -> list[float]:
    rng = random.Random(104)
    n = int(SR * 0.85)
    out = []
    lp = 0.0
    for i in range(n):
        t = i / SR
        lp = 0.90 * lp + 0.10 * rng.uniform(-1, 1)
        f = 120 * math.exp(-t * 4.5) + 34
        sub = math.sin(2 * math.pi * f * t) * math.exp(-t * 3.8)
        blast = lp * math.exp(-t * 5.2) * 1.1
        out.append(math.tanh((sub * 0.9 + blast) * 1.4))
    return out


def gen_whoosh_fast() -> list[float]:
    rng = random.Random(105)
    n = int(SR * 0.28)
    out = []
    lp = 0.0
    for i in range(n):
        t = i / SR
        u = t / 0.28
        env = math.sin(math.pi * u) ** 1.3
        alpha = 0.04 + 0.32 * math.sin(math.pi * u)
        lp = (1 - alpha) * lp + alpha * rng.uniform(-1, 1)
        tone = math.sin(2 * math.pi * (240 + 620 * u) * t) * 0.12
        out.append((lp * 1.5 + tone) * env)
    return out


def gen_steam_whistle() -> list[float]:
    rng = random.Random(106)
    n = int(SR * 0.72)
    out = []
    for i in range(n):
        t = i / SR
        env = min(1.0, t / 0.04) * math.exp(-max(0.0, t - 0.38) * 6.5)
        vib = 1.0 + 0.008 * math.sin(2 * math.pi * 6.0 * t)
        chord = (
            math.sin(2 * math.pi * 587.33 * vib * t) * 0.45
            + math.sin(2 * math.pi * 739.99 * vib * t) * 0.35
            + math.sin(2 * math.pi * 880.0 * vib * t) * 0.25
        )
        hiss = rng.uniform(-1, 1) * 0.12
        out.append((chord + hiss) * env)
    return out


def gen_train_clack() -> list[float]:
    rng = random.Random(107)
    n = int(SR * 0.65)
    out = [0.0] * n
    for hit_t in (0.04, 0.16, 0.36, 0.48):
        start = int(hit_t * SR)
        for j in range(int(SR * 0.11)):
            idx = start + j
            if idx >= n:
                break
            t = j / SR
            clack = (
                math.sin(2 * math.pi * 195 * t) * 0.55
                + math.sin(2 * math.pi * 840 * t) * 0.25
                + rng.uniform(-1, 1) * 0.35
            ) * math.exp(-t * 36)
            out[idx] += clack
    return out


def gen_gunshot_ricochet() -> list[float]:
    rng = random.Random(108)
    n = int(SR * 0.56)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        crack = rng.uniform(-1, 1) * math.exp(-t * 55) * 0.95
        if t > 0.06:
            rt = t - 0.06
            freq = 2600 * math.exp(-rt * 5.0) + 420 + 220 * math.sin(2 * math.pi * 14 * rt)
            phase += 2 * math.pi * freq / SR
            zing = math.sin(phase) * math.exp(-rt * 6.5) * 0.55
        else:
            zing = 0.0
        out.append(crack + zing)
    return out


def gen_xray_beep() -> list[float]:
    n = int(SR * 0.52)
    out = []
    for i in range(n):
        t = i / SR
        pulse = 1.0 if (t < 0.11 or (0.17 < t < 0.28) or (0.34 < t < 0.48)) else 0.0
        freq = 1760.0 if t < 0.34 else 2349.32
        sig = (math.sin(2 * math.pi * freq * t) + 0.25 * math.sin(2 * math.pi * freq * 2 * t)) * pulse * 0.55
        out.append(sig)
    return out


def gen_ding() -> list[float]:
    n = int(SR * 0.45)
    out = []
    for i in range(n):
        t = i / SR
        s = (
            math.sin(2 * math.pi * 1318.5 * t) * math.exp(-t * 8.0) * 0.72
            + math.sin(2 * math.pi * 2637.0 * t) * math.exp(-t * 14.0) * 0.35
            + math.sin(2 * math.pi * 3951.0 * t) * math.exp(-t * 20.0) * 0.15
        )
        out.append(s)
    return out


def gen_vine_boom() -> list[float]:
    n = int(SR * 0.75)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        freq = 148 * math.exp(-t * 11) + 44
        phase += 2 * math.pi * freq / SR
        punch = math.sin(phase) * math.exp(-t * 3.8)
        snap = math.sin(2 * math.pi * 420 * t) * math.exp(-t * 48) * 0.4
        out.append(math.tanh((punch * 1.45 + snap) * 1.25))
    return out


def gen_explosion_big() -> list[float]:
    rng = random.Random(112)
    n = int(SR * 1.15)
    out = []
    lp = 0.0
    for i in range(n):
        t = i / SR
        noise = rng.uniform(-1, 1)
        lp = 0.88 * lp + 0.12 * noise
        sub = math.sin(2 * math.pi * (95 * math.exp(-t * 3.5) + 28) * t) * math.exp(-t * 2.6)
        roar = lp * math.exp(-t * 3.0) * 1.35
        crackle = noise * math.exp(-t * 16) * 0.7
        out.append(math.tanh((sub + roar + crackle) * 1.45))
    return out


def gen_paper_flip() -> list[float]:
    rng = random.Random(113)
    n = int(SR * 0.24)
    out = []
    prev = 0.0
    for i in range(n):
        t = i / SR
        u = t / 0.24
        x = rng.uniform(-1, 1)
        hp = x - 0.65 * prev
        prev = x
        env = math.sin(math.pi * u) * (0.65 + 0.35 * math.sin(2 * math.pi * 16 * t))
        out.append(hp * env * 0.75)
    return out


def gen_cash_rustle() -> list[float]:
    rng = random.Random(114)
    n = int(SR * 0.42)
    out = []
    prev = 0.0
    for i in range(n):
        t = i / SR
        x = rng.uniform(-1, 1)
        hp = x - 0.75 * prev
        prev = x
        flick = abs(math.sin(2 * math.pi * 9.5 * t)) ** 0.7
        env = flick * math.sin(math.pi * min(1.0, t / 0.42))
        out.append(hp * env * 0.7)
    return out


# ---------------- 2 Full 16-Bar Heist / Adventure Storytelling Loops ----------------
NOTE_HZ = {
    "C2": 65.41, "D2": 73.42, "Eb2": 77.78, "E2": 82.41, "F2": 87.31, "G2": 98.00, "Ab2": 103.83, "A2": 110.00, "Bb2": 116.54, "B2": 123.47,
    "C3": 130.81, "D3": 146.83, "Eb3": 155.56, "E3": 164.81, "F3": 174.61, "G3": 196.00, "Ab3": 207.65, "A3": 220.00, "Bb3": 233.08, "B3": 246.94,
    "C4": 261.63, "D4": 293.66, "Eb4": 311.13, "E4": 329.63, "F4": 349.23, "F#4": 369.99, "G4": 392.00, "Ab4": 415.30, "A4": 440.00, "Bb4": 466.16, "B4": 493.88,
    "C5": 523.25, "D5": 587.33, "Eb5": 622.25, "E5": 659.25, "F5": 698.46, "G5": 783.99,
}


def add_pizz(buf: list[float], start_s: float, freq: float, amp: float, decay: float, pan: float = 0.0) -> None:
    """Stereo pizzicato pluck with warm wood body harmonic."""
    s0 = int(start_s * SR)
    dur_n = int(min(0.45, 4.0 / decay) * SR)
    gl = amp * math.cos((pan + 1) * math.pi / 4)
    gr = amp * math.sin((pan + 1) * math.pi / 4)
    for j in range(dur_n):
        idx = (s0 + j) * 2
        if idx + 1 >= len(buf):
            break
        t = j / SR
        env = min(1.0, t / 0.004) * math.exp(-t * decay)
        val = (
            math.sin(2 * math.pi * freq * t) * 0.72
            + math.sin(2 * math.pi * freq * 2.0 * t) * 0.22 * math.exp(-t * 14)
            + math.sin(2 * math.pi * freq * 3.0 * t) * 0.08 * math.exp(-t * 24)
        ) * env
        buf[idx] += val * gl
        buf[idx + 1] += val * gr


def add_brush_tick(buf: list[float], start_s: float, amp: float, seed: int) -> None:
    rng = random.Random(seed)
    s0 = int(start_s * SR)
    dur_n = int(0.045 * SR)
    for j in range(dur_n):
        idx = (s0 + j) * 2
        if idx + 1 >= len(buf):
            break
        t = j / SR
        v = rng.uniform(-1, 1) * math.exp(-t * 85) * amp
        buf[idx] += v * 0.8
        buf[idx + 1] += v * 1.1


def gen_heist_pizzicato_16bar() -> list[float]:
    """16-bar sneaky minor-key heist pizzicato loop (C minor, 144 BPM, 26.67s stereo)."""
    bpm = 144.0
    beat_s = 60.0 / bpm
    total_beats = 64  # 16 bars of 4/4
    total_n = int(total_beats * beat_s * SR)
    buf = [0.0] * (total_n * 2)

    # 4 distinct 4-bar harmonic sections so it never sounds like a short repetitive jingle!
    bars_bass = [
        # Bars 1-4: Cm sneaky tiptoe
        ["C2", "G2", "Eb2", "G2"], ["C2", "G2", "Bb2", "G2"], ["Ab2", "Eb2", "F2", "G2"], ["C2", "G2", "C2", "B2"],
        # Bars 5-8: Rising tension Fm -> G7
        ["F2", "C3", "Ab2", "C3"], ["C2", "G2", "Eb2", "G2"], ["D2", "A2", "G2", "B2"], ["G2", "F2", "Eb2", "D2"],
        # Bars 9-12: Mischievous groove Ab -> Bb -> Cm
        ["Ab2", "Eb3", "Ab2", "G2"], ["Bb2", "F2", "Bb2", "D2"], ["C2", "G2", "Eb2", "G2"], ["F2", "Ab2", "G2", "B2"],
        # Bars 13-16: Build & cheeky turnaround
        ["C2", "Eb2", "F2", "G2"], ["Ab2", "G2", "F2", "Eb2"], ["D2", "F2", "G2", "B2"], ["C2", "G2", "G2", "G2"],
    ]
    bars_mel = [
        # 8th-note steps (8 per bar), None = rest
        ["C4", None, "Eb4", "G4", None, "F#4", "G4", None],
        ["C5", None, "Bb4", "G4", "Eb4", None, "D4", None],
        ["Ab4", None, "G4", "F4", None, "Eb4", "D4", "C4"],
        ["G4", None, None, "B4", "C5", None, None, None],

        ["F4", "Ab4", "C5", None, "Bb4", None, "Ab4", "G4"],
        ["G4", None, "Eb4", "C4", "D4", "Eb4", "G4", None],
        ["A4", None, "F#4", "D4", "G4", None, "B4", "D5"],
        ["G4", None, "F4", "Eb4", "D4", None, None, None],

        ["Eb4", None, "Ab4", "C5", None, "Bb4", "Ab4", None],
        ["F4", None, "Bb4", "D5", None, "C5", "Bb4", None],
        ["C5", "Bb4", "G4", "Eb4", "G4", None, "C5", None],
        ["Ab4", None, "F4", None, "G4", "B4", "D5", None],

        ["C4", "Eb4", "G4", "C5", "D5", None, "Eb5", None],
        ["C5", None, "Bb4", "Ab4", "G4", None, "F4", "Eb4"],
        ["D4", "F4", "Ab4", "G4", "B4", "D5", "F5", None],
        ["Eb5", None, "D5", "C5", "G4", None, None, None],
    ]

    for bar_i in range(16):
        bar_t = bar_i * 4 * beat_s
        for b in range(4):
            add_pizz(buf, bar_t + b * beat_s, NOTE_HZ[bars_bass[bar_i][b]], 0.36, 7.5, pan=-0.18)
            add_brush_tick(buf, bar_t + (b + 0.5) * beat_s, 0.09 if b % 2 == 0 else 0.14, bar_i * 10 + b)
        for s_i, note in enumerate(bars_mel[bar_i]):
            if note:
                add_pizz(buf, bar_t + s_i * 0.5 * beat_s, NOTE_HZ[note], 0.24, 12.0, pan=0.22 if s_i % 2 else -0.05)

    return buf


def gen_adventure_strings_16bar() -> list[float]:
    """16-bar energetic mystery/adventure pizzicato loop (D minor / F major, 152 BPM, 25.26s stereo)."""
    bpm = 152.0
    beat_s = 60.0 / bpm
    total_beats = 64
    total_n = int(total_beats * beat_s * SR)
    buf = [0.0] * (total_n * 2)

    bars_bass = [
        ["D2", "A2", "F2", "A2"], ["D2", "A2", "C3", "A2"], ["Bb2", "F2", "C3", "G2"], ["A2", "E2", "A2", "A2"],
        ["D2", "A2", "F2", "A2"], ["G2", "D3", "Bb2", "D3"], ["C3", "G2", "F2", "C3"], ["A2", "G2", "F2", "E2"],
        ["F2", "C3", "A2", "C3"], ["C3", "G2", "E2", "G2"], ["Bb2", "F2", "D2", "F2"], ["A2", "E2", "A2", "C3"],
        ["D2", "F2", "G2", "A2"], ["Bb2", "A2", "G2", "F2"], ["E2", "G2", "A2", "C3"], ["D2", "A2", "D2", "A2"],
    ]
    bars_mel = [
        ["D4", None, "F4", "A4", None, "G4", "F4", None],
        ["A4", None, "C5", "A4", "F4", None, "E4", None],
        ["Bb4", None, "A4", "G4", "C5", None, "Bb4", "G4"],
        ["A4", None, None, "E4", "A4", None, None, None],

        ["D4", "F4", "A4", "D5", None, "C5", "A4", None],
        ["Bb4", None, "D5", "Bb4", "G4", None, "D4", None],
        ["E4", "G4", "C5", None, "F4", "A4", "C5", None],
        ["A4", None, "G4", "F4", "E4", None, None, None],

        ["F4", None, "A4", "C5", "D5", None, "C5", "A4"],
        ["G4", None, "C5", "E5", None, "D5", "C5", None],
        ["D5", None, "Bb4", "F4", "G4", "A4", "Bb4", None],
        ["A4", None, "E4", "A4", "C5", None, None, None],

        ["D4", "F4", "A4", "C5", "D5", None, "F5", None],
        ["D5", None, "C5", "Bb4", "A4", None, "G4", "F4"],
        ["E4", "G4", "Bb4", "A4", "C5", "E5", "G5", None],
        ["F5", None, "E5", "D5", "A4", None, None, None],
    ]

    for bar_i in range(16):
        bar_t = bar_i * 4 * beat_s
        for b in range(4):
            add_pizz(buf, bar_t + b * beat_s, NOTE_HZ[bars_bass[bar_i][b]], 0.36, 7.2, pan=-0.16)
            add_brush_tick(buf, bar_t + (b + 0.5) * beat_s, 0.10 if b % 2 == 0 else 0.15, 200 + bar_i * 10 + b)
        for s_i, note in enumerate(bars_mel[bar_i]):
            if note:
                add_pizz(buf, bar_t + s_i * 0.5 * beat_s, NOTE_HZ[note], 0.24, 11.5, pan=0.20 if s_i % 2 else -0.06)

    return buf


def main() -> None:
    sfx_map = {
        "shovel_dig.wav": gen_shovel_dig,
        "metal_saw.wav": gen_metal_saw,
        "wood_chop.wav": gen_wood_chop,
        "cannon_boom.wav": gen_cannon_boom,
        "whoosh_fast.wav": gen_whoosh_fast,
        "steam_whistle.wav": gen_steam_whistle,
        "train_clack.wav": gen_train_clack,
        "gunshot_ricochet.wav": gen_gunshot_ricochet,
        "xray_beep.wav": gen_xray_beep,
        "ding.wav": gen_ding,
        "vine_boom.wav": gen_vine_boom,
        "explosion_big.wav": gen_explosion_big,
        "paper_flip.wav": gen_paper_flip,
        "cash_rustle.wav": gen_cash_rustle,
    }
    for name, fn in sfx_map.items():
        write_wav(SFX_DIR / name, fn(), stereo=False)

    # Remove legacy 4-note loops if present
    for legacy in ("bouncy_marimba.wav", "quirky_pizzicato.wav"):
        p = MUSIC_DIR / legacy
        if p.exists():
            p.unlink()

    write_wav(MUSIC_DIR / "heist_pizzicato.wav", gen_heist_pizzicato_16bar(), stereo=True)
    write_wav(MUSIC_DIR / "adventure_strings.wav", gen_adventure_strings_16bar(), stereo=True)

    total_kb = sum(p.stat().st_size for p in (ROOT / "public").rglob("*") if p.is_file()) / 1024
    print(f"Generated {len(sfx_map)} SFX + 2 full 16-bar music loops. public/ total = {total_kb:.1f} KB")


if __name__ == "__main__":
    main()

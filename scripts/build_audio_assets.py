#!/usr/bin/env python3
"""Generate 8 lightweight CC0 procedural comedy SFX in public/sfx/ and 2 quirky loopable comedy beds in public/music/.
All files are 48kHz 16-bit stereo WAV, total < 10 MB so Remotion bundling stays instantaneous.
"""
from __future__ import annotations

import math
import struct
import wave
from pathlib import Path
import random

SR = 48000
ROOT = Path(__file__).resolve().parent.parent
SFX_DIR = ROOT / "public" / "sfx"
MUSIC_DIR = ROOT / "public" / "music"


def write_wav_stereo(path: Path, left: list[float], right: list[float] | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    if right is None:
        right = left
    n = min(len(left), len(right))
    peak = max((max(abs(left[i]), abs(right[i])) for i in range(n)), default=1.0)
    scale = 0.88 / peak if peak > 0.88 else 1.0
    frames = bytearray(n * 4)
    for i in range(n):
        l = max(-1.0, min(1.0, left[i] * scale))
        r = max(-1.0, min(1.0, right[i] * scale))
        struct.pack_into("<hh", frames, i * 4, int(l * 32767), int(r * 32767))
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(bytes(frames))


def gen_pop() -> list[float]:
    n = int(SR * 0.14)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        freq = 240.0 + 950.0 * math.exp(-t * 38.0)
        phase += 2.0 * math.pi * freq / SR
        env = math.sin(min(1.0, t / 0.006) * math.pi * 0.5) * math.exp(-t * 32.0)
        out.append(math.sin(phase) * env * 0.9)
    return out


def gen_whoosh() -> list[float]:
    n = int(SR * 0.34)
    rng = random.Random(42)
    out = []
    lp = 0.0
    lp2 = 0.0
    for i in range(n):
        t = i / SR
        u = t / 0.34
        env = math.sin(math.pi * u) ** 1.6
        cutoff = 0.02 + 0.24 * math.sin(math.pi * u) ** 2
        w = rng.uniform(-1.0, 1.0)
        lp += cutoff * (w - lp)
        lp2 += (cutoff * 0.6) * (lp - lp2)
        tone = math.sin(2.0 * math.pi * (160 + 260 * u) * t) * 0.14
        out.append((lp - lp2 * 0.65 + tone) * env * 1.4)
    return out


def gen_ding() -> list[float]:
    n = int(SR * 0.72)
    out = []
    partials = [(1046.5, 1.0, 5.5), (2093.0, 0.45, 7.5), (3136.0, 0.22, 10.0), (4186.0, 0.1, 14.0)]
    for i in range(n):
        t = i / SR
        atk = min(1.0, t / 0.003)
        s = sum(amp * math.sin(2.0 * math.pi * f * t) * math.exp(-t * dec) for f, amp, dec in partials)
        out.append(s * atk * 0.55)
    return out


def gen_record_scratch() -> list[float]:
    n = int(SR * 0.42)
    rng = random.Random(99)
    out = []
    phase = 0.0
    for i in range(n):
        t = i / SR
        u = t / 0.42
        # Quick zip up then down like vinyl tug
        freq = 180.0 + 1350.0 * math.exp(-((u - 0.32) / 0.18) ** 2) + 420.0 * math.sin(u * 28.0)
        phase += 2.0 * math.pi * max(60.0, freq) / SR
        saw = (phase / math.pi) % 2.0 - 1.0
        grit = rng.uniform(-0.22, 0.22)
        env = math.sin(min(1.0, u / 0.06) * math.pi * 0.5) * (1.0 - max(0.0, (u - 0.72) / 0.28))
        out.append((saw * 0.65 + math.sin(phase * 1.5) * 0.35 + grit) * env * 0.75)
    return out


def gen_vine_boom() -> list[float]:
    n = int(SR * 0.95)
    rng = random.Random(7)
    out = []
    phase = 0.0
    lp = 0.0
    for i in range(n):
        t = i / SR
        freq = 36.0 + 110.0 * math.exp(-t * 16.0)
        phase += 2.0 * math.pi * freq / SR
        sub = math.tanh(math.sin(phase) * 2.2) * math.exp(-t * 3.1)
        hit_n = rng.uniform(-1.0, 1.0)
        lp += 0.18 * (hit_n - lp)
        punch = lp * math.exp(-t * 28.0) * 1.1
        atk = min(1.0, t / 0.004)
        out.append((sub * 0.85 + punch) * atk)
    return out


def gen_crickets() -> list[float]:
    n = int(SR * 1.35)
    out = [0.0] * n
    chirps = [0.08, 0.32, 0.76, 1.0]
    for c0 in chirps:
        dur = 0.16
        start = int(c0 * SR)
        count = int(dur * SR)
        for j in range(count):
            idx = start + j
            if idx >= n:
                break
            t = j / SR
            pulse = 0.5 + 0.5 * math.sin(2.0 * math.pi * 42.0 * t)
            env = math.sin(math.pi * (j / count)) * (pulse ** 2)
            carrier = math.sin(2.0 * math.pi * 4280.0 * t) + 0.45 * math.sin(2.0 * math.pi * 8560.0 * t)
            out[idx] += carrier * env * 0.38
    return out


def gen_rimshot() -> list[float]:
    # Classic ba-dum-tss (kick/snare hit -> tom -> snare -> crash)
    n = int(SR * 0.95)
    rng = random.Random(123)
    out = [0.0] * n

    def add_drum(t0: float, f0: float, f1: float, dec: float, noise_amt: float, amp: float) -> None:
        s0 = int(t0 * SR)
        ln = int(0.28 * SR)
        ph = 0.0
        for j in range(ln):
            idx = s0 + j
            if idx >= n:
                break
            t = j / SR
            f = f1 + (f0 - f1) * math.exp(-t * 26.0)
            ph += 2.0 * math.pi * f / SR
            env = math.exp(-t * dec)
            out[idx] += (math.sin(ph) * (1.0 - noise_amt) + rng.uniform(-1.0, 1.0) * noise_amt) * env * amp

    add_drum(0.02, 230.0, 125.0, 18.0, 0.45, 0.75)  # ba
    add_drum(0.19, 185.0, 88.0, 14.0, 0.25, 0.85)   # dum
    # tss (bright hi-hat / splash)
    s_tss = int(0.37 * SR)
    hp = 0.0
    prev = 0.0
    for j in range(n - s_tss):
        t = j / SR
        w = rng.uniform(-1.0, 1.0)
        hp = 0.88 * (hp + w - prev)
        prev = w
        env = min(1.0, t / 0.004) * math.exp(-t * 6.5)
        out[s_tss + j] += hp * env * 0.52
    return out


def gen_dramatic_sting() -> list[float]:
    n = int(SR * 0.9)
    out = []
    # Tense minor-second + tritone brassy swell
    freqs = [110.0, 155.56, 220.0, 233.08, 311.13]
    for i in range(n):
        t = i / SR
        atk = min(1.0, t / 0.02)
        env = atk * math.exp(-t * 2.8)
        s = 0.0
        for k, f in enumerate(freqs):
            vib = 1.0 + 0.004 * math.sin(2.0 * math.pi * 6.0 * t + k)
            w = math.sin(2.0 * math.pi * f * vib * t) + 0.35 * math.sin(4.0 * math.pi * f * vib * t)
            s += w * (0.28 / (1.0 + 0.18 * k))
        out.append(math.tanh(s * 1.4) * env * 0.75)
    return out


def midi_hz(m: int) -> float:
    return 440.0 * (2.0 ** ((m - 69) / 12.0))


def gen_music_pizzicato() -> tuple[list[float], list[float]]:
    """Loopable 8-second quirky pizzicato comedy bed (120 BPM, 16 beats)."""
    bpm = 120.0
    beat_s = 60.0 / bpm
    total_beats = 16
    n = int(SR * total_beats * beat_s)
    left = [0.0] * n
    right = [0.0] * n

    # Sneaky C-major / chromatic comedy bassline + pizzicato plucks
    bass = [48, 0, 55, 0, 48, 52, 55, 53, 50, 0, 55, 0, 43, 47, 50, 55]
    melody = [
        (0.0, 72, 0.25), (0.5, 76, 0.25), (1.0, 79, 0.25), (1.5, 76, 0.25),
        (2.0, 77, 0.25), (2.5, 76, 0.25), (3.0, 74, 0.35),
        (4.0, 72, 0.25), (4.5, 75, 0.25), (5.0, 76, 0.25), (5.5, 79, 0.25),
        (6.0, 81, 0.3), (7.0, 79, 0.4),
        (8.0, 74, 0.25), (8.5, 77, 0.25), (9.0, 81, 0.25), (9.5, 77, 0.25),
        (10.0, 76, 0.25), (10.5, 74, 0.25), (11.0, 72, 0.35),
        (12.0, 71, 0.25), (12.5, 74, 0.25), (13.0, 79, 0.25), (13.5, 74, 0.25),
        (14.0, 76, 0.25), (14.5, 74, 0.25), (15.0, 72, 0.4),
    ]

    def add_pluck(t0: float, midi: int, amp: float, dec: float, pan: float) -> None:
        f = midi_hz(midi)
        s0 = int(t0 * SR)
        ln = int(0.45 * SR)
        gl = amp * math.cos((pan + 1.0) * math.pi * 0.25)
        gr = amp * math.sin((pan + 1.0) * math.pi * 0.25)
        for j in range(ln):
            idx = (s0 + j) % n
            t = j / SR
            atk = min(1.0, t / 0.004)
            env = atk * math.exp(-t * dec)
            sig = (
                math.sin(2.0 * math.pi * f * t)
                + 0.35 * math.sin(4.0 * math.pi * f * t) * math.exp(-t * dec * 1.4)
                + 0.14 * math.sin(6.0 * math.pi * f * t) * math.exp(-t * dec * 2.0)
            ) * env
            left[idx] += sig * gl
            right[idx] += sig * gr

    for bi, note in enumerate(bass):
        if note > 0:
            add_pluck(bi * beat_s, note, 0.34, 8.5, -0.15)
    for bpos, note, _ in melody:
        add_pluck(bpos * beat_s, note, 0.24, 11.5, 0.25)

    # Light brush shaker on offbeats
    rng = random.Random(2026)
    for bi in range(total_beats):
        s0 = int((bi + 0.5) * beat_s * SR)
        ln = int(0.045 * SR)
        prev = 0.0
        for j in range(ln):
            idx = (s0 + j) % n
            t = j / SR
            w = rng.uniform(-1.0, 1.0)
            hp = w - prev
            prev = w
            env = math.exp(-t * 65.0) * 0.06
            left[idx] += hp * env
            right[idx] += hp * env

    return left, right


def gen_music_marimba() -> tuple[list[float], list[float]]:
    """Loopable 8-second bouncy marimba office/cafe comedy bed (120 BPM, 16 beats)."""
    bpm = 120.0
    beat_s = 60.0 / bpm
    total_beats = 16
    n = int(SR * total_beats * beat_s)
    left = [0.0] * n
    right = [0.0] * n

    chords = [
        (0, [53, 60, 65, 69]),
        (4, [55, 62, 67, 71]),
        (8, [52, 59, 64, 67]),
        (12, [57, 60, 64, 69]),
    ]
    arp = [0, 1, 2, 3, 2, 1, 3, 2]

    def add_bar(t0: float, midi: int, amp: float, pan: float) -> None:
        f = midi_hz(midi)
        s0 = int(t0 * SR)
        ln = int(0.35 * SR)
        gl = amp * math.cos((pan + 1.0) * math.pi * 0.25)
        gr = amp * math.sin((pan + 1.0) * math.pi * 0.25)
        for j in range(ln):
            idx = (s0 + j) % n
            t = j / SR
            atk = min(1.0, t / 0.002)
            env = atk * math.exp(-t * 10.5)
            # Marimba harmonic ratio 1 : 4
            sig = (math.sin(2.0 * math.pi * f * t) + 0.22 * math.sin(8.0 * math.pi * f * t) * math.exp(-t * 28.0)) * env
            left[idx] += sig * gl
            right[idx] += sig * gr

    for start_b, notes in chords:
        add_bar(start_b * beat_s, notes[0] - 12, 0.34, 0.0)
        add_bar((start_b + 2) * beat_s, notes[0] - 5, 0.28, 0.0)
        for step_i, deg in enumerate(arp):
            add_bar((start_b + step_i * 0.5) * beat_s, notes[deg] + 12, 0.22, -0.3 + 0.2 * deg)

    return left, right


def main() -> None:
    sfx_map = {
        "pop.wav": gen_pop(),
        "whoosh.wav": gen_whoosh(),
        "ding.wav": gen_ding(),
        "record_scratch.wav": gen_record_scratch(),
        "vine_boom.wav": gen_vine_boom(),
        "crickets.wav": gen_crickets(),
        "rimshot.wav": gen_rimshot(),
        "dramatic_sting.wav": gen_dramatic_sting(),
    }
    for name, data in sfx_map.items():
        write_wav_stereo(SFX_DIR / name, data)

    piz_l, piz_r = gen_music_pizzicato()
    write_wav_stereo(MUSIC_DIR / "quirky_pizzicato.wav", piz_l, piz_r)
    mar_l, mar_r = gen_music_marimba()
    write_wav_stereo(MUSIC_DIR / "bouncy_marimba.wav", mar_l, mar_r)

    print(f"Generated {len(sfx_map)} SFX in {SFX_DIR} and 2 music loops in {MUSIC_DIR}.")


if __name__ == "__main__":
    main()

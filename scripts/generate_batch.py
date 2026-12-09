#!/usr/bin/env python3
"""Gemini comedy scriptwriter with strict Pydantic schema parity to src/schema/episode.schema.ts
and state/history.json anti-repeat deduplication.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Literal, Optional
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from pydantic import BaseModel, Field, model_validator

ROOT = Path(__file__).resolve().parent.parent
HISTORY_PATH = ROOT / "state" / "history.json"

SetName = Literal["couch", "office", "cafe", "street"]
LightingPreset = Literal["day", "golden", "indoor_warm", "office_cool"]
SlotId = Literal["a", "b"]
CharacterId = Literal["sam", "leo", "maya", "boss"]
CameraPreset = Literal[
    "wide_establishing",
    "two_shot",
    "closeup_a",
    "closeup_b",
    "over_shoulder_a",
    "over_shoulder_b",
    "punch_in_zoom",
    "dutch_twist",
    "impact_shake",
]
Expression = Literal["neutral", "deadpan", "shocked", "smug", "angry", "laughing", "eye_roll", "panic"]
Emote = Literal[
    "idle_bob",
    "talk_bounce",
    "lean_in",
    "jump_shock",
    "facepalm",
    "shake_head",
    "slow_turn",
    "slump",
]
SfxCue = Literal[
    "pop",
    "whoosh",
    "ding",
    "record_scratch",
    "vine_boom",
    "crickets",
    "rimshot",
    "dramatic_sting",
]

SET_DEFAULT_LIGHTING: dict[SetName, LightingPreset] = {
    "office": "office_cool",
    "couch": "indoor_warm",
    "cafe": "indoor_warm",
    "street": "day",
}

CHARACTER_BIOS = {
    "sam": "Sam — deadpan, exhausted realist who sees straight through nonsense.",
    "leo": "Leo — chaotic, wildly overconfident friend who defends terrible ideas with pride.",
    "maya": "Maya — razor-sharp sarcastic bestie with dry comebacks and zero patience.",
    "boss": "Boss — delusional corporate manager who speaks in buzzwords and schedules 4:59 PM syncs.",
}

# Pre-balanced 7-day rotation across all 4 sets and varied character pairings
WEEKLY_ROTATION: list[tuple[SetName, CharacterId, CharacterId, str]] = [
    ("office", "sam", "boss", "corporate / work culture absurdity"),
    ("couch", "sam", "leo", "roommate / tech / adulthood laziness"),
    ("cafe", "maya", "leo", "dating / coffee shop / social pretension"),
    ("street", "sam", "maya", "everyday city / errands / modern life"),
    ("office", "maya", "boss", "corporate meetings / buzzwords / HR irony"),
    ("couch", "maya", "leo", "streaming / texting / friendship chaos"),
    ("street", "leo", "sam", "fitness / hustle culture / impulsive decisions"),
]


class SlotExpressions(BaseModel):
    a: Expression
    b: Expression


class SlotEmotes(BaseModel):
    a: Emote
    b: Emote


class GeneratedBeat(BaseModel):
    id: str = Field(description="Beat id like b1, b2, ..., b6")
    speaker: SlotId
    text: str = Field(description="Spoken dialogue line, max 16 words, punchy conversational English")
    camera: CameraPreset
    expressions: SlotExpressions
    emotes: SlotEmotes
    sfx: Optional[SfxCue] = None
    punch_word: Optional[str] = Field(default=None, description="Single emphasized word inside text")


class GeneratedMetadata(BaseModel):
    youtube_title: str = Field(description="Catchy YouTube Shorts title under 75 chars including #Shorts")
    youtube_description: str = Field(description="2-line comedic description + 4 relevant hashtags including #Shorts")
    youtube_tags: list[str] = Field(min_length=4, max_length=10)
    instagram_caption: str = Field(description="Relatable 1-2 line caption + 5 relevant hashtags including #reels")


class GeneratedEpisode(BaseModel):
    title: str
    premise_summary: str = Field(description="1-sentence summary of the joke premise for deduplication ledger")
    punchline_summary: str = Field(description="1-sentence summary of the final twist")
    topic_category: str
    beats: list[GeneratedBeat] = Field(min_length=5, max_length=7)
    metadata: GeneratedMetadata

    @model_validator(mode="after")
    def validate_comedy_rules(self) -> "GeneratedEpisode":
        total_words = sum(len(b.text.split()) for b in self.beats)
        if total_words < 60 or total_words > 125:
            raise ValueError(f"Total word count {total_words} outside 60..125 bounds (target 75-105)")
        for b in self.beats:
            wc = len(b.text.split())
            if wc > 20:
                raise ValueError(f"Beat {b.id} too long ({wc} words > 20)")
        final_beat = self.beats[-1]
        if final_beat.camera not in ("punch_in_zoom", "dutch_twist", "impact_shake"):
            final_beat.camera = "punch_in_zoom"
        if final_beat.sfx not in ("vine_boom", "record_scratch", "crickets", "rimshot", "dramatic_sting"):
            final_beat.sfx = "vine_boom"
        if "#shorts" not in self.metadata.youtube_title.lower() and "#shorts" not in self.metadata.youtube_description.lower():
            self.metadata.youtube_title = f"{self.metadata.youtube_title.strip()} #Shorts"
        return self


def load_recent_history(limit: int = 100) -> list[dict]:
    if not HISTORY_PATH.exists():
        return []
    try:
        data = json.loads(HISTORY_PATH.read_text(encoding="utf-8"))
        eps = data.get("episodes", [])
        return eps[-limit:]
    except Exception:
        return []


def estimate_initial_timings(gen: GeneratedEpisode, episode_id: str, set_name: SetName, char_a: CharacterId, char_b: CharacterId) -> dict:
    """Convert Gemini's generated beats into a valid episode.json with provisional timings
    (exact 30fps timings and word boundaries are overwritten by synthesize_audio.py).
    """
    fps = 30
    cursor = 8
    beats_out = []
    for idx, b in enumerate(gen.beats):
        toks = [t for t in b.text.strip().split() if t]
        # ~3.4 words/sec provisional estimate
        dur_frames = max(42, int(round((len(toks) / 3.4) * fps)))
        start_f = cursor
        end_f = start_f + dur_frames
        step = dur_frames / max(1, len(toks))
        words_out = []
        for wi, w in enumerate(toks):
            ws = int(round(start_f + wi * step))
            we = max(ws, int(round(start_f + (wi + 1) * step)) - 1)
            words_out.append({"word": w, "start_frame": ws, "end_frame": we})
        beats_out.append(
            {
                "id": f"b{idx + 1}",
                "speaker": b.speaker,
                "text": b.text.strip(),
                "start_frame": start_f,
                "end_frame": end_f,
                "camera": b.camera,
                "expressions": {"a": b.expressions.a, "b": b.expressions.b},
                "emotes": {"a": b.emotes.a, "b": b.emotes.b},
                "sfx": b.sfx,
                "punch_word": b.punch_word,
                "words": words_out,
            }
        )
        # 0.38s deadpan pause before final beat, 0.16s rapid banter otherwise
        gap = 12 if idx == len(gen.beats) - 2 else 5
        cursor = end_f + gap

    duration_frames = cursor + 12  # 0.4s hard cut after punchline
    return {
        "episode_id": episode_id,
        "title": gen.title.strip(),
        "set": set_name,
        "lighting": SET_DEFAULT_LIGHTING[set_name],
        "fps": fps,
        "duration_frames": duration_frames,
        "audio_file": "",
        "cast": [
            {"slot": "a", "character": char_a},
            {"slot": "b", "character": char_b},
        ],
        "beats": beats_out,
        "metadata": gen.metadata.model_dump(),
        "_history_meta": {
            "premise_summary": gen.premise_summary,
            "punchline_summary": gen.punchline_summary,
            "topic_category": gen.topic_category,
        },
    }


def build_prompt(
    set_name: SetName,
    char_a: CharacterId,
    char_b: CharacterId,
    theme_hint: str,
    banned_history: list[dict],
    batch_premises: list[str],
) -> str:
    history_lines = []
    for h in banned_history[-60:]:
        history_lines.append(f"- {h.get('title', '')}: {h.get('premise_summary', '')} (twist: {h.get('punchline_summary', '')})")
    for p in batch_premises:
        history_lines.append(f"- [THIS BATCH] {p}")
    banned_block = "\n".join(history_lines) if history_lines else "- (none yet)"

    return f"""Write ONE original, hilarious 32-42 second vertical animated comedy Short skit.

SETTING: `{set_name}`
CAST:
- Slot `a`: {CHARACTER_BIOS[char_a]}
- Slot `b`: {CHARACTER_BIOS[char_b]}
THEME DIRECTION: {theme_hint}

STRICT COMEDY & FORMAT RULES:
1. Total spoken dialogue across all beats MUST be **75-105 words** (6 beats ideal, 5-7 allowed).
2. **Beat 1 (0-2s)**: Instant relatable conflict, bold lie, or absurd claim. ZERO "Hey guys", ZERO "What's up", ZERO slow greetings!
3. **Beats 2-5**: Snappy escalating 2-character banter (max 12-16 words per beat). Alternate speakers cleanly (`a` and `b`).
4. **Final Beat**: Unexpected punchline twist with camera `punch_in_zoom` or `dutch_twist` and comedy SFX sting (`vine_boom`, `record_scratch`, `crickets`, or `rimshot`).
5. Vary camera angles dynamically across beats (`wide_establishing` or `two_shot` early, `closeup_a`, `closeup_b`, `over_shoulder_a`, `over_shoulder_b` mid, `dutch_twist` or `punch_in_zoom` on climax).
6. Match expressions (`neutral`, `deadpan`, `shocked`, `smug`, `angry`, `laughing`, `eye_roll`, `panic`) and emotes (`idle_bob`, `talk_bounce`, `lean_in`, `jump_shock`, `facepalm`, `shake_head`, `slow_turn`, `slump`) to every line's comedic beat.
7. Clean, advertiser-friendly, brand-safe humor (no slurs, no politics, no NSFW, no copyrighted brands/characters).
8. Include `punch_word` (1 exact word from `text`) on key beats.

BANNED PAST PREMISES & PUNCHLINES (DO NOT REPEAT OR REHASH ANY OF THESE):
{banned_block}
"""


def generate_one_gemini(
    client,
    model_name: str,
    set_name: SetName,
    char_a: CharacterId,
    char_b: CharacterId,
    theme_hint: str,
    banned_history: list[dict],
    batch_premises: list[str],
) -> GeneratedEpisode:
    from google.genai import types

    prompt = build_prompt(set_name, char_a, char_b, theme_hint, banned_history, batch_premises)
    last_err: Exception | None = None
    for attempt in range(1, 4):
        try:
            resp = client.models.generate_content(
                model=model_name,
                contents=prompt,
                config=types.GenerateContentConfig(
                    system_instruction=(
                        "You are an elite viral animated comedy Shorts writer. "
                        "Your jokes are razor-sharp, deadpan, ultra-relatable, and paced for 95%+ retention. "
                        "Return ONLY valid JSON conforming strictly to the provided schema."
                    ),
                    response_mime_type="application/json",
                    response_schema=GeneratedEpisode,
                    temperature=0.95,
                ),
            )
            raw_text = resp.text or ""
            return GeneratedEpisode.model_validate_json(raw_text)
        except Exception as e:
            last_err = e
            print(f"  [retry {attempt}/3] Validation/API error: {e}", file=sys.stderr)
    raise RuntimeError(f"Failed to generate valid episode after 3 attempts: {last_err}")


def make_mock_episode(idx: int, set_name: SetName, char_a: CharacterId, char_b: CharacterId) -> GeneratedEpisode:
    return GeneratedEpisode(
        title=f"Mock Skit #{idx + 1} in {set_name.title()}",
        premise_summary=f"Dry comedy test premise #{idx + 1} in {set_name}.",
        punchline_summary="Deadpan escalation twist.",
        topic_category="everyday absurdity",
        beats=[
            GeneratedBeat(
                id="b1",
                speaker="b",
                text="I just bought a smart toaster that connects to my calendar.",
                camera="wide_establishing",
                expressions=SlotExpressions(a="deadpan", b="smug"),
                emotes=SlotEmotes(a="slump", b="lean_in"),
                sfx="ding",
                punch_word="calendar",
            ),
            GeneratedBeat(
                id="b2",
                speaker="a",
                text="Why on earth does bread need to know your Tuesday schedule?",
                camera="closeup_a",
                expressions=SlotExpressions(a="deadpan", b="smug"),
                emotes=SlotEmotes(a="shake_head", b="idle_bob"),
                sfx=None,
                punch_word="bread",
            ),
            GeneratedBeat(
                id="b3",
                speaker="b",
                text="Efficiency! It pings me five minutes before my bagel gets emotionally ready.",
                camera="over_shoulder_b",
                expressions=SlotExpressions(a="eye_roll", b="laughing"),
                emotes=SlotEmotes(a="facepalm", b="talk_bounce"),
                sfx="pop",
                punch_word="emotionally",
            ),
            GeneratedBeat(
                id="b4",
                speaker="a",
                text="You skipped breakfast because your toaster needed a firmware update.",
                camera="two_shot",
                expressions=SlotExpressions(a="angry", b="neutral"),
                emotes=SlotEmotes(a="lean_in", b="idle_bob"),
                sfx="whoosh",
                punch_word="firmware",
            ),
            GeneratedBeat(
                id="b5",
                speaker="b",
                text="Technically it also requires a nine dollar monthly subscription for golden brown.",
                camera="dutch_twist",
                expressions=SlotExpressions(a="panic", b="smug"),
                emotes=SlotEmotes(a="jump_shock", b="talk_bounce"),
                sfx="record_scratch",
                punch_word="subscription",
            ),
            GeneratedBeat(
                id="b6",
                speaker="a",
                text="Enjoy your raw bread, Elon. I am using a fork.",
                camera="punch_in_zoom",
                expressions=SlotExpressions(a="deadpan", b="shocked"),
                emotes=SlotEmotes(a="slow_turn", b="jump_shock"),
                sfx="vine_boom",
                punch_word="fork",
            ),
        ],
        metadata=GeneratedMetadata(
            youtube_title=f"Smart Appliances Have Gone Too Far #{idx + 1} #Shorts",
            youtube_description="Why does a toaster need Wi-Fi?\n\n#Shorts #Comedy #Relatable #AnimatedShorts",
            youtube_tags=["shorts", "animated comedy", "relatable", "funny", "tech humor"],
            instagram_caption="Subscription toast is our actual future.\n\n#reels #animatedcomedy #funnyshorts #relatable #comedy",
        ),
    )


def main() -> None:
    load_dotenv(ROOT / ".env")

    parser = argparse.ArgumentParser(description="Generate a weekly batch of original comedy Shorts scripts.")
    parser.add_argument("--count", type=int, default=7, help="Number of episodes to generate (default: 7)")
    parser.add_argument("--out-dir", type=str, default="", help="Output directory (default: tmp/batch_YYYYMMDD)")
    parser.add_argument("--mock", action="store_true", help="Generate offline mock scripts without calling Gemini API")
    args = parser.parse_args()

    today_ist = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y%m%d")
    out_dir = Path(args.out_dir) if args.out_dir else ROOT / "tmp" / f"batch_{today_ist}"
    out_dir.mkdir(parents=True, exist_ok=True)

    history = load_recent_history(limit=100)
    # Offset rotation by total historical episodes so every week feels fresh
    rot_offset = len(history) % len(WEEKLY_ROTATION)

    client = None
    model_name = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    if not args.mock:
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if not api_key:
            print("ERROR: GEMINI_API_KEY is missing in .env", file=sys.stderr)
            sys.exit(1)
        from google import genai

        client = genai.Client(api_key=api_key)

    manifest_items = []
    batch_premises: list[str] = []

    for i in range(args.count):
        set_name, char_a, char_b, theme = WEEKLY_ROTATION[(rot_offset + i) % len(WEEKLY_ROTATION)]
        ep_id = f"ep_{today_ist}_{i + 1:02d}"
        print(f"[{i + 1}/{args.count}] Writing {ep_id} ({set_name}: {char_a} + {char_b})...")

        if args.mock:
            gen = make_mock_episode(i, set_name, char_a, char_b)
        else:
            gen = generate_one_gemini(client, model_name, set_name, char_a, char_b, theme, history, batch_premises)

        batch_premises.append(f"{gen.title}: {gen.premise_summary} (twist: {gen.punchline_summary})")
        ep_dict = estimate_initial_timings(gen, ep_id, set_name, char_a, char_b)

        # Keep clean episode.json without underscore keys for strict Zod parsing; store history metadata in manifest
        history_meta = ep_dict.pop("_history_meta")
        ep_path = out_dir / f"{ep_id}.json"
        ep_path.write_text(json.dumps(ep_dict, indent=2) + "\n", encoding="utf-8")

        wc = sum(len(b["text"].split()) for b in ep_dict["beats"])
        print(f"  -> \"{ep_dict['title']}\" ({len(ep_dict['beats'])} beats, {wc} words)")
        manifest_items.append(
            {
                "episode_id": ep_id,
                "json_path": str(ep_path),
                "title": ep_dict["title"],
                "set": set_name,
                "cast": [char_a, char_b],
                **history_meta,
            }
        )

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps({"generated_at": today_ist, "episodes": manifest_items}, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {len(manifest_items)} episode scripts to {out_dir}")


if __name__ == "__main__":
    main()

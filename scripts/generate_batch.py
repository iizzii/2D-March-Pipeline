#!/usr/bin/env python3
"""Gemini 5-Act Paradox Micro-Story Scriptwriter (Ricks Clips Viral Storytelling Mode).
Strict Pydantic parity with src/schema/episode.schema.ts plus automatic production guardrails:
  1. Role-Locked Cast Mapping (guards -> guard_uniform + guard_cap, inmates -> prison_jumpsuit, etc.)
  2. Camera-Motion Diversity Rule (bans consecutive identical shot_type on same target_id)
  3. Strict Speaker-Only Lip-Sync (speaker_id = None whenever voice == "narrator")
  4. 24-30 shots, 155-185 words, 4 rotated content pillars, state/history.json deduplication
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Literal, Optional, Union
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from pydantic import BaseModel, Field, model_validator

ROOT = Path(__file__).resolve().parent.parent
HISTORY_PATH = ROOT / "state" / "history.json"

WorldName = Literal[
    "underground_cutaway",
    "canyon_bridge",
    "facility_interior",
    "battlefield_outpost",
    "city_station",
    "ocean_vessel",
]
LightingPreset = Literal["day", "golden", "indoor_warm", "office_cool", "night_moon"]
OutfitId = Literal[
    "prison_jumpsuit",
    "guard_uniform",
    "rail_engineer",
    "tycoon_suit",
    "soldier_olive",
    "soldier_grey",
    "lab_coat",
    "civilian_hoodie",
]
HatId = Literal[
    "none",
    "headlamp",
    "guard_cap",
    "engineer_cap",
    "top_hat",
    "bowler",
    "steel_helmet",
    "pickelhaube",
    "sniper_wrap",
]
FacialHairId = Literal["none", "mustache", "beard"]
GlassesId = Literal["none", "round", "aviators", "robber_mask"]
VoiceRole = Literal["narrator", "character_boss", "character_skeptic", "character_guard"]
ShotType = Literal[
    "closeup_head",
    "medium_action",
    "two_shot_connected",
    "lateral_track",
    "crane_cutaway",
    "whip_pan",
    "impact_shake",
    "prop_rig",
    "bullet_cam",
]
Expression = Literal[
    "neutral", "deadpan", "shocked", "smug", "angry", "laughing", "eye_roll", "panic", "focused", "proud"
]
ActionPose = Literal[
    "idle",
    "digging",
    "sawing",
    "crawling",
    "peeking_binoculars",
    "holding_newspaper",
    "holding_mug",
    "running",
    "saluting",
    "facepalm",
    "smug_wink",
    "pointing",
    "laughing_point",
]
MouthMood = Literal["positive", "negative", "shocked"]
SfxCue = Literal[
    "shovel_dig",
    "metal_saw",
    "wood_chop",
    "cannon_boom",
    "whoosh_fast",
    "steam_whistle",
    "train_clack",
    "gunshot_ricochet",
    "xray_beep",
    "ding",
    "vine_boom",
    "explosion_big",
    "paper_flip",
    "cash_rustle",
]
GagFxType = Literal[
    "none", "anger_purple", "eye_glint", "bullet_time", "sweat_drop", "impact_sparks", "speech_wink", "decoy_prop"
]
PillarType = Literal["engineering_loophole", "historical_trick", "heist_loophole", "design_secret"]

WORLD_ANCHORS: dict[WorldName, list[str]] = {
    "underground_cutaway": [
        "surface_left", "surface_mid", "surface_right", "surface_gate",
        "tunnel_left", "tunnel_mid", "tunnel_right", "vault_front", "cutaway_center",
    ],
    "canyon_bridge": ["surface_left", "surface_mid", "surface_right", "bridge_mid", "cliff_left", "cliff_right"],
    "facility_interior": ["room_left", "room_mid", "room_right", "surface_left", "surface_mid", "surface_right"],
    "battlefield_outpost": ["surface_left", "surface_mid", "surface_right", "landmark_base", "trench_left", "trench_right"],
    "city_station": ["surface_left", "surface_mid", "surface_right", "station_mid"],
    "ocean_vessel": ["surface_left", "surface_mid", "surface_right", "deck_mid", "hull_mid"],
}

WEEKLY_ROTATION: list[tuple[WorldName, PillarType, str]] = [
    ("underground_cutaway", "heist_loophole", "A clever prison or bank underground decoy loophole"),
    ("canyon_bridge", "engineering_loophole", "A counterintuitive railway or bridge physics trick that saves lives"),
    ("battlefield_outpost", "historical_trick", "A real wartime camouflage or hollow-landmark decoy trick"),
    ("facility_interior", "design_secret", "Why a mundane vault, security scanner, or industrial device has a weird hidden flaw"),
    ("city_station", "heist_loophole", "An urban transit or ticketing loophole that outsmarts a pompous boss"),
    ("ocean_vessel", "engineering_loophole", "A strange maritime hull, ballast, or lighthouse physics trick"),
    ("underground_cutaway", "historical_trick", "An underground bunker or escape-tunnel deception from history"),
]


class WorldConfigModel(BaseModel):
    facility_mode: Literal["cellblock", "bank_vault", "war_room", "security_lane"] = "cellblock"
    underground_mode: Literal["tunnel_vault", "brick_chute", "hidden_bunker"] = "tunnel_vault"
    landmark: Literal["armored_tree", "watchtower", "statue", "crate"] = "armored_tree"
    banner_text: str = "CENTRAL TERMINAL"
    hull_cutaway: bool = True


VALID_OUTFITS = {"prison_jumpsuit", "guard_uniform", "rail_engineer", "tycoon_suit", "soldier_olive", "soldier_grey", "lab_coat", "civilian_hoodie"}
VALID_HATS = {"none", "headlamp", "guard_cap", "engineer_cap", "top_hat", "bowler", "steel_helmet", "pickelhaube", "sniper_wrap"}
VALID_FACIAL = {"none", "mustache", "beard"}
VALID_GLASSES = {"none", "round", "aviators", "robber_mask"}
VALID_EXPRS = {"neutral", "deadpan", "shocked", "smug", "angry", "laughing", "eye_roll", "panic", "focused", "proud"}
VALID_POSES = {"idle", "digging", "sawing", "crawling", "peeking_binoculars", "holding_newspaper", "holding_mug", "running", "saluting", "facepalm", "smug_wink", "pointing", "laughing_point"}
VALID_MOODS = {"positive", "negative", "shocked"}
VALID_GAGS = {"none", "anger_purple", "eye_glint", "bullet_time", "sweat_drop", "impact_sparks", "speech_wink", "decoy_prop"}
VALID_SFX = {"shovel_dig", "metal_saw", "wood_chop", "cannon_boom", "whoosh_fast", "steam_whistle", "train_clack", "gunshot_ricochet", "xray_beep", "ding", "vine_boom", "explosion_big", "paper_flip", "cash_rustle"}
VALID_SHOT_TYPES = {"closeup_head", "medium_action", "two_shot_connected", "lateral_track", "crane_cutaway", "whip_pan", "impact_shake", "prop_rig", "bullet_cam"}
VALID_LIGHTS = {"day", "golden", "indoor_warm", "office_cool", "night_moon"}
VALID_VOICES = {"narrator", "character_boss", "character_skeptic", "character_guard"}


class CastRoleModel(BaseModel):
    id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    outfit: OutfitId
    hat: HatId = "none"
    facial_hair: FacialHairId = "none"
    glasses: GlassesId = "none"
    skin: str = "#f6d4b2"
    seed: int = 11
    build: Literal["adult", "stout"] = "adult"

    @model_validator(mode="before")
    @classmethod
    def sanitize_cast(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if data.get("outfit") not in VALID_OUTFITS:
                data["outfit"] = "civilian_hoodie"
            if data.get("hat") not in VALID_HATS:
                data["hat"] = "none"
            if data.get("facial_hair") not in VALID_FACIAL:
                data["facial_hair"] = "none"
            if data.get("glasses") not in VALID_GLASSES:
                data["glasses"] = "none"
            if data.get("build") not in ("adult", "stout"):
                data["build"] = "adult"
        return data


class ActorShotStateModel(BaseModel):
    id: str = Field(min_length=1)
    anchor: str = "surface_left"
    facing: int = Field(default=1, ge=-1, le=1, description="Facing direction: -1 (left), 0 (camera), or 1 (right)")
    expression: Expression = "neutral"
    pose: ActionPose = "idle"
    mouth_mood: MouthMood = "positive"
    gag_fx: GagFxType = "none"
    count: int = Field(default=1, ge=1, le=5)
    visible: bool = True

    @model_validator(mode="before")
    @classmethod
    def sanitize_actor(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if data.get("expression") not in VALID_EXPRS:
                data["expression"] = "neutral"
            if data.get("pose") not in VALID_POSES:
                data["pose"] = "idle"
            if data.get("mouth_mood") not in VALID_MOODS:
                data["mouth_mood"] = "positive"
            if data.get("gag_fx") not in VALID_GAGS:
                data["gag_fx"] = "none"
            try:
                f = int(data.get("facing", 1))
                data["facing"] = -1 if f < 0 else (1 if f > 0 else 0)
            except Exception:
                data["facing"] = 1
            try:
                data["count"] = max(1, min(5, int(data.get("count", 1))))
            except Exception:
                data["count"] = 1
        return data


class WorldFxModel(BaseModel):
    train_move: Optional[bool] = None
    buckle_wave: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    cutaway_alpha: Optional[float] = Field(default=None, ge=0.0, le=1.0)

    @model_validator(mode="before")
    @classmethod
    def clamp_fx(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for k in ("buckle_wave", "cutaway_alpha"):
                if data.get(k) is not None:
                    try:
                        data[k] = max(0.0, min(1.0, float(data[k])))
                    except Exception:
                        data[k] = None
        return data


class RigTriggerModel(BaseModel):
    type: Literal[
        "cutaway_reveal",
        "newspaper",
        "screen_monitor",
        "time_gauge",
        "thermal_glow",
        "explosion_climax",
        "bullet_time",
    ]
    start_open: Optional[float] = None
    end_open: Optional[float] = None
    mode: Optional[str] = None
    paper_name: Optional[str] = None
    headline: Optional[str] = None
    subhead: Optional[str] = None
    illustration: Optional[Literal["prison", "vault", "bridge", "tree", "ship"]] = None
    cam_label: Optional[str] = None
    readout_label: Optional[str] = None
    silhouette: Optional[Literal["inmate", "cash_bag", "guard", "crate", "empty"]] = None
    start_month: Optional[str] = None
    end_month: Optional[str] = None
    temp_start: Optional[float] = None
    temp_end: Optional[float] = None
    show_caliper: Optional[bool] = None
    start_heat: Optional[float] = None
    end_heat: Optional[float] = None
    anchor: Optional[list[float]] = None
    intensity: Optional[float] = None
    projectile: Optional[Literal["shell", "bolt", "coin", "crate"]] = None


class GeneratedShot(BaseModel):
    id: str
    act: int = Field(ge=1, le=5)
    voice: VoiceRole = "narrator"
    speaker_id: Optional[str] = None
    text: str = Field(min_length=4, max_length=160)
    shot_type: ShotType
    target_id: str = "world_cutaway"
    secondary_target_id: Optional[str] = None
    lighting_override: Optional[LightingPreset] = None
    pause_before_reveal: bool = False
    world_fx: Optional[WorldFxModel] = None
    actors: list[ActorShotStateModel] = Field(default_factory=list)
    rig: Optional[RigTriggerModel] = None
    sfx: Optional[SfxCue] = None

    @model_validator(mode="before")
    @classmethod
    def coerce_null_strings(cls, data: Any) -> Any:
        if isinstance(data, dict):
            for k in ("sfx", "rig", "lighting_override", "speaker_id", "secondary_target_id"):
                v = data.get(k)
                if isinstance(v, str) and v.strip().lower() in ("null", "none", ""):
                    data[k] = None
            if not data.get("target_id") or (isinstance(data.get("target_id"), str) and data["target_id"].strip().lower() in ("null", "none", "")):
                data["target_id"] = "world_cutaway"
            if data.get("sfx") is not None and data.get("sfx") not in VALID_SFX:
                data["sfx"] = None
            if data.get("lighting_override") is not None and data.get("lighting_override") not in VALID_LIGHTS:
                data["lighting_override"] = None
            if data.get("shot_type") not in VALID_SHOT_TYPES:
                data["shot_type"] = "medium_action"
            if data.get("voice") not in VALID_VOICES:
                data["voice"] = "narrator"
        return data


class GeneratedMetadata(BaseModel):
    youtube_title: str = Field(min_length=8, max_length=95)
    youtube_description: str = Field(min_length=20)
    youtube_tags: list[str] = Field(min_length=3, max_length=12)
    instagram_caption: str = Field(min_length=20)


class GeneratedEpisode(BaseModel):
    title: str = Field(min_length=6, max_length=90)
    premise_summary: str = Field(min_length=10, max_length=220)
    punchline_summary: str = Field(min_length=6, max_length=180)
    pillar: PillarType
    world: WorldName
    world_config: WorldConfigModel = Field(default_factory=WorldConfigModel)
    lighting: LightingPreset = "day"
    music_track: Literal["heist_pizzicato", "adventure_strings"] = "heist_pizzicato"
    cast: list[CastRoleModel] = Field(min_length=2, max_length=5)
    shots: list[GeneratedShot] = Field(min_length=22, max_length=30)
    metadata: GeneratedMetadata

    @model_validator(mode="after")
    def enforce_production_guardrails(self) -> "GeneratedEpisode":
        # 1. Word count & opening hook ban
        total_words = sum(len(s.text.split()) for s in self.shots)
        if total_words < 140 or total_words > 225:
            raise ValueError(f"Word count {total_words} outside 140..225 target window for 55-65s pacing")
        hook_low = self.shots[0].text.strip().lower()
        for banned in ("did you know", "have you ever", "hey guys", "hello", "welcome back"):
            if hook_low.startswith(banned):
                raise ValueError(f"Shot 1 violates instant paradox hook rule (starts with '{banned}')")

        # 2. Role-Locked Cast Mapping (auto-enforce matching uniforms & hats)
        cast_by_id: dict[str, CastRoleModel] = {}
        for role in self.cast:
            sig = f"{role.id} {role.name}".lower()
            if any(k in sig for k in ("guard", "officer", "cop", "police", "security")):
                role.outfit = "guard_uniform"
                role.hat = "guard_cap"
            elif any(k in sig for k in ("inmate", "prisoner", "convict")):
                role.outfit = "prison_jumpsuit"
            elif any(k in sig for k in ("engineer", "conductor", "mechanic")):
                role.outfit = "rail_engineer"
                role.hat = "engineer_cap"
            elif any(k in sig for k in ("soldier", "sniper", "general", "captain")):
                if role.outfit not in ("soldier_olive", "soldier_grey"):
                    role.outfit = "soldier_olive"
                if role.hat == "none":
                    role.hat = "steel_helmet"
            elif any(k in sig for k in ("warden", "tycoon", "boss", "banker", "ceo")):
                role.outfit = "tycoon_suit"
            cast_by_id[role.id] = role

        valid_anchors = set(WORLD_ANCHORS[self.world])
        default_anchor = WORLD_ANCHORS[self.world][0]
        alt_types: list[ShotType] = ["medium_action", "closeup_head", "two_shot_connected", "lateral_track", "whip_pan"]

        # 3. Per-shot validation: valid actors, strict speaker-only lip-sync, camera-motion diversity
        prev_type: Optional[ShotType] = None
        prev_target: Optional[str] = None
        for idx, shot in enumerate(self.shots):
            shot.id = f"s{idx + 1:02d}"

            # Filter invalid actors and clamp invalid world anchors
            cleaned_actors: list[ActorShotStateModel] = []
            for a in shot.actors:
                if a.id not in cast_by_id:
                    continue
                if a.anchor not in valid_anchors:
                    a.anchor = default_anchor
                a.facing = -1 if a.facing < 0 else (1 if a.facing > 0 else 0)
                cleaned_actors.append(a)
            shot.actors = cleaned_actors

            # Strict Speaker-Only Lip-Sync Rule
            if shot.voice == "narrator":
                shot.speaker_id = None
            else:
                visible_ids = [a.id for a in shot.actors if a.visible]
                if not shot.speaker_id or shot.speaker_id not in visible_ids:
                    shot.speaker_id = visible_ids[0] if visible_ids else None
                    if not shot.speaker_id:
                        shot.voice = "narrator"

            # Prop rig camera consistency: NEVER use shot_type="prop_rig" unless a card rig exists!
            is_card_rig = bool(shot.rig and shot.rig.type in ("newspaper", "screen_monitor", "time_gauge"))
            if is_card_rig:
                shot.shot_type = "prop_rig"
                shot.target_id = "prop_rig"
            else:
                if shot.shot_type == "prop_rig":
                    shot.shot_type = "medium_action" if shot.actors else "crane_cutaway"
                if shot.rig and shot.rig.type == "bullet_time":
                    shot.shot_type = "bullet_cam"
                elif shot.rig and shot.rig.type == "cutaway_reveal":
                    shot.shot_type = "crane_cutaway"
                    shot.target_id = "world_cutaway"

            # Prevent character cameras from ever shooting an empty set (no actors)
            if not shot.actors and shot.shot_type in ("closeup_head", "medium_action", "two_shot_connected", "lateral_track", "whip_pan", "impact_shake"):
                if not (shot.rig and shot.rig.type == "explosion_climax"):
                    hero_id = self.cast[0].id
                    shot.actors = [ActorShotStateModel(id=hero_id, anchor=default_anchor, facing=1, expression="focused", pose="idle")]
                    shot.target_id = hero_id

            # Validate target_id exists in actors or anchors
            actor_ids = {a.id for a in shot.actors if a.visible}
            if shot.target_id not in actor_ids and shot.target_id not in valid_anchors and shot.target_id not in ("prop_rig", "world_cutaway"):
                shot.target_id = next(iter(actor_ids), "world_cutaway")
            if shot.target_id == "world_cutaway" and actor_ids and shot.shot_type in ("closeup_head", "medium_action", "whip_pan"):
                shot.target_id = next(iter(actor_ids))

            # Camera-Motion Diversity Rule: ban consecutive same shot_type on same target_id
            if prev_type is not None and shot.shot_type == prev_type and shot.target_id == prev_target and shot.shot_type not in ("prop_rig", "crane_cutaway"):
                for cand in alt_types:
                    if cand != prev_type:
                        shot.shot_type = cand
                        break

            prev_type = shot.shot_type
            prev_target = shot.target_id

        # Ensure #Shorts in YouTube title or description
        if "#shorts" not in self.metadata.youtube_title.lower() and "#shorts" not in self.metadata.youtube_description.lower():
            self.metadata.youtube_description = self.metadata.youtube_description.rstrip() + "\n\n#Shorts"
        return self


def clean_rig_dict(rig: Optional[RigTriggerModel]) -> Optional[dict]:
    """Strip irrelevant null fields so discriminated union matches src/schema/episode.schema.ts strictly."""
    if rig is None:
        return None
    t = rig.type
    if t == "cutaway_reveal":
        return {
            "type": t,
            "start_open": 0.0 if rig.start_open is None else float(rig.start_open),
            "end_open": 1.0 if rig.end_open is None else float(rig.end_open),
            "mode": rig.mode if rig.mode in ("shell_peel", "ground_slice") else "ground_slice",
        }
    if t == "newspaper":
        return {
            "type": t,
            "paper_name": rig.paper_name or "THE DAILY CHRONICLE",
            "headline": rig.headline or "BREAKING HEADLINE!",
            "subhead": rig.subhead or "EXPERTS STUNNED",
            "illustration": rig.illustration or "prison",
        }
    if t == "screen_monitor":
        return {
            "type": t,
            "mode": rig.mode if rig.mode in ("cctv", "xray") else "cctv",
            "cam_label": rig.cam_label or "CAM 04",
            "readout_label": rig.readout_label or "MATCH 99%",
            "silhouette": rig.silhouette or "inmate",
        }
    if t == "time_gauge":
        return {
            "type": t,
            "start_month": rig.start_month or "APRIL",
            "end_month": rig.end_month or "JULY",
            "temp_start": 0.25 if rig.temp_start is None else float(rig.temp_start),
            "temp_end": 0.92 if rig.temp_end is None else float(rig.temp_end),
            "show_caliper": bool(rig.show_caliper),
        }
    if t == "thermal_glow":
        return {
            "type": t,
            "start_heat": 0.1 if rig.start_heat is None else float(rig.start_heat),
            "end_heat": 1.0 if rig.end_heat is None else float(rig.end_heat),
        }
    if t == "explosion_climax":
        anch = rig.anchor if (rig.anchor and len(rig.anchor) == 3) else [0.0, 1.0, 0.0]
        return {"type": t, "anchor": [float(anch[0]), float(anch[1]), float(anch[2])], "intensity": float(rig.intensity or 1.2)}
    if t == "bullet_time":
        return {"type": t, "projectile": rig.projectile or "shell"}
    return None


def load_recent_history(limit: int = 100) -> list[dict]:
    if not HISTORY_PATH.exists():
        return []
    data = json.loads(HISTORY_PATH.read_text(encoding="utf-8"))
    return data.get("episodes", [])[-limit:]


def build_system_prompt(world: WorldName, pillar: PillarType, theme: str, history: list[dict], batch_premises: list[str]) -> str:
    banned_lines = [
        f"- {h.get('title', '')}: {h.get('premise_summary', '')} (twist: {h.get('punchline_summary', '')})"
        for h in history[-40:]
    ]
    banned_lines.extend(f"- {p}" for p in batch_premises)
    banned_block = "\n".join(banned_lines) if banned_lines else "- (None yet)"
    anchors = ", ".join(WORLD_ANCHORS[world])

    return f"""You are a viral animated micro-story director writing 55-65 second Ricks-Clips-style paradox shorts.

WORLD: {world}
VALID ANCHORS FOR THIS WORLD: {anchors}
CONTENT PILLAR: {pillar} ({theme})

STRICT 5-ACT FORMULA & PACING:
- Word count: STRICTLY 155 to 185 total words across 24 to 28 shots (avg 1.9-2.5s/shot at 175 WPM).
- Act 1 (Shots 1-2, 0-4s): Instant paradox hook mid-action (digging, sawing, welding, sneaking). NEVER open with "Did you know", "Have you ever", or greetings.
- Act 2 (Shots 3-6): Conversational bridge ("You see...", "Here's the catch...") + NewspaperPropRig or world context.
- Act 3 (Shots 7-14): Escalation, mockery, at least 1 character micro-interjection (3-7 words, voice=character_guard|character_skeptic|character_boss), at least 1 TimeGaugeRig or ScreenMonitorRig (cctv/xray).
- Act 4 (Shots 15-19): Turning point / high-stakes raid or heat test with rapid cuts + cartoon gag FX (anger_purple, eye_glint, sweat_drop).
- Act 5 (Shots 20-24+): pause_before_reveal=true -> cutaway_reveal or thermal_glow climax -> smash ending (explosion_climax or ironic payoff). ZERO outro, ZERO subscribe CTA!

MANDATORY CINEMATOGRAPHY & STAGING RULES:
1. ROLE-LOCKED CAST MAPPING: Every character mentioned in narration MUST match a cast slot with accurate outfit & hat:
   - Guards/officers -> outfit="guard_uniform", hat="guard_cap" (use actors[].count=3 or 4 when narration mentions multiple guards!)
   - Prisoners/inmates -> outfit="prison_jumpsuit"
   - Engineers -> outfit="rail_engineer", hat="engineer_cap"
   - Boss/warden/tycoon -> outfit="tycoon_suit", hat="top_hat" or "bowler"
   - Soldiers -> outfit="soldier_olive" or "soldier_grey", hat="steel_helmet" or "pickelhaube"
2. CAMERA-MOTION DIVERSITY: Alternate shot_type across consecutive shots (medium_action -> two_shot_connected -> prop_rig -> whip_pan -> lateral_track -> closeup_head -> crane_cutaway -> impact_shake). NEVER repeat the same shot_type on the same target_id back-to-back!
3. STRICT SPEAKER-ONLY LIP-SYNC: When voice=="narrator", set speaker_id=null. Only set speaker_id="<cast_id>" when voice is character_boss, character_skeptic, or character_guard!
4. MATCH POSES TO ACTION: When narration says crawling, set pose="crawling" + shot_type="lateral_track". When sprinting, set pose="running" + shot_type="lateral_track".

BANNED PREVIOUS PREMISES (NEVER REPEAT):
{banned_block}
"""


def build_json_schema_instructions() -> str:
    return """RETURN STRICT RAW JSON MATCHING THIS EXACT STRUCTURE (no markdown fences, no commentary):
{
  "title": "Short punchy title",
  "premise_summary": "1-sentence summary",
  "punchline_summary": "1-sentence twist",
  "pillar": "engineering_loophole | historical_trick | heist_loophole | design_secret",
  "world": "<assigned world>",
  "world_config": { "facility_mode": "cellblock|bank_vault|war_room|security_lane", "underground_mode": "tunnel_vault|brick_chute|hidden_bunker", "landmark": "armored_tree|watchtower|statue|crate", "banner_text": "CENTRAL TERMINAL", "hull_cutaway": true },
  "lighting": "day | golden | indoor_warm | office_cool | night_moon",
  "music_track": "heist_pizzicato | adventure_strings",
  "cast": [
    { "id": "hero", "name": "Name", "outfit": "prison_jumpsuit|guard_uniform|rail_engineer|tycoon_suit|soldier_olive|soldier_grey|lab_coat|civilian_hoodie", "hat": "none|headlamp|guard_cap|engineer_cap|top_hat|bowler|steel_helmet|pickelhaube|sniper_wrap", "facial_hair": "none|mustache|beard", "glasses": "none|round|aviators|robber_mask", "skin": "#ffe2c2", "seed": 17, "build": "adult|stout" }
  ],
  "shots": [
    {
      "id": "s01", "act": 1, "voice": "narrator|character_boss|character_skeptic|character_guard", "speaker_id": null,
      "text": "Spoken line (6-14 words)",
      "shot_type": "closeup_head|medium_action|two_shot_connected|lateral_track|crane_cutaway|whip_pan|impact_shake|prop_rig|bullet_cam",
      "target_id": "<actor id, prop_rig, or world_cutaway>", "secondary_target_id": null,
      "lighting_override": null, "pause_before_reveal": false,
      "world_fx": { "train_move": false, "buckle_wave": 0.0, "cutaway_alpha": 1.0 },
      "actors": [
        { "id": "hero", "anchor": "<valid anchor>", "facing": 1, "expression": "neutral|deadpan|shocked|smug|angry|laughing|eye_roll|panic|focused|proud", "pose": "idle|digging|sawing|crawling|peeking_binoculars|holding_newspaper|holding_mug|running|saluting|facepalm|smug_wink|pointing|laughing_point", "mouth_mood": "positive|negative|shocked", "gag_fx": "none|anger_purple|eye_glint|bullet_time|sweat_drop|impact_sparks|speech_wink|decoy_prop", "count": 1, "visible": true }
      ],
      "rig": null,
      "sfx": null (or one of: shovel_dig, metal_saw, wood_chop, cannon_boom, whoosh_fast, steam_whistle, train_clack, gunshot_ricochet, xray_beep, ding, vine_boom, explosion_big, paper_flip, cash_rustle)
    }
  ],
  "metadata": { "youtube_title": "... #Shorts", "youtube_description": "... #Shorts", "youtube_tags": ["shorts", "animated story", "plot twist"], "instagram_caption": "..." }
}
RIG EXAMPLES (optional per shot):
- {"type":"newspaper","paper_name":"THE CHRONICLE","headline":"BIG HEADLINE","subhead":"SUBHEAD","illustration":"prison|vault|bridge|tree|ship"}
- {"type":"screen_monitor","mode":"cctv|xray","cam_label":"CAM 04","readout_label":"ALERT 99%","silhouette":"inmate|cash_bag|guard|crate|empty"}
- {"type":"time_gauge","start_month":"MAY","end_month":"JULY","temp_start":0.25,"temp_end":0.95,"show_caliper":true}
- {"type":"thermal_glow","start_heat":0.1,"end_heat":1.0}
- {"type":"cutaway_reveal","start_open":0.0,"end_open":1.0,"mode":"ground_slice|shell_peel"}
- {"type":"explosion_climax","anchor":[0.0,1.0,0.0],"intensity":1.25}
- {"type":"bullet_time","projectile":"shell|bolt|coin|crate"}"""


def gemini_model_chain() -> list[str]:
    primary = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"
    chain = [primary, "gemini-3.6-flash", "gemini-3.7-flash", "gemini-3.8-flash", "gemini-3.5-flash", "gemini-3.1-flash-lite"]
    return list(dict.fromkeys(chain))


def generate_one_gemini(
    client,
    model_name: str,
    world: WorldName,
    pillar: PillarType,
    theme: str,
    history: list[dict],
    batch_premises: list[str],
) -> GeneratedEpisode:
    from google.genai import types
    import time

    sys_prompt = build_system_prompt(world, pillar, theme, history, batch_premises) + "\n\n" + build_json_schema_instructions()
    models = list(dict.fromkeys([model_name, *gemini_model_chain()]))
    last_err: Optional[Exception] = None
    extra_hint = ""
    for attempt in range(1, 6):
        cur_model = models[(attempt - 1) % len(models)]
        try:
            resp = client.models.generate_content(
                model=cur_model,
                contents=(
                    f"Generate 1 original 24-shot viral 5-Act paradox story in world='{world}' for pillar='{pillar}'. "
                    "Target 165-190 total words across 22-26 shots. Return ONLY valid JSON." + extra_hint
                ),
                config=types.GenerateContentConfig(
                    system_instruction=sys_prompt,
                    response_mime_type="application/json",
                    temperature=0.85,
                ),
            )
            return GeneratedEpisode.model_validate_json(resp.text)
        except Exception as exc:
            last_err = exc
            err_s = str(exc)
            if any(code in err_s for code in ("503", "UNAVAILABLE", "429", "RESOURCE_EXHAUSTED", "404")):
                time.sleep(1.5)
            else:
                extra_hint = f"\nFix previous validation error: {exc}"
            print(f"  [retry {attempt}/5 model={cur_model}] Gemini error: {exc}", file=sys.stderr)
    raise RuntimeError(f"Failed to generate valid episode for {world} after 5 attempts: {last_err}")


def make_mock_underground() -> GeneratedEpisode:
    """Test A: Underground heist loophole exercising prone crawling, uniformed guard squad, sharp props & full ending."""
    return GeneratedEpisode(
        title="Why This Prisoner Dug Straight Toward the Vault",
        premise_summary="Inmate digs loudly toward the prison bank vault for months to lure all 60 guards off the front gate.",
        punchline_summary="While every guard guards the vault underground, he walks calmly out the empty front gate and triggers a decoy bang.",
        pillar="heist_loophole",
        world="underground_cutaway",
        world_config=WorldConfigModel(underground_mode="tunnel_vault"),
        lighting="day",
        music_track="heist_pizzicato",
        cast=[
            CastRoleModel(id="inmate", name="Eddie", outfit="prison_jumpsuit", hat="headlamp", skin="#ffe2c2", seed=17, build="adult"),
            CastRoleModel(id="warden", name="Warden Vance", outfit="tycoon_suit", hat="top_hat", facial_hair="mustache", skin="#f3c8a2", seed=53, build="stout"),
            CastRoleModel(id="guard", name="Prison Guard", outfit="guard_uniform", hat="guard_cap", glasses="aviators", skin="#f6d4b2", seed=31, build="adult"),
        ],
        shots=[
            GeneratedShot(
                id="s01", act=1, voice="narrator", speaker_id=None,
                text="Why did this prisoner dig straight toward the warden's vault?",
                shot_type="medium_action", target_id="inmate",
                world_fx=WorldFxModel(cutaway_alpha=0.0),
                actors=[ActorShotStateModel(id="inmate", anchor="surface_left", facing=1, expression="focused", pose="digging", gag_fx="impact_sparks")],
                sfx="shovel_dig",
            ),
            GeneratedShot(
                id="s02", act=1, voice="narrator", speaker_id=None,
                text="Instead of tunneling toward freedom, he dug deeper inside.",
                shot_type="two_shot_connected", target_id="inmate", secondary_target_id="guard",
                world_fx=WorldFxModel(cutaway_alpha=0.0),
                actors=[
                    ActorShotStateModel(id="inmate", anchor="surface_left", facing=1, expression="smug", pose="digging"),
                    ActorShotStateModel(id="guard", anchor="surface_right", facing=-1, expression="deadpan", pose="holding_mug"),
                ],
                sfx="whoosh_fast",
            ),
            GeneratedShot(
                id="s03", act=2, voice="narrator", speaker_id=None,
                text="You see, Ironwood Prison bragged it was completely unbreakable.",
                shot_type="prop_rig", target_id="prop_rig",
                world_fx=WorldFxModel(cutaway_alpha=0.0),
                rig=RigTriggerModel(type="newspaper", paper_name="THE DAILY CHRONICLE", headline="ESCAPE-PROOF PRISON OPENS!", subhead="ZERO BREACHES GUARANTEED", illustration="prison"),
                sfx="paper_flip",
            ),
            GeneratedShot(
                id="s04", act=2, voice="narrator", speaker_id=None,
                text="Sixty uniformed guards locked down the front gate.",
                shot_type="two_shot_connected", target_id="warden", secondary_target_id="guard",
                world_fx=WorldFxModel(cutaway_alpha=0.0),
                actors=[
                    ActorShotStateModel(id="warden", anchor="surface_left", facing=1, expression="smug", pose="idle"),
                    ActorShotStateModel(id="guard", anchor="surface_right", facing=-1, expression="proud", pose="saluting", count=3),
                ],
            ),
            GeneratedShot(
                id="s05", act=2, voice="narrator", speaker_id=None,
                text="Right beneath the courtyard sat an armored gold vault.",
                shot_type="crane_cutaway", target_id="world_cutaway",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                actors=[ActorShotStateModel(id="inmate", anchor="tunnel_left", facing=1, expression="focused", pose="peeking_binoculars")],
                sfx="ding",
            ),
            GeneratedShot(
                id="s06", act=2, voice="narrator", speaker_id=None,
                text="Here's the catch: Eddie didn't hide his digging at all.",
                shot_type="closeup_head", target_id="inmate",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                actors=[ActorShotStateModel(id="inmate", anchor="tunnel_mid", facing=1, expression="smug", pose="sawing", gag_fx="impact_sparks")],
                sfx="metal_saw",
            ),
            GeneratedShot(
                id="s07", act=3, voice="narrator", speaker_id=None,
                text="Every night, security cameras caught him banging on steel pipes.",
                shot_type="prop_rig", target_id="prop_rig", lighting_override="night_moon",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                rig=RigTriggerModel(type="screen_monitor", mode="cctv", cam_label="CAM 04 - YARD", readout_label="MOTION", silhouette="inmate"),
                sfx="xray_beep",
            ),
            GeneratedShot(
                id="s08", act=3, voice="narrator", speaker_id=None,
                text="The warden and guards watched the feed and laughed.",
                shot_type="two_shot_connected", target_id="warden", secondary_target_id="guard",
                world_fx=WorldFxModel(cutaway_alpha=0.0),
                actors=[
                    ActorShotStateModel(id="warden", anchor="surface_left", facing=1, expression="laughing", pose="holding_mug"),
                    ActorShotStateModel(id="guard", anchor="surface_right", facing=-1, expression="laughing", pose="laughing_point"),
                ],
            ),
            GeneratedShot(
                id="s09", act=3, voice="character_guard", speaker_id="guard",
                text="He's digging straight into solid steel!",
                shot_type="whip_pan", target_id="guard", secondary_target_id="warden",
                world_fx=WorldFxModel(cutaway_alpha=0.0),
                actors=[
                    ActorShotStateModel(id="warden", anchor="surface_left", facing=1, expression="laughing", pose="idle"),
                    ActorShotStateModel(id="guard", anchor="surface_right", facing=-1, expression="laughing", pose="laughing_point", mouth_mood="positive"),
                ],
            ),
            GeneratedShot(
                id="s10", act=3, voice="narrator", speaker_id=None,
                text="Meanwhile, Eddie crawled deeper through the dirt every night.",
                shot_type="lateral_track", target_id="inmate", lighting_override="night_moon",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                actors=[ActorShotStateModel(id="inmate", anchor="tunnel_left", facing=1, expression="focused", pose="crawling", gag_fx="sweat_drop")],
                sfx="shovel_dig",
            ),
            GeneratedShot(
                id="s11", act=3, voice="narrator", speaker_id=None,
                text="Weeks flipped into months as the tunnel crept closer.",
                shot_type="prop_rig", target_id="prop_rig",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                rig=RigTriggerModel(type="time_gauge", start_month="MAY", end_month="JULY", temp_start=0.25, temp_end=0.92, show_caliper=True),
                sfx="paper_flip",
            ),
            GeneratedShot(
                id="s12", act=3, voice="narrator", speaker_id=None,
                text="He torched the vault frame until alarms screamed red hot.",
                shot_type="medium_action", target_id="inmate", lighting_override="night_moon",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                actors=[ActorShotStateModel(id="inmate", anchor="tunnel_right", facing=1, expression="smug", pose="sawing", gag_fx="impact_sparks")],
                rig=RigTriggerModel(type="thermal_glow", start_heat=0.15, end_heat=1.0),
                sfx="metal_saw",
            ),
            GeneratedShot(
                id="s13", act=3, voice="narrator", speaker_id=None,
                text="That's when the warden turned purple with pure panic.",
                shot_type="closeup_head", target_id="warden",
                world_fx=WorldFxModel(cutaway_alpha=0.0),
                actors=[ActorShotStateModel(id="warden", anchor="surface_mid", facing=1, expression="angry", pose="pointing", gag_fx="anger_purple")],
                sfx="vine_boom",
            ),
            GeneratedShot(
                id="s14", act=4, voice="character_boss", speaker_id="warden",
                text="Pull every guard off the gate! Protect the vault!",
                shot_type="impact_shake", target_id="warden",
                world_fx=WorldFxModel(cutaway_alpha=0.0),
                actors=[
                    ActorShotStateModel(id="warden", anchor="surface_left", facing=1, expression="angry", pose="pointing", mouth_mood="negative", gag_fx="anger_purple"),
                    ActorShotStateModel(id="guard", anchor="surface_right", facing=-1, expression="panic", pose="running", count=3),
                ],
                sfx="whoosh_fast",
            ),
            GeneratedShot(
                id="s15", act=4, voice="narrator", speaker_id=None,
                text="All sixty uniformed guards sprinted underground to the vault.",
                shot_type="lateral_track", target_id="guard",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                actors=[ActorShotStateModel(id="guard", anchor="tunnel_left", facing=1, expression="panic", pose="running", count=4)],
                sfx="whoosh_fast",
            ),
            GeneratedShot(
                id="s16", act=4, voice="narrator", speaker_id=None,
                text="The warden huddled outside the vault, sweating bullets.",
                shot_type="closeup_head", target_id="warden",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                actors=[
                    ActorShotStateModel(id="warden", anchor="tunnel_right", facing=-1, expression="panic", pose="facepalm", gag_fx="sweat_drop"),
                    ActorShotStateModel(id="guard", anchor="tunnel_mid", facing=1, expression="focused", pose="idle", count=2),
                ],
            ),
            GeneratedShot(
                id="s17", act=4, voice="narrator", speaker_id=None,
                text="Not one guard remained upstairs at the exit.",
                shot_type="medium_action", target_id="inmate",
                world_fx=WorldFxModel(cutaway_alpha=0.0),
                actors=[ActorShotStateModel(id="inmate", anchor="surface_left", facing=1, expression="smug", pose="smug_wink", gag_fx="eye_glint")],
                sfx="ding",
            ),
            GeneratedShot(
                id="s18", act=4, voice="narrator", speaker_id=None,
                text="At midnight, the tunnel suddenly went dead silent.",
                shot_type="two_shot_connected", target_id="guard", secondary_target_id="warden", lighting_override="night_moon",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                actors=[
                    ActorShotStateModel(id="guard", anchor="tunnel_mid", facing=1, expression="shocked", pose="peeking_binoculars", count=2),
                    ActorShotStateModel(id="warden", anchor="tunnel_right", facing=-1, expression="shocked", pose="idle"),
                ],
            ),
            GeneratedShot(
                id="s19", act=5, voice="narrator", speaker_id=None,
                text="Wait... why was the entire tunnel completely empty?",
                shot_type="crane_cutaway", target_id="world_cutaway", pause_before_reveal=True,
                rig=RigTriggerModel(type="cutaway_reveal", start_open=0.0, end_open=1.0, mode="ground_slice"),
                actors=[
                    ActorShotStateModel(id="warden", anchor="tunnel_right", facing=-1, expression="shocked", pose="idle", gag_fx="sweat_drop"),
                    ActorShotStateModel(id="guard", anchor="tunnel_mid", facing=1, expression="shocked", pose="idle", count=2),
                ],
                sfx="vine_boom",
            ),
            GeneratedShot(
                id="s20", act=5, voice="narrator", speaker_id=None,
                text="Because Eddie never wanted the gold inside the vault!",
                shot_type="lateral_track", target_id="inmate", lighting_override="golden",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                actors=[ActorShotStateModel(id="inmate", anchor="surface_mid", facing=1, expression="smug", pose="running", gag_fx="speech_wink")],
                sfx="whoosh_fast",
            ),
            GeneratedShot(
                id="s21", act=5, voice="narrator", speaker_id=None,
                text="The loud tunnel was a decoy to empty the gate.",
                shot_type="prop_rig", target_id="prop_rig", lighting_override="golden",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                rig=RigTriggerModel(type="screen_monitor", mode="xray", cam_label="FRONT GATE", readout_label="INMATE 99%", silhouette="inmate"),
                sfx="xray_beep",
            ),
            GeneratedShot(
                id="s22", act=5, voice="narrator", speaker_id=None,
                text="While sixty guards stared at steel, Eddie strolled out the front door.",
                shot_type="medium_action", target_id="inmate", lighting_override="golden",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                actors=[ActorShotStateModel(id="inmate", anchor="surface_gate", facing=1, expression="laughing", pose="smug_wink", gag_fx="speech_wink")],
                sfx="cash_rustle",
            ),
            GeneratedShot(
                id="s23", act=5, voice="narrator", speaker_id=None,
                text="Leaving the warden one loud surprise inside the tunnel.",
                shot_type="impact_shake", target_id="warden", lighting_override="golden",
                world_fx=WorldFxModel(cutaway_alpha=1.0),
                actors=[
                    ActorShotStateModel(id="warden", anchor="tunnel_right", facing=-1, expression="panic", pose="facepalm"),
                    ActorShotStateModel(id="guard", anchor="tunnel_left", facing=1, expression="panic", pose="idle", count=2),
                ],
                rig=RigTriggerModel(type="explosion_climax", anchor=[0.1, -3.1, -0.4], intensity=1.25),
                sfx="explosion_big",
            ),
        ],
        metadata=GeneratedMetadata(
            youtube_title="Why This Prisoner Dug Straight Toward the Vault #Shorts",
            youtube_description="He dug toward the vault for six months on purpose. Watch the ending.\n\n#Shorts #AnimatedStories #PlotTwist #Heist",
            youtube_tags=["shorts", "animated story", "plot twist", "prison escape", "genius loophole"],
            instagram_caption="He dug in the WRONG direction on purpose. Watch till the end.\n\n#reels #animatedshorts #plottwist #storytime #genius",
        ),
    )


def make_mock_canyon_bridge() -> GeneratedEpisode:
    """Test B: Canyon bridge engineering physics loophole exercising crane_cutaway, lateral_track, TimeGaugeRig & rail buckling."""
    return GeneratedEpisode(
        title="Why Train Engineers Leave Gaps in Steel Rails",
        premise_summary="A rival railroad tycoon mocks an engineer for leaving tiny gaps in bridge rails and welds his own tracks completely solid.",
        punchline_summary="When July heat hits 110 degrees, the seamless rails expand and buckle into a giant snake right before the tycoon's express arrives.",
        pillar="engineering_loophole",
        world="canyon_bridge",
        world_config=WorldConfigModel(),
        lighting="day",
        music_track="adventure_strings",
        cast=[
            CastRoleModel(id="engineer", name="Chief Engineer", outfit="rail_engineer", hat="engineer_cap", facial_hair="mustache", skin="#f6d4b2", seed=21, build="adult"),
            CastRoleModel(id="tycoon", name="Baron Sterling", outfit="tycoon_suit", hat="top_hat", facial_hair="beard", skin="#f3c8a2", seed=45, build="stout"),
            CastRoleModel(id="inspector", name="Safety Inspector", outfit="lab_coat", hat="bowler", glasses="round", skin="#ffe2c2", seed=63, build="adult"),
        ],
        shots=[
            GeneratedShot(
                id="s01", act=1, voice="narrator", speaker_id=None,
                text="Why did this engineer saw gaps into brand-new bridge rails?",
                shot_type="medium_action", target_id="engineer",
                actors=[ActorShotStateModel(id="engineer", anchor="surface_left", facing=1, expression="focused", pose="sawing", gag_fx="impact_sparks")],
                sfx="metal_saw",
            ),
            GeneratedShot(
                id="s02", act=1, voice="narrator", speaker_id=None,
                text="Every single rail over this canyon stopped a half-inch short.",
                shot_type="crane_cutaway", target_id="world_cutaway",
                actors=[ActorShotStateModel(id="engineer", anchor="bridge_mid", facing=1, expression="focused", pose="idle")],
                sfx="whoosh_fast",
            ),
            GeneratedShot(
                id="s03", act=2, voice="narrator", speaker_id=None,
                text="You see, the railroad tycoon wanted the smoothest canyon line ever.",
                shot_type="prop_rig", target_id="prop_rig",
                rig=RigTriggerModel(type="newspaper", paper_name="CANYON EXPRESS", headline="FASTEST BRIDGE LINE OPENS!", subhead="ZERO BUMPS PROMISED", illustration="bridge"),
                sfx="paper_flip",
            ),
            GeneratedShot(
                id="s04", act=2, voice="narrator", speaker_id=None,
                text="Every locomotive rolling over those gaps went clack-clack.",
                shot_type="lateral_track", target_id="bridge_mid",
                world_fx=WorldFxModel(train_move=True),
                actors=[ActorShotStateModel(id="engineer", anchor="surface_left", facing=1, expression="proud", pose="idle")],
                sfx="train_clack",
            ),
            GeneratedShot(
                id="s05", act=2, voice="narrator", speaker_id=None,
                text="Baron Sterling inspected the canyon trestle and lost his mind.",
                shot_type="two_shot_connected", target_id="tycoon", secondary_target_id="engineer",
                actors=[
                    ActorShotStateModel(id="tycoon", anchor="surface_left", facing=1, expression="angry", pose="pointing"),
                    ActorShotStateModel(id="engineer", anchor="surface_right", facing=-1, expression="deadpan", pose="idle"),
                ],
                sfx="vine_boom",
            ),
            GeneratedShot(
                id="s06", act=2, voice="character_boss", speaker_id="tycoon",
                text="Sloppy gaps! Weld my rails completely seamless!",
                shot_type="whip_pan", target_id="tycoon", secondary_target_id="engineer",
                actors=[
                    ActorShotStateModel(id="tycoon", anchor="surface_left", facing=1, expression="angry", pose="pointing", mouth_mood="negative", gag_fx="anger_purple"),
                    ActorShotStateModel(id="engineer", anchor="surface_right", facing=-1, expression="deadpan", pose="idle"),
                ],
            ),
            GeneratedShot(
                id="s07", act=3, voice="narrator", speaker_id=None,
                text="The engineer warned him that steel isn't as rigid as it looks.",
                shot_type="closeup_head", target_id="engineer",
                actors=[ActorShotStateModel(id="engineer", anchor="surface_right", facing=-1, expression="focused", pose="pointing")],
            ),
            GeneratedShot(
                id="s08", act=3, voice="narrator", speaker_id=None,
                text="Sterling fired him and welded every joint completely solid.",
                shot_type="two_shot_connected", target_id="tycoon", secondary_target_id="inspector",
                actors=[
                    ActorShotStateModel(id="tycoon", anchor="surface_left", facing=1, expression="laughing", pose="laughing_point"),
                    ActorShotStateModel(id="inspector", anchor="surface_right", facing=-1, expression="smug", pose="holding_mug"),
                ],
                sfx="ding",
            ),
            GeneratedShot(
                id="s09", act=3, voice="character_skeptic", speaker_id="inspector",
                text="Smooth as glass! That guy was clueless!",
                shot_type="closeup_head", target_id="inspector",
                actors=[ActorShotStateModel(id="inspector", anchor="surface_right", facing=-1, expression="laughing", pose="laughing_point", mouth_mood="positive")],
            ),
            GeneratedShot(
                id="s10", act=3, voice="narrator", speaker_id=None,
                text="In cool spring air, Sterling's welded express glided silently.",
                shot_type="lateral_track", target_id="bridge_mid",
                world_fx=WorldFxModel(train_move=True),
                actors=[ActorShotStateModel(id="tycoon", anchor="surface_right", facing=-1, expression="proud", pose="smug_wink")],
                sfx="steam_whistle",
            ),
            GeneratedShot(
                id="s11", act=3, voice="narrator", speaker_id=None,
                text="He thought he'd outsmarted a century of bridge engineering.",
                shot_type="medium_action", target_id="tycoon",
                actors=[ActorShotStateModel(id="tycoon", anchor="surface_mid", facing=1, expression="smug", pose="holding_newspaper")],
                sfx="paper_flip",
            ),
            GeneratedShot(
                id="s12", act=3, voice="narrator", speaker_id=None,
                text="Then April rolled into a brutal July canyon heatwave.",
                shot_type="prop_rig", target_id="prop_rig", lighting_override="golden",
                rig=RigTriggerModel(type="time_gauge", start_month="APRIL", end_month="JULY", temp_start=0.22, temp_end=0.98, show_caliper=True),
                sfx="paper_flip",
            ),
            GeneratedShot(
                id="s13", act=4, voice="narrator", speaker_id=None,
                text="Under blazing sun, the steel rails baked past 130 degrees.",
                shot_type="crane_cutaway", target_id="world_cutaway", lighting_override="golden",
                rig=RigTriggerModel(type="thermal_glow", start_heat=0.1, end_heat=0.95),
                actors=[ActorShotStateModel(id="inspector", anchor="surface_right", facing=-1, expression="shocked", pose="peeking_binoculars")],
                sfx="whoosh_fast",
            ),
            GeneratedShot(
                id="s14", act=4, voice="narrator", speaker_id=None,
                text="Every meter of steel expanded with tons of trapped force.",
                shot_type="medium_action", target_id="inspector", lighting_override="golden",
                rig=RigTriggerModel(type="thermal_glow", start_heat=0.75, end_heat=1.0),
                actors=[ActorShotStateModel(id="inspector", anchor="surface_mid", facing=1, expression="panic", pose="facepalm", gag_fx="sweat_drop")],
                sfx="metal_saw",
            ),
            GeneratedShot(
                id="s15", act=4, voice="narrator", speaker_id=None,
                text="On the engineer's track, tiny gaps absorbed every millimeter safely.",
                shot_type="closeup_head", target_id="engineer", lighting_override="golden",
                actors=[ActorShotStateModel(id="engineer", anchor="surface_left", facing=1, expression="smug", pose="smug_wink", gag_fx="eye_glint")],
                sfx="ding",
            ),
            GeneratedShot(
                id="s16", act=4, voice="narrator", speaker_id=None,
                text="But Baron Sterling's seamless bridge had nowhere left to grow.",
                shot_type="two_shot_connected", target_id="tycoon", secondary_target_id="inspector", lighting_override="golden",
                actors=[
                    ActorShotStateModel(id="tycoon", anchor="surface_left", facing=1, expression="shocked", pose="idle", gag_fx="sweat_drop"),
                    ActorShotStateModel(id="inspector", anchor="surface_right", facing=-1, expression="panic", pose="pointing"),
                ],
            ),
            GeneratedShot(
                id="s17", act=4, voice="narrator", speaker_id=None,
                text="Deep inside the bolts, thermal pressure spiked past the breaking point.",
                shot_type="prop_rig", target_id="prop_rig", lighting_override="golden",
                rig=RigTriggerModel(type="screen_monitor", mode="xray", cam_label="TRACK SENSOR", readout_label="STRESS 99%", silhouette="crate"),
                sfx="xray_beep",
            ),
            GeneratedShot(
                id="s18", act=4, voice="narrator", speaker_id=None,
                text="And Sterling's express train was already roaring onto the bridge!",
                shot_type="lateral_track", target_id="bridge_mid", lighting_override="golden",
                world_fx=WorldFxModel(train_move=True, buckle_wave=0.25),
                actors=[ActorShotStateModel(id="tycoon", anchor="surface_right", facing=-1, expression="panic", pose="running")],
                sfx="steam_whistle",
            ),
            GeneratedShot(
                id="s19", act=5, voice="narrator", speaker_id=None,
                text="With zero expansion space left, physics took over instantly.",
                shot_type="crane_cutaway", target_id="world_cutaway", lighting_override="golden", pause_before_reveal=True,
                world_fx=WorldFxModel(buckle_wave=0.95),
                rig=RigTriggerModel(type="thermal_glow", start_heat=0.85, end_heat=1.0),
                actors=[ActorShotStateModel(id="tycoon", anchor="surface_right", facing=-1, expression="panic", pose="facepalm")],
                sfx="vine_boom",
            ),
            GeneratedShot(
                id="s20", act=5, voice="narrator", speaker_id=None,
                text="The welded steel snapped sideways into a giant zig-zag wave!",
                shot_type="medium_action", target_id="tycoon", lighting_override="golden",
                world_fx=WorldFxModel(buckle_wave=1.0),
                actors=[ActorShotStateModel(id="tycoon", anchor="surface_mid", facing=1, expression="angry", pose="facepalm", gag_fx="anger_purple")],
                sfx="cannon_boom",
            ),
            GeneratedShot(
                id="s21", act=5, voice="narrator", speaker_id=None,
                text="That's why engineers build tiny breathing gaps into every bridge.",
                shot_type="two_shot_connected", target_id="engineer", secondary_target_id="tycoon", lighting_override="golden",
                world_fx=WorldFxModel(buckle_wave=0.8),
                actors=[
                    ActorShotStateModel(id="engineer", anchor="surface_left", facing=1, expression="proud", pose="smug_wink", gag_fx="speech_wink"),
                    ActorShotStateModel(id="tycoon", anchor="surface_right", facing=-1, expression="shocked", pose="facepalm"),
                ],
                sfx="ding",
            ),
            GeneratedShot(
                id="s22", act=5, voice="narrator", speaker_id=None,
                text="Because a track with flaws is the only one that survives summer!",
                shot_type="impact_shake", target_id="tycoon", lighting_override="golden",
                world_fx=WorldFxModel(buckle_wave=1.0),
                actors=[ActorShotStateModel(id="tycoon", anchor="surface_mid", facing=1, expression="panic", pose="idle")],
                rig=RigTriggerModel(type="explosion_climax", anchor=[0.0, 0.9, 0.0], intensity=1.25),
                sfx="explosion_big",
            ),
        ],
        metadata=GeneratedMetadata(
            youtube_title="Why Train Engineers Leave Gaps in Steel Rails #Shorts",
            youtube_description="A billionaire welded his bridge tracks smooth—until July heat hit.\n\n#Shorts #Engineering #Physics #AnimatedStories",
            youtube_tags=["shorts", "engineering", "physics", "railroad", "animated story"],
            instagram_caption="Never remove a gap an engineer put there on purpose.\n\n#reels #engineering #physics #animatedshorts #storytime",
        ),
    )


def build_episode_json(gen: GeneratedEpisode, ep_id: str) -> dict:
    fps = 30
    cursor = 2
    shots_out = []
    for s in gen.shots:
        wcount = max(3, len(s.text.split()))
        dur_f = max(36, int(round((wcount / 2.85) * fps)))
        start_f = cursor
        end_f = start_f + dur_f
        cursor = end_f + 3
        d = {
            "id": s.id,
            "act": s.act,
            "voice": s.voice,
            "speaker_id": s.speaker_id,
            "text": s.text,
            "start_frame": start_f,
            "end_frame": end_f,
            "shot_type": s.shot_type,
            "target_id": s.target_id,
            "secondary_target_id": s.secondary_target_id,
            "pause_before_reveal": s.pause_before_reveal,
            "actors": [a.model_dump() for a in s.actors],
            "sfx": s.sfx,
            "words": [],
        }
        if s.lighting_override:
            d["lighting_override"] = s.lighting_override
        if s.world_fx:
            wf = {k: v for k, v in s.world_fx.model_dump().items() if v is not None}
            if wf:
                d["world_fx"] = wf
        rig_clean = clean_rig_dict(s.rig)
        if rig_clean:
            d["rig"] = rig_clean
        shots_out.append(d)

    return {
        "episode_id": ep_id,
        "title": gen.title,
        "pillar": gen.pillar,
        "world": gen.world,
        "world_config": gen.world_config.model_dump(),
        "lighting": gen.lighting,
        "fps": fps,
        "duration_frames": cursor + 20,
        "audio_file": "",
        "music_track": gen.music_track,
        "cast": [c.model_dump() for c in gen.cast],
        "shots": shots_out,
        "metadata": gen.metadata.model_dump(),
        "_history_meta": {
            "premise_summary": gen.premise_summary,
            "punchline_summary": gen.punchline_summary,
            "topic_category": gen.pillar,
        },
    }


def main() -> None:
    load_dotenv(ROOT / ".env")
    parser = argparse.ArgumentParser(description="Generate viral 5-Act Paradox Shorts scripts with Pydantic guardrails.")
    parser.add_argument("--count", type=int, default=7, help="Number of episodes to generate (default: 7)")
    parser.add_argument("--out-dir", type=str, default="", help="Output directory (default: tmp/batch_YYYYMMDD)")
    parser.add_argument("--worlds", nargs="*", default=[], help="Optional explicit world list override")
    parser.add_argument("--mock", action="store_true", help="Generate offline validated episodes without calling Gemini API")
    args = parser.parse_args()

    today_ist = datetime.now(ZoneInfo("Asia/Kolkata")).strftime("%Y%m%d")
    out_dir = Path(args.out_dir) if args.out_dir else ROOT / "tmp" / f"batch_{today_ist}"
    out_dir.mkdir(parents=True, exist_ok=True)

    history = load_recent_history(limit=100)
    rot_offset = len(history) % len(WEEKLY_ROTATION)

    client = None
    model_name = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    if not args.mock:
        api_key = os.getenv("GEMINI_API_KEY", "").strip()
        if not api_key:
            print("ERROR: GEMINI_API_KEY is missing in .env (pass --mock for offline validated generation)", file=sys.stderr)
            sys.exit(1)
        from google import genai

        client = genai.Client(api_key=api_key)

    manifest_items = []
    batch_premises: list[str] = []

    for i in range(args.count):
        if args.worlds and i < len(args.worlds):
            world = args.worlds[i]
            pillar = "engineering_loophole" if world == "canyon_bridge" else "heist_loophole"
            theme = f"Original viral paradox story in {world}"
        else:
            world, pillar, theme = WEEKLY_ROTATION[(rot_offset + i) % len(WEEKLY_ROTATION)]

        ep_id = f"ep_{today_ist}_{i + 1:02d}"
        print(f"[{i + 1}/{args.count}] Generating {ep_id} (world={world}, pillar={pillar})...")

        if args.mock:
            gen = make_mock_canyon_bridge() if world == "canyon_bridge" else make_mock_underground()
        else:
            gen = generate_one_gemini(client, model_name, world, pillar, theme, history, batch_premises)

        batch_premises.append(f"{gen.title}: {gen.premise_summary} (twist: {gen.punchline_summary})")
        ep_dict = build_episode_json(gen, ep_id)
        history_meta = ep_dict.pop("_history_meta")

        ep_path = out_dir / f"{ep_id}.json"
        ep_path.write_text(json.dumps(ep_dict, indent=2) + "\n", encoding="utf-8")
        wc = sum(len(s["text"].split()) for s in ep_dict["shots"])
        print(f"  -> \"{ep_dict['title']}\" ({len(ep_dict['shots'])} shots, {wc} words, world={ep_dict['world']})")

        manifest_items.append(
            {
                "episode_id": ep_id,
                "json_path": str(ep_path),
                "title": ep_dict["title"],
                "world": ep_dict["world"],
                "cast": [c["id"] for c in ep_dict["cast"]],
                **history_meta,
            }
        )

    manifest_path = out_dir / "manifest.json"
    manifest_path.write_text(json.dumps({"generated_at": today_ist, "episodes": manifest_items}, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {len(manifest_items)} validated episode scripts to {out_dir}")


if __name__ == "__main__":
    main()

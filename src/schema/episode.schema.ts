import { z } from "zod";

export const WorldNameSchema = z.enum([
  "underground_cutaway",
  "canyon_bridge",
  "facility_interior",
  "battlefield_outpost",
  "city_station",
  "ocean_vessel",
]);
export type WorldName = z.infer<typeof WorldNameSchema>;

export const LightingPresetSchema = z.enum(["day", "golden", "indoor_warm", "office_cool", "night_moon"]);
export type LightingPreset = z.infer<typeof LightingPresetSchema>;

export const OutfitSchema = z.enum([
  "prison_jumpsuit",
  "guard_uniform",
  "rail_engineer",
  "tycoon_suit",
  "soldier_olive",
  "soldier_grey",
  "lab_coat",
  "civilian_hoodie",
]);
export type OutfitId = z.infer<typeof OutfitSchema>;

export const HatSchema = z.enum([
  "none",
  "headlamp",
  "guard_cap",
  "engineer_cap",
  "top_hat",
  "bowler",
  "steel_helmet",
  "pickelhaube",
  "sniper_wrap",
]);
export type HatId = z.infer<typeof HatSchema>;

export const FacialHairSchema = z.enum(["none", "mustache", "beard"]);
export type FacialHairId = z.infer<typeof FacialHairSchema>;

export const GlassesSchema = z.enum(["none", "round", "aviators", "robber_mask"]);
export type GlassesId = z.infer<typeof GlassesSchema>;

export const VoiceRoleSchema = z.enum([
  "narrator",
  "character_boss",
  "character_skeptic",
  "character_guard",
]);
export type VoiceRole = z.infer<typeof VoiceRoleSchema>;

/** Subject-locked dynamic camera presets (Ricks Clips Cinematography) */
export const ShotTypeSchema = z.enum([
  "closeup_head",
  "medium_action",
  "two_shot_connected",
  "lateral_track",
  "crane_cutaway",
  "whip_pan",
  "impact_shake",
  "prop_rig",
  "bullet_cam",
]);
export type ShotType = z.infer<typeof ShotTypeSchema>;

export const ExpressionSchema = z.enum([
  "neutral",
  "deadpan",
  "shocked",
  "smug",
  "angry",
  "laughing",
  "eye_roll",
  "panic",
  "focused",
  "proud",
]);
export type Expression = z.infer<typeof ExpressionSchema>;

export const ActionPoseSchema = z.enum([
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
]);
export type ActionPose = z.infer<typeof ActionPoseSchema>;

export const MouthMoodSchema = z.enum(["positive", "negative", "shocked"]);
export type MouthMood = z.infer<typeof MouthMoodSchema>;

export const SfxCueSchema = z.enum([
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
]);
export type SfxCue = z.infer<typeof SfxCueSchema>;

export const GagFxTypeSchema = z.enum([
  "none",
  "anger_purple",
  "eye_glint",
  "bullet_time",
  "sweat_drop",
  "impact_sparks",
  "speech_wink",
  "decoy_prop",
]);
export type GagFxType = z.infer<typeof GagFxTypeSchema>;

export const WorldConfigSchema = z
  .object({
    facility_mode: z.enum(["cellblock", "bank_vault", "war_room", "security_lane"]).default("cellblock"),
    underground_mode: z.enum(["tunnel_vault", "brick_chute", "hidden_bunker"]).default("tunnel_vault"),
    landmark: z.enum(["armored_tree", "watchtower", "statue", "crate"]).default("armored_tree"),
    banner_text: z.string().default("CENTRAL TERMINAL"),
    hull_cutaway: z.boolean().default(true),
  })
  .default({});
export type WorldConfig = z.infer<typeof WorldConfigSchema>;

export const CastRoleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  outfit: OutfitSchema,
  hat: HatSchema.default("none"),
  facial_hair: FacialHairSchema.default("none"),
  glasses: GlassesSchema.default("none"),
  skin: z.string().default("#f6d4b2"),
  seed: z.number().int().default(11),
  build: z.enum(["adult", "stout"]).default("adult"),
});
export type CastRole = z.infer<typeof CastRoleSchema>;

export const ActorShotStateSchema = z.object({
  id: z.string().min(1),
  anchor: z.union([z.string(), z.tuple([z.number(), z.number(), z.number()])]).default("surface_left"),
  facing: z.union([z.literal(-1), z.literal(0), z.literal(1)]).default(1),
  expression: ExpressionSchema.default("neutral"),
  pose: ActionPoseSchema.default("idle"),
  mouth_mood: MouthMoodSchema.default("positive"),
  gag_fx: GagFxTypeSchema.default("none"),
  /** Spawn 1..5 synchronized characters (e.g., squad of guards sprinting together) */
  count: z.number().int().min(1).max(5).default(1),
  visible: z.boolean().default(true),
});
export type ActorShotState = z.infer<typeof ActorShotStateSchema>;

export const RigTriggerSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("cutaway_reveal"),
    start_open: z.number().min(0).max(1).default(0),
    end_open: z.number().min(0).max(1).default(1),
    mode: z.enum(["shell_peel", "ground_slice"]).default("ground_slice"),
  }),
  z.object({
    type: z.literal("newspaper"),
    paper_name: z.string().default("THE DAILY CHRONICLE"),
    headline: z.string().default("ESCAPE-PROOF PRISON OPENS!"),
    subhead: z.string().default("ZERO BREACHES GUARANTEED"),
    illustration: z.enum(["prison", "vault", "bridge", "tree", "ship"]).default("prison"),
  }),
  z.object({
    type: z.literal("screen_monitor"),
    mode: z.enum(["cctv", "xray"]),
    cam_label: z.string().default("CAM 04"),
    readout_label: z.string().default("CURRENCY 87%"),
    silhouette: z.enum(["inmate", "cash_bag", "guard", "crate", "empty"]).default("inmate"),
  }),
  z.object({
    type: z.literal("time_gauge"),
    start_month: z.string().default("MAY"),
    end_month: z.string().default("JULY"),
    temp_start: z.number().min(0).max(1).default(0.25),
    temp_end: z.number().min(0).max(1).default(0.92),
    show_caliper: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("thermal_glow"),
    start_heat: z.number().min(0).max(1).default(0.0),
    end_heat: z.number().min(0).max(1).default(1.0),
  }),
  z.object({
    type: z.literal("explosion_climax"),
    anchor: z.tuple([z.number(), z.number(), z.number()]).default([0, 1.2, 0]),
    intensity: z.number().min(0.2).max(2.0).default(1.1),
  }),
  z.object({
    type: z.literal("bullet_time"),
    projectile: z.enum(["shell", "bolt", "coin", "crate"]).default("shell"),
  }),
]);
export type RigTrigger = z.infer<typeof RigTriggerSchema>;

export const WordTimingSchema = z.object({
  word: z.string().min(1),
  start_frame: z.number().int().nonnegative(),
  end_frame: z.number().int().nonnegative(),
});
export type WordTiming = z.infer<typeof WordTimingSchema>;

export const ShotSchema = z.object({
  id: z.string().min(1),
  act: z.number().int().min(1).max(5).default(1),
  voice: VoiceRoleSchema.default("narrator"),
  /** Exact cast member ID allowed to animate lip-sync; null/undefined during narrator shots */
  speaker_id: z.string().nullable().optional(),
  text: z.string().min(1),
  start_frame: z.number().int().nonnegative(),
  end_frame: z.number().int().positive(),
  shot_type: ShotTypeSchema,
  /** Primary target: actor ID, "prop_rig", "world_cutaway", or world anchor name */
  target_id: z.string().min(1).default("world_cutaway"),
  /** Optional second actor ID (for two_shot_connected midpoint framing or whip_pan origin) */
  secondary_target_id: z.string().nullable().optional(),
  lighting_override: LightingPresetSchema.optional(),
  pause_before_reveal: z.boolean().default(false),
  world_fx: z
    .object({
      train_move: z.boolean().optional(),
      buckle_wave: z.number().min(0).max(1).optional(),
      cutaway_alpha: z.number().min(0).max(1).optional(),
    })
    .optional(),
  actors: z.array(ActorShotStateSchema).default([]),
  rig: RigTriggerSchema.nullable().optional(),
  sfx: SfxCueSchema.nullable().optional(),
  words: z.array(WordTimingSchema).default([]),
});
export type Shot = z.infer<typeof ShotSchema>;

export const EpisodeMetadataSchema = z.object({
  youtube_title: z.string().min(1),
  youtube_description: z.string().min(1),
  youtube_tags: z.array(z.string()).default([]),
  instagram_caption: z.string().min(1),
});
export type EpisodeMetadata = z.infer<typeof EpisodeMetadataSchema>;

export const EpisodeSchema = z.object({
  episode_id: z.string().min(1),
  title: z.string().min(1),
  pillar: z
    .enum(["engineering_loophole", "historical_trick", "heist_loophole", "design_secret"])
    .default("heist_loophole"),
  world: WorldNameSchema,
  world_config: WorldConfigSchema.default({}),
  lighting: LightingPresetSchema.default("day"),
  fps: z.number().int().positive().default(30),
  duration_frames: z.number().int().positive(),
  audio_file: z.string().default(""),
  music_track: z.enum(["heist_pizzicato", "adventure_strings"]).default("heist_pizzicato"),
  cast: z.array(CastRoleSchema).min(1).max(6),
  shots: z.array(ShotSchema).min(1),
  metadata: EpisodeMetadataSchema,
});
export type Episode = z.infer<typeof EpisodeSchema>;

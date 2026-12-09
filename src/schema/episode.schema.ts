import { z } from "zod";

export const SetNameSchema = z.enum(["couch", "office", "cafe", "street"]);
export type SetName = z.infer<typeof SetNameSchema>;

export const LightingPresetSchema = z.enum(["day", "golden", "indoor_warm", "office_cool"]);
export type LightingPreset = z.infer<typeof LightingPresetSchema>;

export const SlotIdSchema = z.enum(["a", "b", "c"]);
export type SlotId = z.infer<typeof SlotIdSchema>;

export const CharacterIdSchema = z.enum(["sam", "leo", "maya", "boss"]);
export type CharacterId = z.infer<typeof CharacterIdSchema>;

export const CameraPresetSchema = z.enum([
  "wide_establishing",
  "two_shot",
  "closeup_a",
  "closeup_b",
  "over_shoulder_a",
  "over_shoulder_b",
  "punch_in_zoom",
  "dutch_twist",
  "impact_shake",
]);
export type CameraPreset = z.infer<typeof CameraPresetSchema>;

export const ExpressionSchema = z.enum([
  "neutral",
  "deadpan",
  "shocked",
  "smug",
  "angry",
  "laughing",
  "eye_roll",
  "panic",
]);
export type Expression = z.infer<typeof ExpressionSchema>;

export const EmoteSchema = z.enum([
  "idle_bob",
  "talk_bounce",
  "lean_in",
  "jump_shock",
  "facepalm",
  "shake_head",
  "slow_turn",
  "slump",
]);
export type Emote = z.infer<typeof EmoteSchema>;

export const SfxCueSchema = z.enum([
  "pop",
  "whoosh",
  "ding",
  "record_scratch",
  "vine_boom",
  "crickets",
  "rimshot",
  "dramatic_sting",
]);
export type SfxCue = z.infer<typeof SfxCueSchema>;

export const WordTimingSchema = z.object({
  word: z.string().min(1),
  start_frame: z.number().int().nonnegative(),
  end_frame: z.number().int().nonnegative(),
});
export type WordTiming = z.infer<typeof WordTimingSchema>;

export const CastMemberSchema = z.object({
  slot: SlotIdSchema,
  character: CharacterIdSchema,
});
export type CastMember = z.infer<typeof CastMemberSchema>;

export const BeatSchema = z.object({
  id: z.string().min(1),
  speaker: SlotIdSchema,
  text: z.string().min(1),
  start_frame: z.number().int().nonnegative(),
  end_frame: z.number().int().positive(),
  camera: CameraPresetSchema,
  expressions: z.record(SlotIdSchema, ExpressionSchema),
  emotes: z.record(SlotIdSchema, EmoteSchema),
  sfx: SfxCueSchema.nullable().optional(),
  punch_word: z.string().nullable().optional(),
  words: z.array(WordTimingSchema).default([]),
});
export type Beat = z.infer<typeof BeatSchema>;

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
  set: SetNameSchema,
  lighting: LightingPresetSchema,
  fps: z.number().int().positive().default(30),
  duration_frames: z.number().int().positive(),
  audio_file: z.string().default(""),
  cast: z.array(CastMemberSchema).min(2).max(3),
  beats: z.array(BeatSchema).min(1),
  metadata: EpisodeMetadataSchema,
});
export type Episode = z.infer<typeof EpisodeSchema>;

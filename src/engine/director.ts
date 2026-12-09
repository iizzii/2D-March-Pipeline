// Deterministic timeline evaluator driven by episode.json (replaces hardcoded story.ts).
// Preserves measured camera physics from references/reports/motion.md:
//   - Hard cuts on big angle jumps; smootherstep glides of 18-32f on compatible pans
//   - Continuous slow push-in (0.22 %/f) on every hold, ramping to 0.6 %/f on punch words
//   - Subtle 4.6 deg Dutch roll on absurd twists; NO hand-held float
//   - impact_shake: flips sign every frame and decays over 7 frames
//   - Word-driven 3-state mouth shape (closed | mid | wide)
import type { Beat, CameraPreset, Emote, Episode, Expression, SlotId } from "../schema/episode.schema";
import type { MouthState } from "./characters/toon";
import { SET_METADATA, type V3 } from "./sets/build";

export type Cam = { pos: V3; look: V3; fov: number; roll: number };
export type DofTarget = { cInf: number; focus: V3 };

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const glide = (u: number) => {
  const x = clamp01(u);
  return x * x * x * (x * (6 * x - 15) + 10);
};

const mixCam = (a: Cam, b: Cam, k: number): Cam => ({
  pos: [
    a.pos[0] + (b.pos[0] - a.pos[0]) * k,
    a.pos[1] + (b.pos[1] - a.pos[1]) * k,
    a.pos[2] + (b.pos[2] - a.pos[2]) * k,
  ],
  look: [
    a.look[0] + (b.look[0] - a.look[0]) * k,
    a.look[1] + (b.look[1] - a.look[1]) * k,
    a.look[2] + (b.look[2] - a.look[2]) * k,
  ],
  fov: a.fov + (b.fov - a.fov) * k,
  roll: a.roll + (b.roll - a.roll) * k,
});

const dolly = (pos: V3, look: V3, k: number, fov: number, roll = 0): Cam => ({
  pos: [
    look[0] + (pos[0] - look[0]) * k,
    look[1] + (pos[1] - look[1]) * k,
    look[2] + (pos[2] - look[2]) * k,
  ],
  look,
  fov,
  roll,
});

/** Push-in scale factor since beatStart. Holds creep at ~0.22%/f; punch words ramp to 0.6%/f. */
const pushK = (f: number, beatStart: number, baseRate: number, punchStart: number | null) => {
  const x = Math.max(0, f - beatStart);
  let s = baseRate * x;
  if (punchStart !== null && f >= punchStart) {
    const px = Math.min(28, f - punchStart);
    s += (0.006 - baseRate) * px;
  }
  return Math.exp(-s);
};

/** 7-frame alternating-sign impact kick (motion.md 5.1c) */
const kickAmount = (f: number, kickStart: number | null, strength = 1.15) => {
  if (kickStart === null) return 0;
  const n = f - kickStart;
  if (n < 0 || n >= 7) return 0;
  return strength * (n % 2 ? -1 : 1) * (1 - n / 7) ** 1.5;
};

type PresetGeom = { pos: V3; look: V3; fov: number; roll: number; cInf: number; baseRate: number };

const presetForBeat = (episode: Episode, beat: Beat): PresetGeom => {
  const slots = SET_METADATA[episode.set].slots;
  const sp = slots[beat.speaker] ?? slots.a;
  const dir = beat.speaker === "b" ? 1 : -1;

  switch (beat.camera) {
    case "wide_establishing":
      return { pos: [0.0, 1.52, 6.0], look: [0.0, 1.04, -0.25], fov: 42, roll: 0, cInf: 0, baseRate: 0.002 };
    case "two_shot":
      return { pos: [0.0, 1.4, 4.85], look: [0.0, 1.1, 0.0], fov: 40, roll: 0, cInf: 5, baseRate: 0.0022 };
    case "closeup_a":
      return {
        pos: [slots.a[0] + 0.28, 1.44, 2.62],
        look: [slots.a[0], 1.32, slots.a[2]],
        fov: 35,
        roll: 0,
        cInf: 12,
        baseRate: 0.0026,
      };
    case "closeup_b":
      return {
        pos: [slots.b[0] - 0.28, 1.44, 2.62],
        look: [slots.b[0], 1.32, slots.b[2]],
        fov: 35,
        roll: 0,
        cInf: 12,
        baseRate: 0.0026,
      };
    case "over_shoulder_a":
      return {
        pos: [slots.b[0] + 0.56, 1.48, 2.42],
        look: [slots.a[0] + 0.08, 1.32, slots.a[2]],
        fov: 37,
        roll: 0,
        cInf: 11,
        baseRate: 0.0022,
      };
    case "over_shoulder_b":
      return {
        pos: [slots.a[0] - 0.56, 1.48, 2.42],
        look: [slots.b[0] - 0.08, 1.32, slots.b[2]],
        fov: 37,
        roll: 0,
        cInf: 11,
        baseRate: 0.0022,
      };
    case "punch_in_zoom":
      return {
        pos: [sp[0] - dir * 0.16, 1.45, 2.28],
        look: [sp[0], 1.35, sp[2]],
        fov: 33,
        roll: 0,
        cInf: 14,
        baseRate: 0.0055,
      };
    case "dutch_twist":
      return {
        pos: [sp[0] - dir * 0.2, 1.44, 2.48],
        look: [sp[0], 1.33, sp[2]],
        fov: 36,
        roll: dir * 0.08, // ~4.6 deg comedic Dutch roll
        cInf: 12,
        baseRate: 0.0032,
      };
    case "impact_shake":
      return {
        pos: [sp[0] - dir * 0.18, 1.44, 2.4],
        look: [sp[0], 1.34, sp[2]],
        fov: 35,
        roll: -dir * 0.03,
        cInf: 12,
        baseRate: 0.003,
      };
  }
};

/** Compatible camera families glide smoothly (18-24f); big angle jumps are hard cuts (motion.md 2.2). */
const shouldGlide = (prev: CameraPreset, next: CameraPreset): boolean => {
  if (prev === next) return true;
  const widePair =
    (prev === "wide_establishing" && next === "two_shot") || (prev === "two_shot" && next === "wide_establishing");
  const zoomPair =
    (prev === "closeup_a" && (next === "punch_in_zoom" || next === "dutch_twist")) ||
    (prev === "closeup_b" && (next === "punch_in_zoom" || next === "dutch_twist"));
  return widePair || zoomPair;
};

export const findPunchWordFrame = (beat: Beat): number | null => {
  if (!beat.punch_word) return null;
  const target = beat.punch_word.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const w of beat.words) {
    const clean = w.word.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (clean === target || clean.includes(target) || target.includes(clean)) {
      return w.start_frame;
    }
  }
  return Math.round(beat.start_frame + (beat.end_frame - beat.start_frame) * 0.45);
};

export const beatIndexAt = (episode: Episode, f: number): number => {
  const beats = episode.beats;
  let idx = 0;
  for (let i = 0; i < beats.length; i++) {
    if (f >= beats[i].start_frame) idx = i;
  }
  return idx;
};

export function evaluateCamera(episode: Episode, f: number): { cam: Cam; dof: DofTarget; beatIndex: number } {
  const idx = beatIndexAt(episode, f);
  const beat = episode.beats[idx];
  const prev = idx > 0 ? episode.beats[idx - 1] : null;
  const geom = presetForBeat(episode, beat);
  const punchFrame = findPunchWordFrame(beat);
  const k = pushK(f, beat.start_frame, geom.baseRate, punchFrame);
  let cam = dolly(geom.pos, geom.look, k, geom.fov, geom.roll);
  let cInf = geom.cInf;

  // Smooth glide only between compatible camera pairs; otherwise hard cut
  if (prev && shouldGlide(prev.camera, beat.camera)) {
    const dur = 20;
    const u = (f - beat.start_frame) / dur;
    if (u >= 0 && u < 1) {
      const pGeom = presetForBeat(episode, prev);
      const pk = pushK(beat.start_frame, prev.start_frame, pGeom.baseRate, findPunchWordFrame(prev));
      const prevCam = dolly(pGeom.pos, pGeom.look, pk, pGeom.fov, pGeom.roll);
      const g = glide(u);
      cam = mixCam(prevCam, cam, g);
      cInf = pGeom.cInf + (geom.cInf - pGeom.cInf) * g;
    }
  }

  // Impact shake kick on impact_shake camera or punch SFX
  let kickStart: number | null = null;
  if (beat.camera === "impact_shake") {
    kickStart = punchFrame ?? beat.start_frame;
  } else if (beat.sfx === "vine_boom" || beat.sfx === "record_scratch" || beat.sfx === "dramatic_sting") {
    kickStart = punchFrame ?? beat.start_frame;
  }
  const kick = kickAmount(f, kickStart, beat.camera === "impact_shake" ? 1.35 : 0.85);
  if (kick !== 0) {
    const dx = cam.look[0] - cam.pos[0];
    const dy = cam.look[1] - cam.pos[1];
    const dz = cam.look[2] - cam.pos[2];
    const L = Math.hypot(dx, dy, dz);
    const h = Math.hypot(dx, dz) || 1;
    const m = (3.5 / 640) * Math.tan((cam.fov * Math.PI) / 360) * L * kick;
    cam = {
      ...cam,
      look: [cam.look[0] - (dz / h) * m, cam.look[1] + 0.6 * m, cam.look[2] + (dx / h) * m],
      roll: cam.roll + kick * 0.005,
    };
  }

  const focus: V3 = [cam.look[0], Math.max(1.25, cam.look[1] + 0.1), cam.look[2]];
  return { cam, dof: { cInf, focus }, beatIndex: idx };
}

/** 3-state mouth shape driven directly by active word boundaries & speech cadence */
export function evaluateMouth(beat: Beat, slot: SlotId, f: number): { mouth: MouthState; speaking: boolean } {
  if (beat.speaker !== slot) return { mouth: "closed", speaking: false };
  if (f < beat.start_frame || f > beat.end_frame) return { mouth: "closed", speaking: false };

  if (beat.words.length > 0) {
    const active = beat.words.find((w) => f >= w.start_frame && f <= w.end_frame);
    if (!active) return { mouth: "closed", speaking: false };
    const span = Math.max(1, active.end_frame - active.start_frame);
    const local = f - active.start_frame;
    const prog = local / span;
    const clean = active.word.toLowerCase();
    const isPunch = !!beat.punch_word && clean.includes(beat.punch_word.toLowerCase().replace(/[^a-z0-9]/g, ""));
    const openVowel = /[aeiouy]{1,2}/.test(clean) && clean.length >= 3;
    // Syllable modulation inside longer words so the mouth feels alive on ones
    if (prog < 0.14 || prog > 0.9) return { mouth: "mid", speaking: true };
    if (isPunch || (openVowel && Math.floor(local / 3) % 2 === 0)) return { mouth: "wide", speaking: true };
    return { mouth: "mid", speaking: true };
  }

  // Fallback cadence if words[] is empty
  const cyc = (f - beat.start_frame) % 6;
  return { mouth: cyc < 2 ? "mid" : cyc < 4 ? "wide" : "closed", speaking: true };
}

export function getSlotExpression(beat: Beat, slot: SlotId): Expression {
  return beat.expressions[slot] ?? "neutral";
}

export function getSlotEmote(beat: Beat, slot: SlotId): Emote {
  return beat.emotes[slot] ?? "idle_bob";
}

/** Collect all frame numbers where a given slot changes expression (triggers natural blink cover) */
export function getExpressionSwapFrames(episode: Episode, slot: SlotId): number[] {
  const frames: number[] = [];
  let last: Expression | null = null;
  for (const b of episode.beats) {
    const expr = getSlotExpression(b, slot);
    if (last !== null && expr !== last) frames.push(b.start_frame);
    last = expr;
  }
  return frames;
}

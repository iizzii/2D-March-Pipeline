// Subject-Locked Dynamic Camera Director (Ultra-Smooth Ricks Clips Cinematography).
// Uses a real-time Scene Anchor Registry (x, y, z, height) for every active actor and focal prop:
//   - Smootherstep easing on cranes & whip-pans (zero sudden initial velocity jerks)
//   - World-aware crane_cutaway (surface-to-underground on cutaway worlds; aerial bridge reveal on outdoor worlds)
//   - Constant silky actor travel across full shot duration (zero abrupt mid-shot stops)
//   - lateral_track follows moving character at 42% screen X OR tracks moving train smoothly
//   - Zero frozen cameras: EVERY shot has continuous smooth motion from frame 0 to last frame
//   - Strict speaker-only lip-sync: ZERO mouth movement when voice === "narrator"
import type { ActorShotState, Episode, Shot } from "../schema/episode.schema";
import type { MouthState } from "./characters/toon";
import type { V3 } from "./worlds/types";

export type Cam = { pos: V3; look: V3; fov: number; roll: number };
export type DofTarget = { cInf: number; focus: V3 };

export type EntityAnchor = {
  id: string;
  x: number;
  y: number;
  z: number;
  height: number;
  vx: number;
};

export type SceneAnchorRegistry = Record<string, EntityAnchor>;

const ASPECT = 9 / 16;

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** C2-continuous smootherstep (zero velocity & zero acceleration at endpoints -> ultra-silky motion) */
export const smoother = (u: number) => {
  const x = clamp01(u);
  return x * x * x * (x * (6 * x - 15) + 10);
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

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

/** 7-frame decaying sinusoidal impact trauma offset triggered ONLY on explicit impact frames */
const impactOffset = (f: number, kickStart: number | null, strength = 1.15) => {
  if (kickStart === null) return 0;
  const n = f - kickStart;
  if (n < 0 || n >= 7) return 0;
  return strength * Math.sin((n + 0.5) * Math.PI) * Math.pow(1 - n / 7, 1.5);
};

export function resolveWorldAnchor(
  ref: string | V3 | undefined,
  worldAnchors: Record<string, V3>,
  fallback: V3 = [0, 0, 0]
): V3 {
  if (!ref) return fallback;
  if (Array.isArray(ref)) return ref;
  return worldAnchors[ref] ?? fallback;
}

/**
 * Compute real-time moving world position for an actor across shotProgress (0..1).
 * Uses continuous smooth travel across the ENTIRE shot so crawling/running NEVER hits a hard mid-shot stop!
 */
export function computeActorLivePos(
  actor: ActorShotState,
  worldAnchors: Record<string, V3>,
  shotProgress: number
): { pos: V3; vx: number; height: number } {
  const base = resolveWorldAnchor(actor.anchor, worldAnchors);
  const dir = actor.facing || 1;
  let travel = 0;
  let height = 1.72;

  if (actor.pose === "crawling") {
    travel = dir * 1.45; // Steady prone tunnel crawl across 1.45m over the shot
    height = 0.72;
  } else if (actor.pose === "running") {
    travel = dir * 2.1; // Steady sprint across 2.1m over the shot
    height = 1.68;
  }

  const u = clamp01(shotProgress);
  const dx = travel * u;
  return { pos: [base[0] + dx, base[1], base[2]], vx: travel, height };
}

/** Build the real-time Scene Anchor Registry for the current frame */
export function buildAnchorRegistry(
  shot: Shot,
  worldAnchors: Record<string, V3>,
  shotProgress: number
): SceneAnchorRegistry {
  const reg: SceneAnchorRegistry = {};

  for (const [key, pos] of Object.entries(worldAnchors)) {
    reg[key] = { id: key, x: pos[0], y: pos[1], z: pos[2], height: 1.72, vx: 0 };
  }

  for (const a of shot.actors) {
    if (!a.visible) continue;
    const live = computeActorLivePos(a, worldAnchors, shotProgress);
    reg[a.id] = {
      id: a.id,
      x: live.pos[0],
      y: live.pos[1],
      z: live.pos[2],
      height: live.height,
      vx: live.vx,
    };
  }

  const cut = worldAnchors.cutaway_center ?? worldAnchors.bridge_mid ?? worldAnchors.surface_mid ?? [0, 0, 0];
  reg.world_cutaway = { id: "world_cutaway", x: cut[0], y: cut[1], z: cut[2], height: 4.5, vx: 0 };

  return reg;
}

export function shotIndexAt(episode: Episode, f: number): number {
  const shots = episode.shots;
  let idx = 0;
  for (let i = 0; i < shots.length; i++) {
    if (f >= shots[i].start_frame) idx = i;
  }
  return idx;
}

function lookupEntity(
  id: string | null | undefined,
  reg: SceneAnchorRegistry,
  shot: Shot
): EntityAnchor {
  if (id && reg[id]) return reg[id];
  const firstVis = shot.actors.find((a) => a.visible);
  if (firstVis && reg[firstVis.id]) return reg[firstVis.id];
  return reg.world_cutaway ?? Object.values(reg)[0] ?? { id: "origin", x: 0, y: 0, z: 0, height: 1.72, vx: 0 };
}

export function evaluateCamera(
  episode: Episode,
  worldAnchors: Record<string, V3>,
  f: number
): { cam: Cam; dof: DofTarget; shotIndex: number; shotProgress: number; registry: SceneAnchorRegistry } {
  const idx = shotIndexAt(episode, f);
  const shot = episode.shots[idx];
  const prevShot = idx > 0 ? episode.shots[idx - 1] : null;
  const dur = Math.max(1, shot.end_frame - shot.start_frame);
  const localF = Math.max(0, f - shot.start_frame);
  const prog = clamp01(localF / dur);
  const s = smoother(prog);

  const registry = buildAnchorRegistry(shot, worldAnchors, prog);
  const primary = lookupEntity(shot.target_id, registry, shot);
  const secondary = shot.secondary_target_id
    ? lookupEntity(shot.secondary_target_id, registry, shot)
    : shot.actors.length >= 2
      ? lookupEntity(
          shot.actors.find((a) => a.visible && a.id !== primary.id)?.id,
          registry,
          shot
        )
      : null;

  let pos: V3;
  let look: V3;
  let fov = 38;
  let roll = 0;
  let cInf = 8;
  let pushRate = 0.0022;
  let focusPos: V3 = [primary.x, primary.y + primary.height * 0.72, primary.z];

  switch (shot.shot_type) {
    case "closeup_head": {
      // Head + upper shoulders centered cleanly at ~44% from top (headroom for top hats + clear lower captions)
      const headCenterY = primary.y + Math.max(0.65, primary.height * 0.80);
      const dist = 2.68;
      fov = 35;
      const halfH = dist * Math.tan((fov * Math.PI) / 360);
      const lookY = headCenterY - halfH * 0.10;
      const subtleArcX = lerp(-0.08, 0.10, s);
      pos = [primary.x + 0.12 + subtleArcX, lookY + 0.08, primary.z + dist];
      look = [primary.x, lookY, primary.z];
      cInf = 11;
      pushRate = 0.0024;
      focusPos = [primary.x, headCenterY, primary.z];
      break;
    }

    case "medium_action": {
      // Full body + hands/prop cleanly framed with subtle silky push-in
      const torsoY = primary.y + Math.max(0.55, primary.height * 0.58);
      const dist = 3.92;
      fov = 38;
      const halfH = dist * Math.tan((fov * Math.PI) / 360);
      const lookY = torsoY - halfH * 0.07;
      const subtleArcX = lerp(-0.14, 0.14, s);
      pos = [primary.x + 0.16 + subtleArcX, lookY + 0.18, primary.z + dist];
      look = [primary.x, lookY, primary.z];
      cInf = 6;
      pushRate = 0.0021;
      focusPos = [primary.x, torsoY, primary.z];
      break;
    }

    case "two_shot_connected": {
      // Mathematically fits BOTH characters cleanly inside 80% of 9:16 portrait width
      const a = primary;
      const b = secondary ?? primary;
      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5 + Math.max(a.height, b.height) * 0.56;
      const midZ = (a.z + b.z) * 0.5;
      const spreadX = Math.abs(a.x - b.x);
      fov = 40;
      const halfNeed = spreadX * 0.5 + 0.82;
      const dist = Math.max(4.4, Math.min(9.8, halfNeed / (0.80 * Math.tan((fov * Math.PI) / 360) * ASPECT)));
      const halfH = dist * Math.tan((fov * Math.PI) / 360);
      const lookY = midY - halfH * 0.06;
      const subtleSlide = lerp(-0.16, 0.16, s);
      pos = [midX + subtleSlide, lookY + 0.22, midZ + dist];
      look = [midX, lookY, midZ];
      cInf = 3.5;
      pushRate = 0.0020;
      focusPos = [midX, midY, midZ];
      break;
    }

    case "lateral_track": {
      // Follows crawling/running actor at exact velocity (locked at 42% screen X), OR tracks moving train!
      const isTrainTrack = !!shot.world_fx?.train_move && primary.vx === 0;
      if (isTrainTrack) {
        const trainX = lerp(-4.5, 4.5, s);
        const centerY = primary.y + 1.15;
        fov = 41;
        pos = [trainX * 0.55, centerY + 1.35, primary.z + 7.2];
        look = [trainX * 0.72, centerY, primary.z];
        cInf = 2.5;
        pushRate = 0.0012;
        focusPos = look;
      } else {
        const dist = primary.height < 1.0 ? 3.35 : 4.35;
        fov = 38;
        const halfW = dist * Math.tan((fov * Math.PI) / 360) * ASPECT;
        const dirSign = primary.vx !== 0 ? Math.sign(primary.vx) : 1;
        const leadX = dirSign * halfW * 0.16;
        const driftX = primary.vx === 0 ? lerp(-0.65, 0.65, s) : 0;
        const centerY = primary.y + Math.max(0.42, primary.height * 0.56);
        pos = [primary.x + leadX + driftX, centerY + 0.22, primary.z + dist];
        look = [primary.x + leadX + driftX, centerY, primary.z];
        cInf = 5;
        pushRate = 0.0014;
        focusPos = [primary.x, centerY, primary.z];
      }
      break;
    }

    case "crane_cutaway": {
      // Silky smootherstep crane arc — world-aware!
      // On cutaway worlds (underground_cutaway), sweeps smoothly from surface into full split-level cross-section.
      // On outdoor worlds (canyon_bridge, battlefield_outpost, etc.), sweeps upward into an aerial vista!
      const hasCutaway = !!worldAnchors.cutaway_center;
      const surf = worldAnchors.surface_mid ?? worldAnchors.bridge_mid ?? [primary.x, primary.y, primary.z];
      fov = 43;
      if (hasCutaway) {
        const cut = worldAnchors.cutaway_center;
        const startPos: V3 = [surf[0], surf[1] + 1.35, surf[2] + 6.2];
        const endPos: V3 = [cut[0], cut[1] + 0.35, cut[2] + 11.2];
        const startLook: V3 = [surf[0], surf[1] + 0.85, surf[2] - 0.4];
        const endLook: V3 = [cut[0], cut[1] + 0.1, cut[2] - 0.5];
        pos = lerp3(startPos, endPos, s);
        look = lerp3(startLook, endLook, s);
      } else {
        const startPos: V3 = [surf[0] - 0.6, surf[1] + 1.55, surf[2] + 5.6];
        const endPos: V3 = [surf[0] + 1.1, surf[1] + 3.65, surf[2] + 11.4];
        const startLook: V3 = [surf[0], surf[1] + 0.95, surf[2]];
        const endLook: V3 = [surf[0], surf[1] + 0.55, surf[2] - 0.4];
        pos = lerp3(startPos, endPos, s);
        look = lerp3(startLook, endLook, s);
      }
      cInf = 0;
      pushRate = 0.0; // Crane itself provides full smooth motion from frame 0 to last frame
      focusPos = look;
      break;
    }

    case "whip_pan": {
      // Silky 14-frame smootherstep pan connecting two characters in the same scene (zero jarring snap!)
      const fromRef = shot.secondary_target_id ?? prevShot?.target_id;
      const fromEnt = fromRef && registry[fromRef] ? registry[fromRef] : { ...primary, x: primary.x - 1.8 };
      const panU = smoother(clamp01(localF / 14));
      const dist = 3.25;
      fov = 37;
      const fromY = fromEnt.y + fromEnt.height * 0.68;
      const toY = primary.y + primary.height * 0.68;
      const curX = lerp(fromEnt.x, primary.x, panU);
      const curY = lerp(fromY, toY, panU);
      const curZ = lerp(fromEnt.z, primary.z, panU);
      pos = [curX + 0.14, curY + 0.1, curZ + dist];
      look = [curX, curY, curZ];
      // Gentle bell-curve motion roll peaking mid-pan and settling to 0
      roll = Math.sin(Math.PI * panU) * (primary.x >= fromEnt.x ? -0.04 : 0.04);
      cInf = 8;
      pushRate = 0.0022;
      focusPos = [curX, curY, curZ];
      break;
    }

    case "impact_shake": {
      const targetY = primary.y + Math.max(0.55, primary.height * 0.66);
      const dist = 3.15;
      fov = 37;
      pos = [primary.x - 0.12, targetY + 0.14, primary.z + dist];
      look = [primary.x, targetY, primary.z];
      roll = 0.025;
      cInf = 6;
      pushRate = 0.0024;
      focusPos = [primary.x, targetY, primary.z];
      break;
    }

    case "prop_rig": {
      const bg = worldAnchors.surface_mid ?? worldAnchors.bridge_mid ?? [primary.x, primary.y, primary.z];
      fov = 40;
      pos = [bg[0] + lerp(-0.28, 0.28, s), bg[1] + 1.65, bg[2] + 5.8];
      look = [bg[0], bg[1] + 1.35, bg[2] - 1.2];
      cInf = 11;
      pushRate = 0.0018;
      focusPos = look;
      break;
    }

    case "bullet_cam": {
      const centerY = primary.y + primary.height * 0.68;
      fov = 37;
      pos = [primary.x - 0.4, centerY + 0.1, primary.z + 3.4];
      look = [primary.x + 0.2, centerY, primary.z];
      roll = -0.032;
      cInf = 11;
      pushRate = 0.003;
      focusPos = [primary.x, centerY, primary.z];
      break;
    }
  }

  const k = Math.exp(-pushRate * localF);
  let cam = dolly(pos, look, k, fov, roll);

  let kickStart: number | null = null;
  if (shot.shot_type === "impact_shake" || shot.rig?.type === "explosion_climax") {
    kickStart = shot.start_frame + (shot.rig?.type === "explosion_climax" ? 2 : 0);
  } else if (shot.sfx === "vine_boom" || shot.sfx === "cannon_boom" || shot.sfx === "explosion_big") {
    kickStart = shot.start_frame;
  }

  const kick = impactOffset(f, kickStart, shot.rig?.type === "explosion_climax" ? 1.65 : 1.05);
  if (kick !== 0) {
    const dx = cam.look[0] - cam.pos[0];
    const dy = cam.look[1] - cam.pos[1];
    const dz = cam.look[2] - cam.pos[2];
    const L = Math.hypot(dx, dy, dz);
    const h = Math.hypot(dx, dz) || 1;
    const m = (3.4 / 640) * Math.tan((cam.fov * Math.PI) / 360) * L * kick;
    cam = {
      ...cam,
      look: [cam.look[0] - (dz / h) * m, cam.look[1] + 0.6 * m, cam.look[2] + (dx / h) * m],
      roll: cam.roll + kick * 0.005,
    };
  }

  return { cam, dof: { cInf, focus: focusPos }, shotIndex: idx, shotProgress: prog, registry };
}

export function evaluateStrictMouth(shot: Shot, actorId: string, f: number): { mouth: MouthState; speaking: boolean } {
  if (shot.voice === "narrator") return { mouth: "closed", speaking: false };
  if (!shot.speaker_id || shot.speaker_id !== actorId) return { mouth: "closed", speaking: false };
  if (f < shot.start_frame || f > shot.end_frame) return { mouth: "closed", speaking: false };

  if (shot.words.length > 0) {
    const active = shot.words.find((w) => f >= w.start_frame && f <= w.end_frame);
    if (!active) return { mouth: "closed", speaking: false };
    const span = Math.max(1, active.end_frame - active.start_frame);
    const local = f - active.start_frame;
    const prog = local / span;
    if (prog < 0.14 || prog > 0.9) return { mouth: "mid", speaking: true };
    const openVowel = /[aeiouy]{1,2}/i.test(active.word) && active.word.length >= 3;
    return { mouth: openVowel && Math.floor(local / 3) % 2 === 0 ? "wide" : "mid", speaking: true };
  }
  const cyc = (f - shot.start_frame) % 6;
  return { mouth: cyc < 2 ? "mid" : cyc < 4 ? "wide" : "closed", speaking: true };
}

export function getActorSwapFrames(episode: Episode): Record<string, number[]> {
  const map: Record<string, number[]> = {};
  const last: Record<string, string> = {};
  for (const s of episode.shots) {
    for (const a of s.actors) {
      if (!map[a.id]) map[a.id] = [];
      if (last[a.id] && last[a.id] !== a.expression) {
        map[a.id].push(s.start_frame);
      }
      last[a.id] = a.expression;
    }
  }
  return map;
}

// Subject-Locked Dynamic Camera Director (9:16 Portrait-Calibrated Cinematography).
// Uses a real-time Scene Anchor Registry (x, y, z, height, squadCount) for every active actor and focal prop:
//   - Calibrated 9:16 distances so heads, top hats, props, two-shots & squads NEVER clip left/right/top/bottom
//   - Zero frozen cameras: every shot has continuous smooth motion (push, pull, pan, or track)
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
  squadCount: number;
};

export type SceneAnchorRegistry = Record<string, EntityAnchor>;

const ASPECT = 9 / 16;

export const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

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

const impactOffset = (f: number, kickStart: number | null, strength = 1.1) => {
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
    travel = dir * 1.45;
    height = 0.72;
  } else if (actor.pose === "running") {
    travel = dir * 2.1;
    height = 1.68;
  }

  const u = clamp01(shotProgress);
  return { pos: [base[0] + travel * u, base[1], base[2]], vx: travel, height };
}

export function buildAnchorRegistry(
  shot: Shot,
  worldAnchors: Record<string, V3>,
  shotProgress: number
): SceneAnchorRegistry {
  const reg: SceneAnchorRegistry = {};

  for (const [key, pos] of Object.entries(worldAnchors)) {
    reg[key] = { id: key, x: pos[0], y: pos[1], z: pos[2], height: 1.72, vx: 0, squadCount: 1 };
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
      squadCount: Math.max(1, Math.min(5, a.count ?? 1)),
    };
  }

  const cut = worldAnchors.cutaway_center ?? worldAnchors.bridge_mid ?? worldAnchors.surface_mid ?? [0, 0, 0];
  reg.world_cutaway = { id: "world_cutaway", x: cut[0], y: cut[1], z: cut[2], height: 4.5, vx: 0, squadCount: 1 };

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
  // Always prefer real visible actor when target_id is invalid or missing
  if (id && reg[id]) {
    if (id !== "prop_rig" || !shot.actors.length) return reg[id];
  }
  const firstVis = shot.actors.find((a) => a.visible);
  if (firstVis && reg[firstVis.id]) return reg[firstVis.id];
  return reg.world_cutaway ?? Object.values(reg)[0] ?? { id: "origin", x: 0, y: 0, z: 0, height: 1.72, vx: 0, squadCount: 1 };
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
      ? lookupEntity(shot.actors.find((a) => a.visible && a.id !== primary.id)?.id, registry, shot)
      : null;

  let pos: V3;
  let look: V3;
  let fov = 38;
  let roll = 0;
  let cInf = 8;
  let pushRate = 0.0018;
  let focusPos: V3 = [primary.x, primary.y + primary.height * 0.72, primary.z];

  const squadExtra = Math.max(0, primary.squadCount - 1);

  switch (shot.shot_type) {
    case "closeup_head": {
      // Generous 9:16 headroom (handles tall top_hat + ear steam) & zero side clipping
      const headCenterY = primary.y + Math.max(0.65, primary.height * 0.76);
      const dist = 3.22 + squadExtra * 0.85;
      fov = 36;
      const halfH = dist * Math.tan((fov * Math.PI) / 360);
      const lookY = headCenterY - halfH * 0.11;
      const orbitX = lerp(-0.10, 0.10, s);
      pos = [primary.x + orbitX, lookY + 0.06, primary.z + dist];
      look = [primary.x, lookY, primary.z];
      cInf = 9;
      pushRate = 0.0018;
      focusPos = [primary.x, headCenterY, primary.z];
      break;
    }

    case "medium_action": {
      // Full upper & lower body + props (shovel/saw/binoculars) centered above caption safe zone
      const torsoY = primary.y + Math.max(0.55, primary.height * 0.56);
      const dist = 4.35 + squadExtra * 0.95;
      fov = 38;
      const halfH = dist * Math.tan((fov * Math.PI) / 360);
      const lookY = torsoY - halfH * 0.09;
      const orbitX = lerp(-0.14, 0.14, s);
      pos = [primary.x + orbitX, lookY + 0.16, primary.z + dist];
      look = [primary.x, lookY, primary.z];
      cInf = 5;
      pushRate = 0.0018;
      focusPos = [primary.x, torsoY, primary.z];
      break;
    }

    case "two_shot_connected": {
      // Automatically fits BOTH subjects + any squad cleanly inside 76% of 9:16 portrait width
      const a = primary;
      const b = secondary ?? primary;
      const midX = (a.x + b.x) * 0.5;
      const midY = (a.y + b.y) * 0.5 + Math.max(a.height, b.height) * 0.54;
      const midZ = (a.z + b.z) * 0.5;
      const spreadX = Math.abs(a.x - b.x);
      const maxSquad = Math.max(a.squadCount, b.squadCount);
      fov = 40;
      const halfNeed = spreadX * 0.5 + 0.92 + Math.max(0, maxSquad - 1) * 0.45;
      const dist = Math.max(4.8, Math.min(13.5, halfNeed / (0.76 * Math.tan((fov * Math.PI) / 360) * ASPECT)));
      const halfH = dist * Math.tan((fov * Math.PI) / 360);
      const lookY = midY - halfH * 0.09;
      const subtleSlide = lerp(-0.18, 0.18, s);
      pos = [midX + subtleSlide, lookY + 0.20, midZ + dist];
      look = [midX, lookY, midZ];
      cInf = 3.0;
      pushRate = 0.0016;
      focusPos = [midX, midY, midZ];
      break;
    }

    case "lateral_track": {
      const isTrainTrack = !!shot.world_fx?.train_move && primary.vx === 0;
      if (isTrainTrack) {
        const trainX = lerp(-4.5, 4.5, s);
        const centerY = primary.y + 1.15;
        fov = 41;
        pos = [trainX * 0.55, centerY + 1.35, primary.z + 7.6];
        look = [trainX * 0.72, centerY, primary.z];
        cInf = 2.0;
        pushRate = 0.0010;
        focusPos = look;
      } else {
        const dist = (primary.height < 1.0 ? 3.55 : 4.55) + squadExtra * 0.85;
        fov = 38;
        const halfW = dist * Math.tan((fov * Math.PI) / 360) * ASPECT;
        const dirSign = primary.vx !== 0 ? Math.sign(primary.vx) : 1;
        const leadX = primary.vx !== 0 ? dirSign * halfW * 0.14 : 0;
        const driftX = primary.vx === 0 ? lerp(-0.35, 0.35, s) : 0;
        const centerY = primary.y + Math.max(0.42, primary.height * 0.54);
        pos = [primary.x + leadX + driftX, centerY + 0.18, primary.z + dist];
        look = [primary.x + leadX + driftX, centerY, primary.z];
        cInf = 4.5;
        pushRate = 0.0012;
        focusPos = [primary.x, centerY, primary.z];
      }
      break;
    }

    case "crane_cutaway": {
      const hasCutaway = !!worldAnchors.cutaway_center;
      const surf = worldAnchors.surface_mid ?? worldAnchors.bridge_mid ?? [primary.x, primary.y, primary.z];
      fov = 43;
      if (hasCutaway) {
        const cut = worldAnchors.cutaway_center;
        const startPos: V3 = [surf[0], surf[1] + 1.35, surf[2] + 6.4];
        const endPos: V3 = [cut[0], cut[1] + 0.35, cut[2] + 11.4];
        const startLook: V3 = [surf[0], surf[1] + 0.85, surf[2] - 0.4];
        const endLook: V3 = [cut[0], cut[1] + 0.1, cut[2] - 0.5];
        pos = lerp3(startPos, endPos, s);
        look = lerp3(startLook, endLook, s);
      } else {
        const startPos: V3 = [surf[0] - 0.5, surf[1] + 1.55, surf[2] + 6.0];
        const endPos: V3 = [surf[0] + 0.9, surf[1] + 3.4, surf[2] + 11.2];
        const startLook: V3 = [surf[0], surf[1] + 0.95, surf[2]];
        const endLook: V3 = [surf[0], surf[1] + 0.55, surf[2] - 0.4];
        pos = lerp3(startPos, endPos, s);
        look = lerp3(startLook, endLook, s);
      }
      cInf = 0;
      pushRate = 0.0;
      focusPos = look;
      break;
    }

    case "whip_pan": {
      const fromRef = shot.secondary_target_id ?? prevShot?.target_id;
      const fromEnt = fromRef && registry[fromRef] ? registry[fromRef] : { ...primary, x: primary.x - 1.6, squadCount: 1 };
      const panU = smoother(clamp01(localF / 14));
      const dist = 3.85 + squadExtra * 0.95;
      fov = 38;
      const fromY = fromEnt.y + fromEnt.height * 0.62;
      const toY = primary.y + primary.height * 0.62;
      const curX = lerp(fromEnt.x, primary.x, panU);
      const curY = lerp(fromY, toY, panU);
      const curZ = lerp(fromEnt.z, primary.z, panU);
      pos = [curX + 0.10, curY + 0.10, curZ + dist];
      look = [curX, curY, curZ];
      roll = Math.sin(Math.PI * panU) * (primary.x >= fromEnt.x ? -0.035 : 0.035);
      cInf = 6;
      pushRate = 0.0018;
      focusPos = [curX, curY, curZ];
      break;
    }

    case "impact_shake": {
      const targetY = primary.y + Math.max(0.55, primary.height * 0.62);
      const dist = 3.75 + squadExtra * 0.9;
      fov = 38;
      pos = [primary.x - 0.10, targetY + 0.12, primary.z + dist];
      look = [primary.x, targetY, primary.z];
      roll = 0.022;
      cInf = 5;
      pushRate = 0.0018;
      focusPos = [primary.x, targetY, primary.z];
      break;
    }

    case "prop_rig": {
      const bg = worldAnchors.surface_mid ?? worldAnchors.bridge_mid ?? [primary.x, primary.y, primary.z];
      fov = 40;
      pos = [bg[0] + lerp(-0.24, 0.24, s), bg[1] + 1.65, bg[2] + 5.8];
      look = [bg[0], bg[1] + 1.35, bg[2] - 1.2];
      cInf = 11;
      pushRate = 0.0016;
      focusPos = look;
      break;
    }

    case "bullet_cam": {
      const centerY = primary.y + primary.height * 0.65;
      fov = 38;
      pos = [primary.x - 0.35, centerY + 0.1, primary.z + 3.8];
      look = [primary.x + 0.15, centerY, primary.z];
      roll = -0.028;
      cInf = 9;
      pushRate = 0.0022;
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

  const kick = impactOffset(f, kickStart, shot.rig?.type === "explosion_climax" ? 1.55 : 0.95);
  if (kick !== 0) {
    const dx = cam.look[0] - cam.pos[0];
    const dy = cam.look[1] - cam.pos[1];
    const dz = cam.look[2] - cam.pos[2];
    const L = Math.hypot(dx, dy, dz);
    const h = Math.hypot(dx, dz) || 1;
    const m = (3.2 / 640) * Math.tan((cam.fov * Math.PI) / 360) * L * kick;
    cam = {
      ...cam,
      look: [cam.look[0] - (dz / h) * m, cam.look[1] + 0.55 * m, cam.look[2] + (dx / h) * m],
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

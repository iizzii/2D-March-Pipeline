// Character cast billboard pool & per-frame actor staging, ported from templates/bridge/cast.ts.
// All character billboards, effects, and contact shadows live on the NOINK layer so world InkPass never outlines them.
import * as THREE from "three";
import {
  CAST_STYLES,
  CharacterPoseOpts,
  MouthState,
  Pen,
  drawCharacter,
  fxBurst,
  fxContact,
  fxShadow,
  fxSteam,
} from "./toon";
import { NOINK } from "../post/ink";
import { CARD_K, blobMaterial, cardShade } from "./cardshade";
import type { CharacterId, Emote, Expression, LightingPreset, SfxCue, SlotId } from "../../schema/episode.schema";

export type V3 = [number, number, number];

type Entry = { cv: HTMLCanvasElement; tex: THREE.CanvasTexture; w: number; h: number };
export type Req = { key: string; w: number; h: number; k: number; draw: (p: Pen) => void; tex?: THREE.CanvasTexture };

const makeEntry = (w: number, h: number): Entry => {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return { cv, tex, w, h };
};

export class Pool {
  private live = new Map<string, Entry>();
  private free: Entry[] = [];
  private reqs: Req[] = [];

  req(key: string, w: number, h: number, k: number, draw: (p: Pen) => void) {
    const r: Req = { key: `${w}x${h}|${key}`, w, h, k, draw };
    this.reqs.push(r);
    return r;
  }

  flush() {
    const want = new Map<string, Req[]>();
    for (const r of this.reqs) {
      const l = want.get(r.key);
      if (l) l.push(r);
      else want.set(r.key, [r]);
    }
    for (const [key, e] of this.live) {
      if (!want.has(key)) {
        this.live.delete(key);
        this.free.push(e);
      }
    }
    for (const [key, rs] of want) {
      let e = this.live.get(key);
      if (!e) {
        const r = rs[0];
        const i = this.free.findIndex((x) => x.w === r.w && x.h === r.h);
        e = i >= 0 ? this.free.splice(i, 1)[0] : makeEntry(r.w, r.h);
        const g = e.cv.getContext("2d")!;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, e.w, e.h);
        g.setTransform(r.k, 0, 0, r.k, 0, 0);
        r.draw(new Pen(g));
        e.tex.needsUpdate = true;
        this.live.set(key, e);
      }
      for (const r of rs) r.tex = e.tex;
    }
    this.reqs = [];
  }
}

const blank = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 2;
  return new THREE.CanvasTexture(c);
})();

export const SU = 0.00216; // 1000 design units = 2.16 m; adult height ~1.72 m, eye height ~1.44 m
const BODY = (() => {
  const g = new THREE.PlaneGeometry(600 * SU, 1000 * SU);
  g.translate(0, (975 - 500) * SU, 0);
  return g;
})();
const CARD = new THREE.PlaneGeometry(1, 1);

export class Actor {
  mesh: THREE.Mesh;
  mat: THREE.MeshLambertMaterial;
  dmat: THREE.MeshDepthMaterial;
  r: Req | null = null;

  constructor(parent: THREE.Object3D, geo: THREE.BufferGeometry = BODY) {
    this.mat = cardShade(new THREE.MeshLambertMaterial({ map: blank, alphaTest: 0.5, side: THREE.DoubleSide }));
    this.mat.alphaToCoverage = false;
    this.dmat = new THREE.MeshDepthMaterial({
      depthPacking: THREE.RGBADepthPacking,
      map: blank,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.customDepthMaterial = this.dmat;
    this.mesh.onBeforeRender = (r) => {
      const rt = r.getRenderTarget();
      CARD_K.uPx.value = (rt ? rt.height : r.domElement.height) / 1920;
    };
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    this.mesh.rotation.order = "YXZ";
    this.mesh.renderOrder = 1;
    this.mesh.layers.set(NOINK);
    parent.add(this.mesh);
  }

  bind() {
    const t = this.r?.tex;
    if (t) {
      this.mat.map = t;
      this.dmat.map = t;
    }
  }
}

export class Fx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  soft: THREE.MeshBasicMaterial;
  blob: THREE.MeshBasicMaterial;
  r: Req | null = null;

  constructor(parent: THREE.Object3D) {
    this.mat = new THREE.MeshBasicMaterial({ map: blank, alphaTest: 0.5, side: THREE.DoubleSide });
    this.mat.alphaToCoverage = false;
    this.soft = new THREE.MeshBasicMaterial({ map: blank, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.blob = blobMaterial(blank);
    this.mesh = new THREE.Mesh(CARD, this.mat);
    this.mesh.visible = false;
    this.mesh.layers.set(NOINK);
    parent.add(this.mesh);
  }

  use(soft: boolean) {
    this.mesh.material = soft ? this.soft : this.mat;
  }

  bind() {
    const t = this.r?.tex;
    if (!t) return;
    if (this.r!.key.includes("|blob|")) {
      if (t.generateMipmaps) {
        t.generateMipmaps = false;
        t.minFilter = THREE.LinearFilter;
        t.needsUpdate = true;
      }
      this.blob.map = t;
      this.mesh.material = this.blob;
      this.mesh.renderOrder = 0.5;
    } else {
      this.mat.map = t;
      this.soft.map = t;
      this.mesh.renderOrder = 0;
    }
  }
}

export type Place = {
  key: string;
  draw: (p: Pen) => void;
  x: number;
  y: number;
  z: number;
  scale?: number;
  size: [number, number, number];
};

export type FxPlace = {
  key: string;
  cw: number;
  ch: number;
  draw: (p: Pen) => void;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  flat?: boolean;
  rot?: number;
  soft?: boolean;
};

export type CastStage = { places: Place[]; fx: FxPlace[] };

const hh = (i: number, s = 0) => {
  const v = Math.sin(i * 127.1 + s * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

const q = (v: number, n = 60) => Math.round(v * n) / n;

/** 4-frame blink (half / shut / shut / half) every 0.5-2.3 s, plus across expression swaps */
const LID = [0.5, 1, 1, 0.5];
export const lidAt = (frame: number, slotSeed: number, swapFrames: number[] = []): number => {
  for (const sf of swapFrames) {
    const k = frame - (sf - 2) + 1;
    if (k >= 0 && k < 4) return LID[k];
  }
  let s = Math.round(-60 * hh(slotSeed, 9));
  for (let n = 0; s <= frame && n < 200; n++) {
    const k = frame - s;
    if (k >= 0 && k < 4) return LID[k];
    s += Math.round(15 + 54 * hh(slotSeed * 31 + n, 13)); // 0.5 - 2.3 s at 30 fps
  }
  return 0;
};

const tier = (d: number): [number, number, number] =>
  d < 3.6 ? [1200, 2000, 2.0] : d < 7.0 ? [900, 1500, 1.5] : [600, 1000, 1.0];

const light2D = (camRight: THREE.Vector3, sunDir: THREE.Vector3) => {
  const sx = sunDir.dot(camRight);
  const sy = -sunDir.y;
  return Math.round(Math.atan2(sy, sx) / (Math.PI / 4)) * (Math.PI / 4);
};

const toSrgb = (v: number) => {
  const c = Math.max(0, Math.min(1, v));
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
};

const hexOf = (c: [number, number, number]) =>
  "#" + c.map((v) => Math.round(255 * toSrgb(v)).toString(16).padStart(2, "0")).join("");

const CONTACT_COL: Record<LightingPreset, [number, number, number]> = {
  day: [0.22, 0.23, 0.34],
  golden: [0.24, 0.2, 0.34],
  indoor_warm: [0.26, 0.22, 0.32],
  office_cool: [0.23, 0.25, 0.36],
};
const TAIL_COL: [number, number, number] = [0.46, 0.48, 0.64];

export type ActorFrameInput = {
  slot: SlotId;
  character: CharacterId;
  pos: V3;
  facing: -1 | 0 | 1;
  expr: Expression;
  emote: Emote;
  mouth: MouthState;
  speaking: boolean;
  beatTime: number;
  swapFrames: number[];
  sfxBurstU?: number;
};

const tmp = new THREE.Vector3();

export function buildCastStage(
  actors: ActorFrameInput[],
  frame: number,
  fps: number,
  lightName: LightingPreset,
  camPos: THREE.Vector3,
  camRight: THREE.Vector3,
  sunDir: THREE.Vector3,
  steamSpots: V3[] = []
): CastStage {
  const out: CastStage = { places: [], fx: [] };
  const time = frame / fps;
  const light = light2D(camRight, sunDir);
  const hl = Math.hypot(sunDir.x, sunDir.z) || 1;
  const ox = -sunDir.x / hl;
  const oz = -sunDir.z / hl;
  const rot = Math.atan2(-ox, -oz);
  const contactHex = hexOf(CONTACT_COL[lightName]);
  const tailHex = hexOf(TAIL_COL);

  for (const a of actors) {
    const style = CAST_STYLES[a.character];
    const [x, y, z] = a.pos;
    const d = camPos.distanceTo(tmp.set(x, y + 1.25, z));
    const size = tier(d);
    const blink = lidAt(frame, style.seed, a.swapFrames);

    // Quantize dynamic animation timing so static frames share cached canvases while active motion runs on ones
    const dynamic = a.emote !== "idle_bob" || a.speaking;
    const tQ = dynamic ? q(time, 30) : q(time, 12);
    const btQ = q(a.beatTime, 30);

    const poseOpts: CharacterPoseOpts = {
      expr: a.expr,
      emote: a.emote,
      mouth: a.mouth,
      speaking: a.speaking,
      beatTime: btQ,
      time: tQ,
      facing: a.facing,
      blink,
      light,
    };

    const key = `char|${a.character}|${a.expr}|${a.emote}|${a.mouth}|${a.speaking ? 1 : 0}|${a.facing}|${blink}|${q(light, 16)}|${tQ}|${btQ}`;
    out.places.push({
      key,
      x,
      y,
      z,
      size,
      draw: (p) => drawCharacter(p, style, poseOpts),
    });

    // Tight contact blob under feet + soft directional shadow tail
    out.fx.push({
      key: `blob|contact|${contactHex}`,
      cw: 128,
      ch: 128,
      draw: (p) => fxContact(p, contactHex),
      x: x + ox * 0.03,
      y: y + 0.014,
      z: z + oz * 0.03,
      w: 0.62,
      h: 0.44,
      flat: true,
      rot,
    });
    if (lightName === "day") {
      out.fx.push({
        key: `blob|shadow|${tailHex}`,
        cw: 128,
        ch: 256,
        draw: (p) => fxShadow(p, tailHex),
        x: x + ox * 0.45,
        y: y + 0.011,
        z: z + oz * 0.45,
        w: 0.68,
        h: 1.45,
        flat: true,
        rot,
      });
    }

    // Comic impact burst behind head on punch SFX cues
    if (a.sfxBurstU !== undefined && a.sfxBurstU >= 0 && a.sfxBurstU < 1) {
      const bu = q(a.sfxBurstU, 30);
      out.fx.push({
        key: `burst|${bu}`,
        cw: 500,
        ch: 500,
        draw: (p) => fxBurst(p, bu),
        x: x + a.facing * 0.25,
        y: y + 1.52,
        z: z - 0.14,
        w: 0.85,
        h: 0.85,
      });
    }
  }

  // Optional ambient steam cards (cafe mugs)
  for (let i = 0; i < steamSpots.length; i++) {
    const [sx, sy, sz] = steamSpots[i];
    const su = q((time * 0.65 + i * 0.37) % 1, 24);
    out.fx.push({
      key: `steam|${su}`,
      cw: 128,
      ch: 256,
      draw: (p) => fxSteam(p, su),
      x: sx,
      y: sy,
      z: sz,
      w: 0.18,
      h: 0.34,
      soft: true,
    });
  }

  return out;
}

export function isBurstSfx(sfx: SfxCue | null | undefined): boolean {
  return sfx === "vine_boom" || sfx === "record_scratch" || sfx === "dramatic_sting" || sfx === "rimshot";
}

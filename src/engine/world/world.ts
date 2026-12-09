// Complete Three.js comedy world: sky, lighting rig, 4 reusable sets, and 2D character cast.
// Ported from templates/bridge/world.ts with camera-relative sun frozen per shot.
import * as THREE from "three";
import { LIGHTS, LOOK, type LightPreset } from "./lights";
import { CHAR, TONE, untone } from "./shade";
import { NOINK } from "../post/ink";
import { cloudHD } from "../sets/paint";
import { SET_METADATA, V, buildComedySet, type Ray, type SetMetadata } from "../sets/build";
import { Actor, Fx, Pool, buildCastStage, isBurstSfx, type ActorFrameInput } from "../characters/cast";
import {
  evaluateCamera,
  evaluateMouth,
  findPunchWordFrame,
  getExpressionSwapFrames,
  getSlotEmote,
  getSlotExpression,
  type DofTarget,
} from "../director";
import type { Episode, SlotId } from "../../schema/episode.schema";

const computeSightLines = (episode: Episode): Ray[] => {
  const out: Ray[] = [];
  const step = Math.max(1, Math.floor(episode.duration_frames / 30));
  for (let f = 0; f < episode.duration_frames; f += step) {
    const { cam } = evaluateCamera(episode, f);
    const o = V(...cam.pos);
    const look = V(...cam.look);
    const fw = look.clone().sub(o);
    const len = fw.length();
    fw.normalize();
    const rt = fw.clone().cross(V(0, 1, 0)).normalize();
    const up = rt.clone().cross(fw);
    const ty = Math.tan((cam.fov * Math.PI) / 360);
    const tx = ty * (9 / 16);
    for (const [sx, sy] of [
      [0, 0],
      [-0.5, 0],
      [0.5, 0],
    ]) {
      out.push({
        o,
        d: fw.clone().addScaledVector(rt, sx * tx).addScaledVector(up, sy * ty),
        len,
        core: sx === 0 && sy === 0,
      });
    }
  }
  return out;
};

export class ComedyWorld {
  root = new THREE.Group();
  private episode: Episode;
  private setMeta: SetMetadata;
  private pool = new Pool();
  private actors: Actor[] = [];
  private fxs: Fx[] = [];
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private fog = new THREE.Fog("#b8d0ec", 25, 300);
  private clouds: THREE.Mesh[] = [];
  private sunCache = new Map<number, THREE.Vector3>();
  private swapFramesBySlot: Record<SlotId, number[]>;

  constructor(episode: Episode) {
    this.episode = episode;
    const R = this.root;
    const L = LIGHTS[episode.lighting];
    const K = LOOK[episode.lighting];

    // 5-stop elevation sky sphere (on NOINK so horizon never gets outlined)
    this.skyMat = new THREE.ShaderMaterial({
      uniforms: {
        c0: { value: new THREE.Color() },
        c1: { value: new THREE.Color() },
        c2: { value: new THREE.Color() },
        c3: { value: new THREE.Color() },
        c4: { value: new THREE.Color() },
        e: { value: new THREE.Vector4() },
      },
      vertexShader:
        "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec3 c0, c1, c2, c3, c4; uniform vec4 e; varying vec3 vP;
        void main(){ float el = asin(clamp(normalize(vP).y, -1.0, 1.0));
          vec3 c = mix(c0, c1, smoothstep(0.0, e.x, el));
          c = mix(c, c2, smoothstep(e.x, e.y, el));
          c = mix(c, c3, smoothstep(e.y, e.z, el));
          c = mix(c, c4, smoothstep(e.z, e.w, el));
          gl_FragColor = vec4(c, 1.0); }`,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(600, 36, 20), this.skyMat);
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
    this.sky.layers.set(NOINK);
    R.add(this.sky);

    // 3-tone cumulus clouds on NOINK (visible in street set and through room windows)
    const cloudMaps = [0, 1, 2, 3].map((k) => cloudHD(k, K.cloud));
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI * 0.8 + (i / 5) * Math.PI * 0.6;
      const d = 180 + (i % 3) * 35;
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: cloudMaps[i % 4],
          color: new THREE.Color(1.05, 1.05, 1.05),
          transparent: true,
          depthWrite: false,
          fog: false,
        })
      );
      const w = 48 + (i % 3) * 14;
      m.position.set(Math.cos(a) * d, 32 + (i % 3) * 12, Math.sin(a) * d);
      m.scale.set(w, w / 2, 1);
      m.layers.set(NOINK);
      this.clouds.push(m);
      R.add(m);
    }

    // Light rig
    this.hemi = new THREE.HemisphereLight(L.sky, L.ground, L.hemiI);
    this.sun = new THREE.DirectionalLight(L.sunCol, L.sunI);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    R.add(this.hemi, this.sun, this.sun.target);

    // Build active comedy set with sight-line rays
    const rays = computeSightLines(episode);
    this.setMeta = buildComedySet(episode.set, R, rays);

    this.swapFramesBySlot = {
      a: getExpressionSwapFrames(episode, "a"),
      b: getExpressionSwapFrames(episode, "b"),
      c: getExpressionSwapFrames(episode, "c"),
    };
  }

  get isIndoor(): boolean {
    return this.setMeta.isIndoor;
  }

  /** Camera-relative sun frozen per beat/shot (world.ts contract) */
  private shotSun(beatIdx: number, L: LightPreset): THREE.Vector3 {
    let v = this.sunCache.get(beatIdx);
    if (v) return v;
    const beat = this.episode.beats[beatIdx];
    const { cam } = evaluateCamera(this.episode, beat.start_frame);
    let fx = cam.look[0] - cam.pos[0];
    let fz = cam.look[2] - cam.pos[2];
    const fn = Math.hypot(fx, fz) || 1;
    fx /= fn;
    fz /= fn;
    const az = THREE.MathUtils.degToRad(L.az);
    const el = THREE.MathUtils.degToRad(L.el);
    const hx = fx * Math.cos(az) - fz * Math.sin(az);
    const hz = fz * Math.cos(az) + fx * Math.sin(az);
    v = new THREE.Vector3(hx * Math.cos(el), Math.sin(el), hz * Math.cos(el)).normalize();
    this.sunCache.set(beatIdx, v);
    return v;
  }

  private actor(i: number) {
    while (this.actors.length <= i) this.actors.push(new Actor(this.root));
    return this.actors[i];
  }

  private fx(i: number) {
    while (this.fxs.length <= i) this.fxs.push(new Fx(this.root));
    return this.fxs[i];
  }

  update(f: number, cam: THREE.PerspectiveCamera, scene: THREE.Scene): DofTarget {
    const ep = this.episode;
    const L = LIGHTS[ep.lighting];
    const K = LOOK[ep.lighting];

    const { cam: c, dof, beatIndex } = evaluateCamera(ep, f);
    const beat = ep.beats[beatIndex];

    // Camera setup
    cam.position.set(...c.pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(...c.look);
    cam.rotateZ(c.roll);
    cam.fov = c.fov;
    cam.near = 0.15;
    cam.far = 900;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    cam.layers.enable(NOINK);

    // Camera-relative sun frozen per beat + two-tone / CHAR uniforms
    const sunDir = this.shotSun(beatIndex, L);
    const focus = V(...c.look);
    this.hemi.color.set(L.sky);
    this.hemi.groundColor.set(L.ground);
    this.hemi.intensity = L.hemiI;
    this.sun.color.set(L.sunCol);
    this.sun.intensity = L.sunI;
    const Rr = 10;
    this.sun.position.copy(focus).addScaledVector(sunDir, 30);
    this.sun.target.position.copy(focus);
    const sc = this.sun.shadow.camera;
    sc.left = -Rr;
    sc.right = Rr;
    sc.top = Rr;
    sc.bottom = -Rr;
    sc.near = 2;
    sc.far = 90;
    sc.updateProjectionMatrix();
    this.sun.shadow.bias = L.bias;
    this.sun.shadow.normalBias = L.normalBias;

    TONE.uLitCol.value.set(...L.lit);
    TONE.uShadeCol.value.set(...L.shade);
    TONE.uShadeLift.value.set(...L.lift);
    TONE.uLambert.value = L.lambert;
    TONE.uSideK.value = L.sideK;
    TONE.uTerm.value = L.term;
    TONE.uBounce.value.set(...K.bounce);
    TONE.uSat.value = K.sat;

    CHAR.uCharTint.value.set(...L.charTint);
    CHAR.uCharShade.value = L.charShade;
    CHAR.uGrad.value = L.charGrad;
    CHAR.uBodyGrad.value = L.bodyGrad;
    CHAR.uSideTint.value.set(...L.sideTint);

    // Sky & fog (horizon matched, tone-map inverted)
    const su = this.skyMat.uniforms;
    K.sky.c.forEach((h, i) => untone(h, su["c" + i].value));
    const eRad = K.sky.e.map((deg) => THREE.MathUtils.degToRad(deg));
    su.e.value.set(eRad[1], eRad[2], eRad[3], eRad[4]);
    this.sky.position.copy(cam.position);
    untone(L.fog, this.fog.color);
    this.fog.near = L.fogNear;
    this.fog.far = L.fogFar;
    scene.fog = this.fog;
    scene.background = null;

    for (const cm of this.clouds) cm.lookAt(cam.position.x, cm.position.y, cam.position.z);

    // Stage 2D cast billboards + contact blobs + comic FX
    const slots = SET_METADATA[ep.set].slots;
    const beatTime = Math.max(0, (f - beat.start_frame) / ep.fps);
    const punchFrame = findPunchWordFrame(beat) ?? beat.start_frame;

    const actorInputs: ActorFrameInput[] = ep.cast.map((member) => {
      const { mouth, speaking } = evaluateMouth(beat, member.slot, f);
      const facing: -1 | 0 | 1 = member.slot === "a" ? 1 : member.slot === "b" ? -1 : 0;
      let sfxBurstU: number | undefined;
      if (member.slot === beat.speaker && isBurstSfx(beat.sfx)) {
        const u = (f - punchFrame) / 8;
        if (u >= 0 && u < 1) sfxBurstU = u;
      }
      return {
        slot: member.slot,
        character: member.character,
        pos: slots[member.slot],
        facing,
        expr: getSlotExpression(beat, member.slot),
        emote: getSlotEmote(beat, member.slot),
        mouth,
        speaking,
        beatTime,
        swapFrames: this.swapFramesBySlot[member.slot],
        sfxBurstU,
      };
    });

    const right = V(0, 0, 0).setFromMatrixColumn(cam.matrixWorld, 0);
    const st = buildCastStage(
      actorInputs,
      f,
      ep.fps,
      ep.lighting,
      cam.position,
      right,
      sunDir,
      this.setMeta.steamSpots
    );

    let ai = 0;
    const used: Actor[] = [];
    for (const p of st.places) {
      const a = this.actor(ai++);
      const [w, h, k] = p.size;
      a.r = this.pool.req(p.key, w, h, k, p.draw);
      a.mesh.visible = true;
      a.mesh.position.set(p.x, p.y, p.z);
      a.mesh.rotation.set(0, Math.atan2(cam.position.x - p.x, cam.position.z - p.z), 0);
      const sc2 = p.scale ?? 1;
      a.mesh.scale.set(sc2, sc2, sc2);
      a.mesh.castShadow = L.actorShadow;
      used.push(a);
    }
    for (let i = ai; i < this.actors.length; i++) this.actors[i].mesh.visible = false;

    let fi = 0;
    const fused: Fx[] = [];
    for (const p of st.fx) {
      const e = this.fx(fi++);
      e.r = this.pool.req(p.key, p.cw, p.ch, 1, p.draw);
      e.use(!!p.soft);
      e.mesh.visible = true;
      e.mesh.position.set(p.x, p.y, p.z);
      if (p.flat) e.mesh.rotation.set(-Math.PI / 2, 0, p.rot ?? 0);
      else {
        e.mesh.quaternion.copy(cam.quaternion);
        e.mesh.rotateZ(p.rot ?? 0);
      }
      e.mesh.scale.set(p.w, p.h, 1);
      fused.push(e);
    }
    for (let i = fi; i < this.fxs.length; i++) this.fxs[i].mesh.visible = false;

    this.pool.flush();
    for (const a of used) a.bind();
    for (const e of fused) e.bind();

    return dof;
  }
}

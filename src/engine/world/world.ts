// Complete Three.js Viral Storytelling World:
//   - 6 modular procedural 3D worlds (buildStoryWorld)
//   - 7 scene/prop/FX rigs (StoryRigsManager) with dynamic foreground prop autofocus
//   - Real-time Scene Anchor Registry + moving actors (crawling / running) + multi-character squads (count 1..5)
//   - Strict speaker-only lip-sync (ZERO ghost mouth movement when voice === "narrator")
import * as THREE from "three";
import { LIGHTS, LOOK, type LightPreset } from "./lights";
import { CHAR, TONE, untone } from "./shade";
import { NOINK } from "../post/ink";
import { cloudHD } from "../sets/paint";
import { V } from "../sets/build";
import { buildStoryWorld } from "../worlds";
import type { BuiltWorld } from "../worlds/types";
import { StoryRigsManager } from "../rigs";
import { Actor, Fx, Pool, buildCastStage, isBurstSfx, type ActorFrameInput } from "../characters/cast";
import {
  computeActorLivePos,
  evaluateCamera,
  evaluateStrictMouth,
  getActorSwapFrames,
  type DofTarget,
} from "../director";
import type { CastRole, Episode, LightingPreset } from "../../schema/episode.schema";

// Clean formation offsets when an actor spawns as a synchronized squad (count: 2..5)
const SQUAD_OFFSETS: [number, number][] = [
  [0, 0],
  [-0.65, -0.35],
  [0.65, -0.45],
  [-1.2, -0.75],
  [1.15, -0.82],
];

export class ComedyWorld {
  root = new THREE.Group();
  private episode: Episode;
  private storyWorld: BuiltWorld;
  private rigs: StoryRigsManager;
  private castMap = new Map<string, CastRole>();
  private pool = new Pool();
  private actors: Actor[] = [];
  private fxs: Fx[] = [];
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private fog = new THREE.Fog("#b8d0ec", 25, 300);
  private clouds: THREE.Mesh[] = [];
  private sunCache = new Map<string, THREE.Vector3>();
  private swapFramesByActor: Record<string, number[]>;

  constructor(episode: Episode) {
    this.episode = episode;
    const R = this.root;
    const L = LIGHTS[episode.lighting];
    const K = LOOK[episode.lighting];

    for (const c of episode.cast) this.castMap.set(c.id, c);

    // 5-stop elevation sky sphere (NOINK)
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

    this.hemi = new THREE.HemisphereLight(L.sky, L.ground, L.hemiI);
    this.sun = new THREE.DirectionalLight(L.sunCol, L.sunI);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    R.add(this.hemi, this.sun, this.sun.target);

    this.storyWorld = buildStoryWorld(episode.world, episode.world_config, R);
    this.rigs = new StoryRigsManager(R, this.storyWorld);
    this.swapFramesByActor = getActorSwapFrames(episode);
  }

  get isIndoor(): boolean {
    return this.storyWorld.isIndoor;
  }

  private shotSun(shotIdx: number, lightKey: LightingPreset, L: LightPreset): THREE.Vector3 {
    const ck = `${shotIdx}|${lightKey}`;
    let v = this.sunCache.get(ck);
    if (v) return v;
    const shot = this.episode.shots[shotIdx];
    const { cam } = evaluateCamera(this.episode, this.storyWorld.anchors, shot.start_frame);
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
    this.sunCache.set(ck, v);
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

  update(
    f: number,
    cam: THREE.PerspectiveCamera,
    scene: THREE.Scene
  ): { dof: DofTarget; activeLighting: LightingPreset } {
    const ep = this.episode;
    const { cam: c, dof, shotIndex, shotProgress } = evaluateCamera(ep, this.storyWorld.anchors, f);
    const shot = ep.shots[shotIndex];
    const activeLighting: LightingPreset = shot.lighting_override ?? ep.lighting;
    const L = LIGHTS[activeLighting];
    const K = LOOK[activeLighting];
    const timeSec = f / ep.fps;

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

    const sunDir = this.shotSun(shotIndex, activeLighting, L);
    const focus = V(...c.look);
    this.hemi.color.set(L.sky);
    this.hemi.groundColor.set(L.ground);
    this.hemi.intensity = L.hemiI;
    this.sun.color.set(L.sunCol);
    this.sun.intensity = L.sunI;
    const Rr = 14;
    this.sun.position.copy(focus).addScaledVector(sunDir, 34);
    this.sun.target.position.copy(focus);
    const sc = this.sun.shadow.camera;
    sc.left = -Rr;
    sc.right = Rr;
    sc.top = Rr;
    sc.bottom = -Rr;
    sc.near = 2;
    sc.far = 96;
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

    for (const cm of this.clouds) {
      cm.visible = activeLighting !== "night_moon";
      cm.lookAt(cam.position.x, cm.position.y, cam.position.z);
    }

    // Update 3D world animations + JSON storytelling rigs
    this.storyWorld.update(timeSec, shot, shotProgress);
    const activePropWorldPos = this.rigs.update(timeSec, shot, shotProgress, cam);

    // DYNAMIC FOREGROUND PROP AUTOFOCUS:
    // Whenever Newspaper, CCTV, X-Ray, Calendar/Gauge, Explosion, or BulletTime is active,
    // snap LensBlur focal distance directly onto that prop's world coordinates!
    const finalDof: DofTarget = activePropWorldPos
      ? {
          focus: [activePropWorldPos.x, activePropWorldPos.y, activePropWorldPos.z],
          cInf: shot.rig?.type === "explosion_climax" ? 4 : 11,
        }
      : dof;

    // Stage active 2D cast members (with real-time movement + squad count 1..5 + strict speaker-only lip-sync)
    const shotTime = Math.max(0, (f - shot.start_frame) / ep.fps);
    const actorInputs: ActorFrameInput[] = [];
    for (const a of shot.actors) {
      if (!a.visible) continue;
      const baseRole = this.castMap.get(a.id);
      if (!baseRole) continue;
      const live = computeActorLivePos(a, this.storyWorld.anchors, shotProgress);
      const { mouth, speaking } = evaluateStrictMouth(shot, a.id, f);
      const squadCount = Math.max(1, Math.min(5, a.count ?? 1));

      for (let si = 0; si < squadCount; si++) {
        const [ox, oz] = SQUAD_OFFSETS[si] ?? [0, 0];
        const role: CastRole =
          si === 0 ? baseRole : { ...baseRole, id: `${baseRole.id}_${si}`, seed: baseRole.seed + si * 19 };
        let sfxBurstU: number | undefined;
        if (si === 0 && isBurstSfx(shot.sfx) && (speaking || a.gag_fx === "anger_purple")) {
          const u = (f - shot.start_frame) / 8;
          if (u >= 0 && u < 1) sfxBurstU = u;
        }
        actorInputs.push({
          role,
          pos: [live.pos[0] + ox, live.pos[1], live.pos[2] + oz],
          facing: a.facing,
          expr: a.expression,
          pose: a.pose,
          mouth: si === 0 ? mouth : "closed",
          mouthMood: a.mouth_mood,
          speaking: si === 0 ? speaking : false,
          gagFx: si === 0 ? a.gag_fx : "none",
          shotTime: shotTime + si * 0.08,
          swapFrames: this.swapFramesByActor[a.id] ?? [],
          sfxBurstU,
        });
      }
    }

    const right = V(0, 0, 0).setFromMatrixColumn(cam.matrixWorld, 0);
    const st = buildCastStage(actorInputs, f, ep.fps, activeLighting, cam.position, right, sunDir);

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

    return { dof: finalDof, activeLighting };
  }
}

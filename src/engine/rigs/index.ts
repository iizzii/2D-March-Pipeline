// StoryRigsManager: Unified JSON-triggerable controller for all 7 visual storytelling rigs
// WITH dynamic foreground prop autofocus world-position reporting (zero blurry foreground props!).
import * as THREE from "three";
import { NOINK } from "../post/ink";
import {
  drawNewspaperCanvas,
  drawScreenMonitorCanvas,
  drawSpeedLinesCanvas,
  drawTimeGaugeCanvas,
} from "./propCanvas";
import type { Shot } from "../../schema/episode.schema";
import type { BuiltWorld } from "../worlds/types";

const smoother = (u: number) => {
  const x = Math.max(0, Math.min(1, u));
  return x * x * x * (x * (6 * x - 15) + 10);
};

const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3();

function makePropCard(w: number, h: number, cw: number, ch: number) {
  const cv = document.createElement("canvas");
  cv.width = cw;
  cv.height = ch;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  // depthWrite: true so LensBlur reads the exact prop depth at ~2.25m and renders it 100% razor-sharp!
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    alphaTest: 0.05,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.layers.set(NOINK);
  mesh.visible = false;
  mesh.renderOrder = 3;
  return { cv, tex, mesh };
}

export class StoryRigsManager {
  private root: THREE.Group;
  private world: BuiltWorld;

  private newspaper = makePropCard(1.06, 1.32, 768, 960);
  private screen = makePropCard(1.22, 0.92, 860, 650);
  private gauge = makePropCard(1.18, 0.96, 840, 680);
  private lastNewsKey = "";

  // ExplosionClimaxRig group
  private expGroup = new THREE.Group();
  private expCore: THREE.Mesh;
  private expPuffs: { mesh: THREE.Mesh; dir: THREE.Vector3; spd: number }[] = [];
  private expDebris: { mesh: THREE.Mesh; dir: THREE.Vector3; spd: number }[] = [];
  private expFlash: THREE.Mesh;

  // BulletTimeRig group
  private bulletGroup = new THREE.Group();
  private bulletShell: THREE.Mesh;
  private bulletRings: THREE.Mesh[] = [];
  private speedLines = makePropCard(2.4, 2.4, 512, 512);

  private origEmissive = new Map<THREE.Mesh, { col: THREE.Color; intensity: number }>();

  constructor(parent: THREE.Object3D, world: BuiltWorld) {
    this.root = new THREE.Group();
    this.world = world;
    parent.add(this.root);

    this.root.add(this.newspaper.mesh, this.screen.mesh, this.gauge.mesh);

    // ---- ExplosionClimaxRig ----
    this.expCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 16, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 2.2, 1.0) })
    );
    this.expCore.layers.set(NOINK);
    this.expGroup.add(this.expCore);

    const puffCols = [
      new THREE.Color(2.2, 1.05, 0.25),
      new THREE.Color(1.9, 0.55, 0.15),
      new THREE.Color(0.95, 0.35, 0.22),
      new THREE.Color(0.32, 0.28, 0.34),
    ];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const elev = ((i % 3) - 0.7) * 0.65;
      const dir = new THREE.Vector3(Math.cos(a), 0.45 + elev, Math.sin(a) * 0.5).normalize();
      const m = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.34 + (i % 3) * 0.1, 1),
        new THREE.MeshBasicMaterial({ color: puffCols[i % puffCols.length] })
      );
      m.layers.set(NOINK);
      this.expGroup.add(m);
      this.expPuffs.push({ mesh: m, dir, spd: 1.4 + (i % 4) * 0.55 });
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + 0.2;
      const dir = new THREE.Vector3(Math.cos(a) * 1.1, 0.8 + (i % 3) * 0.35, Math.sin(a) * 0.6).normalize();
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.14, 0.14),
        new THREE.MeshBasicMaterial({ color: i % 2 ? "#3b323e" : "#c78642" })
      );
      m.layers.set(NOINK);
      this.expGroup.add(m);
      this.expDebris.push({ mesh: m, dir, spd: 3.1 + (i % 4) * 0.7 });
    }
    this.expFlash = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.75, 28),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 2.7, 1.9), side: THREE.DoubleSide })
    );
    this.expFlash.layers.set(NOINK);
    this.expGroup.add(this.expFlash);
    this.expGroup.visible = false;
    this.root.add(this.expGroup);

    // ---- BulletTimeRig ----
    this.bulletShell = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.11, 0.42, 16).rotateZ(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: "#e6b84c", metalness: 0.4, roughness: 0.3 })
    );
    this.bulletShell.layers.set(NOINK);
    this.bulletGroup.add(this.bulletShell);
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.18 + i * 0.14, 0.015, 8, 24).rotateY(Math.PI / 2),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(1.8, 2.2, 2.6),
          transparent: true,
          opacity: 0.75 - i * 0.2,
        })
      );
      ring.position.x = -0.15 - i * 0.22;
      ring.layers.set(NOINK);
      this.bulletGroup.add(ring);
      this.bulletRings.push(ring);
    }
    this.speedLines.mesh.position.set(0, 0, -0.5);
    this.bulletGroup.add(this.speedLines.mesh);
    this.bulletGroup.visible = false;
    this.root.add(this.bulletGroup);

    for (const m of this.world.thermalTargets) {
      const mat = m.material as THREE.MeshLambertMaterial;
      if (mat && mat.emissive) {
        this.origEmissive.set(m, { col: mat.emissive.clone(), intensity: mat.emissiveIntensity ?? 1 });
      }
    }
  }

  private placeInFrontOfCam(obj: THREE.Object3D, cam: THREE.PerspectiveCamera, dist: number, offsetY = 0.12, tiltZ = 0) {
    cam.getWorldDirection(_fwd);
    _up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    obj.position.copy(cam.position).addScaledVector(_fwd, dist).addScaledVector(_up, offsetY);
    obj.quaternion.copy(cam.quaternion);
    if (tiltZ) obj.rotateZ(tiltZ);
  }

  private setThermalHeat(heat: number) {
    const h = Math.max(0, Math.min(1, heat));
    for (const m of this.world.thermalTargets) {
      const mat = m.material as THREE.MeshLambertMaterial;
      if (!mat || !mat.emissive) continue;
      if (h <= 0.005) {
        const orig = this.origEmissive.get(m);
        if (orig) {
          mat.emissive.copy(orig.col);
          mat.emissiveIntensity = orig.intensity;
        }
        continue;
      }
      const col = new THREE.Color();
      if (h < 0.35) {
        col.setRGB(0.38 * (h / 0.35), 0.06 * (h / 0.35), 0.45 * (h / 0.35));
      } else if (h < 0.7) {
        const u = (h - 0.35) / 0.35;
        col.setRGB(0.38 + u * 0.72, 0.06 + u * 0.16, 0.45 - u * 0.08);
      } else {
        const u = (h - 0.7) / 0.3;
        col.setRGB(1.1 + u * 0.85, 0.22 + u * 1.45, 0.37 + u * 0.78);
      }
      mat.emissive.copy(col);
      mat.emissiveIntensity = 1.0 + h * 0.8;
    }
  }

  /**
   * Updates all active storytelling rigs.
   * Returns the world position of any active foreground prop rig (Newspaper, ScreenMonitor, TimeGauge, BulletTime)
   * so LensBlur snaps uFocusDist directly onto it (100% razor-sharp props with cinematic soft background!).
   */
  update(timeSec: number, shot: Shot, shotProgress: number, cam: THREE.PerspectiveCamera): THREE.Vector3 | null {
    this.newspaper.mesh.visible = false;
    this.screen.mesh.visible = false;
    this.gauge.mesh.visible = false;
    this.expGroup.visible = false;
    this.bulletGroup.visible = false;
    this.speedLines.mesh.visible = false;
    this.setThermalHeat(0);

    const rig = shot.rig;
    if (!rig) return null;

    if (rig.type === "cutaway_reveal") {
      const open = rig.start_open + (rig.end_open - rig.start_open) * smoother(shotProgress);
      for (const p of this.world.cutawayPanels) {
        p.mesh.position.copy(p.closedPos).addScaledVector(p.openOffset, open);
        if (p.closedRot && p.openRot) {
          p.mesh.rotation.set(
            p.closedRot.x + (p.openRot.x - p.closedRot.x) * open,
            p.closedRot.y + (p.openRot.y - p.closedRot.y) * open,
            p.closedRot.z + (p.openRot.z - p.closedRot.z) * open
          );
        }
        p.mesh.visible = open < 0.99;
      }
      return null;
    }

    if (rig.type === "newspaper") {
      const key = `${rig.paper_name}|${rig.headline}|${rig.subhead}|${rig.illustration}`;
      if (key !== this.lastNewsKey) {
        drawNewspaperCanvas(this.newspaper.cv, rig.paper_name, rig.headline, rig.subhead, rig.illustration);
        this.newspaper.tex.needsUpdate = true;
        this.lastNewsKey = key;
      }
      this.newspaper.mesh.visible = true;
      const pop = 0.90 + 0.10 * smoother(Math.min(1, shotProgress * 4.0));
      this.newspaper.mesh.scale.setScalar(pop);
      const dist = 2.38 - shotProgress * 0.22;
      const tilt = -0.045 + shotProgress * 0.035;
      this.placeInFrontOfCam(this.newspaper.mesh, cam, dist, 0.14, tilt);
      return this.newspaper.mesh.position.clone();
    }

    if (rig.type === "screen_monitor") {
      drawScreenMonitorCanvas(
        this.screen.cv,
        rig.mode,
        rig.cam_label,
        rig.readout_label,
        rig.silhouette,
        timeSec,
        shotProgress
      );
      this.screen.tex.needsUpdate = true;
      this.screen.mesh.visible = true;
      const dist = 2.42 - shotProgress * 0.20;
      this.placeInFrontOfCam(this.screen.mesh, cam, dist, 0.14, 0.015 * Math.sin(shotProgress * 3));
      return this.screen.mesh.position.clone();
    }

    if (rig.type === "time_gauge") {
      drawTimeGaugeCanvas(
        this.gauge.cv,
        rig.start_month,
        rig.end_month,
        rig.temp_start,
        rig.temp_end,
        rig.show_caliper,
        shotProgress
      );
      this.gauge.tex.needsUpdate = true;
      this.gauge.mesh.visible = true;
      const dist = 2.44 - shotProgress * 0.20;
      this.placeInFrontOfCam(this.gauge.mesh, cam, dist, 0.14, -0.02 + shotProgress * 0.03);
      return this.gauge.mesh.position.clone();
    }

    if (rig.type === "thermal_glow") {
      const heat = rig.start_heat + (rig.end_heat - rig.start_heat) * smoother(shotProgress);
      this.setThermalHeat(heat);
      return null;
    }

    if (rig.type === "explosion_climax") {
      this.expGroup.visible = true;
      this.expGroup.position.set(rig.anchor[0], rig.anchor[1], rig.anchor[2]);
      // Continuous smooth expansion across full shotProgress (never freezes during post-climax hold!)
      const t = Math.max(0.02, shotProgress);
      const grow = 0.35 + Math.pow(t, 0.55) * 2.25 * rig.intensity;
      this.expCore.scale.setScalar(Math.max(0.08, grow * (1 - t * 0.32)));
      for (const p of this.expPuffs) {
        p.mesh.position.copy(p.dir).multiplyScalar(t * p.spd * rig.intensity);
        p.mesh.position.y += t * 0.45;
        const s = (0.5 + t * 1.45) * (1 - t * 0.22) * rig.intensity;
        p.mesh.scale.setScalar(Math.max(0.08, s));
      }
      for (const d of this.expDebris) {
        d.mesh.position.copy(d.dir).multiplyScalar(t * d.spd * rig.intensity);
        d.mesh.position.y -= 1.8 * t * t;
        d.mesh.rotation.set(t * 8, t * 6, t * 5);
      }
      this.expFlash.quaternion.copy(cam.quaternion);
      const flashS = 0.6 + t * 3.8 * rig.intensity;
      this.expFlash.scale.setScalar(flashS);
      this.expFlash.visible = t < 0.72;
      return this.expGroup.position.clone();
    }

    if (rig.type === "bullet_time") {
      this.bulletGroup.visible = true;
      this.speedLines.mesh.visible = true;
      drawSpeedLinesCanvas(this.speedLines.cv, timeSec);
      this.speedLines.tex.needsUpdate = true;
      this.placeInFrontOfCam(this.bulletGroup, cam, 2.2, 0.12, 0);
      this.bulletShell.rotation.x = timeSec * 18;
      this.bulletShell.position.x = -0.35 + shotProgress * 0.7;
      this.bulletRings.forEach((r, i) => {
        const s = 0.8 + ((timeSec * 3 + i * 0.33) % 1) * 0.9;
        r.scale.setScalar(s);
      });
      return this.bulletGroup.position.clone();
    }

    return null;
  }
}

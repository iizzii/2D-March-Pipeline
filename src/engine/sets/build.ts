// Reusable 3D comedy sets (couch, office, cafe, street), ported from templates/bridge/build.ts.
// Includes merged Batch geometry, twoTone material cache, smooth cartoon vegetation, sight-line culling,
// and pre-verified collision-free slot anchors + camera presets per set.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  asphaltHD,
  cafeTileHD,
  carpetHD,
  ctex,
  facadeHD,
  fabricHD,
  menuBoardTex,
  monitorScreenTex,
  plasterWallHD,
  rng,
  sidewalkHD,
  wallArtTex,
  whiteboardTex,
  woodFloorHD,
} from "./paint";
import { twoTone } from "../world/shade";
import { NOINK } from "../post/ink";
export type SetName = "couch" | "office" | "cafe" | "street";
export type SlotId = "a" | "b" | "c";

export type V3 = [number, number, number];
export const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// ---------------- shared twoTone material cache ----------------
const mats = new Map<string, THREE.Material>();
export const lam = (key: string, make: () => THREE.MeshLambertMaterialParameters) => {
  let m = mats.get(key) as THREE.MeshLambertMaterial | undefined;
  if (!m) {
    m = twoTone(new THREE.MeshLambertMaterial(make()));
    mats.set(key, m);
  }
  return m;
};

// ---------------- geometry helpers ----------------
const f32 = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) => {
  const out = new Float32Array(a.count * a.itemSize);
  for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = a.getComponent(i, k);
  return new THREE.Float32BufferAttribute(out, a.itemSize);
};

export const quad = (
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  d: THREE.Vector3,
  u1 = 1,
  v1 = 1,
  u0 = 0,
  v0 = 0
) => {
  const g = new THREE.BufferGeometry();
  const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(d, a)).normalize();
  g.setAttribute("position", new THREE.Float32BufferAttribute([a, b, c, a, c, d].flatMap((v) => [v.x, v.y, v.z]), 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 2, 3, 4, 5].flatMap(() => [n.x, n.y, n.z]), 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1], 2));
  return g;
};

export const boxGeo = (min: THREE.Vector3, max: THREE.Vector3, tile = 0, bottom = false) => {
  const [x0, y0, z0] = [min.x, min.y, min.z];
  const [x1, y1, z1] = [max.x, max.y, max.z];
  const t = (a: number) => (tile ? a / tile : 1);
  const w = x1 - x0;
  const h = y1 - y0;
  const d = z1 - z0;
  const faces = [
    quad(V(x0, y0, z1), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z1), t(w), t(h)),
    quad(V(x1, y0, z0), V(x0, y0, z0), V(x0, y1, z0), V(x1, y1, z0), t(w), t(h)),
    quad(V(x0, y0, z0), V(x0, y0, z1), V(x0, y1, z1), V(x0, y1, z0), t(d), t(h)),
    quad(V(x1, y0, z1), V(x1, y0, z0), V(x1, y1, z0), V(x1, y1, z1), t(d), t(h)),
    quad(V(x0, y1, z1), V(x1, y1, z1), V(x1, y1, z0), V(x0, y1, z0), t(w), t(d)),
  ];
  if (bottom) faces.push(quad(V(x0, y0, z0), V(x1, y0, z0), V(x1, y0, z1), V(x0, y0, z1), t(w), t(d)));
  return mergeGeometries(faces, false);
};

export class Batch {
  private g = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(geo: THREE.BufferGeometry, mat: THREE.Material, m?: THREE.Matrix4) {
    const src = geo.index ? geo.toNonIndexed() : geo;
    const x = new THREE.BufferGeometry();
    x.setAttribute("position", f32(src.attributes.position));
    if (src.attributes.normal) x.setAttribute("normal", f32(src.attributes.normal));
    else x.computeVertexNormals();
    x.setAttribute(
      "uv",
      src.attributes.uv ? f32(src.attributes.uv) : new THREE.Float32BufferAttribute(new Float32Array(src.attributes.position.count * 2), 2)
    );
    if (m) x.applyMatrix4(m);
    const l = this.g.get(mat);
    if (l) l.push(x);
    else this.g.set(mat, [x]);
  }

  build(parent: THREE.Object3D, cast = true, receive = true) {
    for (const [mat, list] of this.g) {
      const mesh = new THREE.Mesh(mergeGeometries(list, false), mat);
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
    }
    this.g.clear();
  }
}

// ---------------- sight-line culling (ported from build.ts) ----------------
export type Ray = { o: THREE.Vector3; d: THREE.Vector3; len: number; core: boolean };

export const inTheWay = (
  rays: Ray[],
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  coreOnly = false
) => {
  for (const { o, d, len, core } of rays) {
    if (coreOnly && !core) continue;
    let t0 = 0;
    let t1 = len;
    for (const [oo, dd, a, b] of [
      [o.x, d.x, x0, x1],
      [o.y, d.y, y0, y1],
      [o.z, d.z, z0, z1],
    ]) {
      if (Math.abs(dd) < 1e-9) {
        if (oo < a || oo > b) t0 = Infinity;
        continue;
      }
      const ta = (a - oo) / dd;
      const tb = (b - oo) / dd;
      t0 = Math.max(t0, Math.min(ta, tb));
      t1 = Math.min(t1, Math.max(ta, tb));
    }
    if (t0 <= t1) return true;
  }
  return false;
};

// ---------------- smooth cartoon vegetation (ported from build.ts) ----------------
const LEAF_COLS = ["#5aa83c", "#4c9a37", "#69b545", "#55a243"];
const leafTex = (i: number) =>
  ctex("leafHD" + i, 256, 128, (g, r) => {
    const base = new THREE.Color(LEAF_COLS[i % LEAF_COLS.length]);
    const top = base.clone().offsetHSL(0.012, 0.03, 0.08);
    const bot = base.clone().offsetHSL(-0.015, 0, -0.08);
    const gr = g.createLinearGradient(0, 0, 0, 128);
    gr.addColorStop(0, "#" + top.getHexString());
    gr.addColorStop(0.45, "#" + base.getHexString());
    gr.addColorStop(1, "#" + bot.getHexString());
    g.fillStyle = gr;
    g.fillRect(0, 0, 256, 128);
    for (let k = 0; k < 32; k++) {
      const x = r() * 256;
      const y = 12 + r() * 104;
      const rad = 5 + r() * 8;
      g.strokeStyle = y < 64 ? "rgba(225,255,170,0.22)" : "rgba(20,70,30,0.2)";
      g.lineWidth = 2.5;
      g.beginPath();
      g.arc(x, y + rad * 0.6, rad, Math.PI * 1.15, Math.PI * 1.85);
      g.stroke();
    }
  });

const addCartoonPlant = (b: Batch, x: number, y: number, z: number, h: number, seed: number, potted = true) => {
  const r = rng(seed);
  const leaf = lam("leafHD" + (seed % 4), () => ({ map: leafTex(seed % 4) }));
  const bark = lam("barkHD", () => ({ color: "#8a5a3a" }));
  const potM = lam("terracottaPot", () => ({ color: "#c96f4b" }));
  const lobe = new THREE.SphereGeometry(1, 16, 12);
  let baseY = y;
  if (potted) {
    const ph = h * 0.28;
    b.add(
      new THREE.CylinderGeometry(h * 0.16, h * 0.12, ph, 14).translate(0, ph / 2, 0),
      potM,
      new THREE.Matrix4().makeTranslation(x, y, z)
    );
    b.add(
      new THREE.CylinderGeometry(h * 0.175, h * 0.165, ph * 0.18, 14).translate(0, ph * 0.92, 0),
      potM,
      new THREE.Matrix4().makeTranslation(x, y, z)
    );
    baseY = y + ph * 0.85;
  }
  const stemH = h * (potted ? 0.36 : 0.48);
  b.add(
    new THREE.CylinderGeometry(h * 0.028, h * 0.048, stemH, 10).translate(0, stemH / 2, 0),
    bark,
    new THREE.Matrix4().makeTranslation(x, baseY, z)
  );
  const cy = baseY + stemH * 0.95;
  const put = (dx: number, dy: number, dz: number, rad: number) =>
    b.add(lobe, leaf, new THREE.Matrix4().compose(V(x + dx, cy + dy, z + dz), new THREE.Quaternion(), V(rad, rad * 0.9, rad)));
  put(0, h * 0.14, 0, h * 0.24);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + r() * 0.5;
    put(Math.cos(a) * h * 0.16, h * 0.04 + (r() - 0.5) * h * 0.06, Math.sin(a) * h * 0.16, h * (0.16 + r() * 0.04));
  }
  put(0, h * 0.28, 0, h * 0.15);
};

// ---------------- Verified set anchors & geometry builders ----------------
export type SetMetadata = {
  slots: Record<SlotId, V3>;
  isIndoor: boolean;
  steamSpots: V3[];
};

export const SET_METADATA: Record<SetName, SetMetadata> = {
  couch: {
    slots: { a: [-0.76, 0, 0.0], b: [0.76, 0, 0.0], c: [0.0, 0, -0.5] },
    isIndoor: true,
    steamSpots: [],
  },
  office: {
    slots: { a: [-0.76, 0, 0.0], b: [0.76, 0, 0.0], c: [0.0, 0, -0.45] },
    isIndoor: true,
    steamSpots: [],
  },
  cafe: {
    slots: { a: [-0.78, 0, 0.0], b: [0.78, 0, 0.0], c: [0.0, 0, -0.45] },
    isIndoor: true,
    steamSpots: [
      [-0.24, 0.94, -1.0],
      [0.24, 0.94, -1.0],
    ],
  },
  street: {
    slots: { a: [-0.78, 0, 0.0], b: [0.78, 0, 0.0], c: [0.0, 0, -0.45] },
    isIndoor: false,
    steamSpots: [],
  },
};

const addFramedPoster = (
  parent: THREE.Object3D,
  b: Batch,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  tex: THREE.Texture,
  frameCol = "#5c3d28"
) => {
  const fm = lam("frame_" + frameCol, () => ({ color: frameCol }));
  const t = 0.06;
  b.add(boxGeo(V(x - w / 2 - t, y - h / 2 - t, z - 0.03), V(x + w / 2 + t, y + h / 2 + t, z + 0.03)), fm);
  // Unlit painted face so wall art / whiteboards / menus never turn muddy in shadow (SKILL.md readability rule)
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, color: 0xf0eee8 })
  );
  face.position.set(x, y, z + 0.036);
  face.layers.set(NOINK);
  parent.add(face);
};

// ---------------- 1. COUCH (Apartment Living Room) ----------------
function buildCouchSet(root: THREE.Object3D, rays: Ray[]) {
  const props = new Batch();
  const shell = new Batch();

  const floorM = lam("couchFloor", () => ({ map: woodFloorHD() }));
  const wallM = lam("couchWall", () => ({ map: plasterWallHD("couchWallTex", "#f2e1c7") }));
  const trimM = lam("couchTrim", () => ({ color: "#f6efe2" }));
  const rugM = lam("couchRug", () => ({ map: fabricHD("rugTex", "#d4846a") }));
  const couchM = lam("couchFabric", () => ({ map: fabricHD("couchFab", "#4f7c8a") }));
  const pillow1M = lam("pillow1", () => ({ color: "#e6b44c" }));
  const pillow2M = lam("pillow2", () => ({ color: "#df705a" }));
  const woodM = lam("walnutWood", () => ({ map: woodFloorHD("walnutTex", ["#9a663c", "#8f5d35", "#a46f43"]) }));
  const mugM = lam("mugWhite", () => ({ color: "#f5f1e6" }));

  // Floor & walls (shell casts no shadow so directional key lights interior cleanly)
  shell.add(quad(V(-5.5, 0, 8.5), V(5.5, 0, 8.5), V(5.5, 0, -3.5), V(-5.5, 0, -3.5), 5.5, 6), floorM);
  // Back wall with a window opening on the left (x: -4.2 to -1.7, y: 1.15 to 3.05)
  shell.add(quad(V(-5.5, 0, -3.5), V(-4.2, 0, -3.5), V(-4.2, 4.4, -3.5), V(-5.5, 4.4, -3.5), 0.7, 2.2), wallM);
  shell.add(quad(V(-1.7, 0, -3.5), V(5.5, 0, -3.5), V(5.5, 4.4, -3.5), V(-1.7, 4.4, -3.5), 3.6, 2.2), wallM);
  shell.add(quad(V(-4.2, 0, -3.5), V(-1.7, 0, -3.5), V(-1.7, 1.15, -3.5), V(-4.2, 1.15, -3.5), 1.2, 0.6), wallM);
  shell.add(quad(V(-4.2, 3.05, -3.5), V(-1.7, 3.05, -3.5), V(-1.7, 4.4, -3.5), V(-4.2, 4.4, -3.5), 1.2, 0.7), wallM);
  // Side walls
  shell.add(quad(V(-5.5, 0, 8.5), V(-5.5, 0, -3.5), V(-5.5, 4.4, -3.5), V(-5.5, 4.4, 8.5), 6, 2.2), wallM);
  shell.add(quad(V(5.5, 0, -3.5), V(5.5, 0, 8.5), V(5.5, 4.4, 8.5), V(5.5, 4.4, -3.5), 6, 2.2), wallM);
  // Baseboards & window frame
  shell.add(boxGeo(V(-5.5, 0, -3.48), V(5.5, 0.16, -3.42)), trimM);
  props.add(boxGeo(V(-4.26, 1.1, -3.56), V(-1.64, 1.2, -3.38)), trimM);
  props.add(boxGeo(V(-4.26, 3.0, -3.56), V(-1.64, 3.1, -3.38)), trimM);
  props.add(boxGeo(V(-4.26, 1.1, -3.56), V(-4.16, 3.1, -3.38)), trimM);
  props.add(boxGeo(V(-1.74, 1.1, -3.56), V(-1.64, 3.1, -3.38)), trimM);
  props.add(boxGeo(V(-2.98, 1.15, -3.52), V(-2.92, 3.05, -3.44)), trimM);
  props.add(boxGeo(V(-4.2, 2.08, -3.52), V(-1.7, 2.14, -3.44)), trimM);

  // Soft woven area rug under character slots
  shell.add(boxGeo(V(-2.2, 0, -2.2), V(2.2, 0.012, 1.3), 2), rugM);

  // Stylized mid-century couch centered behind characters (z: -2.55 to -1.55)
  props.add(boxGeo(V(-1.55, 0.16, -2.55), V(1.55, 0.52, -1.55), 1.5, true), couchM); // seat base
  props.add(boxGeo(V(-1.55, 0.52, -2.55), V(1.55, 1.18, -2.2), 1.5, true), couchM); // backrest
  props.add(boxGeo(V(-1.72, 0.16, -2.55), V(-1.42, 0.82, -1.52), 1.5, true), couchM); // left arm
  props.add(boxGeo(V(1.42, 0.16, -2.55), V(1.72, 0.82, -1.52), 1.5, true), couchM); // right arm
  // Seat cushions
  props.add(boxGeo(V(-1.4, 0.5, -2.22), V(-0.03, 0.66, -1.52), 1.2), couchM);
  props.add(boxGeo(V(0.03, 0.5, -2.22), V(1.4, 0.66, -1.52), 1.2), couchM);
  // Wooden legs
  for (const lx of [-1.58, 1.58]) {
    for (const lz of [-2.45, -1.65]) {
      props.add(new THREE.CylinderGeometry(0.04, 0.03, 0.18, 8).translate(lx, 0.09, lz), woodM);
    }
  }
  // Throw pillows
  const pGeo = new THREE.BoxGeometry(0.42, 0.42, 0.14);
  props.add(pGeo, pillow1M, new THREE.Matrix4().compose(V(-1.12, 0.86, -2.06), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, 0.25, 0.12)), V(1, 1, 1)));
  props.add(pGeo, pillow2M, new THREE.Matrix4().compose(V(1.12, 0.86, -2.06), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.18, -0.22, -0.1)), V(1, 1, 1)));

  // Coffee table slightly off-axis in foreground-right (clear of character sightlines!)
  const tx = 1.65;
  const tz = -0.78;
  if (!inTheWay(rays, tx - 0.45, tx + 0.45, 0, 0.6, tz - 0.35, tz + 0.35, true)) {
    props.add(new THREE.CylinderGeometry(0.46, 0.46, 0.06, 20).translate(tx, 0.44, tz), woodM);
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3 + 0.4;
      props.add(
        new THREE.CylinderGeometry(0.03, 0.025, 0.44, 8).translate(tx + Math.cos(a) * 0.28, 0.22, tz + Math.sin(a) * 0.28),
        woodM
      );
    }
    // Ceramic mug on table
    props.add(new THREE.CylinderGeometry(0.055, 0.05, 0.11, 12).translate(tx - 0.12, 0.525, tz + 0.08), mugM);
  }

  // Standing floor lamp left of couch with warm glowing shade (subtle HDR bloom)
  const lpx = -2.25;
  const lpz = -2.15;
  props.add(new THREE.CylinderGeometry(0.22, 0.24, 0.05, 16).translate(lpx, 0.025, lpz), lam("lampMetal", () => ({ color: "#3d424d" })));
  props.add(new THREE.CylinderGeometry(0.026, 0.03, 1.68, 10).translate(lpx, 0.86, lpz), lam("lampMetal", () => ({ color: "#3d424d" })));
  const shadeMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.18, 0.3, 0.36, 18, 1, true),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(1.45, 1.24, 0.85), side: THREE.DoubleSide })
  );
  shadeMesh.position.set(lpx, 1.78, lpz);
  shadeMesh.layers.set(NOINK);
  root.add(shadeMesh);

  // Framed wall art above couch
  addFramedPoster(root, props, 0.25, 2.22, -3.45, 1.45, 1.05, wallArtTex());

  // Bookshelf on back-right wall
  const bsx = 2.45;
  const bsz = -3.15;
  props.add(boxGeo(V(bsx - 0.55, 0, bsz - 0.25), V(bsx + 0.55, 2.05, bsz + 0.25), 1.5), woodM);
  const bookCols = ["#d95b4c", "#4d85b8", "#e6b44c", "#589e67", "#8d63a8"];
  for (let sh = 0; sh < 4; sh++) {
    const sy = 0.28 + sh * 0.44;
    for (let bIdx = 0; bIdx < 6; bIdx++) {
      const col = bookCols[(sh * 3 + bIdx) % bookCols.length];
      const bx = bsx - 0.42 + bIdx * 0.14;
      const bh = 0.24 + ((sh + bIdx) % 3) * 0.04;
      props.add(boxGeo(V(bx, sy, bsz + 0.06), V(bx + 0.1, sy + bh, bsz + 0.27)), lam("book_" + col, () => ({ color: col })));
    }
  }

  // Potted cartoon plant near window
  addCartoonPlant(props, -2.55, 0, -2.85, 1.35, 17, true);

  shell.build(root, false, true);
  props.build(root, true, true);
}

// ---------------- 2. OFFICE (Cubicle & Desk Setup) ----------------
function buildOfficeSet(root: THREE.Object3D, _rays: Ray[]) {
  const props = new Batch();
  const shell = new Batch();

  const carpetM = lam("officeCarpet", () => ({ map: carpetHD() }));
  const wallM = lam("officeWall", () => ({ map: plasterWallHD("officeWallTex", "#e7ecf2") }));
  const cubM = lam("cubicleFabric", () => ({ map: fabricHD("cubicleFab", "#6a839e") }));
  const deskTopM = lam("deskWood", () => ({ map: woodFloorHD("deskWoodTex", ["#d9b07c", "#cfa572", "#e0b885"]) }));
  const metalM = lam("officeMetal", () => ({ color: "#4e5663" }));
  const chairM = lam("chairFab", () => ({ color: "#3d4654" }));
  const trimM = lam("officeTrim", () => ({ color: "#cfd7e3" }));
  const mugM = lam("officeMug", () => ({ color: "#e85d52" }));

  // Floor & walls (with big window cutout on back-left for cool daylight sky)
  shell.add(quad(V(-5.5, 0, 8.5), V(5.5, 0, 8.5), V(5.5, 0, -3.6), V(-5.5, 0, -3.6), 5.5, 6), carpetM);
  shell.add(quad(V(-5.5, 0, -3.6), V(-4.4, 0, -3.6), V(-4.4, 4.4, -3.6), V(-5.5, 4.4, -3.6), 0.6, 2.2), wallM);
  shell.add(quad(V(-1.2, 0, -3.6), V(5.5, 0, -3.6), V(5.5, 4.4, -3.6), V(-1.2, 4.4, -3.6), 3.3, 2.2), wallM);
  shell.add(quad(V(-4.4, 0, -3.6), V(-1.2, 0, -3.6), V(-1.2, 1.05, -3.6), V(-4.4, 1.05, -3.6), 1.6, 0.5), wallM);
  shell.add(quad(V(-4.4, 3.25, -3.6), V(-1.2, 3.25, -3.6), V(-1.2, 4.4, -3.6), V(-4.4, 4.4, -3.6), 1.6, 0.6), wallM);
  shell.add(quad(V(-5.5, 0, 8.5), V(-5.5, 0, -3.6), V(-5.5, 4.4, -3.6), V(-5.5, 4.4, 8.5), 6, 2.2), wallM);
  shell.add(quad(V(5.5, 0, -3.6), V(5.5, 0, 8.5), V(5.5, 4.4, 8.5), V(5.5, 4.4, -3.6), 6, 2.2), wallM);
  shell.add(boxGeo(V(-5.5, 0, -3.58), V(5.5, 0.14, -3.52)), trimM);

  // Window mullions
  props.add(boxGeo(V(-4.44, 1.02, -3.65), V(-1.16, 1.1, -3.48)), metalM);
  props.add(boxGeo(V(-4.44, 3.2, -3.65), V(-1.16, 3.28, -3.48)), metalM);
  props.add(boxGeo(V(-2.82, 1.05, -3.62), V(-2.76, 3.25, -3.52)), metalM);

  // Cubicle partition wall behind main desk
  props.add(boxGeo(V(-2.05, 0, -2.52), V(1.65, 1.48, -2.42), 1.4), cubM);
  props.add(boxGeo(V(-2.08, 1.48, -2.54), V(1.68, 1.54, -2.4)), metalM);
  props.add(boxGeo(V(-2.08, 0, -2.54), V(-2.0, 1.54, -2.4)), metalM);
  props.add(boxGeo(V(1.6, 0, -2.54), V(1.68, 1.54, -2.4)), metalM);

  // Wide office desk behind characters (z: -2.40 to -1.55, y = 0.78)
  props.add(boxGeo(V(-1.88, 0.74, -2.4), V(1.48, 0.8, -1.55), 1.5, true), deskTopM);
  for (const lx of [-1.78, 1.38]) {
    for (const lz of [-2.32, -1.64]) {
      props.add(boxGeo(V(lx - 0.03, 0, lz - 0.03), V(lx + 0.03, 0.74, lz + 0.03)), metalM);
    }
  }
  // Rolling under-desk drawer unit
  props.add(boxGeo(V(0.95, 0.04, -2.32), V(1.38, 0.72, -1.64)), trimM);

  // Dual monitors on desk (angled slightly toward the room so screens are clearly visible!)
  const addMonitor = (mx: number, mz: number, yaw: number, variant: "calendar" | "chat") => {
    const M = new THREE.Matrix4().makeRotationY(yaw).setPosition(mx, 0.8, mz);
    props.add(boxGeo(V(-0.14, 0, -0.1), V(0.14, 0.03, 0.1)), metalM, M);
    props.add(boxGeo(V(-0.03, 0.03, -0.03), V(0.03, 0.24, 0.03)), metalM, M);
    props.add(boxGeo(V(-0.36, 0.18, -0.03), V(0.36, 0.62, 0.03)), metalM, M);
    const scr = new THREE.Mesh(
      new THREE.PlaneGeometry(0.66, 0.39),
      new THREE.MeshBasicMaterial({ map: monitorScreenTex(variant), color: 0xf4f7fc })
    );
    scr.position.set(0, 0.4, 0.035);
    scr.applyMatrix4(M);
    scr.layers.set(NOINK);
    root.add(scr);
  };
  addMonitor(-0.48, -2.02, 0.18, "calendar");
  addMonitor(0.32, -2.02, -0.16, "chat");

  // Keyboard, coffee cup & paper stack on desk
  props.add(boxGeo(V(-0.32, 0.8, -1.78), V(0.18, 0.83, -1.63)), metalM);
  props.add(new THREE.CylinderGeometry(0.05, 0.044, 0.11, 12).translate(-1.2, 0.855, -1.78), mugM);
  props.add(boxGeo(V(-1.62, 0.8, -2.18), V(-1.32, 0.88, -1.86)), lam("paperStack", () => ({ color: "#f6f3eb" })));

  // Two ergonomic swivel chairs flanking the desk (clear of character standing slots!)
  const addSwivelChair = (cx: number, cz: number, yaw: number) => {
    const M = new THREE.Matrix4().makeRotationY(yaw).setPosition(cx, 0, cz);
    props.add(new THREE.CylinderGeometry(0.035, 0.035, 0.44, 8).translate(0, 0.22, 0), metalM, M);
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      props.add(
        boxGeo(V(-0.02, 0.03, 0), V(0.02, 0.07, 0.28)).rotateY(a),
        metalM,
        M
      );
    }
    props.add(boxGeo(V(-0.24, 0.44, -0.24), V(0.24, 0.52, 0.24), 0, true), chairM, M);
    props.add(boxGeo(V(-0.22, 0.52, -0.24), V(0.22, 1.06, -0.16), 0, true), chairM, M);
  };
  addSwivelChair(-1.68, -1.05, 0.55);
  addSwivelChair(1.62, -1.05, -0.5);

  // Wall-mounted whiteboard on back-right wall
  addFramedPoster(root, props, 1.15, 2.38, -3.54, 1.85, 1.18, whiteboardTex(), "#8a94a6");

  // Potted cartoon plant in corner
  addCartoonPlant(props, 2.35, 0, -2.35, 1.5, 41, true);

  // Subtle overhead office light panels (unlit HDR-safe bright ceiling accent, NOINK)
  for (const lx of [-1.4, 1.4]) {
    const panel = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 0.55),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.35, 1.4, 1.48), side: THREE.DoubleSide })
    );
    panel.rotation.x = Math.PI / 2;
    panel.position.set(lx, 3.9, -1.2);
    panel.layers.set(NOINK);
    root.add(panel);
  }

  shell.build(root, false, true);
  props.build(root, true, true);
}

// ---------------- 3. CAFE (Neighborhood Corner Cafe) ----------------
function buildCafeSet(root: THREE.Object3D, _rays: Ray[]) {
  const props = new Batch();
  const shell = new Batch();

  const tileM = lam("cafeTile", () => ({ map: cafeTileHD() }));
  const wallM = lam("cafeWall", () => ({ map: plasterWallHD("cafeWallTex", "#f4dec2") }));
  const wainscotM = lam("cafeWainscot", () => ({ map: woodFloorHD("cafeWoodTex", ["#9e6942", "#945f39", "#a8724a"]) }));
  const counterM = lam("cafeCounter", () => ({ color: "#4e6d68" }));
  const marbleM = lam("cafeMarble", () => ({ color: "#f5efe6" }));
  const bistroWoodM = lam("bistroWood", () => ({ color: "#b57446" }));
  const metalM = lam("cafeIron", () => ({ color: "#3b3e47" }));
  const cupM = lam("cafeCup", () => ({ color: "#f7f3ea" }));

  // Checkered floor & cozy walls with big storefront window on back-left
  shell.add(quad(V(-5.5, 0, 8.5), V(5.5, 0, 8.5), V(5.5, 0, -3.6), V(-5.5, 0, -3.6), 5.5, 6), tileM);
  // Back wall: window cutout x: -4.4 to -0.9, y: 0.9 to 3.2
  shell.add(quad(V(-5.5, 0, -3.6), V(-4.4, 0, -3.6), V(-4.4, 4.4, -3.6), V(-5.5, 4.4, -3.6), 0.6, 2.2), wallM);
  shell.add(quad(V(-0.9, 0, -3.6), V(5.5, 0, -3.6), V(5.5, 4.4, -3.6), V(-0.9, 4.4, -3.6), 3.2, 2.2), wallM);
  shell.add(quad(V(-4.4, 0, -3.6), V(-0.9, 0, -3.6), V(-0.9, 0.9, -3.6), V(-4.4, 0.9, -3.6), 1.8, 0.5), wainscotM);
  shell.add(quad(V(-4.4, 3.2, -3.6), V(-0.9, 3.2, -3.6), V(-0.9, 4.4, -3.6), V(-4.4, 4.4, -3.6), 1.8, 0.6), wallM);
  shell.add(quad(V(-5.5, 0, 8.5), V(-5.5, 0, -3.6), V(-5.5, 4.4, -3.6), V(-5.5, 4.4, 8.5), 6, 2.2), wallM);
  shell.add(quad(V(5.5, 0, -3.6), V(5.5, 0, 8.5), V(5.5, 4.4, 8.5), V(5.5, 4.4, -3.6), 6, 2.2), wallM);
  // Wainscoting strip along right back wall
  shell.add(boxGeo(V(-0.9, 0, -3.58), V(5.5, 0.95, -3.5)), wainscotM);

  // Storefront window frame
  props.add(boxGeo(V(-4.45, 0.88, -3.66), V(-0.85, 0.98, -3.46)), metalM);
  props.add(boxGeo(V(-4.45, 3.16, -3.66), V(-0.85, 3.26, -3.46)), metalM);
  props.add(boxGeo(V(-2.68, 0.92, -3.62), V(-2.62, 3.22, -3.5)), metalM);

  // Stylized painted storefront & cartoon tree visible OUTSIDE the cafe window!
  const extFacade = lam("cafeExtFac", () => ({ map: facadeHD("cafeExt", 10, 8, "#e5bc8c", "#4b749e", "#c9534b") }));
  props.add(quad(V(-9, -0.5, -11), V(3, -0.5, -11), V(3, 7.5, -11), V(-9, 7.5, -11)), extFacade);
  addCartoonPlant(props, -3.2, 0, -6.2, 3.8, 73, false);

  // Cafe table centered just behind character slots (z = -1.05) + two steaming coffee cups
  props.add(new THREE.CylinderGeometry(0.28, 0.3, 0.04, 16).translate(0, 0.02, -1.05), metalM);
  props.add(new THREE.CylinderGeometry(0.04, 0.04, 0.74, 10).translate(0, 0.39, -1.05), metalM);
  props.add(new THREE.CylinderGeometry(0.54, 0.54, 0.06, 24).translate(0, 0.77, -1.05), bistroWoodM);
  for (const cx of [-0.24, 0.24]) {
    props.add(new THREE.CylinderGeometry(0.055, 0.044, 0.1, 12).translate(cx, 0.85, -1.0), cupM);
    props.add(new THREE.CylinderGeometry(0.085, 0.075, 0.016, 14).translate(cx, 0.808, -1.0), cupM);
  }

  // Two cafe bistro chairs flanking the table
  for (const [cx, yaw] of [
    [-1.12, 0.35],
    [1.12, -0.35],
  ] as const) {
    const M = new THREE.Matrix4().makeRotationY(yaw).setPosition(cx, 0, -1.18);
    props.add(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 16).translate(0, 0.46, 0), bistroWoodM, M);
    for (const [lx, lz] of [
      [-0.14, -0.14],
      [0.14, -0.14],
      [-0.14, 0.14],
      [0.14, 0.14],
    ]) {
      props.add(new THREE.CylinderGeometry(0.02, 0.018, 0.46, 8).translate(lx, 0.23, lz), metalM, M);
    }
    props.add(boxGeo(V(-0.2, 0.48, -0.22), V(0.2, 0.94, -0.17)), bistroWoodM, M);
  }

  // Espresso counter & menu chalkboard along back-right
  props.add(boxGeo(V(-0.2, 0, -3.25), V(2.9, 1.02, -2.55)), counterM);
  props.add(boxGeo(V(-0.26, 1.02, -3.3), V(2.96, 1.08, -2.48)), marbleM);
  // Espresso machine silhouette
  props.add(boxGeo(V(0.45, 1.08, -3.15), V(1.15, 1.56, -2.7)), lam("espressoRed", () => ({ color: "#c94c42" })));
  props.add(boxGeo(V(0.55, 1.1, -2.72), V(1.05, 1.32, -2.58)), metalM);
  // Menu board on back wall
  addFramedPoster(root, props, 1.25, 2.38, -3.54, 1.55, 1.1, menuBoardTex(), "#6e462b");

  // Warm glowing hanging pendant lamps
  for (const lx of [-0.75, 0.75]) {
    props.add(new THREE.CylinderGeometry(0.012, 0.012, 1.3, 6).translate(lx, 3.6, -1.05), metalM);
    props.add(new THREE.ConeGeometry(0.22, 0.22, 16).translate(lx, 2.9, -1.05), lam("pendantBrass", () => ({ color: "#d9a24c" })));
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.075, 12, 10),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.75, 1.0) })
    );
    bulb.position.set(lx, 2.78, -1.05);
    bulb.layers.set(NOINK);
    root.add(bulb);
  }

  addCartoonPlant(props, -2.25, 0, -2.5, 1.4, 29, true);

  shell.build(root, false, true);
  props.build(root, true, true);
}

// ---------------- 4. STREET (Stylized Sidewalk Corner) ----------------
function buildStreetSet(root: THREE.Object3D, _rays: Ray[]) {
  const props = new Batch();
  const ground = new Batch();

  const sideM = lam("sidewalk", () => ({ map: sidewalkHD() }));
  const roadM = lam("asphalt", () => ({ map: asphaltHD() }));
  const curbM = lam("curbStone", () => ({ color: "#c9beab" }));
  const ironM = lam("streetIron", () => ({ color: "#3d424f" }));
  const benchWoodM = lam("benchWood", () => ({ map: woodFloorHD("benchWoodTex", ["#b57845", "#a86d3d", "#c2844e"]) }));
  const roofM = lam("streetRoof", () => ({ color: "#c86b54" }));

  // Sidewalk foreground (z: -3.2 to +14), curb, road (z: -11.5 to -3.2), far sidewalk
  ground.add(quad(V(-40, 0, 14), V(40, 0, 14), V(40, 0, -3.2), V(-40, 0, -3.2), 20, 4.3), sideM);
  ground.add(boxGeo(V(-40, -0.14, -3.35), V(40, 0.02, -3.15)), curbM);
  ground.add(quad(V(-40, -0.14, -3.2), V(40, -0.14, -3.2), V(40, -0.14, -11.5), V(-40, -0.14, -11.5), 16, 1.4), roadM);
  ground.add(quad(V(-40, 0, -11.5), V(40, 0, -11.5), V(40, 0, -24), V(-40, 0, -24), 20, 3.2), sideM);

  // Wooden park bench behind character slots (z = -1.75)
  props.add(boxGeo(V(-1.15, 0.44, -2.02), V(1.15, 0.5, -1.58), 1.5, true), benchWoodM);
  props.add(boxGeo(V(-1.15, 0.62, -2.08), V(1.15, 0.96, -2.0), 1.5, true), benchWoodM);
  for (const bx of [-0.95, 0.95]) {
    props.add(boxGeo(V(bx - 0.04, 0, -2.04), V(bx + 0.04, 0.98, -1.96)), ironM);
    props.add(boxGeo(V(bx - 0.04, 0, -1.66), V(bx + 0.04, 0.5, -1.58)), ironM);
  }

  // Classic street lamppost left of bench
  const lpx = -2.15;
  const lpz = -2.35;
  props.add(new THREE.CylinderGeometry(0.14, 0.2, 0.55, 10).translate(lpx, 0.275, lpz), ironM);
  props.add(new THREE.CylinderGeometry(0.055, 0.085, 3.2, 10).translate(lpx, 2.1, lpz), ironM);
  props.add(boxGeo(V(lpx - 0.16, 3.68, lpz - 0.16), V(lpx + 0.16, 4.08, lpz + 0.16)), ironM);
  const lampGlow = new THREE.Mesh(
    new THREE.SphereGeometry(0.14, 12, 10),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.0, 1.2) })
  );
  lampGlow.position.set(lpx, 3.88, lpz);
  lampGlow.layers.set(NOINK);
  root.add(lampGlow);

  // Smooth cartoon trees along sidewalk
  addCartoonPlant(props, 2.75, 0, -2.5, 4.3, 61, false);
  addCartoonPlant(props, -4.6, 0, -2.6, 4.8, 83, false);
  addCartoonPlant(props, 7.2, 0, -12.6, 5.2, 97, false);

  // Colorful painted storefronts across the street (z = -14.5)
  const shops: { x: number; w: number; h: number; wall: string; shutter: string; awning: string }[] = [
    { x: -13, w: 7.5, h: 7.2, wall: "#ecd6b0", shutter: "#3f6fb5", awning: "#c94e45" },
    { x: -5.2, w: 7.2, h: 8.6, wall: "#d4986a", shutter: "#2f6a43", awning: "#3e788a" },
    { x: 2.4, w: 7.4, h: 7.6, wall: "#e2c398", shutter: "#8c3b4a", awning: "#d99b3b" },
    { x: 10.2, w: 7.6, h: 8.8, wall: "#c77e62", shutter: "#2f5f6a", awning: "#4b8559" },
  ];
  shops.forEach((s, idx) => {
    const fm = lam("shopFac_" + idx, () => ({ map: facadeHD("shop_" + idx, s.w, s.h, s.wall, s.shutter, s.awning) }));
    const zf = -14.0;
    const zb = -21.0;
    props.add(quad(V(s.x - s.w / 2, 0, zf), V(s.x + s.w / 2, 0, zf), V(s.x + s.w / 2, s.h, zf), V(s.x - s.w / 2, s.h, zf)), fm);
    props.add(boxGeo(V(s.x - s.w / 2 - 0.15, s.h, zb), V(s.x + s.w / 2 + 0.15, s.h + 0.45, zf + 0.25)), roofM);
    props.add(boxGeo(V(s.x - s.w / 2, 0, zb), V(s.x + s.w / 2, s.h, zf - 0.05)), lam("shopSide_" + idx, () => ({ color: s.wall })));
  });

  ground.build(root, false, true);
  props.build(root, true, true);
}

export function buildComedySet(setName: SetName, root: THREE.Object3D, rays: Ray[]): SetMetadata {
  if (setName === "couch") buildCouchSet(root, rays);
  else if (setName === "office") buildOfficeSet(root, rays);
  else if (setName === "cafe") buildCafeSet(root, rays);
  else buildStreetSet(root, rays);
  return SET_METADATA[setName];
}

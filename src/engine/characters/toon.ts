// Original 2D comedy cast (sam, leo, maya, boss) + 2D comic effects, ported from templates/bridge/toon.ts.
// Preserves measured proportions from references/reports/characters.md:
//   - ~3.5 head-heights tall, legs 1.4 HH, stick limbs ~0.055 W with ink-dot hands
//   - Bean head (h/w ~0.93, narrower chin, pointier crown, seeded asymmetry)
//   - Dark plum character ink #241726, thicker on bottom/shadow side via inkRing()
//   - Faces bright (~0.93), NO blush, NO eye highlights
//   - 8 expression states, 8 body emotes, 3-state mouth shape driven by word timing
// Design space: 600 x 1000 units, soles at y = 975.
import type { CharacterId, Emote, Expression } from "../../schema/episode.schema";

export const INK = "#241726";
export const SKIN = "#ffe2c2";
const WHITE = "#ffffff";
const MOUTH = "#5a1e28";
const TONGUE = "#e86e78";

type C3 = [number, number, number];
type P2 = [number, number];

const SH_SKIN: C3 = [0.96, 0.86, 0.84];
const SH_CLOTH: C3 = [0.64, 0.66, 0.74];
const SH_HAIR: C3 = [0.68, 0.65, 0.74];

export type Build = "adult" | "stout";
export type MouthState = "closed" | "mid" | "wide";

export type CharacterStyle = {
  id: CharacterId;
  seed: number;
  build: Build;
  skin: string;
  top: string;
  pants: string;
  shoes: string;
  hair: string;
  hairStyle: "messy" | "spiky" | "bob" | "slick";
  accent: string;
  captionColor: string;
  garment: "hoodie" | "jacket" | "sweater" | "blazer";
  glasses?: boolean;
  tie?: string;
  moustache?: string;
};

export const CAST_STYLES: Record<CharacterId, CharacterStyle> = {
  // Deadpan, tired realist — muted teal hoodie
  sam: {
    id: "sam",
    seed: 11,
    build: "adult",
    skin: "#f6d4b2",
    top: "#3f7e82",
    pants: "#383d46",
    shoes: "#241726",
    hair: "#3e2b26",
    hairStyle: "messy",
    accent: "#d9e6e4",
    captionColor: "#6be8e4",
    garment: "hoodie",
  },
  // Chaotic, overconfident friend — warm mustard jacket
  leo: {
    id: "leo",
    seed: 23,
    build: "adult",
    skin: "#ffe2c2",
    top: "#dda13b",
    pants: "#3a4f74",
    shoes: "#4d3228",
    hair: "#6e3b28",
    hairStyle: "spiky",
    accent: "#f7efdb",
    captionColor: "#ffd45c",
    garment: "jacket",
  },
  // Razor-sharp sarcastic bestie — coral sweater, round glasses
  maya: {
    id: "maya",
    seed: 37,
    build: "adult",
    skin: "#ecc29c",
    top: "#df6e5d",
    pants: "#3e344a",
    shoes: "#241726",
    hair: "#2d1f29",
    hairStyle: "bob",
    accent: "#fae8df",
    captionColor: "#ff8c7a",
    garment: "sweater",
    glasses: true,
  },
  // Delusional corporate manager — navy blazer, crooked tie
  boss: {
    id: "boss",
    seed: 53,
    build: "stout",
    skin: "#f3c8a2",
    top: "#2f4166",
    pants: "#474d59",
    shoes: "#241726",
    hair: "#5a4d4c",
    hairStyle: "slick",
    accent: "#f7f5f0",
    captionColor: "#8ec0ff",
    garment: "blazer",
    tie: "#cc3b3b",
    moustache: "#4e3e3b",
  },
};

const rad = (d: number) => (d * Math.PI) / 180;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export const mul = (c: string, m: C3) => {
  const n = parseInt(c.slice(1), 16);
  const ch = (v: number, k: number) => Math.min(255, Math.round(v * k)).toString(16).padStart(2, "0");
  return `#${ch((n >> 16) & 255, m[0])}${ch((n >> 8) & 255, m[1])}${ch(n & 255, m[2])}`;
};

export const shade = (c: string, k: number) => mul(c, [k, k, k]);

export const mix = (a: string, b: string, t: number) => {
  const A = parseInt(a.slice(1), 16);
  const B = parseInt(b.slice(1), 16);
  const ch = (s: number) =>
    Math.round(((A >> s) & 255) * (1 - t) + ((B >> s) & 255) * t)
      .toString(16)
      .padStart(2, "0");
  return `#${ch(16)}${ch(8)}${ch(0)}`;
};

const rnd = (seed: number, k: number) => {
  const x = Math.sin(seed * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const rotPts = (pts: P2[], a: number, cx: number, cy: number): P2[] =>
  pts.map(([x, y]) => [
    cx + (x - cx) * Math.cos(a) - (y - cy) * Math.sin(a),
    cy + (x - cx) * Math.sin(a) + (y - cy) * Math.cos(a),
  ]);

const rotAbout = (q: P2, a: number, c: P2): P2 => rotPts([q], a, c[0], c[1])[0];

const curve = (a: P2, k: P2, b: P2, n = 10): P2[] => {
  const c: P2 = [2 * k[0] - (a[0] + b[0]) / 2, 2 * k[1] - (a[1] + b[1]) / 2];
  const out: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const s = 1 - t;
    out.push([s * s * a[0] + 2 * s * t * c[0] + t * t * b[0], s * s * a[1] + 2 * s * t * c[1] + t * t * b[1]]);
  }
  return out;
};

const ellPts = (cx: number, cy: number, rx: number, ry: number, a0 = 0, a1 = 360, rot = 0, n = 48): P2[] => {
  const r = rad(rot);
  const pts: P2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = rad(a0 + ((a1 - a0) * i) / n);
    const x = rx * Math.cos(a);
    const y = ry * Math.sin(a);
    pts.push([cx + x * Math.cos(r) - y * Math.sin(r), cy + x * Math.sin(r) + y * Math.cos(r)]);
  }
  return pts;
};

export class Pen {
  g: CanvasRenderingContext2D;
  ol = 12;
  rot: number[] | null = null;

  constructor(g: CanvasRenderingContext2D) {
    this.g = g;
  }

  P(x: number, y: number): P2 {
    if (!this.rot) return [x, y];
    const r = this.rot;
    const a = r[0];
    const cx = r[1];
    const cy = r[2];
    const dx = r.length > 3 ? r[3] : 0;
    const dy = r.length > 4 ? r[4] : 0;
    const c = Math.cos(a);
    const s = Math.sin(a);
    return [cx + (x - cx) * c - (y - cy) * s + dx, cy + (x - cx) * s + (y - cy) * c + dy];
  }

  path(pts: P2[], close: boolean) {
    const g = this.g;
    g.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = this.P(p[0], p[1]);
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    });
    if (close) g.closePath();
  }

  poly(pts: P2[], fill: string | null, ol?: number) {
    const g = this.g;
    const w = ol ?? this.ol;
    this.path(pts, true);
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (w) {
      g.lineWidth = w;
      g.strokeStyle = INK;
      g.lineJoin = "round";
      g.stroke();
    }
  }

  ell(cx: number, cy: number, rx: number, ry: number, fill: string | null, ol?: number, a0 = 0, a1 = 360, rot = 0) {
    this.poly(ellPts(cx, cy, rx, ry, a0, a1, rot), fill, ol);
  }

  stroke(pts: P2[], w: number, fill = INK) {
    const g = this.g;
    g.lineCap = "round";
    g.lineJoin = "round";
    this.path(pts, false);
    g.strokeStyle = fill;
    g.lineWidth = w;
    g.stroke();
  }

  arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, w: number, fill = INK) {
    const pts: P2[] = [];
    for (let i = 0; i <= 24; i++) {
      pts.push([
        cx + rx * Math.cos(rad(a0 + ((a1 - a0) * i) / 24)),
        cy + ry * Math.sin(rad(a0 + ((a1 - a0) * i) / 24)),
      ]);
    }
    this.stroke(pts, w, fill);
  }

  dot(cx: number, cy: number, r: number, fill = INK) {
    const [x, y] = this.P(cx, cy);
    this.g.beginPath();
    this.g.arc(x, y, r, 0, Math.PI * 2);
    this.g.fillStyle = fill;
    this.g.fill();
  }

  clip(pts: P2[], fn: () => void) {
    const g = this.g;
    g.save();
    this.path(pts, true);
    g.clip();
    fn();
    g.restore();
  }

  shadedFill(pts: P2[], base: string, shadow: string, light: number, R: number, shift = 0.45, r0 = 1.05, r1 = 1.25) {
    const g = this.g;
    const n = pts.length;
    let cx = 0;
    let cy = 0;
    for (const [x, y] of pts) {
      cx += x / n;
      cy += y / n;
    }
    const [gx, gy] = this.P(cx + Math.cos(light) * shift * R, cy + Math.sin(light) * shift * R);
    const gr = g.createRadialGradient(gx, gy, 0, gx, gy, r1 * R);
    gr.addColorStop(0, base);
    gr.addColorStop(r0 / r1, base);
    gr.addColorStop(1, shadow);
    this.path(pts, true);
    g.fillStyle = gr;
    g.fill();
  }

  gradFill(pts: P2[], base: string, shadow: string, light: number, flat = 0.22) {
    const g = this.g;
    const dx = Math.cos(light);
    const dy = Math.sin(light);
    const n = pts.length;
    let cx = 0;
    let cy = 0;
    let lo = Infinity;
    let hi = -Infinity;
    for (const [x, y] of pts) {
      cx += x / n;
      cy += y / n;
      const d = x * dx + y * dy;
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    const dc = cx * dx + cy * dy;
    const [ax, ay] = this.P(cx + dx * (hi - dc), cy + dy * (hi - dc));
    const [bx, by] = this.P(cx + dx * (lo - dc), cy + dy * (lo - dc));
    const gr = g.createLinearGradient(ax, ay, bx, by);
    gr.addColorStop(0, base);
    gr.addColorStop(flat, base);
    gr.addColorStop(1, shadow);
    this.path(pts, true);
    g.fillStyle = gr;
    g.fill();
  }

  inkRing(pts: P2[], w0: number, thick: number, k = 0.45, col = INK) {
    const n = pts.length;
    let cx = 0;
    let cy = 0;
    for (const [x, y] of pts) {
      cx += x / n;
      cy += y / n;
    }
    const out: P2[] = [];
    const inn: P2[] = [];
    pts.forEach((q, i) => {
      const a = pts[(i + n - 1) % n];
      const b = pts[(i + 1) % n];
      let nx = b[1] - a[1];
      let ny = a[0] - b[0];
      const l = Math.hypot(nx, ny) || 1;
      nx /= l;
      ny /= l;
      const h = 0.5 * w0 * (1 + k * Math.cos(Math.atan2(q[1] - cy, q[0] - cx) - thick));
      out.push([q[0] + nx * h, q[1] + ny * h]);
      inn.push([q[0] - nx * h, q[1] - ny * h]);
    });
    const g = this.g;
    const trace = (r: P2[]) => {
      r.forEach(([x0, y0], i) => {
        const [x, y] = this.P(x0, y0);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
      g.closePath();
    };
    g.beginPath();
    trace(out);
    trace(inn.reverse());
    g.fillStyle = col;
    g.fill("evenodd");
  }

  band(pts: P2[], fill: string, w: number, rim: number, cap: CanvasLineCap = "butt") {
    const g = this.g;
    g.lineCap = cap;
    g.lineJoin = "round";
    this.path(pts, false);
    g.strokeStyle = INK;
    g.lineWidth = w + 2 * rim;
    g.stroke();
    this.path(pts, false);
    g.strokeStyle = fill;
    g.lineWidth = w;
    g.stroke();
    g.lineCap = "round";
  }
}

const taper = (p: Pen, a: P2, b: P2, wa: number, wb: number, col = INK) => {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  const nx = -dy / l;
  const ny = dx / l;
  p.poly(
    [
      [a[0] + (nx * wa) / 2, a[1] + (ny * wa) / 2],
      [b[0] + (nx * wb) / 2, b[1] + (ny * wb) / 2],
      [b[0] - (nx * wb) / 2, b[1] - (ny * wb) / 2],
      [a[0] - (nx * wa) / 2, a[1] - (ny * wa) / 2],
    ],
    col,
    0
  );
  p.dot(a[0], a[1], wa / 2, col);
  p.dot(b[0], b[1], wb / 2, col);
};

// ---------------- superellipse bean contours ----------------
export type Blob = {
  a: number;
  b: number;
  nTop: number;
  nBot: number;
  egg: number;
  asym: number;
  rot: number;
  noise: number;
  seed: number;
};

export const blobPts = (cx: number, cy: number, B: Blob, n = 72): P2[] => {
  const ph = [rnd(B.seed, 11), rnd(B.seed, 12), rnd(B.seed, 13)].map((v) => v * Math.PI * 2);
  const pts: P2[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const e = 2 / (s < 0 ? B.nTop : B.nBot);
    let X = Math.sign(c) * Math.abs(c) ** e;
    const Y = Math.sign(s) * Math.abs(s) ** e;
    X *= (1 + B.egg * Y) * (1 + B.asym * Math.sign(X));
    const r = 1 + B.noise * (Math.cos(2 * t + ph[0]) + 0.7 * Math.cos(3 * t + ph[1]) + 0.5 * Math.cos(4 * t + ph[2]));
    const x = B.a * X * r;
    const y = B.b * Y * r;
    pts.push([cx + x * Math.cos(B.rot) - y * Math.sin(B.rot), cy + x * Math.sin(B.rot) + y * Math.cos(B.rot)]);
  }
  return pts;
};

export const headBlob = (seed: number, a = 118, facing = 0): Blob => ({
  a,
  b: a * (0.93 + 0.06 * (rnd(seed, 1) - 0.5)),
  nTop: 1.75 + 0.25 * (rnd(seed, 2) - 0.5),
  nBot: 2.3 + 0.25 * (rnd(seed, 3) - 0.5),
  egg: -0.12 + 0.04 * (rnd(seed, 4) - 0.5),
  asym: (0.06 + 0.04 * rnd(seed, 5)) * (facing || (rnd(seed, 6) < 0.5 ? -1 : 1)),
  rot: rad(5 * (rnd(seed, 7) - 0.5)),
  noise: 0.008,
  seed,
});

export const thickAngle = (light: number) => Math.atan2(-Math.sin(light) + 0.8, -Math.cos(light));
const DEF_LIGHT = rad(-120);

// ---------------- faces (8 comedy expressions + 3-state mouth sync) ----------------
type EyeK = "lid" | "deadpan" | "slit" | "dash" | "squeeze" | "shock" | "shockHalf" | "roll" | "panic";
type MouthK = "dash" | "flat" | "smirk" | "frown" | "laugh" | "O" | "wave" | "teeth" | "talkMid" | "talkWide";

const FACE: Record<
  Expression,
  { eye: [EyeK, EyeK]; browL: [number, number]; browR: [number, number]; mouth: MouthK }
> = {
  neutral: { eye: ["lid", "lid"], browL: [0, -1], browR: [0, -1], mouth: "dash" },
  deadpan: { eye: ["deadpan", "deadpan"], browL: [2, 2], browR: [2, 2], mouth: "flat" },
  shocked: { eye: ["shock", "shock"], browL: [-7, -6], browR: [-7, -6], mouth: "O" },
  smug: { eye: ["lid", "lid"], browL: [1, 0], browR: [-4, -1], mouth: "smirk" },
  angry: { eye: ["lid", "lid"], browL: [5, -2], browR: [5, -2], mouth: "teeth" },
  laughing: { eye: ["squeeze", "squeeze"], browL: [-4, -4], browR: [-4, -4], mouth: "laugh" },
  eye_roll: { eye: ["roll", "roll"], browL: [-3, -1], browR: [-1, 1], mouth: "flat" },
  panic: { eye: ["panic", "panic"], browL: [-4, 2], browR: [-4, 2], mouth: "wave" },
};

const halfLid = (k: EyeK): EyeK =>
  k === "lid" || k === "deadpan" ? "slit" : k === "shock" || k === "panic" || k === "roll" ? "shockHalf" : k;

const eyeKind = (k: EyeK, lid: number): EyeK =>
  lid >= 1 && k !== "squeeze" ? "dash" : lid > 0 ? halfLid(k) : k;

const drawEye = (p: Pen, kind: EyeK, x: number, ey: number, u: number, side: number, look: number, skin: string) => {
  const lx = x + look * 3 * u;
  const lw = 3.8 * u;
  switch (kind) {
    case "lid":
      p.ell(lx, ey - u, 7 * u, 6 * u, INK, 0, 0, 180);
      p.stroke([[x - 9 * u, ey - u], [x + 9 * u, ey - u]], lw);
      break;
    case "deadpan":
      p.ell(lx, ey + 0.5 * u, 6.8 * u, 4.2 * u, INK, 0, 0, 180);
      p.stroke([[x - 10 * u, ey + 0.5 * u], [x + 10 * u, ey + 0.5 * u]], lw * 1.05);
      break;
    case "slit":
      p.ell(lx, ey, 7 * u, 2.5 * u, INK, 0, 0, 180);
      p.stroke([[x - 9 * u, ey], [x + 9 * u, ey]], lw);
      break;
    case "dash":
      p.stroke([[x - 8.5 * u, ey], [x + 8.5 * u, ey]], lw);
      break;
    case "squeeze":
      p.stroke(
        [
          [x + 6 * u * side, ey - 5 * u],
          [x - 6 * u * side, ey],
          [x + 6 * u * side, ey + 5 * u],
        ],
        lw
      );
      break;
    case "roll":
      p.ell(x, ey, 10 * u, 10 * u, WHITE, 2.5 * u);
      p.dot(x + 2.5 * u, ey - 5.2 * u, 3.2 * u);
      p.stroke([[x - 10 * u, ey - 7 * u], [x + 10 * u, ey - 7 * u]], 2.2 * u);
      break;
    case "panic":
      p.ell(x, ey, (side > 0 ? 11.5 : 9.5) * u, (side > 0 ? 11.5 : 9.5) * u, WHITE, 2.6 * u);
      p.dot(lx - side * 1.2 * u, ey + 1.2 * u, 2.4 * u);
      break;
    case "shock":
    case "shockHalf":
      p.ell(x, ey, 11 * u, 11 * u, WHITE, 2.6 * u);
      p.dot(lx - side * 1.5 * u, ey + 1.5 * u, 3 * u);
      if (kind === "shockHalf") {
        p.ell(x, ey, 11 * u, 11 * u, skin, 0, 180, 360);
        p.stroke([[x - 11 * u, ey], [x + 11 * u, ey]], 2.6 * u);
      }
      break;
  }
};

const dmouth = (p: Pen, mx: number, y: number, rx: number, ry: number, u: number, tongue = false) => {
  p.ell(mx, y, rx, ry, MOUTH, 0, 0, 180);
  p.clip(
    [
      [mx - rx, y],
      [mx + rx, y],
      [mx + rx, y + 3.2 * u],
      [mx - rx, y + 3.2 * u],
    ],
    () => p.ell(mx, y, rx, ry, WHITE, 0, 0, 180)
  );
  if (tongue) p.ell(mx + 2 * u, y + 0.62 * ry, 0.42 * rx, 0.3 * ry, TONGUE, 0);
  p.ell(mx, y, rx, ry, null, 3 * u, 0, 180);
};

const drawMouth = (p: Pen, kind: MouthK, mx: number, my: number, u: number) => {
  const mw = 4 * u;
  switch (kind) {
    case "dash":
      p.stroke([[mx - 5.5 * u, my], [mx + 5.5 * u, my - 0.8 * u]], mw);
      break;
    case "flat":
      p.stroke([[mx - 8 * u, my + 0.5 * u], [mx + 8 * u, my + 0.5 * u]], mw);
      break;
    case "frown":
      p.arc(mx, my + 3.5 * u, 7 * u, 3.5 * u, 200, 340, mw);
      break;
    case "smirk":
      p.arc(mx + 1.5 * u, my - 2.5 * u, 8.5 * u, 4.5 * u, 15, 145, mw);
      break;
    case "laugh":
      dmouth(p, mx, my - 1 * u, 16 * u, 11 * u, u, true);
      break;
    case "O":
      p.ell(mx, my + 2 * u, 9 * u, 11 * u, MOUTH, 3.2 * u);
      break;
    case "wave": {
      const s: P2[] = [];
      for (let i = 0; i <= 12; i++) s.push([mx - 9 * u + i * 1.5 * u, my + 1.8 * u * Math.sin(i * 1.3)]);
      p.stroke(s, 3.2 * u);
      break;
    }
    case "teeth":
      p.poly(
        [
          [mx - 12 * u, my - 4 * u],
          [mx + 12 * u, my - 4 * u],
          [mx + 11 * u, my + 4 * u],
          [mx - 11 * u, my + 4 * u],
        ],
        WHITE,
        3 * u
      );
      for (const j of [-1, 0, 1]) p.stroke([[mx + j * 6 * u, my - 4 * u], [mx + j * 6 * u, my + 4 * u]], 1.5 * u);
      break;
    case "talkMid":
      dmouth(p, mx, my - 2.5 * u, 10.5 * u, 7.2 * u, u, false);
      break;
    case "talkWide":
      dmouth(p, mx, my - 3.5 * u, 14.5 * u, 11 * u, u, true);
      break;
  }
};

const drawFace = (
  p: Pen,
  cx: number,
  cy: number,
  W: number,
  style: CharacterStyle,
  expr: Expression,
  mouthState: MouthState,
  facing: number,
  look: number,
  lid: number
) => {
  const u = W / 100;
  const F = FACE[expr];
  const fx = cx + 7 * u * facing;
  const ex = (F.eye[0] === "shock" || F.eye[0] === "panic" ? 12 : 13) * u;
  const ey = cy;

  for (const side of [-1, 1]) {
    const x = fx + side * ex;
    const kind = eyeKind(F.eye[side < 0 ? 0 : 1], lid);
    drawEye(p, kind, x, ey, u, side, look, style.skin);

    const [dI, dO] = side < 0 ? F.browL : F.browR;
    const by = ey - 20 * u;
    if (kind === "shock" || kind === "shockHalf") {
      p.arc(x, by - 5 * u, 9 * u, 3 * u, 200, 340, 4 * u);
    } else {
      taper(p, [x - side * 8.5 * u, by + dI * u], [x + side * 8.5 * u, by + dO * u], 5 * u, 2.5 * u);
    }
  }

  // Maya's signature round glasses (thin dark plum wire frames, no opaque glare obscuring eyes)
  if (style.glasses) {
    const r = 13.5 * u;
    const gxL = fx - ex;
    const gxR = fx + ex;
    p.ell(gxL, ey, r, r * 0.94, null, 2.6 * u);
    p.ell(gxR, ey, r, r * 0.94, null, 2.6 * u);
    p.stroke([[gxL + r * 0.92, ey - u], [gxR - r * 0.92, ey - u]], 2.4 * u);
    p.stroke([[gxL - r * 0.96, ey - u], [gxL - r * 1.45, ey - 3.5 * u]], 2.2 * u);
    p.stroke([[gxR + r * 0.96, ey - u], [gxR + r * 1.45, ey - 3.5 * u]], 2.2 * u);
  }

  const mx = cx + 8 * u * facing;
  const my = cy + 20 * u;
  // Active speech drives 3-state mouth directly; closed falls back to expression mouth
  const activeMouth: MouthK =
    mouthState === "wide"
      ? "talkWide"
      : mouthState === "mid"
        ? "talkMid"
        : F.mouth;
  drawMouth(p, activeMouth, mx, my, u);

  if (style.moustache) {
    for (const s of [-1, 1]) {
      taper(
        p,
        [mx + s * 1.5 * u, cy + 12.2 * u],
        [mx + s * 16.5 * u, cy + 14.5 * u],
        4.6 * u,
        1.5 * u,
        style.moustache
      );
    }
  }

  if (expr === "panic") {
    p.ell(cx + 42 * u * (facing || 1), cy - 22 * u, 3.2 * u, 5.5 * u, "#9fd4ff", 2 * u);
  }
};

// ---------------- distinct hair silhouettes ----------------
const drawHairBehind = (p: Pen, style: CharacterStyle, H: Blob, cx: number, hc: number, light: number, thick: number, ow: number) => {
  if (style.hairStyle !== "bob") return;
  const bob: Blob = {
    ...H,
    a: H.a * 1.16,
    b: H.b * 1.12,
    nTop: 1.9,
    nBot: 2.6,
    egg: 0.14,
    asym: 0.03,
    seed: style.seed + 9,
  };
  const bp = blobPts(cx, hc + 0.08 * H.b, bob);
  p.shadedFill(bp, style.hair, mul(style.hair, SH_HAIR), light, bob.a);
  p.inkRing(bp, ow * 0.9, thick);
};

const drawHairFront = (
  p: Pen,
  style: CharacterStyle,
  hp: P2[],
  H: Blob,
  cx: number,
  hc: number,
  light: number,
  facing: number
) => {
  const W = 2 * H.a;
  const HH = 2 * H.b;
  const u = W / 100;
  const crown = hc - H.b;
  const ow = 0.85 * 5 * u;
  const cut = crown + (style.hairStyle === "slick" ? 0.34 : style.hairStyle === "spiky" ? 0.38 : 0.42) * HH;
  const keep = (_x: number, y: number) => y < cut;
  const n = hp.length;
  const startIdx = Math.max(
    0,
    hp.findIndex(([x, y], i) => keep(x, y) && !keep(hp[(i + n - 1) % n][0], hp[(i + n - 1) % n][1]))
  );
  const arc = [...hp.slice(startIdx), ...hp.slice(0, startIdx)]
    .filter(([x, y]) => keep(x, y))
    .map(([x, y]) => [cx + (x - cx) * 1.04, hc + (y - hc) * 1.04] as P2);
  if (arc.length < 3) return;

  const [x0, y0] = arc[arc.length - 1];
  const [x1, y1] = arc[0];

  if (style.hairStyle === "messy") {
    // Sam's slouchy messy bangs
    for (let i = 1; i < 6; i++) {
      const t = i / 6;
      arc.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + (i % 2 ? 9 * u : -2 * u)]);
    }
    p.shadedFill(arc, style.hair, mul(style.hair, SH_HAIR), light, H.a, 0.35);
    p.poly(arc, null, ow);
    // Cowlick tuft on top
    p.poly(
      [
        [cx - 8 * u, crown - 2 * u],
        [cx + 6 * u, crown - 16 * u],
        [cx + 12 * u, crown + 2 * u],
      ],
      style.hair,
      ow * 0.75
    );
  } else if (style.hairStyle === "spiky") {
    // Leo's chaotic upturned spiky crown
    const spikes: P2[] = [
      [x1, y1],
      [cx + 42 * u, crown + 6 * u],
      [cx + 28 * u, crown - 20 * u],
      [cx + 12 * u, crown - 4 * u],
      [cx - 2 * u, crown - 26 * u],
      [cx - 16 * u, crown - 6 * u],
      [cx - 32 * u, crown - 18 * u],
      [cx - 46 * u, crown + 8 * u],
      [x0, y0],
    ];
    for (let i = 1; i < 5; i++) {
      const t = i / 5;
      spikes.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + (i % 2 ? 5 * u : -2 * u)]);
    }
    p.shadedFill(spikes, style.hair, mul(style.hair, SH_HAIR), light, H.a, 0.35);
    p.poly(spikes, null, ow);
  } else if (style.hairStyle === "bob") {
    // Maya's sharp side-swept bangs
    const dir = facing || 1;
    arc.push([cx + dir * 16 * u, cut + 6 * u], [cx - dir * 18 * u, cut - 5 * u]);
    p.shadedFill(arc, style.hair, mul(style.hair, SH_HAIR), light, H.a, 0.35);
    p.poly(arc, null, ow);
    p.stroke([[cx - dir * 16 * u, crown + 6 * u], [cx - dir * 24 * u, cut - 4 * u]], 1.8 * u);
  } else {
    // Boss's corporate swoop with side part
    const swoop: P2[] = [
      ...arc,
      [cx - 10 * u, cut - 3 * u],
      [cx + 22 * u, cut + 5 * u],
    ];
    p.shadedFill(swoop, style.hair, mul(style.hair, SH_HAIR), light, H.a, 0.35);
    p.poly(swoop, null, ow);
    p.stroke([[cx - 24 * u, crown + 10 * u], [cx + 28 * u, crown + 18 * u]], 2 * u, "#8f8382");
  }
};

// ---------------- character full body builder ----------------
const BUILD: Record<Build, { a: number; torso: number; legs: number; tw: number }> = {
  adult: { a: 118, torso: 1.1, legs: 1.4, tw: 0.8 },
  stout: { a: 118, torso: 1.15, legs: 1.32, tw: 0.9 },
};

export type CharacterPoseOpts = {
  expr: Expression;
  emote: Emote;
  mouth: MouthState;
  speaking: boolean;
  /** normalized time in seconds within current beat */
  beatTime: number;
  /** global episode time in seconds */
  time: number;
  /** -1 faces left, +1 faces right, 0 faces camera */
  facing: -1 | 0 | 1;
  /** eyelid 0..1 */
  blink: number;
  /** canvas angle light comes FROM */
  light?: number;
};

const footStroke = (p: Pen, a: P2, b: P2, w: number, col: string) => {
  if (col !== INK) p.stroke([a, b], w + 3, INK);
  p.stroke([a, b], w, col);
};

export const drawCharacter = (p: Pen, style: CharacterStyle, opts: CharacterPoseOpts) => {
  const { expr, emote, mouth, speaking, beatTime, time, facing, blink, light = DEF_LIGHT } = opts;
  const Bd = BUILD[style.build];
  const H = headBlob(style.seed, Bd.a, facing);
  const W = 2 * H.a;
  const HH = 2 * H.b;
  const u = W / 100;
  const sole = 975;
  const thick = thickAngle(light);
  const ow = 5 * u;

  // Emote kinematics (measured bob 3-7 %, lean 1-7 deg, planted feet)
  let bodyBob = 0;
  let torsoLean = 0;
  let headTilt = 0;
  let look = facing * 0.55;
  let jumpUp = 0;

  if (emote === "idle_bob") {
    bodyBob = 4 * Math.sin(time * 2.6 + style.seed);
    torsoLean = 1.2 * Math.sin(time * 1.4 + style.seed);
  } else if (emote === "talk_bounce") {
    const active = speaking ? 1 : 0.35;
    bodyBob = -14 * active * Math.abs(Math.sin(time * 9.5 + style.seed));
    torsoLean = 2.5 * facing * active + 1.5 * Math.sin(time * 4.5);
    headTilt = 2.5 * Math.sin(time * 6.5);
  } else if (emote === "lean_in") {
    const k = clamp(beatTime / 0.28, 0, 1);
    const e = k * k * (3 - 2 * k);
    torsoLean = 7.5 * facing * e;
    headTilt = -2 * facing * e;
    bodyBob = 8 * e;
  } else if (emote === "jump_shock") {
    const k = clamp(beatTime / 0.38, 0, 1);
    jumpUp = Math.sin(Math.PI * k) * 78;
    torsoLean = -5 * facing * Math.sin(Math.PI * Math.min(1, beatTime / 0.45));
    headTilt = -4 * facing;
  } else if (emote === "facepalm") {
    const k = clamp(beatTime / 0.25, 0, 1);
    torsoLean = -2 * facing * k;
    headTilt = 8 * facing * k;
    bodyBob = 10 * k;
  } else if (emote === "shake_head") {
    const decay = Math.exp(-beatTime * 1.4);
    headTilt = 7.5 * Math.sin(beatTime * 16) * decay;
    look = Math.sin(beatTime * 16) * 0.9 * decay;
  } else if (emote === "slow_turn") {
    const k = clamp(beatTime / 0.55, 0, 1);
    const e = k * k * (3 - 2 * k);
    look = facing * 0.55 * (1 - e);
    headTilt = -3 * facing * e;
  } else if (emote === "slump") {
    const k = clamp(beatTime / 0.32, 0, 1);
    const e = k * k * (3 - 2 * k);
    bodyBob = 26 * e;
    torsoLean = 5 * facing * e;
    headTilt = 7 * facing * e;
  }

  const torsoBot = sole - Bd.legs * HH + bodyBob - jumpUp;
  const chin = torsoBot - Bd.torso * HH;
  const hc = chin - H.b;
  const hipY = torsoBot - 0.12 * HH;
  const legCol = mix(style.pants, INK, 0.55);
  const armCol = mix(style.top, INK, 0.5);
  const legW = 5.8 * u;
  const footW = 7.5 * u;

  // ---- 1. Stick legs & feet (planted unless jump_shock) ----
  p.rot = null;
  for (const side of [-1, 1]) {
    const hx = 300 + side * 15 * u;
    const fx = 300 + side * (emote === "jump_shock" && jumpUp > 6 ? 28 : 22) * u;
    const fy = sole - 4 * u - jumpUp * 0.88;
    const kneeBend = side * (1.8 * u + Math.max(0, bodyBob) * 0.35);
    const knee: P2 = [(hx + fx) / 2 + kneeBend, (hipY + fy) / 2];
    p.stroke(curve([hx, hipY], knee, [fx, fy]), legW, legCol);
    footStroke(p, [fx - side * 3 * u, fy], [fx + side * 13 * u, fy + 0.5 * u], footW, style.shoes);
  }

  // ---- 2. Torso bean + arms ----
  p.rot = torsoLean ? [rad(torsoLean), 300, hipY] : null;
  const T: Blob = {
    a: ((Bd.tw / 2) * W) / 1.06,
    b: 0.5 * (torsoBot - (chin - 0.25 * HH)),
    nTop: 2.2,
    nBot: 2.6,
    egg: style.build === "stout" ? 0.17 : 0.12,
    asym: 0.04 * facing,
    rot: 0,
    noise: 0.006,
    seed: style.seed + 7,
  };
  const tcx = 300 + 3 * u * facing;
  const tcy = torsoBot - T.b;
  const tp = blobPts(tcx, tcy, T);

  const sh = (side: number): P2 => [tcx + side * 0.85 * T.a, chin + 0.12 * HH];
  const hang = (side: number): [P2, P2, P2] => {
    const S = sh(side);
    const ex = tcx + side * (1.12 * T.a + 4 * u);
    return [S, [ex, S[1] + 0.48 * HH], [ex + side * 3 * u, chin + 1.02 * HH]];
  };

  type Arm = { pts: [P2, P2, P2]; front: boolean };
  const arms: Arm[] = [];
  const activeSide = facing || 1;
  const offSide = -activeSide;

  if (emote === "jump_shock") {
    for (const side of [-1, 1]) {
      const S = sh(side);
      arms.push({
        pts: [S, [tcx + side * (1.22 * T.a + 12 * u), S[1] - 0.18 * HH], [tcx + side * (1.35 * T.a + 22 * u), S[1] - 0.55 * HH]],
        front: false,
      });
    }
  } else if (emote === "facepalm") {
    arms.push({ pts: hang(offSide), front: false });
    const S = sh(activeSide);
    const k = clamp(beatTime / 0.25, 0, 1);
    const handTarget: P2 = [300 + 8 * u * facing, hc + 4 * u];
    const rest = hang(activeSide);
    arms.push({
      pts: [
        S,
        [rest[1][0] + (tcx + activeSide * (1.18 * T.a + 10 * u) - rest[1][0]) * k, rest[1][1] + (chin - 0.05 * HH - rest[1][1]) * k],
        [rest[2][0] + (handTarget[0] - rest[2][0]) * k, rest[2][1] + (handTarget[1] - rest[2][1]) * k],
      ],
      front: true,
    });
  } else if (emote === "lean_in" || (emote === "talk_bounce" && speaking)) {
    arms.push({ pts: hang(offSide), front: false });
    const S = sh(activeSide);
    const gest = Math.sin(time * 8 + style.seed) * 14 * u;
    arms.push({
      pts: [
        S,
        [tcx + activeSide * (1.16 * T.a + 8 * u), S[1] + 0.24 * HH],
        [tcx + activeSide * (1.34 * T.a + 24 * u), S[1] + 0.05 * HH + gest],
      ],
      front: false,
    });
  } else if (emote === "slump") {
    for (const side of [-1, 1]) {
      const S = sh(side);
      const ex = tcx + side * (1.06 * T.a + 2 * u);
      arms.push({
        pts: [S, [ex, S[1] + 0.52 * HH], [ex - side * 2 * u, chin + 1.08 * HH]],
        front: false,
      });
    }
  } else {
    arms.push({ pts: hang(-1), front: false });
    arms.push({ pts: hang(1), front: false });
  }

  const drawArm = (a: Arm) => {
    p.stroke(curve(a.pts[0], a.pts[1], a.pts[2]), 5.2 * u, armCol);
    p.dot(a.pts[2][0], a.pts[2][1], 5.5 * u);
  };

  for (const a of arms) if (!a.front) drawArm(a);

  // Shaded torso fill + character-specific clothing details clipped to the bean
  p.gradFill(tp, style.top, mul(style.top, SH_CLOTH), light);
  p.clip(tp, () => {
    if (style.garment === "hoodie") {
      // Sam's hoodie drawstrings + kangaroo pocket
      p.stroke([[tcx - 10 * u, chin + 0.04 * HH], [tcx - 12 * u, chin + 0.34 * HH]], 2.2 * u, style.accent);
      p.stroke([[tcx + 10 * u, chin + 0.04 * HH], [tcx + 12 * u, chin + 0.34 * HH]], 2.2 * u, style.accent);
      p.poly(
        [
          [tcx - 24 * u, torsoBot - 0.36 * HH],
          [tcx + 24 * u, torsoBot - 0.36 * HH],
          [tcx + 28 * u, torsoBot - 0.1 * HH],
          [tcx - 28 * u, torsoBot - 0.1 * HH],
        ],
        shade(style.top, 0.88),
        1.8 * u
      );
    } else if (style.garment === "jacket") {
      // Leo's open mustard jacket over cream tee
      p.poly(
        [
          [tcx - 14 * u, chin - 0.05 * HH],
          [tcx + 14 * u, chin - 0.05 * HH],
          [tcx + 12 * u, torsoBot + 0.05 * HH],
          [tcx - 12 * u, torsoBot + 0.05 * HH],
        ],
        style.accent,
        2.0 * u
      );
      p.stroke([[tcx - 14 * u, chin], [tcx - 22 * u, chin + 0.24 * HH], [tcx - 14 * u, chin + 0.3 * HH]], 2.0 * u);
      p.stroke([[tcx + 14 * u, chin], [tcx + 22 * u, chin + 0.24 * HH], [tcx + 14 * u, chin + 0.3 * HH]], 2.0 * u);
    } else if (style.garment === "sweater") {
      // Maya's coral sweater with crisp collar + subtle hem stripe
      p.arc(tcx, chin - 0.02 * HH, 20 * u, 11 * u, 15, 165, 5.5 * u, style.accent);
      p.arc(tcx, chin - 0.02 * HH, 20 * u, 11 * u, 15, 165, 1.8 * u, INK);
      p.stroke([[tcx - T.a, torsoBot - 0.16 * HH], [tcx + T.a, torsoBot - 0.16 * HH]], 2.4 * u, shade(style.top, 0.8));
    } else if (style.garment === "blazer") {
      // Boss's navy blazer + white shirt V + crooked tie
      p.poly(
        [
          [tcx - 20 * u, chin - 0.05 * HH],
          [tcx + 20 * u, chin - 0.05 * HH],
          [tcx + 2 * u, chin + 0.56 * HH],
        ],
        style.accent,
        2 * u
      );
      if (style.tie) {
        p.poly(
          [
            [tcx - 3 * u, chin + 0.06 * HH],
            [tcx + 4 * u, chin + 0.06 * HH],
            [tcx + 11 * u, chin + 0.52 * HH],
            [tcx + 4 * u, chin + 0.62 * HH],
            [tcx - 3 * u, chin + 0.5 * HH],
          ],
          style.tie,
          1.8 * u
        );
      }
      // Brass blazer buttons
      for (const dy of [0.58, 0.78]) {
        p.dot(tcx - 10 * u, chin + dy * HH, 2.5 * u, "#e8c45a");
      }
    }
  });
  p.inkRing(tp, ow, thick);

  // ---- 3. Head (rotates with body + own headTilt around chin) ----
  const Ah = torsoLean + headTilt;
  const [cpx, cpy] = rotAbout([300, chin], rad(torsoLean), [300, hipY]);
  p.rot = Ah ? [rad(Ah), 300, chin, cpx - 300, cpy - chin] : null;
  drawHairBehind(p, style, H, 300, hc, light, thick, ow);
  const hp = blobPts(300, hc, H);
  p.shadedFill(hp, style.skin, mul(style.skin, SH_SKIN), light, H.a);
  p.inkRing(hp, ow, thick);
  drawHairFront(p, style, hp, H, 300, hc, light, facing);
  drawFace(p, 300, hc, W, style, expr, mouth, facing, look, blink);

  // Front arms (e.g. facepalm hand over eyes) drawn after head
  p.rot = torsoLean ? [rad(torsoLean), 300, hipY] : null;
  for (const a of arms) if (a.front) drawArm(a);
  p.rot = null;
};

// ---------------- 2D comic effects & contact shadows ----------------
export const fxContact = (p: Pen, col: string) => {
  const g = p.g;
  g.fillStyle = WHITE;
  g.fillRect(0, 0, 128, 128);
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [r, k] of [
    [0, 0],
    [0.32, 0.04],
    [0.52, 0.24],
    [0.68, 0.6],
    [0.84, 0.9],
    [1, 1],
  ] as const) {
    gr.addColorStop(r, mix(col, WHITE, k));
  }
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
};

export const fxShadow = (p: Pen, col: string) => {
  const g = p.g;
  g.fillStyle = WHITE;
  g.fillRect(0, 0, 128, 256);
  g.save();
  g.filter = "blur(9px)";
  const lg = g.createLinearGradient(0, 205, 0, 22);
  lg.addColorStop(0, mix(col, WHITE, 0.08));
  lg.addColorStop(0.55, mix(col, WHITE, 0.35));
  lg.addColorStop(1, mix(col, WHITE, 0.88));
  g.fillStyle = lg;
  g.beginPath();
  g.moveTo(40, 205);
  g.bezierCurveTo(36, 120, 46, 50, 64, 30);
  g.bezierCurveTo(82, 50, 92, 120, 88, 205);
  g.closePath();
  g.fill();
  g.fillStyle = col;
  g.beginPath();
  g.ellipse(64, 205, 30, 17, 0, 0, Math.PI * 2);
  g.fill();
  g.restore();
};

export const fxBurst = (p: Pen, t: number, col = "#fff3b0", rays = 10, r0 = 40, r1 = 230) => {
  const c = 250;
  const e = 1 - (1 - t) ** 3;
  for (let i = 0; i < rays; i++) {
    const a = rad((i * 360) / rays + 7 * (i % 2));
    const ra = r0 + (r1 - r0) * e * (0.75 + 0.25 * (i % 2));
    p.poly(
      [
        [c + r0 * 0.5 * Math.cos(a + 0.18), c + r0 * 0.5 * Math.sin(a + 0.18)],
        [c + ra * Math.cos(a), c + ra * Math.sin(a)],
        [c + r0 * 0.5 * Math.cos(a - 0.18), c + r0 * 0.5 * Math.sin(a - 0.18)],
      ],
      col,
      Math.max(3, 8 * (1 - t))
    );
  }
  if (t < 0.5) p.ell(c, c, r0 * (1.4 - t), r0 * (1.4 - t), WHITE, 8);
};

export const fxSteam = (p: Pen, t: number) => {
  const g = p.g;
  g.strokeStyle = "rgba(255,250,240,0.75)";
  g.lineWidth = 10;
  g.lineCap = "round";
  for (let k = 0; k < 2; k++) {
    const x0 = 64 + (k ? 24 : -24);
    const phase = t * Math.PI * 2 + k * 2.1;
    g.beginPath();
    for (let i = 0; i <= 14; i++) {
      const u = i / 14;
      const x = x0 + Math.sin(u * 4.5 - phase) * 14;
      const y = 220 - u * 185;
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  }
};

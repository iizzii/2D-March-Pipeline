// Modular 2D bean-head cast renderer (Ricks Clips Viral Storytelling Mode).
// Preserves measured proportions from references/reports/characters.md:
//   - ~3.5 head-heights tall, legs 1.4 HH, stick limbs ~0.055 W with ink-dot hands
//   - Bean head (h/w ~0.93, narrower chin, pointier crown, seeded asymmetry)
//   - Dark plum character ink #241726, thicker on bottom/shadow side via inkRing()
//   - Faces bright (~0.93), NO blush, NO eye highlights (unless explicit eye_glint gag_fx)
//   - Modular outfits (8), hats (9), facial hair (3), glasses (4), expressions (10), action poses (13), gag FX
// Design space: 600 x 1000 units, soles at y = 975.
import type {
  ActionPose,
  CastRole,
  Expression,
  GagFxType,
  MouthMood,
  OutfitId,
} from "../../schema/episode.schema";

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

export type MouthState = "closed" | "mid" | "wide";

type OutfitPalette = { top: string; pants: string; shoes: string; accent: string; hair: string };

const OUTFIT_PALETTES: Record<OutfitId, OutfitPalette> = {
  prison_jumpsuit: { top: "#e6732c", pants: "#cf6220", shoes: "#2b252e", accent: "#f8ead8", hair: "#3d2a25" },
  guard_uniform: { top: "#2f446b", pants: "#253147", shoes: "#1f1822", accent: "#e8c454", hair: "#4a3832" },
  rail_engineer: { top: "#426a9c", pants: "#324c70", shoes: "#4d3228", accent: "#d94338", hair: "#5a3d2b" },
  tycoon_suit: { top: "#343a47", pants: "#292d38", shoes: "#1f1822", accent: "#f7f4ec", hair: "#5f5856" },
  soldier_olive: { top: "#5f6e45", pants: "#4d5938", shoes: "#3b2c24", accent: "#c7b278", hair: "#47352c" },
  soldier_grey: { top: "#6f7782", pants: "#565d66", shoes: "#241e26", accent: "#c9433c", hair: "#4f443e" },
  lab_coat: { top: "#edf1f5", pants: "#3d4a5c", shoes: "#2a2530", accent: "#4399a1", hair: "#362b30" },
  civilian_hoodie: { top: "#3f7e82", pants: "#383d46", shoes: "#241726", accent: "#d9e6e4", hair: "#3e2b26" },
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

// ---------------- faces (10 expressions + mood-matched talking mouths + gag FX) ----------------
type EyeK = "lid" | "deadpan" | "slit" | "dash" | "squeeze" | "shock" | "shockHalf" | "roll" | "panic" | "wink";
type MouthK = "dash" | "flat" | "smirk" | "frown" | "laugh" | "O" | "wave" | "teeth" | "talkPos" | "talkNeg" | "talkWide";

const FACE: Record<
  Expression,
  { eye: [EyeK, EyeK]; browL: [number, number]; browR: [number, number]; mouth: MouthK }
> = {
  neutral: { eye: ["lid", "lid"], browL: [0, -1], browR: [0, -1], mouth: "dash" },
  deadpan: { eye: ["deadpan", "deadpan"], browL: [2, 2], browR: [2, 2], mouth: "flat" },
  shocked: { eye: ["shock", "shock"], browL: [-7, -6], browR: [-7, -6], mouth: "O" },
  smug: { eye: ["lid", "lid"], browL: [1, 0], browR: [-4, -1], mouth: "smirk" },
  angry: { eye: ["lid", "lid"], browL: [6, -2], browR: [6, -2], mouth: "teeth" },
  laughing: { eye: ["squeeze", "squeeze"], browL: [-4, -4], browR: [-4, -4], mouth: "laugh" },
  eye_roll: { eye: ["roll", "roll"], browL: [-3, -1], browR: [-1, 1], mouth: "flat" },
  panic: { eye: ["panic", "panic"], browL: [-4, 2], browR: [-4, 2], mouth: "wave" },
  focused: { eye: ["deadpan", "deadpan"], browL: [4, -1], browR: [4, -1], mouth: "flat" },
  proud: { eye: ["squeeze", "lid"], browL: [-3, -2], browR: [-3, -2], mouth: "smirk" },
};

const halfLid = (k: EyeK): EyeK =>
  k === "lid" || k === "deadpan" ? "slit" : k === "shock" || k === "panic" || k === "roll" ? "shockHalf" : k;

const eyeKind = (k: EyeK, lid: number): EyeK =>
  lid >= 1 && k !== "squeeze" && k !== "wink" ? "dash" : lid > 0 ? halfLid(k) : k;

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
    case "wink":
      p.arc(x, ey + 1.5 * u, 8.5 * u, 5 * u, 200, 340, lw);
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
    case "talkPos":
      dmouth(p, mx, my - 2.5 * u, 11 * u, 7.5 * u, u, false);
      break;
    case "talkNeg":
      p.poly(
        [
          [mx - 11 * u, my - 2 * u],
          [mx + 11 * u, my - 2 * u],
          [mx + 10 * u, my + 6 * u],
          [mx - 10 * u, my + 6 * u],
        ],
        MOUTH,
        3 * u
      );
      p.stroke([[mx - 9 * u, my + 1 * u], [mx + 9 * u, my + 1 * u]], 2.2 * u, WHITE);
      break;
    case "talkWide":
      dmouth(p, mx, my - 3.5 * u, 14.5 * u, 11 * u, u, true);
      break;
  }
};

// ---------------- hats (9 modular storytelling silhouettes) ----------------
const drawHat = (p: Pen, role: CastRole, H: Blob, cx: number, hc: number, light: number, facing: number) => {
  if (role.hat === "none") return;
  const W = 2 * H.a;
  const u = W / 100;
  const crown = hc - H.b;
  const ow = 4.2 * u;
  const dir = facing || 1;

  if (role.hat === "headlamp") {
    // Elastic band across forehead + glowing yellow LED headlamp
    p.poly(
      [
        [cx - 48 * u, crown + 16 * u],
        [cx + 48 * u, crown + 16 * u],
        [cx + 47 * u, crown + 28 * u],
        [cx - 47 * u, crown + 28 * u],
      ],
      "#363b47",
      ow * 0.75
    );
    const lx = cx + dir * 18 * u;
    const ly = crown + 21 * u;
    p.ell(lx, ly, 11 * u, 9 * u, "#474f5e", ow * 0.8);
    p.ell(lx + dir * 2 * u, ly, 6.5 * u, 6.5 * u, "#fff6a8", 2 * u);
  } else if (role.hat === "guard_cap" || role.hat === "engineer_cap") {
    const col = role.hat === "guard_cap" ? "#293c5e" : "#446a9c";
    const capPts: P2[] = [
      [cx - 46 * u, crown + 18 * u],
      [cx - 52 * u, crown - 12 * u],
      [cx + 52 * u, crown - 12 * u],
      [cx + 46 * u, crown + 18 * u],
    ];
    p.gradFill(capPts, col, mul(col, SH_CLOTH), light);
    p.poly(capPts, null, ow);
    // Visor brim
    p.poly(
      [
        [cx - 44 * u, crown + 14 * u],
        [cx + 44 * u + dir * 22 * u, crown + 14 * u],
        [cx + 42 * u + dir * 20 * u, crown + 25 * u],
        [cx - 44 * u, crown + 23 * u],
      ],
      "#1d222e",
      ow * 0.8
    );
    if (role.hat === "guard_cap") {
      p.dot(cx + dir * 8 * u, crown + 2 * u, 7 * u, "#e8c454");
    } else {
      for (const sx of [-24, -8, 8, 24]) {
        p.stroke([[cx + sx * u, crown - 10 * u], [cx + sx * u, crown + 14 * u]], 2.2 * u, "#d4e3f2");
      }
    }
  } else if (role.hat === "top_hat") {
    p.poly(
      [
        [cx - 60 * u, crown + 12 * u],
        [cx + 60 * u, crown + 12 * u],
        [cx + 56 * u, crown + 22 * u],
        [cx - 56 * u, crown + 22 * u],
      ],
      "#23242b",
      ow
    );
    p.poly(
      [
        [cx - 38 * u, crown - 46 * u],
        [cx + 38 * u, crown - 46 * u],
        [cx + 34 * u, crown + 13 * u],
        [cx - 34 * u, crown + 13 * u],
      ],
      "#2b2d38",
      ow
    );
    p.poly(
      [
        [cx - 34 * u, crown - 2 * u],
        [cx + 34 * u, crown - 2 * u],
        [cx + 34 * u, crown + 12 * u],
        [cx - 34 * u, crown + 12 * u],
      ],
      "#b83434",
      ow * 0.6
    );
  } else if (role.hat === "bowler") {
    p.ell(cx, crown + 8 * u, 44 * u, 30 * u, "#333640", ow, 180, 360);
    p.poly(
      [
        [cx - 56 * u, crown + 8 * u],
        [cx + 56 * u, crown + 8 * u],
        [cx + 52 * u, crown + 18 * u],
        [cx - 52 * u, crown + 18 * u],
      ],
      "#282a33",
      ow
    );
  } else if (role.hat === "steel_helmet" || role.hat === "pickelhaube") {
    const col = role.hat === "steel_helmet" ? "#566348" : "#4b515c";
    p.ell(cx, crown + 16 * u, 52 * u, 38 * u, col, ow, 180, 360);
    p.stroke([[cx - 54 * u, crown + 16 * u], [cx + 54 * u, crown + 16 * u]], ow * 1.1);
    if (role.hat === "pickelhaube") {
      p.poly(
        [
          [cx - 6 * u, crown - 20 * u],
          [cx, crown - 46 * u],
          [cx + 6 * u, crown - 20 * u],
        ],
        "#d8b75a",
        ow * 0.75
      );
    }
  } else if (role.hat === "sniper_wrap") {
    p.ell(cx, crown + 18 * u, 54 * u, 42 * u, "#5e6e48", ow, 180, 360);
    p.stroke([[cx - 48 * u, crown + 18 * u], [cx + 48 * u, crown + 14 * u]], ow * 0.9, "#3d4a2e");
  }
};

// ---------------- hair when no full helmet ----------------
const drawHairFront = (
  p: Pen,
  role: CastRole,
  hairCol: string,
  hp: P2[],
  H: Blob,
  cx: number,
  hc: number,
  light: number
) => {
  if (role.hat === "steel_helmet" || role.hat === "pickelhaube" || role.hat === "sniper_wrap") return;
  const W = 2 * H.a;
  const HH = 2 * H.b;
  const u = W / 100;
  const crown = hc - H.b;
  const ow = 0.85 * 5 * u;
  const cut = crown + 0.36 * HH;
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
  for (let i = 1; i < 6; i++) {
    const t = i / 6;
    arc.push([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + (i % 2 ? 7 * u : -2 * u)]);
  }
  p.shadedFill(arc, hairCol, mul(hairCol, SH_HAIR), light, H.a, 0.35);
  p.poly(arc, null, ow);
};

// ---------------- character full body builder ----------------
const BUILD: Record<"adult" | "stout", { a: number; torso: number; legs: number; tw: number }> = {
  adult: { a: 118, torso: 1.1, legs: 1.4, tw: 0.8 },
  stout: { a: 118, torso: 1.15, legs: 1.32, tw: 0.9 },
};

export type CharacterPoseOpts = {
  expr: Expression;
  pose: ActionPose;
  mouth: MouthState;
  mouthMood: MouthMood;
  speaking: boolean;
  gagFx: GagFxType;
  shotTime: number;
  time: number;
  facing: -1 | 0 | 1;
  blink: number;
  light?: number;
};

const footStroke = (p: Pen, a: P2, b: P2, w: number, col: string) => {
  if (col !== INK) p.stroke([a, b], w + 3, INK);
  p.stroke([a, b], w, col);
};

export const drawCharacter = (p: Pen, role: CastRole, opts: CharacterPoseOpts) => {
  const { expr, pose, mouth, mouthMood, speaking, gagFx, shotTime, time, facing, blink, light = DEF_LIGHT } = opts;
  const pal = OUTFIT_PALETTES[role.outfit];
  const Bd = BUILD[role.build];
  const H = headBlob(role.seed, Bd.a, facing);
  const W = 2 * H.a;
  const HH = 2 * H.b;
  const u = W / 100;
  const sole = 975;
  const thick = thickAngle(light);
  const ow = 5 * u;
  const dir = facing || 1;

  // ==================== TRUE PRONE CRAWLING POSE (horizontal low on tunnel floor + dirt dust) ====================
  if (pose === "crawling") {
    const cyc = time * 8.5 + role.seed;
    const armA = Math.sin(cyc);
    const armB = Math.sin(cyc + Math.PI);
    const bodyY = sole - 96 + Math.sin(cyc * 2) * 7;
    const hipX = 300 - dir * 72;
    const shX = 300 + dir * 56;
    const legCol = mix(pal.pants, INK, 0.55);
    const armCol = mix(pal.top, INK, 0.5);
    const legW = 5.8 * u;
    const footW = 7.5 * u;

    // 1. Dirt-dust puff clouds kicked up behind crawling knees/boots
    for (let i = 0; i < 3; i++) {
      const pu = (time * 1.9 + i * 0.34) % 1;
      const dx = hipX - dir * (95 + pu * 95);
      const dy = sole - 22 - pu * 48 - (i % 2) * 14;
      const r = (18 + pu * 22) * (1 - pu * 0.55);
      p.ell(dx, dy, r * 1.25, r, "#b58b67", 3.5);
    }

    // 2. Trailing alternating prone crawl legs/knees
    for (const [phase, depthOff] of [
      [armB, -10],
      [armA, 8],
    ] as const) {
      const kneeX = hipX - dir * (48 + phase * 26);
      const kneeY = sole - 18 - Math.max(0, phase) * 16 + depthOff * 0.3;
      const footX = kneeX - dir * (66 - phase * 18);
      const footY = sole - 12 - Math.max(0, -phase) * 20;
      p.stroke(curve([hipX, bodyY + 12], [kneeX, kneeY], [footX, footY]), legW, legCol);
      footStroke(p, [footX, footY], [footX - dir * 8 * u, footY - 14 * u], footW, pal.shoes);
    }

    // 3. Back crawl arm reaching forward
    const backHand: P2 = [shX + dir * (64 + armB * 38), sole - 14 - Math.max(0, armB) * 18];
    p.stroke(curve([shX, bodyY - 8], [shX + dir * 32, bodyY + 46], backHand), 5.2 * u, armCol);
    p.dot(backHand[0], backHand[1], 5.5 * u);

    // 4. Horizontal prone torso bean tilted ~76 deg along tunnel floor
    const tcx = (hipX + shX) * 0.5;
    const tcy = bodyY - 4;
    p.rot = [rad(dir * 76 + Math.sin(cyc) * 4), tcx, tcy];
    const T: Blob = {
      a: ((Bd.tw / 2) * W) / 1.08,
      b: 92,
      nTop: 2.2,
      nBot: 2.6,
      egg: 0.1,
      asym: 0.03 * facing,
      rot: 0,
      noise: 0.006,
      seed: role.seed + 7,
    };
    const tp = blobPts(tcx, tcy, T);
    p.gradFill(tp, pal.top, mul(pal.top, SH_CLOTH), light);
    p.inkRing(tp, ow, thick);
    p.rot = null;

    // 5. Head lifted forward at front of prone body looking ahead along tunnel
    const headX = shX + dir * 74;
    const headY = bodyY - 66;
    p.rot = [rad(-dir * 12 + Math.sin(cyc) * 3), headX, headY];
    const hp = blobPts(headX, headY, H);
    const angerMix = gagFx === "anger_purple" ? clamp(0.45 + 0.5 * Math.min(1, shotTime * 2.2), 0, 0.92) : 0;
    const effectiveSkin = angerMix > 0 ? mix(role.skin, "#8d48c4", angerMix) : role.skin;
    p.shadedFill(hp, effectiveSkin, mul(effectiveSkin, SH_SKIN), light, H.a);
    p.inkRing(hp, ow, thick);
    drawHairFront(p, role, pal.hair, hp, H, headX, headY, light);

    const F = FACE[expr];
    const fx = headX + 7 * u * facing;
    const ex = 13 * u;
    const ey = headY;
    for (const side of [-1, 1]) {
      const x = fx + side * ex;
      const kind = eyeKind(F.eye[side < 0 ? 0 : 1], blink);
      drawEye(p, kind, x, ey, u, side, dir * 0.7, effectiveSkin);
      const [dI, dO] = side < 0 ? F.browL : F.browR;
      taper(p, [x - side * 8.5 * u, ey - 20 * u + dI * u], [x + side * 8.5 * u, ey - 20 * u + dO * u], 5 * u, 2.5 * u);
    }
    const mx = headX + 8 * u * facing;
    const my = headY + 20 * u;
    const activeMouth: MouthK = mouth === "wide" ? "talkWide" : mouth === "mid" ? "talkPos" : F.mouth;
    drawMouth(p, activeMouth, mx, my, u);
    drawHat(p, role, H, headX, headY, light, facing);
    if (gagFx === "sweat_drop" || expr === "panic") {
      p.ell(headX + 42 * u * dir, headY - 22 * u + ((time * 18) % 8) * u, 4.2 * u, 7.2 * u, "#8bd6ff", 2.4 * u);
    }
    p.rot = null;

    // 6. Front pulling crawl arm
    const frontHand: P2 = [shX + dir * (68 + armA * 42), sole - 12 - Math.max(0, armA) * 16];
    p.stroke(curve([shX - dir * 8, bodyY + 12], [shX + dir * 34, bodyY + 54], frontHand), 5.2 * u, armCol);
    p.dot(frontHand[0], frontHand[1], 5.5 * u);
    return;
  }

  // Pose kinematics (measured bob 3-7%, lean 1-7 deg, planted feet unless running)
  let bodyBob = 3.5 * Math.sin(time * 2.8 + role.seed);
  let torsoLean = 1.2 * Math.sin(time * 1.5 + role.seed);
  let headTilt = 0;
  let look = facing * 0.55;
  let crouch = 0;
  let stride = 0;

  if (pose === "digging") {
    const cyc = Math.sin(time * 8.5 + role.seed);
    bodyBob = 14 + cyc * 14;
    torsoLean = dir * (10 + cyc * 6);
    headTilt = dir * 4;
  } else if (pose === "sawing") {
    const cyc = Math.sin(time * 14 + role.seed);
    bodyBob = 8 + Math.abs(cyc) * 6;
    torsoLean = dir * (9 + cyc * 3);
  } else if (pose === "running") {
    stride = Math.sin(time * 15 + role.seed);
    bodyBob = -18 * Math.abs(stride);
    torsoLean = dir * 11;
  } else if (pose === "laughing_point") {
    bodyBob = -10 * Math.abs(Math.sin(time * 12));
    torsoLean = -dir * 6;
    headTilt = -dir * 6;
  } else if (pose === "facepalm") {
    const k = clamp(shotTime / 0.25, 0, 1);
    torsoLean = -2 * dir * k;
    headTilt = 8 * dir * k;
    bodyBob = 10 * k;
  } else if (pose === "smug_wink") {
    torsoLean = -dir * 4;
    headTilt = -dir * 3;
  } else if (speaking) {
    bodyBob = -10 * Math.abs(Math.sin(time * 9.5 + role.seed));
    torsoLean = 2.5 * dir + 1.5 * Math.sin(time * 4.5);
  }

  const torsoBot = sole - Bd.legs * HH + bodyBob + crouch;
  const chin = torsoBot - Bd.torso * HH;
  const hc = chin - H.b;
  const hipY = torsoBot - 0.12 * HH;
  const legCol = mix(pal.pants, INK, 0.55);
  const armCol = mix(pal.top, INK, 0.5);
  const legW = 5.8 * u;
  const footW = 7.5 * u;

  // ---- 1. Stick legs & feet ----
  p.rot = null;
  for (const side of [-1, 1]) {
    const hx = 300 + side * 15 * u;
    const runOff = pose === "running" ? side * stride * 42 * u : 0;
    const fx = 300 + side * 22 * u + runOff;
    const fy = sole - 4 * u - (pose === "running" ? Math.max(0, side * stride) * 22 * u : 0);
    const kneeBend = side * (2 * u + crouch * 0.25) + (pose === "running" ? dir * 14 * u : 0);
    const knee: P2 = [(hx + fx) / 2 + kneeBend, (hipY + fy) / 2];
    p.stroke(curve([hx, hipY], knee, [fx, fy]), legW, legCol);
    footStroke(p, [fx - side * 3 * u, fy], [fx + side * 13 * u, fy + 0.5 * u], footW, pal.shoes);
  }

  // ---- 2. Torso bean + action pose arms ----
  p.rot = torsoLean ? [rad(torsoLean), 300, hipY] : null;
  const T: Blob = {
    a: ((Bd.tw / 2) * W) / 1.06,
    b: 0.5 * (torsoBot - (chin - 0.25 * HH)),
    nTop: 2.2,
    nBot: 2.6,
    egg: role.build === "stout" ? 0.17 : 0.12,
    asym: 0.04 * facing,
    rot: 0,
    noise: 0.006,
    seed: role.seed + 7,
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
  let propDraw: (() => void) | null = null;

  if (pose === "digging") {
    const cyc = Math.sin(time * 8.5 + role.seed);
    const handA: P2 = [tcx + dir * (1.35 * T.a + 18 * u), chin + (0.48 + cyc * 0.16) * HH];
    const handB: P2 = [tcx + dir * (0.95 * T.a + 28 * u), chin + (0.72 + cyc * 0.2) * HH];
    arms.push({ pts: [sh(-dir), [tcx + dir * 0.4 * T.a, handA[1]], handA], front: false });
    arms.push({ pts: [sh(dir), [tcx + dir * 1.15 * T.a, handB[1] - 12 * u], handB], front: true });
    propDraw = () => {
      // Shovel shaft + steel blade
      const topEnd: P2 = [handA[0] - dir * 16 * u, handA[1] - 32 * u];
      const tip: P2 = [handB[0] + dir * 34 * u, handB[1] + 68 * u];
      p.stroke([topEnd, tip], 7 * u, "#8f5c34");
      p.stroke([topEnd, tip], 2.5 * u, INK);
      p.poly(
        [
          [tip[0] - dir * 14 * u, tip[1] - 8 * u],
          [tip[0] + dir * 16 * u, tip[1] - 4 * u],
          [tip[0] + dir * 18 * u, tip[1] + 34 * u],
          [tip[0] - dir * 6 * u, tip[1] + 32 * u],
        ],
        "#8c96a4",
        4 * u
      );
    };
  } else if (pose === "sawing") {
    const cyc = Math.sin(time * 14 + role.seed) * 18 * u;
    const hand: P2 = [tcx + dir * (1.3 * T.a + 26 * u + cyc), chin + 0.48 * HH];
    arms.push({ pts: hang(-dir), front: false });
    arms.push({ pts: [sh(dir), [tcx + dir * 1.15 * T.a, chin + 0.35 * HH], hand], front: true });
    propDraw = () => {
      // Metal hacksaw frame & blade
      p.stroke(
        [
          [hand[0], hand[1] - 14 * u],
          [hand[0] + dir * 56 * u, hand[1] - 14 * u],
          [hand[0] + dir * 56 * u, hand[1] + 6 * u],
          [hand[0], hand[1] + 6 * u],
        ],
        4.5 * u,
        "#c94238"
      );
      p.stroke([[hand[0], hand[1] + 6 * u], [hand[0] + dir * 56 * u, hand[1] + 6 * u]], 3 * u, "#cfd8e2");
    };
  } else if (pose === "peeking_binoculars") {
    const bPos: P2 = [300 + dir * 24 * u, hc + 2 * u];
    arms.push({ pts: [sh(-dir), [tcx - dir * 0.5 * T.a, chin], bPos], front: true });
    arms.push({ pts: [sh(dir), [tcx + dir * 1.1 * T.a, chin], bPos], front: true });
    propDraw = () => {
      p.poly(
        [
          [bPos[0] - 8 * u, bPos[1] - 10 * u],
          [bPos[0] + dir * 32 * u, bPos[1] - 14 * u],
          [bPos[0] + dir * 32 * u, bPos[1] + 12 * u],
          [bPos[0] - 8 * u, bPos[1] + 10 * u],
        ],
        "#363d4a",
        4 * u
      );
      p.ell(bPos[0] + dir * 32 * u, bPos[1] - 1 * u, 6 * u, 11 * u, "#8bd6ff", 3 * u);
    };
  } else if (pose === "holding_newspaper") {
    const hand: P2 = [tcx + dir * (1.15 * T.a + 18 * u), chin + 0.42 * HH];
    arms.push({ pts: hang(-dir), front: false });
    arms.push({ pts: [sh(dir), [tcx + dir * 1.1 * T.a, chin + 0.55 * HH], hand], front: true });
    propDraw = () => {
      p.poly(
        [
          [hand[0] - 18 * u, hand[1] - 32 * u],
          [hand[0] + 24 * u, hand[1] - 28 * u],
          [hand[0] + 20 * u, hand[1] + 22 * u],
          [hand[0] - 22 * u, hand[1] + 18 * u],
        ],
        "#f2ead7",
        4 * u
      );
      p.stroke([[hand[0] - 12 * u, hand[1] - 18 * u], [hand[0] + 14 * u, hand[1] - 16 * u]], 4 * u, INK);
    };
  } else if (pose === "holding_mug") {
    const hand: P2 = [tcx + dir * (1.2 * T.a + 16 * u), chin + 0.42 * HH];
    arms.push({ pts: hang(-dir), front: false });
    arms.push({ pts: [sh(dir), [tcx + dir * 1.15 * T.a, chin + 0.52 * HH], hand], front: true });
    propDraw = () => {
      p.poly(
        [
          [hand[0] - 10 * u, hand[1] - 14 * u],
          [hand[0] + 12 * u, hand[1] - 14 * u],
          [hand[0] + 10 * u, hand[1] + 12 * u],
          [hand[0] - 8 * u, hand[1] + 12 * u],
        ],
        "#f7f3ea",
        3.5 * u
      );
    };
  } else if (pose === "pointing" || pose === "laughing_point") {
    arms.push({ pts: hang(-dir), front: false });
    const S = sh(dir);
    arms.push({
      pts: [S, [tcx + dir * (1.25 * T.a + 14 * u), S[1] + 0.08 * HH], [tcx + dir * (1.55 * T.a + 44 * u), S[1] - 0.05 * HH]],
      front: true,
    });
  } else if (pose === "saluting") {
    arms.push({ pts: hang(-dir), front: false });
    arms.push({
      pts: [sh(dir), [tcx + dir * (1.35 * T.a + 14 * u), chin - 0.1 * HH], [300 + dir * 24 * u, hc - 22 * u]],
      front: true,
    });
  } else if (pose === "facepalm") {
    arms.push({ pts: hang(-dir), front: false });
    const k = clamp(shotTime / 0.25, 0, 1);
    const rest = hang(dir);
    const handTarget: P2 = [300 + 8 * u * facing, hc + 4 * u];
    arms.push({
      pts: [
        sh(dir),
        [rest[1][0] + (tcx + dir * (1.18 * T.a + 10 * u) - rest[1][0]) * k, rest[1][1] + (chin - 0.05 * HH - rest[1][1]) * k],
        [rest[2][0] + (handTarget[0] - rest[2][0]) * k, rest[2][1] + (handTarget[1] - rest[2][1]) * k],
      ],
      front: true,
    });
  } else if (pose === "running") {
    for (const side of [-1, 1]) {
      const S = sh(side);
      const sw = side * stride * 26 * u;
      arms.push({
        pts: [S, [tcx + side * (1.1 * T.a) + sw * 0.5, S[1] + 0.3 * HH], [tcx + side * (1.25 * T.a) + sw, S[1] + 0.12 * HH]],
        front: side === dir,
      });
    }
  } else if (speaking || pose === "smug_wink") {
    arms.push({ pts: hang(-dir), front: false });
    const S = sh(dir);
    const gest = Math.sin(time * 8 + role.seed) * 12 * u;
    arms.push({
      pts: [S, [tcx + dir * (1.16 * T.a + 8 * u), S[1] + 0.24 * HH], [tcx + dir * (1.34 * T.a + 24 * u), S[1] + 0.05 * HH + gest]],
      front: false,
    });
  } else {
    arms.push({ pts: hang(-1), front: false });
    arms.push({ pts: hang(1), front: false });
  }

  const drawArm = (a: Arm) => {
    p.stroke(curve(a.pts[0], a.pts[1], a.pts[2]), 5.2 * u, armCol);
    p.dot(a.pts[2][0], a.pts[2][1], 5.5 * u);
  };

  for (const a of arms) if (!a.front) drawArm(a);

  // Shaded torso fill + modular outfit details clipped to torso bean
  p.gradFill(tp, pal.top, mul(pal.top, SH_CLOTH), light);
  p.clip(tp, () => {
    if (role.outfit === "prison_jumpsuit") {
      // Zippered front seam + white inmate ID patch
      p.stroke([[tcx, chin - 0.05 * HH], [tcx, torsoBot]], 2.2 * u, INK);
      p.poly(
        [
          [tcx + 4 * u, chin + 0.22 * HH],
          [tcx + 30 * u, chin + 0.22 * HH],
          [tcx + 30 * u, chin + 0.38 * HH],
          [tcx + 4 * u, chin + 0.38 * HH],
        ],
        pal.accent,
        1.8 * u
      );
      p.stroke([[tcx + 8 * u, chin + 0.3 * HH], [tcx + 26 * u, chin + 0.3 * HH]], 2.2 * u, INK);
    } else if (role.outfit === "guard_uniform") {
      // Belt + brass buckle + gold chest badge + tie
      p.poly(
        [[tcx - T.a, torsoBot - 0.22 * HH], [tcx + T.a, torsoBot - 0.22 * HH], [tcx + T.a, torsoBot - 0.1 * HH], [tcx - T.a, torsoBot - 0.1 * HH]],
        "#1f1b24",
        1.8 * u
      );
      p.poly(
        [[tcx - 7 * u, torsoBot - 0.22 * HH], [tcx + 7 * u, torsoBot - 0.22 * HH], [tcx + 7 * u, torsoBot - 0.1 * HH], [tcx - 7 * u, torsoBot - 0.1 * HH]],
        pal.accent,
        1.5 * u
      );
      p.dot(tcx + 15 * u, chin + 0.3 * HH, 6.5 * u, pal.accent);
      p.stroke([[tcx, chin], [tcx, chin + 0.55 * HH]], 3.5 * u, "#1b2436");
    } else if (role.outfit === "rail_engineer") {
      // Striped shirt under denim overalls + red kerchief
      p.poly([[tcx - 24 * u, chin], [tcx + 24 * u, chin], [tcx, chin + 0.26 * HH]], pal.accent, 2 * u);
      p.stroke([[tcx - 16 * u, chin + 0.12 * HH], [tcx - 16 * u, torsoBot]], 4.5 * u, "#2c496e");
      p.stroke([[tcx + 16 * u, chin + 0.12 * HH], [tcx + 16 * u, torsoBot]], 4.5 * u, "#2c496e");
    } else if (role.outfit === "tycoon_suit") {
      p.poly([[tcx - 20 * u, chin - 0.05 * HH], [tcx + 20 * u, chin - 0.05 * HH], [tcx + 2 * u, chin + 0.56 * HH]], pal.accent, 2 * u);
      p.poly(
        [[tcx - 3 * u, chin + 0.06 * HH], [tcx + 4 * u, chin + 0.06 * HH], [tcx + 7 * u, chin + 0.52 * HH], [tcx, chin + 0.62 * HH], [tcx - 5 * u, chin + 0.5 * HH]],
        "#c93434",
        1.8 * u
      );
    } else if (role.outfit === "soldier_olive" || role.outfit === "soldier_grey") {
      p.poly(
        [[tcx - T.a, torsoBot - 0.24 * HH], [tcx + T.a, torsoBot - 0.24 * HH], [tcx + T.a, torsoBot - 0.12 * HH], [tcx - T.a, torsoBot - 0.12 * HH]],
        "#382d25",
        1.8 * u
      );
      p.stroke([[tcx - 22 * u, chin], [tcx + 22 * u, torsoBot - 0.24 * HH]], 3.2 * u, "#382d25");
    } else if (role.outfit === "lab_coat") {
      p.poly([[tcx - 12 * u, chin], [tcx + 12 * u, chin], [tcx + 10 * u, torsoBot], [tcx - 10 * u, torsoBot]], pal.accent, 2 * u);
    } else {
      // civilian_hoodie
      p.stroke([[tcx - 10 * u, chin + 0.04 * HH], [tcx - 12 * u, chin + 0.34 * HH]], 2.2 * u, pal.accent);
      p.stroke([[tcx + 10 * u, chin + 0.04 * HH], [tcx + 12 * u, chin + 0.34 * HH]], 2.2 * u, pal.accent);
    }
  });
  p.inkRing(tp, ow, thick);

  // ---- 3. Head + Hair + Hat + Face + On-Card Gag FX ----
  const Ah = torsoLean + headTilt;
  const [cpx, cpy] = rotAbout([300, chin], rad(torsoLean), [300, hipY]);
  p.rot = Ah ? [rad(Ah), 300, chin, cpx - 300, cpy - chin] : null;
  const hp = blobPts(300, hc, H);

  // anger_purple gag FX smoothly tints face vivid purple!
  const angerMix = gagFx === "anger_purple" ? clamp(0.45 + 0.5 * Math.min(1, shotTime * 2.2), 0, 0.92) : 0;
  const effectiveSkin = angerMix > 0 ? mix(role.skin, "#8d48c4", angerMix) : role.skin;

  p.shadedFill(hp, effectiveSkin, mul(effectiveSkin, SH_SKIN), light, H.a);
  p.inkRing(hp, ow, thick);
  drawHairFront(p, role, pal.hair, hp, H, 300, hc, light);

  // Draw Face
  const F = FACE[expr];
  const fx = 300 + 7 * u * facing;
  const ex = (F.eye[0] === "shock" || F.eye[0] === "panic" ? 12 : 13) * u;
  const ey = hc;

  // Bandit robber_mask behind eyes
  if (role.glasses === "robber_mask") {
    p.poly(
      [
        [fx - 34 * u, ey - 13 * u],
        [fx + 34 * u, ey - 13 * u],
        [fx + 30 * u, ey + 11 * u],
        [fx, ey + 5 * u],
        [fx - 30 * u, ey + 11 * u],
      ],
      "#231e2b",
      2.5 * u
    );
  }

  for (const side of [-1, 1]) {
    const x = fx + side * ex;
    let baseEye = F.eye[side < 0 ? 0 : 1];
    if (pose === "smug_wink" && side === dir) baseEye = "wink";
    const kind = eyeKind(baseEye, blink);
    drawEye(p, kind, x, ey, u, side, look, effectiveSkin);

    const [dI, dO] = side < 0 ? F.browL : F.browR;
    const by = ey - 20 * u;
    if (kind === "shock" || kind === "shockHalf") {
      p.arc(x, by - 5 * u, 9 * u, 3 * u, 200, 340, 4 * u);
    } else {
      taper(p, [x - side * 8.5 * u, by + dI * u], [x + side * 8.5 * u, by + dO * u], 5 * u, 2.5 * u);
    }
  }

  // Glasses (round / aviators)
  if (role.glasses === "round") {
    const r = 13.5 * u;
    p.ell(fx - ex, ey, r, r * 0.94, null, 2.6 * u);
    p.ell(fx + ex, ey, r, r * 0.94, null, 2.6 * u);
    p.stroke([[fx - ex + r * 0.92, ey - u], [fx + ex - r * 0.92, ey - u]], 2.4 * u);
  } else if (role.glasses === "aviators") {
    p.ell(fx - ex, ey + 2 * u, 15 * u, 11 * u, "rgba(25,38,52,0.82)", 2.5 * u);
    p.ell(fx + ex, ey + 2 * u, 15 * u, 11 * u, "rgba(25,38,52,0.82)", 2.5 * u);
    p.stroke([[fx - ex + 14 * u, ey - 3 * u], [fx + ex - 14 * u, ey - 3 * u]], 2.6 * u);
  }

  // Mood-matched talking mouth
  const mx = 300 + 8 * u * facing;
  const my = hc + 20 * u;
  const activeMouth: MouthK =
    mouth === "wide"
      ? mouthMood === "shocked"
        ? "O"
        : mouthMood === "negative"
          ? "talkNeg"
          : "talkWide"
      : mouth === "mid"
        ? mouthMood === "negative"
          ? "talkNeg"
          : "talkPos"
        : F.mouth;
  drawMouth(p, activeMouth, mx, my, u);

  // Facial hair
  if (role.facial_hair === "mustache" || role.facial_hair === "beard") {
    for (const s of [-1, 1]) {
      taper(p, [mx + s * 1.5 * u, hc + 12 * u], [mx + s * 17 * u, hc + 15 * u], 4.8 * u, 1.8 * u, pal.hair);
    }
  }
  if (role.facial_hair === "beard") {
    p.ell(mx, hc + 32 * u, 28 * u, 16 * u, pal.hair, 3.5 * u, 0, 180);
  }

  // Hat drawn on top of head
  drawHat(p, role, H, 300, hc, light, facing);

  // ---- On-Card Cartoon Gag FX ----
  if (gagFx === "anger_purple") {
    // Twin cartoon steam clouds erupting from both ears!
    const puff = (time * 3.2) % 1;
    for (const side of [-1, 1]) {
      const sx = 300 + side * (56 + puff * 26) * u;
      const sy = hc - (12 + puff * 22) * u;
      p.ell(sx, sy, (14 + puff * 8) * u, (10 + puff * 5) * u, "#f7f5ff", 3 * u);
      p.ell(sx + side * 12 * u, sy - 8 * u, (10 + puff * 5) * u, (8 + puff * 4) * u, "#ffffff", 2.5 * u);
    }
  } else if (gagFx === "eye_glint") {
    // Crisp cyan/white anime eye star flare
    const gx = fx + dir * ex;
    const gy = ey;
    const pulse = 0.85 + 0.3 * Math.sin(time * 24);
    p.poly(
      [
        [gx, gy - 26 * u * pulse],
        [gx + 5 * u, gy - 5 * u],
        [gx + 34 * u * pulse, gy],
        [gx + 5 * u, gy + 5 * u],
        [gx, gy + 26 * u * pulse],
        [gx - 5 * u, gy + 5 * u],
        [gx - 34 * u * pulse, gy],
        [gx - 5 * u, gy - 5 * u],
      ],
      "#e8ffff",
      2.2 * u
    );
    p.dot(gx, gy, 5.5 * u, "#4de6ff");
  } else if (gagFx === "sweat_drop" || expr === "panic") {
    const dropY = hc - 22 * u + ((time * 18) % 8) * u;
    p.ell(300 + 42 * u * dir, dropY, 4.2 * u, 7.2 * u, "#8bd6ff", 2.4 * u);
  } else if (gagFx === "speech_wink") {
    const sx = 300 + dir * 48 * u;
    const sy = hc - 26 * u;
    p.poly(
      [
        [sx, sy - 14 * u],
        [sx + 4 * u, sy - 4 * u],
        [sx + 14 * u, sy],
        [sx + 4 * u, sy + 4 * u],
        [sx, sy + 14 * u],
        [sx - 4 * u, sy + 4 * u],
        [sx - 14 * u, sy],
        [sx - 4 * u, sy - 4 * u],
      ],
      "#ffe866",
      2.2 * u
    );
  } else if (gagFx === "impact_sparks") {
    const sx = 300 + dir * 60 * u;
    const sy = chin + 0.55 * HH;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + time * 10;
      p.stroke(
        [
          [sx + Math.cos(a) * 10 * u, sy + Math.sin(a) * 10 * u],
          [sx + Math.cos(a) * 26 * u, sy + Math.sin(a) * 26 * u],
        ],
        3.2 * u,
        i % 2 ? "#ffe866" : "#ffffff"
      );
    }
  }

  // Front arms + hand props drawn after head
  p.rot = torsoLean ? [rad(torsoLean), 300, hipY] : null;
  if (propDraw) propDraw();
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

// Hand-painted HD Canvas2D textures with dark painted seams, ported from templates/bridge/paint.ts.
// Purely procedural (zero external image bloat -> public/ stays tiny and bundles in seconds).
import * as THREE from "three";

export const rng = (seed: number) => {
  let s = (seed * 9301 + 49297) % 233280 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
};

const cache = new Map<string, THREE.CanvasTexture>();

export const ctex = (
  key: string,
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D, r: () => number) => void
) => {
  let t = cache.get(key);
  if (!t) {
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    draw(cv.getContext("2d")!, rng(key.length * 131 + key.charCodeAt(0) + (key.charCodeAt(key.length - 1) || 7)));
    t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    cache.set(key, t);
  }
  return t;
};

export const rep = (t: THREE.Texture, x: number, y: number) => {
  const c = t.clone();
  c.repeat.set(x, y);
  c.needsUpdate = true;
  return c;
};

type R = () => number;
type G = CanvasRenderingContext2D;

const pick = <T,>(r: R, a: T[]) => a[Math.floor(r() * a.length) % a.length];
const U = (r: R, a: number, b: number) => a + (b - a) * r();
const TAU = Math.PI * 2;
const _jc = new THREE.Color();
const _hsl = { h: 0, s: 0, l: 0 };

export const jit = (r: R, hex: string, dv = 0.08, dh = 4, ds = 0.12) => {
  _jc.set(hex).getHSL(_hsl);
  const k = (a: number) => 1 + (r() * 2 - 1) * a;
  _jc.setHSL(
    (_hsl.h + ((r() * 2 - 1) * dh) / 360 + 1) % 1,
    Math.min(1, _hsl.s * k(ds)),
    Math.min(0.96, _hsl.l * k(dv))
  );
  return "#" + _jc.getHexString();
};

const wrapX = (W: number, x: number, w: number, fn: (x: number) => void) => {
  fn(x);
  if (x + w > W) fn(x - W);
  if (x < 0) fn(x + W);
};

const wrap2 = (W: number, H: number, x: number, y: number, rad: number, fn: (x: number, y: number) => void) => {
  for (const ox of [0, -W, W]) {
    for (const oy of [0, -H, H]) {
      const X = x + ox;
      const Y = y + oy;
      if (X + rad > 0 && X - rad < W && Y + rad > 0 && Y - rad < H) fn(X, Y);
    }
  }
};

const rr = (g: G, x: number, y: number, w: number, h: number, k: number) => {
  k = Math.max(0, Math.min(k, w / 2, h / 2));
  g.beginPath();
  g.moveTo(x + k, y);
  g.arcTo(x + w, y, x + w, y + h, k);
  g.arcTo(x + w, y + h, x, y + h, k);
  g.arcTo(x, y + h, x, y, k);
  g.arcTo(x, y, x + w, y, k);
  g.closePath();
};

const blotch = (g: G, x: number, y: number, rad: number, sx: number, rgb: string, a: number) => {
  g.save();
  g.translate(x, y);
  g.scale(sx, 1);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, rad);
  gr.addColorStop(0, `rgba(${rgb},${a})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.fillRect(-rad, -rad, rad * 2, rad * 2);
  g.restore();
};

const grain = (g: G, r: R, W: number, x: number, y: number, len: number, amp: number, lw: number, col: string) => {
  const n = Math.max(2, Math.round(len / 140));
  const dy = Array.from({ length: n + 1 }, () => (r() - 0.5) * 2 * amp);
  wrapX(W, x, len, (xx) => {
    g.strokeStyle = col;
    g.lineWidth = lw;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(xx, y + dy[0]);
    for (let i = 1; i <= n; i++) {
      const x1 = xx + (len * i) / n;
      g.quadraticCurveTo(x1 - len / n / 2, y + (dy[i - 1] + dy[i]) / 2 + (i % 2 ? 0.3 : -0.3) * amp, x1, y + dy[i]);
    }
    g.stroke();
  });
};

// ---------------- Wood planks (couch floor, furniture, tables) ----------------
export const woodFloorHD = (key = "woodFloorHD", fills = ["#d4a26d", "#cb9762", "#dca975", "#c6925d", "#d09d69"]) =>
  ctex(key, 1024, 1024, (g, r) => {
    const S = 1024;
    const B = 128;
    const GAP = 5;
    for (let i = 0; i < 8; i++) {
      const y = i * B;
      g.save();
      g.beginPath();
      g.rect(0, y, S, B);
      g.clip();
      g.fillStyle = jit(r, pick(r, fills), 0.05, 3, 0.08);
      g.fillRect(0, y, S, B);
      for (let k = 0; k < 4; k++) {
        const x = U(r, 0, S);
        const rad = U(r, 70, 150);
        const light = r() > 0.5;
        wrapX(S, x - rad * 2, rad * 4, (xx) =>
          blotch(g, xx + rad * 2, y + B / 2, rad, 2.5, light ? "255,238,205" : "110,60,25", light ? 0.11 : 0.08)
        );
      }
      for (let k = 0; k < 10; k++) {
        const light = r() < 0.28;
        grain(
          g,
          r,
          S,
          U(r, 0, S),
          y + U(r, 10, B - 10),
          U(r, 260, 720),
          U(r, 1.5, 4.5),
          U(r, 1.2, 2.4),
          light ? "rgba(255,236,200,0.18)" : "rgba(95,48,18,0.22)"
        );
      }
      g.fillStyle = "rgba(255,240,210,0.32)";
      g.fillRect(0, y + GAP / 2 + 1, S, 2);
      const jx = U(r, 80, S - 80);
      g.fillStyle = "#5a2b10";
      g.fillRect(jx - 2, y, 4, B);
      g.restore();
    }
    for (let i = 0; i <= 8; i++) {
      g.fillStyle = "rgba(65,30,12,0.5)";
      g.fillRect(0, i * B - GAP / 2 - 1, S, GAP + 2);
      g.fillStyle = "#4d230d";
      g.fillRect(0, i * B - GAP / 2, S, GAP);
    }
  });

// ---------------- Plaster walls (couch / office / cafe) ----------------
export const plasterWallHD = (key: string, base: string, accentLine = "rgba(95,75,60,0.12)") =>
  ctex(key, 1024, 1024, (g, r) => {
    const S = 1024;
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 24; i++) {
      const light = r() > 0.48;
      const x = U(r, 0, S);
      const y = U(r, 0, S);
      const rad = U(r, 90, 260);
      wrap2(S, S, x, y, rad * 1.4, (xx, yy) =>
        blotch(g, xx, yy, rad, 1.4, light ? "255,252,245" : "120,95,75", light ? 0.08 : 0.06)
      );
    }
    // Soft vertical hand-painted brush bands
    g.fillStyle = accentLine;
    for (let i = 0; i < 6; i++) {
      g.fillRect(U(r, 0, S), 0, U(r, 3, 8), S);
    }
  });

// ---------------- Office carpet tiles ----------------
export const carpetHD = () =>
  ctex("carpetHD", 1024, 1024, (g, r) => {
    const S = 1024;
    const T = 256;
    const cols = ["#8e99a8", "#8691a0", "#95a0af", "#8b96a6"];
    g.fillStyle = "#6c7685";
    g.fillRect(0, 0, S, S);
    for (let ry = 0; ry < 4; ry++) {
      for (let rx = 0; rx < 4; rx++) {
        const x = rx * T;
        const y = ry * T;
        g.fillStyle = jit(r, pick(r, cols), 0.04, 2, 0.08);
        g.fillRect(x + 2, y + 2, T - 4, T - 4);
        // Subtle weave stripes alternating direction
        const horiz = (rx + ry) % 2 === 0;
        g.fillStyle = "rgba(255,255,255,0.06)";
        for (let k = 8; k < T - 8; k += 16) {
          if (horiz) g.fillRect(x + 4, y + k, T - 8, 4);
          else g.fillRect(x + k, y + 4, 4, T - 8);
        }
      }
    }
  });

// ---------------- Cafe warm checkered tile floor ----------------
export const cafeTileHD = () =>
  ctex("cafeTileHD", 1024, 1024, (g, r) => {
    const S = 1024;
    const T = 128;
    const G_W = 5;
    g.fillStyle = "#8a7a6a";
    g.fillRect(0, 0, S, S);
    for (let ry = 0; ry < 8; ry++) {
      for (let rx = 0; rx < 8; rx++) {
        const warm = (rx + ry) % 2 === 0;
        const base = warm ? "#ecdcc4" : "#c77d5c";
        const x = rx * T + G_W / 2;
        const y = ry * T + G_W / 2;
        const w = T - G_W;
        rr(g, x, y, w, w, 5);
        g.fillStyle = jit(r, base, 0.06, 3, 0.1);
        g.fill();
        g.fillStyle = "rgba(255,250,240,0.18)";
        g.fillRect(x + 4, y + 2, w - 8, 4);
        g.fillStyle = "rgba(70,40,25,0.14)";
        g.fillRect(x + 4, y + w - 5, w - 8, 4);
      }
    }
  });

// ---------------- Fabric texture (couch & office chairs) ----------------
export const fabricHD = (key: string, base: string) =>
  ctex(key, 512, 512, (g, r) => {
    const S = 512;
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 16; i++) {
      const light = r() > 0.5;
      blotch(g, U(r, 0, S), U(r, 0, S), U(r, 50, 130), 1.3, light ? "255,248,235" : "50,35,45", light ? 0.08 : 0.07);
    }
    g.fillStyle = "rgba(255,255,255,0.06)";
    for (let y = 0; y < S; y += 12) g.fillRect(0, y, S, 3);
    g.fillStyle = "rgba(40,25,35,0.07)";
    for (let x = 0; x < S; x += 14) g.fillRect(x, 0, 3, S);
  });

// ---------------- Street sidewalk & road ----------------
export const sidewalkHD = () =>
  ctex("sidewalkHD", 1024, 1024, (g, r) => {
    const S = 1024;
    const T = 256;
    const cols = ["#dbd0bf", "#d2c6b4", "#e2d7c7", "#ccc0ae"];
    g.fillStyle = "#8f8373";
    g.fillRect(0, 0, S, S);
    for (let ry = 0; ry < 4; ry++) {
      for (let rx = 0; rx < 4; rx++) {
        const x = rx * T + 3;
        const y = ry * T + 3;
        const w = T - 6;
        rr(g, x, y, w, w, 6);
        g.fillStyle = jit(r, pick(r, cols), 0.06, 3, 0.1);
        g.fill();
        g.fillStyle = "rgba(255,252,245,0.2)";
        g.fillRect(x + 4, y + 2, w - 8, 5);
        g.fillStyle = "rgba(75,65,55,0.14)";
        g.fillRect(x + 4, y + w - 6, w - 8, 5);
      }
    }
    for (let i = 0; i < 16; i++) {
      blotch(g, U(r, 0, S), U(r, 0, S), U(r, 40, 120), 1.4, "110,95,75", 0.08);
    }
  });

export const asphaltHD = () =>
  ctex("asphaltHD", 1024, 1024, (g, r) => {
    const S = 1024;
    g.fillStyle = "#5c606d";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 24; i++) {
      const light = r() > 0.5;
      blotch(g, U(r, 0, S), U(r, 0, S), U(r, 60, 180), 1.5, light ? "135,140,155" : "55,58,72", 0.12);
    }
    // Warm yellow painted street dashed center line
    g.fillStyle = "#e8c45a";
    for (let x = 40; x < S; x += 256) {
      g.fillRect(x, S / 2 - 14, 140, 28);
    }
  });

// ---------------- Painted storefront facades (street set) ----------------
export const facadeHD = (key: string, wm: number, hm: number, wall: string, shutter: string, awning?: string) => {
  const PX = Math.min(72, 1024 / Math.max(wm, hm));
  const W = Math.round(wm * PX);
  const H = Math.round(hm * PX);
  const m = (v: number) => v * PX;
  return ctex("fac" + key, W, H, (g, r) => {
    g.fillStyle = wall;
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 12; i++) {
      blotch(g, U(r, 0, W), U(r, 0, H), m(U(r, 0.4, 1.3)), 1.4, r() > 0.5 ? "255,250,240" : "120,90,65", 0.07);
    }
    g.fillStyle = "rgba(70,55,45,0.28)";
    g.fillRect(0, H - m(0.45), W, m(0.45));
    const floors = Math.max(1, Math.floor(hm / 2.8));
    const nWin = Math.max(1, Math.floor(wm / 2.2));
    for (let fl = 0; fl < floors; fl++) {
      for (let i = 0; i < nWin; i++) {
        const cx = ((i + 0.5) * W) / nWin;
        const by = H - m(fl * 2.8 + 0.9);
        const ww = m(0.85);
        const wh = m(1.25);
        const x0 = cx - ww / 2;
        const y0 = by - wh;
        const tr = m(0.08);
        g.fillStyle = shutter;
        g.fillRect(x0 - tr - m(0.36), y0, m(0.34), wh);
        g.fillRect(x0 + ww + tr + m(0.02), y0, m(0.34), wh);
        g.fillStyle = "#f7f2e8";
        g.fillRect(x0 - tr, y0 - tr, ww + 2 * tr, wh + 2 * tr);
        const gl = g.createLinearGradient(0, y0, 0, y0 + wh);
        gl.addColorStop(0, "#8d9cdb");
        gl.addColorStop(1, "#5761a8");
        g.fillStyle = gl;
        g.fillRect(x0, y0, ww, wh);
        g.fillStyle = "rgba(255,255,255,0.45)";
        g.fillRect(x0 + ww * 0.16, y0 + wh * 0.1, ww * 0.12, wh * 0.8);
        g.fillStyle = "#f7f2e8";
        g.fillRect(cx - m(0.02), y0, m(0.04), wh);
        g.fillRect(x0, y0 + wh * 0.48, ww, m(0.04));
        g.strokeStyle = "rgba(60,45,40,0.55)";
        g.lineWidth = 1.5;
        g.strokeRect(x0 - tr, y0 - tr, ww + 2 * tr, wh + 2 * tr);
      }
    }
    if (awning) {
      const ay = H - m(2.6);
      const ah = m(0.55);
      for (let i = 0; i < 10; i++) {
        g.fillStyle = i % 2 === 0 ? awning : "#f7f2e8";
        g.fillRect((i * W) / 10, ay, W / 10 + 1, ah);
      }
      g.strokeStyle = "rgba(40,30,40,0.5)";
      g.lineWidth = 2;
      g.strokeRect(0, ay, W, ah);
    }
  });
};

// ---------------- Clouds (3-tone cumulus with lavender underside) ----------------
export const CLOUD_DAY = { lit: "#fbf8f1", mid: "#e1e5f3", shade: "#c3cbe9" };
export const CLOUD_GOLD = { lit: "#ffd2a8", mid: "#f2a08f", shade: "#a98fc4" };

export const cloudHD = (seed: number, pal = CLOUD_DAY) =>
  ctex(`cloudHD_${pal.lit}_${seed}`, 1024, 512, (g) => {
    const r = rng(seed * 7919 + 17);
    const W = 1024;
    const H = 512;
    const base = 400;
    const n = 6 + Math.floor(r() * 4);
    const lobes: { x: number; y: number; r: number }[] = [];
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const rad = (60 + 110 * Math.sin(Math.PI * t) ** 0.8) * U(r, 0.75, 1.15);
      lobes.push({ x: 150 + t * 724 + U(r, -30, 30), y: base - rad * U(r, 0.35, 0.65), r: rad });
    }
    for (let i = 0; i < Math.floor(n / 2); i++) {
      const t = U(r, 0.25, 0.75);
      const rad = U(r, 60, 110);
      lobes.push({ x: 150 + t * 724, y: base - 150 - rad * U(r, 0.3, 0.7), r: rad });
    }
    const layer = (dx: number, dy: number, k: number, col: string, blur: number) => {
      g.save();
      g.filter = `blur(${blur}px)`;
      g.fillStyle = col;
      g.beginPath();
      for (const l of lobes) {
        const x = l.x + dx * l.r;
        const y = l.y + dy * l.r;
        g.moveTo(x + l.r * k, y);
        g.arc(x, y, l.r * k, 0, TAU);
      }
      g.fill();
      g.restore();
    };
    layer(0, 0, 1.0, pal.shade, 6);
    layer(-0.04, -0.12, 0.9, pal.mid, 8);
    layer(-0.1, -0.26, 0.72, pal.lit, 10);
    g.globalCompositeOperation = "destination-in";
    const m = g.createLinearGradient(0, base - 18, 0, base + 6);
    m.addColorStop(0, "rgba(0,0,0,1)");
    m.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = m;
    g.fillRect(0, 0, W, H);
    g.globalCompositeOperation = "source-over";
  });

// ---------------- Painted props (unlit readable graphics) ----------------
export const monitorScreenTex = (variant: "calendar" | "chat") =>
  ctex("screen_" + variant, 512, 320, (g) => {
    g.fillStyle = "#f4f7fc";
    g.fillRect(0, 0, 512, 320);
    g.fillStyle = "#3f6fb5";
    g.fillRect(0, 0, 512, 46);
    for (let i = 0; i < 3; i++) {
      g.fillStyle = ["#e85d5d", "#f3c95b", "#65c26b"][i];
      g.beginPath();
      g.arc(24 + i * 24, 23, 7, 0, TAU);
      g.fill();
    }
    if (variant === "calendar") {
      // Grid + ominous red block at bottom right (4:59 PM)
      g.strokeStyle = "#cbd5e6";
      g.lineWidth = 2;
      for (let x = 60; x < 512; x += 90) {
        g.beginPath();
        g.moveTo(x, 46);
        g.lineTo(x, 320);
        g.stroke();
      }
      for (let y = 96; y < 320; y += 56) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(512, y);
        g.stroke();
      }
      g.fillStyle = "#76b0e8";
      g.fillRect(66, 102, 78, 44);
      g.fillStyle = "#7ac489";
      g.fillRect(246, 158, 78, 44);
      g.fillStyle = "#e0514a";
      g.fillRect(424, 218, 82, 86);
      g.fillStyle = "#ffffff";
      g.font = "bold 20px sans-serif";
      g.fillText("4:59", 442, 256);
      g.font = "bold 14px sans-serif";
      g.fillText("SYNC!", 440, 282);
    } else {
      // Slack-style chat bubbles
      g.fillStyle = "#2f3d58";
      g.fillRect(0, 46, 110, 274);
      const msgs = [
        { y: 74, w: 240, col: "#e1e8f5" },
        { y: 132, w: 290, col: "#ffe3a8" },
        { y: 190, w: 210, col: "#e1e8f5" },
        { y: 248, w: 260, col: "#ffc6bf" },
      ];
      for (const m of msgs) {
        rr(g, 134, m.y, m.w, 40, 12);
        g.fillStyle = m.col;
        g.fill();
        g.fillStyle = "#4d5970";
        g.fillRect(150, m.y + 15, m.w - 40, 8);
      }
    }
  });

export const whiteboardTex = () =>
  ctex("whiteboard", 640, 420, (g) => {
    g.fillStyle = "#faf8f2";
    g.fillRect(0, 0, 640, 420);
    // Rising red arrow chart + sticky notes
    g.strokeStyle = "#3a4559";
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(64, 330);
    g.lineTo(64, 80);
    g.moveTo(64, 330);
    g.lineTo(360, 330);
    g.stroke();
    g.strokeStyle = "#d94e45";
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(80, 290);
    g.lineTo(150, 240);
    g.lineTo(220, 265);
    g.lineTo(330, 115);
    g.stroke();
    // Sticky notes
    const stickies: [number, number, string][] = [
      [420, 74, "#ffe26b"],
      [512, 86, "#ff9e8e"],
      [430, 174, "#8de0d6"],
      [516, 184, "#ffe26b"],
    ];
    for (const [x, y, c] of stickies) {
      g.fillStyle = c;
      g.fillRect(x, y, 76, 76);
      g.strokeStyle = "rgba(40,30,40,0.45)";
      g.lineWidth = 3;
      g.strokeRect(x, y, 76, 76);
      g.fillStyle = "rgba(40,30,40,0.45)";
      g.fillRect(x + 12, y + 22, 48, 6);
      g.fillRect(x + 12, y + 38, 36, 6);
    }
    g.fillStyle = "#2b3a55";
    g.font = "bold 28px sans-serif";
    g.fillText("Q4 SYNERGY?", 92, 62);
  });

export const wallArtTex = () =>
  ctex("wallArt", 512, 384, (g) => {
    g.fillStyle = "#f5ead6";
    g.fillRect(0, 0, 512, 384);
    g.fillStyle = "#de7359";
    g.beginPath();
    g.arc(170, 175, 92, 0, TAU);
    g.fill();
    g.fillStyle = "#3f7e82";
    g.beginPath();
    g.moveTo(190, 320);
    g.lineTo(340, 110);
    g.lineTo(450, 320);
    g.closePath();
    g.fill();
    g.fillStyle = "#e6b44c";
    g.fillRect(68, 250, 160, 52);
    g.strokeStyle = "#241726";
    g.lineWidth = 6;
    g.beginPath();
    g.arc(170, 175, 92, 0, TAU);
    g.stroke();
  });

export const menuBoardTex = () =>
  ctex("menuBoard", 512, 384, (g) => {
    g.fillStyle = "#2e3138";
    g.fillRect(0, 0, 512, 384);
    g.strokeStyle = "#d9c29c";
    g.lineWidth = 6;
    g.strokeRect(18, 18, 476, 348);
    g.fillStyle = "#f7ebd2";
    g.font = "bold 40px sans-serif";
    g.fillText("CAFE MENU", 136, 86);
    g.font = "bold 26px sans-serif";
    g.fillStyle = "#f5d79b";
    g.fillText("ESPRESSO ......... $6", 62, 164);
    g.fillText("OAT LATTE ........ $9", 62, 224);
    g.fillText("ICED MATCHA ..... $11", 62, 284);
    g.fillStyle = "#a9d9c8";
    g.font = "bold 22px sans-serif";
    g.fillText("WIFI: NO_CALLS_PLS", 126, 340);
  });
